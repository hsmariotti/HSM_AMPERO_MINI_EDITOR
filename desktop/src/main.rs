//! The desktop editor: the same screens as the web page, in a window of their own. This side
//! only does what a page cannot: USB MIDI on every system, the official editor's effect list,
//! and saving the backup files the user chooses.

// no console window behind the editor on Windows
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(not(feature = "selftest"))]
use hsm_device::MidiPorts;
use hsm_device::Error;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

/// How to send to the pedal that is open; dropping it closes the ports.
type Send = Box<dyn FnMut(&[u8]) -> Result<(), Error> + std::marker::Send>;

#[derive(Default)]
struct Midi(Mutex<Option<Send>>);

#[cfg(not(feature = "selftest"))]
fn usb(app: AppHandle) -> Result<Send, Error> {
    let mut ports = MidiPorts::open(move |frame| {
        let _ = app.emit("midi-in", frame);
    })?;
    Ok(Box::new(move |bytes| ports.send(bytes)))
}

/// The self check never opens a real port: it talks to the simulator named in
/// `HSM_SIM="<pedal_sim.py>;<firmware>"`, or finds no pedal at all.
#[cfg(feature = "selftest")]
fn simulated(app: AppHandle) -> Result<Send, Error> {
    use hsm_device::{SimTransport, Transport};
    let setup = std::env::var("HSM_SIM").map_err(|_| Error::NotFound)?;
    let (script, firmware) = setup.split_once(';').ok_or(Error::NotFound)?;
    let mut sim = SimTransport::start(script.as_ref(), firmware.as_ref())?;
    Ok(Box::new(move |bytes| {
        sim.send(bytes)?;
        while let Some(frame) = sim.receive(std::time::Duration::ZERO)? {
            let _ = app.emit("midi-in", frame);
        }
        Ok(())
    }))
}

#[tauri::command]
fn midi_open(app: AppHandle, midi: State<'_, Midi>) -> Result<(), String> {
    let mut slot = midi.0.lock().map_err(|e| e.to_string())?;
    *slot = None;
    #[cfg(feature = "selftest")]
    let opened = simulated(app);
    #[cfg(not(feature = "selftest"))]
    let opened = usb(app);
    *slot = Some(opened.map_err(|e| match e {
        Error::NotFound => "notfound".to_string(),
        // Linux talks to USB MIDI through ALSA's sequencer: say what to do when it is not there
        #[cfg(target_os = "linux")]
        Error::Connection(_) => "MIDI is not available: the ALSA sequencer could not be opened. \
            Try `sudo modprobe snd-seq` and check that your user is in the audio group."
            .to_string(),
        other => other.to_string(),
    })?);
    Ok(())
}

#[tauri::command]
fn midi_send(midi: State<'_, Midi>, bytes: Vec<u8>) -> Result<(), String> {
    let mut slot = midi.0.lock().map_err(|e| e.to_string())?;
    let send = slot.as_mut().ok_or("the pedal is not open")?;
    send(&bytes).map_err(|e| e.to_string())
}

#[tauri::command]
fn midi_close(midi: State<'_, Midi>) {
    if let Ok(mut slot) = midi.0.lock() {
        *slot = None;
    }
}

fn home() -> PathBuf {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

/// The effect list installed by the official editor, if it is there.
#[tauri::command]
fn read_catalog() -> Option<Vec<u8>> {
    let folder = if cfg!(target_os = "macos") {
        PathBuf::from("/Library/Application Support/Hotone/Ampero Editor/File")
    } else if cfg!(windows) {
        PathBuf::from(std::env::var_os("PROGRAMDATA")?).join("Hotone/Ampero Editor/File")
    } else {
        // no official editor exists for Linux: a copy the user keeps in the editor's own folder
        home().join(".config/hsm-ampero-editor")
    };
    std::fs::read(folder.join("algorithm_50.xml")).ok()
}

/// Where the "save as" window should start for a file called `name`: the backups folder if the
/// user has made one, else their Documents. Nothing is created here.
#[tauri::command]
fn suggest_backup_path(name: String) -> Result<String, String> {
    plain_name(&name)?;
    let documents = home().join("Documents");
    let folder = documents.join("HSM Ampero Backups");
    let start = if folder.is_dir() { folder } else if documents.is_dir() { documents } else { home() };
    Ok(start.join(name).display().to_string())
}

/// `name.hsmbackup` with letters, digits, `-`, `_`, `.`, spaces and nothing else.
fn plain_name(name: &str) -> Result<(), String> {
    let stem = name.strip_suffix(".hsmbackup").ok_or("not a backup name")?;
    if stem.is_empty() || !stem.chars().all(|c| c.is_ascii_alphanumeric() || " -_.".contains(c)) {
        return Err("not a backup name".into());
    }
    Ok(())
}

/// Writes the file at the place the user picked in the "save as" window, which has already asked
/// about replacing a file that is there. Only `.hsmbackup` files, and only in a folder that exists.
#[tauri::command]
fn save_backup_to(path: String, text: String) -> Result<String, String> {
    let mut path = PathBuf::from(path);
    let file_name = path.file_name().and_then(|n| n.to_str()).ok_or("no file name")?.to_string();
    // the window offers the extension, but a name typed without it still becomes a backup file
    if !file_name.to_ascii_lowercase().ends_with(".hsmbackup") {
        path.set_file_name(format!("{file_name}.hsmbackup"));
    }
    if !path.parent().is_some_and(|folder| folder.is_dir()) {
        return Err("that folder does not exist".into());
    }
    if text.len() > 16 << 20 || !text.starts_with("HSM-AMPERO-MINI-BACKUP") {
        return Err("that is not a backup".into());
    }
    let mut file = std::fs::File::create(&path).map_err(|e| e.to_string())?;
    file.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(path.display().to_string())
}

/// Opens a web address in the system's browser.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let plain = url.starts_with("https://")
        && url.chars().all(|c| c.is_ascii_alphanumeric() || "-._~:/?#=%,()".contains(c));
    if !plain {
        return Err("not a web address".into());
    }
    let program = if cfg!(target_os = "macos") {
        "open"
    } else if cfg!(windows) {
        "explorer"
    } else {
        "xdg-open"
    };
    std::process::Command::new(program).arg(url).spawn().map(drop).map_err(|e| e.to_string())
}

