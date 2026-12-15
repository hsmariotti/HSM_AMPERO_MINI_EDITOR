//! The thread that owns the pedal. The window sends it requests and receives events, so a
//! slow or unplugged pedal never freezes the screen.

use hsm_device::{block_on, Blocking, MidiTransport, SimTransport};
use hsm_proto::backup::Backup;
pub use hsm_session::{Edit, Event, HsmState, Request};
use hsm_session::Controller;
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;

#[derive(Clone)]
pub enum Link {
    Usb,
    /// Development only: the simulator script and a firmware image.
    Simulator { script: PathBuf, firmware: PathBuf },
}

pub struct Handle {
    pub requests: Sender<Request>,
    pub events: Receiver<Event>,
    pub cancel: Arc<AtomicBool>,
}

pub fn spawn(link: Link, wake: impl Fn() + Send + 'static) -> Handle {
    let (requests, inbox) = channel::<Request>();
    let (outbox, events) = channel();
    let cancel = Arc::new(AtomicBool::new(false));
    let stop = cancel.clone();
    std::thread::spawn(move || {
        let open = move || match &link {
            Link::Usb => MidiTransport::open().map(Blocking::new),
            Link::Simulator { script, firmware } => SimTransport::start(script, firmware).map(Blocking::new),
        };
        let emit = move |event| {
            let event = match event {
                Event::Backup(path, backup) => Event::Done(write_backup(&path, &backup)),
                other => other,
            };
            let _ = outbox.send(event);
            wake();
        };
        let mut controller = Controller::new(open, emit, stop);
        loop {
            let queue: VecDeque<Request> = match inbox.recv_timeout(controller.wait()) {
                Ok(first) => std::iter::once(first).chain(inbox.try_iter()).collect(),
                Err(RecvTimeoutError::Timeout) => VecDeque::new(),
                Err(RecvTimeoutError::Disconnected) => return,
            };
            block_on(controller.step(queue));
        }
    });
    Handle { requests, events, cancel }
}

