//! What the screens ask and what they are told, the same for every host. The host gives the
//! controller the requests that arrived (or none) and passes its events to the screen.

use crate::{Error, Link, Pedal};
use hsm_proto::backup::Backup;
use hsm_proto::hsm::{self, Choice, Equaliser, Info, SceneAction, SceneData, Scenes, Settings};
use hsm_proto::names::{Kind, UserNames};
use hsm_proto::preset::{Aim, Preset, BLOCKS, JACK_PEDAL};
use hsm_proto::{edit, Bank, PATCHES};
use std::collections::{BTreeMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

#[derive(Clone, Debug)]
pub enum Edit {
    Power(usize, bool),
    Model(usize, u16),
    Param { block: usize, code: u16, index: u8, value: u16 },
    Volume(u8),
    Tempo(u16),
    Chain(Bank, u8, [u8; BLOCKS]),
    Name(Bank, u8, String),
    /// Which CTRL switches (bits 0 to 2) turn a block on and off.
    Ctrl { block: usize, mask: u8 },
    /// What a quick access knob (0 to 2) points at.
    Knob { index: usize, aim: Aim },
    /// What a target (0 to 3) of the jack's expression pedal points at.
    Expression { target: usize, aim: Aim },
    /// A target's lowest value (`which` 0), highest (1) or curve (2).
    ExpressionRange { target: usize, which: u8, value: u8 },
    /// The jack's pedal moves its targets (`false`) or the volume.
    PedalVolume(bool),
}

impl Edit {
    /// Edits with the same key replace each other while they wait to be sent.
    fn key(&self) -> (u8, usize, u8) {
        match self {
            Edit::Power(block, _) => (0, *block, 0),
            Edit::Model(block, _) => (1, *block, 0),
            Edit::Param { block, index, .. } => (2, *block, *index),
            Edit::Volume(_) => (3, 0, 0),
            Edit::Tempo(_) => (4, 0, 0),
            Edit::Chain(..) => (5, 0, 0),
            Edit::Name(..) => (6, 0, 0),
            Edit::Ctrl { block, .. } => (7, *block, 0),
            Edit::Knob { index, .. } => (8, *index, 0),
            Edit::Expression { target, .. } => (9, *target, 0),
            Edit::ExpressionRange { target, which, .. } => (10, *target, *which),
            Edit::PedalVolume(_) => (11, 0, 0),
        }
    }

    fn message(&self) -> Vec<u8> {
        match self {
            Edit::Power(block, on) => edit::block_power(*block, *on),
            Edit::Model(block, code) => edit::model(*block, *code),
            Edit::Param { block, code, index, value } => edit::param(*block, *code, *index, *value),
            Edit::Volume(value) => edit::volume(*value),
            Edit::Tempo(bpm) => edit::tempo(*bpm),
            Edit::Chain(_, _, order) => edit::chain_order(order),
            Edit::Name(bank, patch, name) => edit::rename(*bank, *patch, name),
            Edit::Ctrl { block, mask } => edit::ctrl_blocks(*block, *mask),
            Edit::Knob { index, aim } => edit::knob(*index, *aim),
            Edit::Expression { target, aim } => edit::expression_aim(JACK_PEDAL, *target, *aim),
            Edit::ExpressionRange { target, which, value } => edit::expression_range(JACK_PEDAL, *target, *which, *value),
            Edit::PedalVolume(volume) => edit::pedal_use(JACK_PEDAL, *volume),
        }
    }
}

pub enum Request {
    Connect,
    Select(Bank, u8),
    Edit(Edit),
    Save(u8),
    /// Read the names of a bank in the background.
    Names(Bank),
    /// Read everything a backup holds. The destination is handed back with it, for the host.
    Backup(PathBuf),
    Restore(Vec<Preset>, BTreeMap<u8, SceneData>),
    /// Keep a copy of a stored preset, with its scenes, to write elsewhere.
    Copy(Bank, u8),
    /// Write that copy into a user slot.
    Paste(u8),
    /// Read one stored preset, with its scenes, for a file of its own.
    Export(Bank, u8),
    /// Give a user preset another name, where it is stored.
    Rename(u8, String),
    /// Write a file of the user's own (an IR) into a slot: name, then its data as the pedal keeps it.
    FilePut(Kind, u8, String, Vec<u8>),
    FileRename(Kind, u8, String),
    FileDelete(Kind, u8),
    /// Read the global settings of HSM STUDIO again.
    ReadHsm,
    HsmSet(Choice, u8),
    /// An equaliser band, or `None` for on / off.
    EqSet(Option<usize>, u16),
    Theme(u8),
    Scene(SceneAction),
}

/// What HSM STUDIO keeps for the whole pedal.
#[derive(Clone, Debug, Default)]
pub struct HsmState {
    pub settings: Settings,
    pub eq: Equaliser,
    pub theme: u8,
    /// Names in the pedal's own words: footswitch functions and screen themes.
    pub functions: Vec<String>,
    pub themes: Vec<String>,
}

pub enum Event {
    /// With what HSM STUDIO said about itself, if the pedal runs it.
    Connected(Option<Info>),
    Hsm(Box<HsmState>),
    /// The scenes of the preset in use.
    Scenes(Scenes),
    UserNames(Box<UserNames>),
    Disconnected(String),
    Current(Box<Preset>, Bank, u8),
    Name(Bank, u8, String),
    Saved(u8),
    /// A preset is now held to be pasted: its place and its name.
    Copied(String, String),
    /// One preset, read to be kept in a file: its place, its name and the file's contents.
    Exported(String, String, Box<Backup>),
    Progress(&'static str, usize, usize),
    /// The pedal has been read: the host now stores it.
    Backup(PathBuf, Box<Backup>),
    /// A long job ended: what to tell the user.
    Done(Result<String, String>),
}

/// A preset that was copied: where it was, and what it held then.
#[derive(Clone)]
struct Clip {
    from: (Bank, u8),
    preset: Preset,
    scenes: Option<SceneData>,
}

pub struct Controller<L: Link, C: FnMut() -> Result<L, Error>, E: FnMut(Event)> {
    open: C,
    emit: E,
    pedal: Option<Pedal<L>>,
    /// Raised by the host to give up a backup or an import.
    cancel: Arc<AtomicBool>,
    names: VecDeque<(Bank, u8)>,
    last_ping: Duration,
    /// Read the preset in use again at this moment.
    reread: Option<Duration>,
    hsm: Option<Info>,
    /// The scenes as last reported to the screen.
    scenes: Option<Scenes>,
    texts: (Vec<String>, Vec<String>),
    /// The preset that was copied, kept for as long as the editor is open, and where it came from.
    clipboard: Option<Clip>,
    last_scenes: Duration,
    now: Duration,
}

impl<L: Link, C: FnMut() -> Result<L, Error>, E: FnMut(Event)> Controller<L, C, E> {
    pub fn new(open: C, emit: E, cancel: Arc<AtomicBool>) -> Self {
        Controller {
            open,
            emit,
            pedal: None,
            cancel,
            names: VecDeque::new(),
            last_ping: Duration::ZERO,
            reread: None,
            hsm: None,
            scenes: None,
            texts: (Vec::new(), Vec::new()),
            clipboard: None,
            last_scenes: Duration::ZERO,
            now: Duration::ZERO,
        }
    }

    /// How long the host may wait for requests before calling `step` with none.
    pub fn wait(&self) -> Duration {
        if self.pedal.is_some() && !self.names.is_empty() && self.reread.is_none() {
            Duration::ZERO
        } else {
            Duration::from_millis(100)
        }
    }

    /// Carries out the requests that arrived, or one small background job if there are none.
    pub async fn step(&mut self, mut queue: VecDeque<Request>) {
        if queue.is_empty() {
            let result = self.idle().await;
            return self.check(result);
        }
        while let Some(request) = queue.pop_front() {
            // a newer value for the same control makes this one pointless
            if let Request::Edit(edit) = &request {
                // never across a save or a change of preset
                let newer = queue
                    .iter()
                    .take_while(|r| matches!(r, Request::Edit(_)))
                    .any(|r| matches!(r, Request::Edit(other) if other.key() == edit.key()));
                if newer {
                    continue;
                }
            }
            let result = self.handle(request).await;
            self.check(result);
        }
    }

    fn emit(&mut self, event: Event) {
        (self.emit)(event);
    }

    fn check(&mut self, result: Result<(), Error>) {
        match result {
            Ok(()) => {}
            // while connecting, a refusal means there is no pedal to work with
            Err(Error::Refused(why)) if self.pedal.is_some() => {
                self.emit(Event::Done(Err(why.to_string())))
            }
            Err(error) => {
                self.pedal = None;
                self.names.clear();
                self.reread = None;
                self.emit(Event::Disconnected(error.to_string()));
            }
        }
    }

    async fn connect(&mut self) -> Result<(), Error> {
        self.pedal = None;
        let link = (self.open)()?;
        self.now = link.now();
        let pedal = Pedal::connect(link).await?;
        self.hsm = pedal.hsm();
        self.pedal = Some(pedal);
        self.scenes = None;
        self.texts = (Vec::new(), Vec::new());
        self.emit(Event::Connected(self.hsm));
        match self.pedal.as_mut().unwrap().user_names().await {
            Ok(names) => self.emit(Event::UserNames(Box::new(names))),
            // the names are only for show: without them the slots keep their numbers
            Err(Error::Silent(_) | Error::Refused(_)) => {}
            Err(e) => return Err(e),
        }
        self.read_current().await?;
        self.read_hsm().await?;
        self.queue_names(Bank::User);
        Ok(())
    }

    fn queue_names(&mut self, bank: Bank) {
        self.names.retain(|(b, _)| *b != bank);
        self.names.extend((0..PATCHES).map(|patch| (bank, patch)));
    }

    async fn read_current(&mut self) -> Result<(), Error> {
        self.reread = None;
        if let Some(pedal) = self.pedal.as_mut() {
            let (preset, bank, patch) = pedal.current().await?;
            self.emit(Event::Current(Box::new(preset), bank, patch));
        }
        self.read_scenes().await
    }

    async fn read_scenes(&mut self) -> Result<(), Error> {
        if self.hsm.is_some_and(|i| i.scenes()) {
            if let Some(pedal) = self.pedal.as_mut() {
                self.last_scenes = pedal.now();
                let scenes = pedal.scenes().await?;
                self.scenes = Some(scenes);
                self.emit(Event::Scenes(scenes));
            }
        }
        Ok(())
    }

    async fn read_hsm(&mut self) -> Result<(), Error> {
        let Some(info) = self.hsm else { return Ok(()) };
        let Some(pedal) = self.pedal.as_mut() else { return Ok(()) };
        if info.settings() && self.texts.0.is_empty() {
            for id in hsm::FUNCTION_STRINGS {
                self.texts.0.push(pedal.text(id).await?);
            }
            for id in hsm::THEME_STRINGS {
                self.texts.1.push(pedal.text(id).await?);
            }
            self.texts.1.push("HSM".into());
        }
        let mut state = HsmState {
            theme: pedal.globals().await?.theme(),
            functions: self.texts.0.clone(),
            themes: self.texts.1.clone(),
            ..HsmState::default()
        };
        if info.settings() {
            state.settings = pedal.settings().await?;
        }
        if info.eq() {
            state.eq = pedal.equaliser().await?;
        }
        self.emit(Event::Hsm(Box::new(state)));
        Ok(())
    }

    /// Names, changes made on the pedal and the connection itself, one small step at a time.
    async fn idle(&mut self) -> Result<(), Error> {
        let Some(pedal) = self.pedal.as_mut() else { return Ok(()) };
        if pedal.take_touched().await? {
            // wait for the pedal to stop talking before asking
            self.reread = Some(pedal.now() + Duration::from_millis(250));
        }
        let now = pedal.now();
        if self.reread.is_some_and(|at| now >= at) {
            return self.read_current().await;
        }
        // a footswitch can change the scene without the pedal saying anything
        if self.names.is_empty() && self.scenes.is_some() && now.saturating_sub(self.last_scenes) > Duration::from_millis(700) {
            self.last_scenes = now;
            if Some(pedal.scenes().await?) != self.scenes {
                return self.read_current().await;
            }
        }
        if let Some((bank, patch)) = self.names.pop_front() {
            let name = pedal.stored(bank, patch).await?.name();
            self.emit(Event::Name(bank, patch, name));
        } else if now.saturating_sub(self.last_ping) > Duration::from_secs(3) {
            self.last_ping = now;
            pedal.ping().await?;
        }
        Ok(())
    }

    async fn handle(&mut self, request: Request) -> Result<(), Error> {
        if let Request::Connect = request {
            return self.connect().await;
        }
        if self.pedal.is_none() {
            return Ok(());
        }
        match request {
            Request::Connect => unreachable!(),
            Request::Names(bank) => self.queue_names(bank),
            Request::Select(bank, patch) => {
                self.pedal.as_mut().unwrap().select(bank, patch).await?;
                self.read_current().await?;
            }
            Request::Edit(edit) => {
                let pedal = self.pedal.as_mut().unwrap();
                match edit {
                    Edit::Chain(bank, patch, order) => pedal.reorder(bank, patch, order).await?,
                    _ => pedal.command(&edit.message()).await?,
                }
                // a new model brings its own values, which only the pedal knows
                if matches!(edit, Edit::Model(..)) {
                    self.read_current().await?;
                }
            }
            Request::Save(patch) => {
                let pedal = self.pedal.as_mut().unwrap();
                pedal.save(patch).await?;
                let name = pedal.stored(Bank::User, patch).await?.name();
                self.emit(Event::Name(Bank::User, patch, name));
                self.emit(Event::Saved(patch));
            }
            Request::Backup(destination) => self.backup(destination).await?,
            Request::Restore(presets, scenes) => self.restore(presets, scenes).await?,
            Request::Copy(bank, patch) => {
                let (preset, scenes) = self.whole(bank, patch).await?;
                let name = preset.name();
                self.clipboard = Some(Clip { from: (bank, patch), preset, scenes });
                self.emit(Event::Copied(hsm_proto::patch_label(bank, patch), name));
            }
            Request::Paste(patch) => {
                if let Some(clip) = self.clipboard.clone() {
                    let takes_scenes = self.hsm.is_some_and(|i| i.scenes());
                    let copied = self
                        .pedal
                        .as_mut()
                        .unwrap()
                        .copy_slot(clip.from, patch, &clip.preset, clip.scenes.as_ref(), takes_scenes)
                        .await?;
                    let label = hsm_proto::patch_label(Bank::User, patch);
                    let mut message = format!("{label} written and checked.");
                    if copied.scenes > 0 {
                        message = format!("{message} Scenes copied too.");
                    }
                    self.emit(Event::Name(Bank::User, patch, copied.name));
                    self.emit(Event::Done(if copied.same {
                        Ok(message)
                    } else {
                        Err(format!("{message} Read back differently."))
                    }));
                    self.queue_names(Bank::User);
                    self.read_current().await?;
                }
            }
            Request::Export(bank, patch) => {
                let (mut preset, scenes) = self.whole(bank, patch).await?;
                let name = preset.name();
                preset.move_to_user_slot(patch);
                let backup = Backup {
                    globals: None,
                    presets: vec![preset],
                    scenes: scenes.map(|data| (patch, data)).into_iter().collect(),
                };
                self.emit(Event::Exported(hsm_proto::patch_label(bank, patch), name, Box::new(backup)));
            }
            Request::Rename(patch, name) => {
                let name = self.pedal.as_mut().unwrap().rename(patch, &name).await?;
                let label = hsm_proto::patch_label(Bank::User, patch);
                self.emit(Event::Name(Bank::User, patch, name.clone()));
                self.emit(Event::Done(Ok(format!("{label} is now called {name}."))));
                self.read_current().await?;
            }
            Request::FilePut(kind, slot, name, data) => self.file_put(kind, slot, name, data).await?,
            Request::FileRename(kind, slot, name) => {
                let name = self.pedal.as_mut().unwrap().rename_file(kind, slot, &name).await?;
                self.emit(Event::Done(Ok(format!("Slot {} is now called {name}.", slot + 1))));
                self.emit_user_names().await?;
            }
            Request::FileDelete(kind, slot) => {
                self.pedal.as_mut().unwrap().delete_file(kind, slot).await?;
                self.emit(Event::Done(Ok(format!("Slot {} is empty.", slot + 1))));
                self.emit_user_names().await?;
            }
            Request::ReadHsm => self.read_hsm().await?,
            Request::HsmSet(which, value) => {
                self.pedal.as_mut().unwrap().set_option(which, value).await?;
                self.read_hsm().await?;
            }
            Request::EqSet(band, value) => {
                self.pedal.as_mut().unwrap().set_equaliser(band, value).await?;
                self.read_hsm().await?;
            }
            Request::Theme(value) => {
                let message = edit::setting(edit::Setting::Theme, value);
                self.pedal.as_mut().unwrap().command(&message).await?;
                self.read_hsm().await?;
            }
            Request::Scene(action) => {
                self.pedal.as_mut().unwrap().scene(action).await?;
                self.read_current().await?;
            }
        }
        Ok(())
    }

    async fn emit_user_names(&mut self) -> Result<(), Error> {
        match self.pedal.as_mut().unwrap().user_names().await {
            Ok(names) => self.emit(Event::UserNames(Box::new(names))),
            Err(Error::Silent(_) | Error::Refused(_)) => {}
            Err(e) => return Err(e),
        }
        Ok(())
    }

    async fn file_put(&mut self, kind: Kind, slot: u8, name: String, data: Vec<u8>) -> Result<(), Error> {
        self.cancel.store(false, Ordering::Relaxed);
        let (emit, cancel) = (&mut self.emit, &self.cancel);
        let name = self
            .pedal
            .as_mut()
            .unwrap()
            .put_file(kind, slot, &name, &data, |done, total| {
                emit(Event::Progress("Sending the file", done, total));
                !cancel.load(Ordering::Relaxed)
            })
            .await?;
        self.emit(Event::Done(Ok(format!("{name} is in slot {} and reads back the same.", slot + 1))));
        self.emit_user_names().await
    }

    /// A stored preset and, where the pedal keeps them and can tell, its scenes.
    async fn whole(&mut self, bank: Bank, patch: u8) -> Result<(Preset, Option<SceneData>), Error> {
        let takes_scenes = self.hsm.is_some_and(|i| i.scenes());
        let pedal = self.pedal.as_mut().unwrap();
        let preset = pedal.stored(bank, patch).await?;
        let scenes = if takes_scenes && bank == Bank::User { pedal.slot_scenes(patch).await? } else { None };
        Ok((preset, scenes))
    }

    async fn backup(&mut self, destination: PathBuf) -> Result<(), Error> {
        self.cancel.store(false, Ordering::Relaxed);
        let (emit, cancel) = (&mut self.emit, &self.cancel);
        let backup = self
            .pedal
            .as_mut()
            .unwrap()
            .backup(|done| {
                emit(Event::Progress("Reading presets", done, usize::from(PATCHES)));
                !cancel.load(Ordering::Relaxed)
            })
            .await?;
        self.emit(Event::Backup(destination, Box::new(backup)));
        Ok(())
    }

    async fn restore(&mut self, presets: Vec<Preset>, scenes: BTreeMap<u8, SceneData>) -> Result<(), Error> {
        self.cancel.store(false, Ordering::Relaxed);
        let total = presets.len();
        let (emit, cancel) = (&mut self.emit, &self.cancel);
        let restored = self
            .pedal
            .as_mut()
            .unwrap()
            .restore(&presets, &scenes, |done| {
                emit(Event::Progress("Importing presets", done, total));
                !cancel.load(Ordering::Relaxed)
            })
            .await?;
        let mut message = match presets.first() {
            Some(one) if total == 1 && restored.written == 1 => format!("{} written and checked.", one.label()),
            _ => format!("{} of {total} presets imported and checked.", restored.written),
        };
        if restored.scenes > 0 {
            message = format!("{message} Scenes restored: {}.", restored.scenes);
        }
        if restored.scenes_left_out > 0 {
            message = format!("{message} Scenes left out (needs HSM STUDIO 1.1): {}.", restored.scenes_left_out);
        }
        let ok = restored.different.is_empty();
        if !ok {
            let slots: Vec<String> = restored
                .different
                .iter()
                .map(|p| hsm_proto::patch_label(Bank::User, *p))
                .collect();
            message = format!("{message} Read back differently: {}.", slots.join(", "));
        }
        self.emit(Event::Done(if ok { Ok(message) } else { Err(message) }));
        self.queue_names(Bank::User);
        self.read_current().await
    }
}