#[cfg(feature = "selftest")]
#[tauri::command]
fn report(app: AppHandle, text: String) {
    println!("{text}");
    app.exit(0);
}

fn main() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init()).manage(Midi::default());
    #[cfg(not(feature = "selftest"))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        midi_open, midi_send, midi_close, read_catalog, suggest_backup_path, save_backup_to, open_url
    ]);
    #[cfg(feature = "selftest")]
    let builder = builder
        .invoke_handler(tauri::generate_handler![
            midi_open, midi_send, midi_close, read_catalog, suggest_backup_path, save_backup_to, open_url, report
        ])
        .on_page_load(|window, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                let wait = if std::env::var_os("HSM_SIM").is_some() { 30000 } else { 4000 };
                let _ = window.eval(&format!(
                    "setTimeout(() => window.__TAURI__.core.invoke('report', {{ text: JSON.stringify({{\
                       status: document.querySelector('#status').textContent,\
                       heading: (document.querySelector('#gate h2') || {{}}).textContent,\
                       problem: (document.querySelector('.problem') || {{}}).textContent,\
                       models: S.catalog && S.catalog.map(b => b.length),\
                       preset: S.preset && S.preset.name, names: S.names[1].filter(n => n !== null).length,\
                       scenes: S.scenes && S.scenes.present, user: S.user.nam.filter(n => n),\
                       save_window: typeof (window.__TAURI__.dialog || {{}}).save,\
                       fonts: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family),\
                       logo: document.querySelector('header img').naturalWidth }}) }}), {wait})"
                ));
            }
        });
    builder
        .run(tauri::generate_context!())
        .expect("the editor window could not be opened");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_folder(label: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("hsm-desktop-{label}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn only_plain_backup_names_are_taken() {
        assert!(plain_name("ampero-mini_2026-12-15_13-22.hsmbackup").is_ok());
        assert!(plain_name("P01-2_HSM-CLEAN.hsmbackup").is_ok());
        assert!(plain_name("my backup.hsmbackup").is_ok());
        for bad in ["x.txt", ".hsmbackup", "a/b.hsmbackup", "a\\b.hsmbackup", "..%2f.hsmbackup", "a\u{0}b.hsmbackup"] {
            assert!(plain_name(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn the_suggested_place_is_a_folder_that_exists() {
        let path = PathBuf::from(suggest_backup_path("x.hsmbackup".into()).unwrap());
        assert!(path.parent().unwrap().is_dir());
        assert!(path.ends_with("x.hsmbackup"));
        assert!(suggest_backup_path("../x.hsmbackup".into()).is_err());
    }

    #[test]
    fn a_backup_is_written_where_the_user_chose() {
        let folder = temp_folder("write");
        let text = "HSM-AMPERO-MINI-BACKUP 1\nglobals 00\n";
        let wrote = save_backup_to(folder.join("mine.hsmbackup").display().to_string(), text.into()).unwrap();
        assert_eq!(std::fs::read_to_string(&wrote).unwrap(), text);
        // a name typed without the extension still becomes a backup file
        let plain = save_backup_to(folder.join("typed").display().to_string(), text.into()).unwrap();
        assert!(plain.ends_with("typed.hsmbackup"));
        assert!(folder.join("typed.hsmbackup").is_file() && !folder.join("typed").exists());
        // the window has already asked about replacing, so a file that is there is replaced
        let other = format!("{text}more\n");
        save_backup_to(folder.join("mine.hsmbackup").display().to_string(), other.clone()).unwrap();
        assert_eq!(std::fs::read_to_string(folder.join("mine.hsmbackup")).unwrap(), other);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn nothing_else_is_written() {
        let folder = temp_folder("refuse");
        assert!(save_backup_to(folder.join("a.hsmbackup").display().to_string(), "not a backup".into()).is_err());
        assert!(!folder.join("a.hsmbackup").exists());
        let missing = folder.join("nowhere").join("a.hsmbackup");
        assert!(save_backup_to(missing.display().to_string(), "HSM-AMPERO-MINI-BACKUP 1\n".into()).is_err());
        assert!(!missing.exists());
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