/// Never overwrites an existing file.
fn write_backup(path: &std::path::Path, backup: &Backup) -> Result<String, String> {
    use std::io::Write;
    let fail = |e: std::io::Error| format!("could not write {}: {e}", path.display());
    if let Some(folder) = path.parent() {
        std::fs::create_dir_all(folder).map_err(fail)?;
    }
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(fail)?;
    file.write_all(backup.to_text().as_bytes()).map_err(fail)?;
    let scenes = match backup.scenes.len() {
        0 => String::new(),
        n => format!(" ({n} with scenes)"),
    };
    Ok(format!("{} user presets{scenes} saved to {}", backup.presets.len(), path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use hsm_proto::hsm::{Choice, SceneAction};
    use hsm_proto::preset::Preset;
    use hsm_proto::Bank;
    use std::time::Duration;

    /// Waits for the first event `want` accepts.
    fn until<T>(pedal: &Handle, mut want: impl FnMut(Event) -> Option<T>) -> T {
        loop {
            let event = pedal.events.recv_timeout(Duration::from_secs(120)).expect("an event");
            if let Event::Disconnected(why) = &event {
                panic!("disconnected: {why}");
            }
            if let Some(found) = want(event) {
                return found;
            }
        }
    }

    fn current(pedal: &Handle) -> (Preset, Bank, u8) {
        until(pedal, |e| match e {
            Event::Current(preset, bank, patch) => Some((*preset, bank, patch)),
            _ => None,
        })
    }

    fn done(pedal: &Handle) -> Result<String, String> {
        until(pedal, |e| match e {
            Event::Done(result) => Some(result),
            _ => None,
        })
    }

    #[test]
    #[ignore = "needs AMPERO_SIM_FIRMWARE"]
    fn what_the_window_asks_the_worker() {
        let firmware = std::env::var_os("AMPERO_SIM_FIRMWARE").expect("AMPERO_SIM_FIRMWARE");
        let script = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../sim/pedal_sim.py");
        let pedal = spawn(Link::Simulator { script, firmware: firmware.into() }, || {});
        let send = |request| pedal.requests.send(request).expect("worker alive");

        send(Request::Connect);
        current(&pedal);
        send(Request::Select(Bank::User, 4));
        let (_, bank, patch) = current(&pedal);
        assert_eq!((bank, patch), (Bank::User, 4));

        // a slider dragged quickly, then saved at once
        for value in [10, 20, 30] {
            send(Request::Edit(Edit::Volume(value)));
        }
        send(Request::Edit(Edit::Tempo(98)));
        send(Request::Edit(Edit::Chain(Bank::User, 4, [1, 0, 2, 3, 4, 5, 6, 7, 8])));
        send(Request::Edit(Edit::Model(2, 160)));
        let (unsaved, ..) = current(&pedal);
        assert_eq!(unsaved.chain(), Some([1, 0, 2, 3, 4, 5, 6, 7, 8]), "unsaved order");
        send(Request::Edit(Edit::Name(Bank::User, 4, "Worker".into())));
        send(Request::Save(4));
        send(Request::Select(Bank::User, 5));
        send(Request::Select(Bank::User, 4));
        until(&pedal, |e| matches!(e, Event::Saved(4)).then_some(()));
        current(&pedal);
        let (saved, ..) = current(&pedal);
        assert_eq!(saved.name(), "Worker");
        assert_eq!(saved.volume(), 30);
        assert_eq!(saved.bpm(), 98);
        assert_eq!(saved.model(2), 160);
        assert_eq!(saved.chain(), Some([1, 0, 2, 3, 4, 5, 6, 7, 8]));

        let path = std::env::temp_dir().join(format!("hsm-worker-{}.hsmbackup", std::process::id()));
        send(Request::Backup(path.clone()));
        done(&pedal).expect("backup");
        let backup = Backup::from_text(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(backup.presets.len(), 99);
        send(Request::Backup(path.clone()));
        assert!(done(&pedal).is_err(), "never writes over a file");
        std::fs::remove_file(&path).unwrap();

        send(Request::Restore(backup.presets[3..6].to_vec(), backup.scenes.clone()));
        assert_eq!(done(&pedal), Ok("3 of 3 presets imported and checked.".into()));
        let (after, bank, patch) = current(&pedal);
        assert_eq!((bank, patch), (Bank::User, 4));
        assert_eq!(after.name(), "Worker");

        // Copy and Paste send nothing in bulk: the pedal selects the original and saves it under another number
        send(Request::Copy(Bank::User, 4));
        until(&pedal, |e| matches!(e, Event::Copied(..)).then_some(()));
        send(Request::Paste(9));
        let pasted = until(&pedal, |e| match e {
            Event::Name(Bank::User, 9, name) => Some(name),
            _ => None,
        });
        assert_eq!(pasted, "Worker");
        let message = done(&pedal).expect("paste");
        assert!(message.starts_with("P04-1 written and checked."), "{message}");
        let (_, bank, patch) = current(&pedal);
        assert_eq!((bank, patch), (Bank::User, 4), "back where it was");
        send(Request::Paste(4));
        assert!(done(&pedal).is_err(), "a preset is not pasted onto itself");

        // HSM STUDIO 1.1 only
        if std::env::var("AMPERO_SIM_FIRMWARE").unwrap().contains("v1.1") {
            send(Request::HsmSet(Choice::Jack, 2));
            let state = until(&pedal, |e| match e {
                Event::Hsm(state) if state.settings.get(Choice::Jack) == 2 => Some(state),
                _ => None,
            });
            assert_eq!((state.functions.len(), state.themes.len()), (23, 8));
            send(Request::Scene(SceneAction::Go(2)));
            let scenes = until(&pedal, |e| match e {
                Event::Scenes(s) if s.current == 2 => Some(s),
                _ => None,
            });
            assert_eq!(scenes.present, 0b101);
            send(Request::Save(4));
            until(&pedal, |e| matches!(e, Event::Saved(4)).then_some(()));
            let path = std::env::temp_dir().join(format!("hsm-worker-s-{}.hsmbackup", std::process::id()));
            send(Request::Backup(path.clone()));
            assert!(done(&pedal).expect("backup").contains("(1 with scenes)"));
            let backup = Backup::from_text(&std::fs::read_to_string(&path).unwrap()).unwrap();
            std::fs::remove_file(&path).unwrap();
            send(Request::Restore(vec![backup.presets[4].clone()], backup.scenes));
            let message = done(&pedal).expect("restore");
            assert!(message.contains("Scenes restored: 1."), "{message}");
        }
    }
}
