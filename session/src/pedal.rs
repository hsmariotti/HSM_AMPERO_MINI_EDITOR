//! What the editor asks of a pedal, one complete conversation at a time.

use crate::{Error, Link};
use hsm_proto::files;
use hsm_proto::names::{self, Kind, UserNames};
use hsm_proto::backup::Backup;
use hsm_proto::globals::Globals;
use hsm_proto::hsm::{self, op, Choice, Equaliser, Info, Part, SceneAction, SceneData, Scenes, Settings};
use hsm_proto::preset::{Preset, BLOCKS};
use hsm_proto::sysex::{addr, decode, SEND};
use hsm_proto::transfer::{Download, Source, Step, Upload};
use hsm_proto::{edit, nibble, Bank, PATCHES};
use std::collections::BTreeMap;
use std::time::Duration;

const ANSWER: Duration = Duration::from_secs(2);
/// Writing to flash takes the pedal a while.
const WRITE_ANSWER: Duration = Duration::from_secs(8);
/// Smallest gap between two messages, so the pedal's USB is never flooded.
const PACE: Duration = Duration::from_millis(5);
/// A firmware without HSM commands stays silent: how long to wait for it.
const HELLO_ANSWER: Duration = Duration::from_millis(1500);
/// The machine type the Mini reports.
const MINI: u8 = 5;

/// What `copy_slot` found.
pub struct Copied {
    /// The name the copy carries.
    pub name: String,
    /// The slot reads back the way the original was.
    pub same: bool,
    /// Sets of scenes written to the new slot.
    pub scenes: usize,
}

pub struct Restored {
    pub written: usize,
    /// Slots whose read-back differs from what was sent.
    pub different: Vec<u8>,
    /// Sets of scenes written, and left out because the pedal cannot take them.
    pub scenes: usize,
    pub scenes_left_out: usize,
}

pub struct Pedal<L: Link> {
    link: L,
    last_send: Duration,
    /// The pedal reported something nobody asked for: it was touched.
    touched: bool,
    /// A block order sent from here and not saved yet.
    order: Option<(Bank, u8, [u8; BLOCKS])>,
    /// What HSM STUDIO said about itself, `None` on any other firmware.
    hsm: Option<Info>,
}

impl<L: Link> Pedal<L> {
    /// Checks that a Mini answers and asks it to report changes made on it.
    pub async fn connect(link: L) -> Result<Pedal<L>, Error> {
        let last_send = link.now();
        let mut pedal = Pedal { link, last_send, touched: false, order: None, hsm: None };
        pedal.drain(Duration::ZERO).await?;
        pedal.send(&edit::identify()).await?;
        let state = pedal.reply(addr::SOFTWARE_STATE, "identification").await?;
        if state.get(1) != Some(&MINI) {
            return Err(Error::Refused("the device found is not an Ampero Mini"));
        }
        pedal.send(&edit::start_sync()).await?;
        pedal.reply(addr::SOFTWARE_SYNC, "sync").await?;
        pedal.hsm = pedal.hello().await?;
        pedal.touched = false;
        Ok(pedal)
    }

    async fn send(&mut self, message: &[u8]) -> Result<(), Error> {
        let since = self.link.now().saturating_sub(self.last_send);
        if since < PACE {
            self.link.sleep(PACE - since).await;
        }
        self.link.send(message)?;
        self.last_send = self.link.now();
        Ok(())
    }

    /// Reads whatever is pending until the line has been quiet for `quiet`.
    async fn drain(&mut self, quiet: Duration) -> Result<(), Error> {
        let limit = self.link.now() + Duration::from_secs(3);
        while self.link.receive(quiet).await?.is_some() {
            self.touched = true;
            if self.link.now() > limit {
                break;
            }
        }
        Ok(())
    }

    async fn frame(&mut self, deadline: Duration, what: &'static str) -> Result<Vec<u8>, Error> {
        let left = deadline.saturating_sub(self.link.now());
        match self.link.receive(left).await? {
            Some(frame) => Ok(frame),
            None => Err(Error::Silent(what)),
        }
    }

    /// Waits for one frame sent to `address` and returns its data.
    async fn reply(&mut self, address: u32, what: &'static str) -> Result<Vec<u8>, Error> {
        let deadline = self.link.now() + ANSWER;
        loop {
            let frame = self.frame(deadline, what).await?;
            match decode(&frame) {
                Some(m) if m.command == SEND && m.address == address => return Ok(m.data.to_vec()),
                _ => self.touched = true,
            }
        }
    }

    pub fn hsm(&self) -> Option<Info> {
        self.hsm
    }

    /// The link's clock.
    pub fn now(&self) -> Duration {
        self.link.now()
    }

    /// Only HSM STUDIO answers this; everything else ignores it (checked on the simulator).
    async fn hello(&mut self) -> Result<Option<Info>, Error> {
        self.send(&hsm::request(op::HELLO, &[])).await?;
        let deadline = self.link.now() + HELLO_ANSWER;
        loop {
            let left = deadline.saturating_sub(self.link.now());
            let Some(frame) = self.link.receive(left).await? else { return Ok(None) };
            match hsm::answer(&frame) {
                Some((op::HELLO, [0, rest @ ..])) => return Ok(hsm::parse_info(rest)),
                _ => self.touched = true,
            }
        }
    }

    /// One HSM request and its answer, without the status byte.
    async fn ask(&mut self, operation: u8, message: &[u8]) -> Result<Vec<u8>, Error> {
        if self.hsm.is_none() {
            return Err(Error::Refused("this pedal does not run HSM STUDIO 1.1 or later"));
        }
        self.send(message).await?;
        let deadline = self.link.now() + ANSWER;
        loop {
            let frame = self.frame(deadline, "an HSM STUDIO request").await?;
            match hsm::answer(&frame) {
                Some((o, [0, rest @ ..])) if o == operation => return Ok(rest.to_vec()),
                Some((o, _)) if o == operation => {
                    return Err(Error::Refused("the pedal refused that change"))
                }
                _ => self.touched = true,
            }
        }
    }

    fn parsed<T>(value: Option<T>) -> Result<T, Error> {
        value.ok_or(Error::Refused("the pedal's answer could not be understood"))
    }

    /// Whether the pedal is set to one tempo for all presets (HSM STUDIO's TAP TEMPO "One for all"):
    /// it then gives that tempo to every preset it receives or saves, so a copy differs in tempo.
    async fn one_tempo(&mut self) -> bool {
        if !self.hsm.is_some_and(|i| i.settings()) {
            return false;
        }
        self.settings().await.is_ok_and(|s| s.get(Choice::GlobalTap) == 1)
    }

    pub async fn settings(&mut self) -> Result<Settings, Error> {
        let data = self.ask(op::SETTINGS, &hsm::request(op::SETTINGS, &[])).await?;
        Self::parsed(Settings::parse(&data))
    }

    pub async fn set_option(&mut self, which: Choice, value: u8) -> Result<Settings, Error> {
        let data = self.ask(op::SET, &hsm::set_option(which, value)).await?;
        Self::parsed(Settings::parse(&data))
    }

    pub async fn equaliser(&mut self) -> Result<Equaliser, Error> {
        let data = self.ask(op::EQ, &hsm::request(op::EQ, &[])).await?;
        Self::parsed(Equaliser::parse(&data))
    }

    /// Band `index`, or `None` for on / off.
    pub async fn set_equaliser(&mut self, index: Option<usize>, value: u16) -> Result<Equaliser, Error> {
        let data = self.ask(op::SET_EQ, &hsm::set_eq(index, value)).await?;
        Self::parsed(Equaliser::parse(&data))
    }

    /// A name the pedal holds, in its own language.
    pub async fn text(&mut self, id: u16) -> Result<String, Error> {
        let data = self.ask(op::STRING, &hsm::string(id)).await?;
        let bytes = Self::parsed(hsm::from_nibbles(&data))?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }

    /// The scenes of the preset in use.
    pub async fn scenes(&mut self) -> Result<Scenes, Error> {
        let data = self.ask(op::SCENES, &hsm::request(op::SCENES, &[])).await?;
        Self::parsed(Scenes::parse(&data))
    }

    pub async fn scene(&mut self, action: SceneAction) -> Result<Scenes, Error> {
        let data = self.ask(op::SCENE_DO, &hsm::scene(action)).await?;
        Self::parsed(Scenes::parse(&data))
    }

    async fn slot(&mut self, patch: u8, part: Part) -> Result<Vec<u8>, Error> {
        let mut bytes = Vec::with_capacity(part.len());
        while bytes.len() < part.len() {
            let data = self.ask(op::SLOT_READ, &hsm::read_slot(patch, part, bytes.len())).await?;
            let chunk = Self::parsed(hsm::slot_bytes(&data).filter(|c| !c.is_empty()))?;
            bytes.extend(chunk);
        }
        Ok(bytes)
    }

    /// The scenes stored with a user preset, if it has any.
    pub async fn slot_scenes(&mut self, patch: u8) -> Result<Option<SceneData>, Error> {
        let Some(mut data) = SceneData::new(self.slot(patch, Part::Record).await?) else {
            return Ok(None);
        };
        if data.has_more_than_base() {
            // values left over from another save are ignored, as the pedal does
            data.set_values(self.slot(patch, Part::Values).await?);
        }
        Ok(Some(data))
    }

    /// Gives the preset in use, which must be user slot `patch`, these scenes and saves it.
    pub async fn write_scenes(&mut self, patch: u8, data: &SceneData) -> Result<(), Error> {
        self.ask(op::SCENE_BEGIN, &hsm::request(op::SCENE_BEGIN, &[])).await?;
        let parts = [(Part::Record, Some(data.record())), (Part::Values, data.values())];
        for (part, bytes) in parts {
            let mut at = 0;
            for chunk in bytes.unwrap_or_default().chunks(hsm::CHUNK) {
                self.ask(op::SCENE_PUT, &hsm::put(part, at, chunk)).await?;
                at += chunk.len();
            }
        }
        self.ask(op::SCENE_COMMIT, &hsm::request(op::SCENE_COMMIT, &[])).await?;
        self.save(patch).await
    }

    /// Is the pedal still there?
    pub async fn ping(&mut self) -> Result<(), Error> {
        self.send(&edit::identify()).await?;
        self.reply(addr::SOFTWARE_STATE, "identification").await.map(drop)
    }

    /// Whether the pedal reported changes since the last call.
    pub async fn take_touched(&mut self) -> Result<bool, Error> {
        self.drain(Duration::ZERO).await?;
        Ok(std::mem::take(&mut self.touched))
    }

    pub async fn globals(&mut self) -> Result<Globals, Error> {
        self.send(&edit::read_globals()).await?;
        let data = self.reply(addr::GLOBALS, "global settings").await?;
        nibble::open(&data)
            .and_then(|raw| Globals::from_bytes(&raw))
            .ok_or(Error::Refused("the global settings arrived damaged"))
    }

    /// The names of the user's IRs and clones, as the pedal keeps them.
    pub async fn user_names(&mut self) -> Result<UserNames, Error> {
        let mut names = UserNames::default();
        for kind in [Kind::Ir, Kind::Clone] {
            for slot in 0..names::SLOTS {
                self.send(&names::request(kind, slot)).await?;
                let data = self.reply(kind.address(), "IR and clone names").await?;
                let (answered, name) =
                    names::parse(&data).ok_or(Error::Refused("an IR or clone name arrived damaged"))?;
                names.set(kind, answered, name);
            }
        }
        Ok(names)
    }

    /// What the pedal says about one of the user's files: its name and its checksum.
    pub async fn file(&mut self, kind: Kind, slot: u8) -> Result<names::Record, Error> {
        self.send(&names::request(kind, slot)).await?;
        let data = self.reply(kind.address(), "IR and clone names").await?;
        names::parse_record(&data).ok_or(Error::Refused("an IR or clone name arrived damaged"))
    }

    /// Waits for the pedal to answer one packet of a file.
    async fn packet_answer(&mut self, kind: Kind, slot: u8, number: usize, within: Duration) -> Result<(), Error> {
        let deadline = self.link.now() + within;
        loop {
            let frame = self.frame(deadline, "the file's packets").await?;
            match decode(&frame) {
                Some(m) if m.command == SEND && m.address == kind.address() => match files::acknowledged(m.data, slot, number) {
                    Some(true) => return Ok(()),
                    Some(false) => return Err(Error::Refused("the pedal refused a packet of the file")),
                    None => self.touched = true,
                },
                _ => self.touched = true,
            }
        }
    }

    /// Writes a file into a slot, packet by packet, then asks the pedal about it again and
    /// checks the name and its checksum of the data. Nothing is written until the last packet,
    /// so stopping halfway (`progress` returning `false`) leaves the slot as it was.
    pub async fn put_file(
        &mut self,
        kind: Kind,
        slot: u8,
        name: &str,
        payload: &[u8],
        mut progress: impl FnMut(usize, usize) -> bool,
    ) -> Result<String, Error> {
        if slot >= names::SLOTS {
            return Err(Error::Refused("there is no such slot"));
        }
        if payload.len() != kind.payload_len() {
            return Err(Error::Refused("the file is not the size the pedal takes"));
        }
        let name = files::clean_name(name).ok_or(Error::Refused("the file needs a name"))?;
        let record = files::record(&name, payload);
        let total = files::packet_count(record.len());
        for number in 0..total {
            if !progress(number, total) {
                return Err(Error::Refused("cancelled; the slot was not touched"));
            }
            self.send(&files::packet(kind, slot, &record, number)).await?;
            // the last packet makes the pedal write its flash
            let within = if number + 1 == total { WRITE_ANSWER } else { ANSWER };
            self.packet_answer(kind, slot, number, within).await?;
        }
        let read = self.file(kind, slot).await?;
        if read.name != name || read.sum != files::data_sum(payload) {
            return Err(Error::Refused("the pedal's copy reads back differently from what was sent"));
        }
        Ok(name)
    }

    /// Gives a file another name, where the pedal keeps it.
    pub async fn rename_file(&mut self, kind: Kind, slot: u8, name: &str) -> Result<String, Error> {
        if slot >= names::SLOTS {
            return Err(Error::Refused("there is no such slot"));
        }
        let name = files::clean_name(name).ok_or(Error::Refused("the file needs a name"))?;
        self.send(&files::rename(kind, slot, &name)).await?;
        self.link.sleep(Duration::from_millis(300)).await;
        self.drain(Duration::from_millis(100)).await?;
        if self.file(kind, slot).await?.name != name {
            return Err(Error::Refused("the pedal did not take the new name"));
        }
        Ok(name)
    }

    /// Empties a slot.
    pub async fn delete_file(&mut self, kind: Kind, slot: u8) -> Result<(), Error> {
        if slot >= names::SLOTS {
            return Err(Error::Refused("there is no such slot"));
        }
        self.send(&files::delete(kind, slot)).await?;
        self.link.sleep(Duration::from_millis(300)).await;
        self.drain(Duration::from_millis(100)).await?;
        if !self.file(kind, slot).await?.name.is_empty() {
            return Err(Error::Refused("the pedal did not empty the slot"));
        }
        Ok(())
    }

    async fn download(&mut self, source: Source) -> Result<(Preset, Bank, u8), Error> {
        let mut download = Download::new(source);
        self.send(&download.first()).await?;
        let mut deadline = self.link.now() + ANSWER;
        loop {
            let frame = self.frame(deadline, "reading a preset").await?;
            match download.feed(&frame) {
                Step::Ignored => self.touched = true,
                Step::Reply(next) => {
                    self.send(&next).await?;
                    deadline = self.link.now() + ANSWER;
                }
                Step::Done(preset) => {
                    let (bank, patch) = download.announced().expect("started");
                    return Ok((preset, bank, patch));
                }
                Step::Failed(why) => return Err(Error::Refused(why)),
            }
        }
    }

    pub async fn stored(&mut self, bank: Bank, patch: u8) -> Result<Preset, Error> {
        self.download(Source::Stored(bank, patch)).await.map(|r| r.0)
    }

    /// The preset in use exactly as the pedal reports it. Its block order is the answer of
    /// the audio processor, which is not what the pedal's screen is drawn from: see `current`.
    pub async fn current_as_reported(&mut self) -> Result<(Preset, Bank, u8), Error> {
        self.download(Source::Current).await
    }

    /// The preset in use, unsaved changes included, and which slot it came from. The block
    /// order is the one the pedal's screen shows: the saved one, or one sent from here since.
    /// (A move made on the pedal itself shows up once it is saved there.)
    pub async fn current(&mut self) -> Result<(Preset, Bank, u8), Error> {
        let (mut preset, bank, patch) = self.current_as_reported().await?;
        // switching presets threw the unsaved order away
        if self.order.is_some_and(|(b, p, _)| (b, p) != (bank, patch)) {
            self.order = None;
        }
        let order = match self.order {
            Some((.., order)) => Some(order),
            None => self.stored(bank, patch).await?.chain(),
        };
        if let Some(order) = order {
            preset.set_chain(&order);
        }
        Ok((preset, bank, patch))
    }

    /// Selecting a preset throws away unsaved changes, as on the pedal itself.
    pub async fn select(&mut self, bank: Bank, patch: u8) -> Result<(), Error> {
        for message in edit::select(bank, patch) {
            self.send(&message).await?;
        }
        self.drain(Duration::from_millis(150)).await?;
        self.touched = false;
        self.order = None;
        Ok(())
    }

    /// Renames a user preset where it is stored: it is loaded, named and saved, as on the pedal
    /// itself, so its scenes stay. The preset that was in use is selected again after.
    pub async fn rename(&mut self, patch: u8, name: &str) -> Result<String, Error> {
        if patch >= PATCHES {
            return Err(Error::Refused("no such preset"));
        }
        let (_, bank, selected) = self.download(Source::Current).await?;
        self.select(Bank::User, patch).await?;
        self.send(&edit::rename(Bank::User, patch, name)).await?;
        self.save(patch).await?;
        let stored = self.stored(Bank::User, patch).await?.name();
        self.select(bank, selected).await?;
        Ok(stored)
    }

    /// A live change to the preset in use (see `hsm_proto::edit`).
    pub async fn command(&mut self, message: &[u8]) -> Result<(), Error> {
        self.send(message).await
    }

    /// Changes the order of the blocks of the preset in use, which sits in `bank`/`patch`.
    pub async fn reorder(&mut self, bank: Bank, patch: u8, order: [u8; BLOCKS]) -> Result<(), Error> {
        self.send(&edit::chain_order(&order)).await?;
        self.order = Some((bank, patch, order));
        Ok(())
    }

    pub async fn save(&mut self, patch: u8) -> Result<(), Error> {
        self.send(&edit::save(patch)).await?;
        self.drain(Duration::from_millis(300)).await?;
        self.send(&edit::identify()).await?;
        let deadline = self.link.now() + WRITE_ANSWER;
        while !decode(&self.frame(deadline, "saving").await?).is_some_and(|m| m.address == addr::SOFTWARE_STATE) {}
        // the slot holds the order now
        self.order = None;
        self.touched = false;
        Ok(())
    }

    /// Writes a record into a user slot. The pedal switches to that slot.
    pub async fn write(&mut self, preset: &Preset, patch: u8) -> Result<(), Error> {
        if patch >= PATCHES {
            return Err(Error::Refused("no such preset"));
        }
        self.order = None;
        let mut upload = Upload::new(preset, patch);
        self.send(&upload.first()).await?;
        let mut deadline = self.link.now() + ANSWER;
        loop {
            let frame = self.frame(deadline, "writing a preset").await?;
            match upload.feed(&frame) {
                Step::Ignored => {}
                Step::Reply(next) => {
                    self.send(&next).await?;
                    deadline = self.link.now() + WRITE_ANSWER;
                }
                Step::Done(()) => break,
                Step::Failed(why) => return Err(Error::Refused(why)),
            }
        }
        // the pedal then reports its whole state
        self.drain(Duration::from_millis(200)).await?;
        self.touched = false;
        Ok(())
    }

    /// Copies a stored preset into a user slot the way the pedal does it itself, "save as": the
    /// original is selected, which loads it, and then saved under the other number. Nothing is sent
    /// in bulk. `expected` is what was copied: if the original is not that any more, nothing is
    /// written. The preset that was in use is selected again after.
    pub async fn copy_slot(
        &mut self,
        from: (Bank, u8),
        to: u8,
        expected: &Preset,
        scenes: Option<&SceneData>,
        takes_scenes: bool,
    ) -> Result<Copied, Error> {
        if to >= PATCHES {
            return Err(Error::Refused("no such preset"));
        }
        if from == (Bank::User, to) {
            return Err(Error::Refused("that is the preset you copied; choose another place for the copy"));
        }
        let one_tempo = self.one_tempo().await;
        let (_, bank, selected) = self.download(Source::Current).await?;
        if !self.stored(from.0, from.1).await?.same_sound(expected) {
            return Err(Error::Refused("the preset you copied has changed since; copy it again"));
        }
        self.select(from.0, from.1).await?;
        self.save(to).await?;
        let stored = self.stored(Bank::User, to).await?;
        let mut same = stored.same_sound_with(expected, one_tempo);
        let mut written = 0;
        if takes_scenes {
            // the pedal is on the slot it has just saved to, or is put there
            self.select(Bank::User, to).await?;
            match scenes {
                Some(data) => {
                    if !self.slot_scenes(to).await?.is_some_and(|back| back.same(data)) {
                        self.write_scenes(to, data).await?;
                        same &= self.slot_scenes(to).await?.is_some_and(|back| back.same(data));
                    }
                    written = 1;
                }
                None => {}
            }
        }
        self.select(bank, selected).await?;
        Ok(Copied { name: stored.name(), same, scenes: written })
    }

    /// The globals, the 99 user presets and, on HSM STUDIO, their scenes. `progress` gets the number already read and
    /// returns `false` to give up.
    pub async fn backup(&mut self, mut progress: impl FnMut(usize) -> bool) -> Result<Backup, Error> {
        let mut backup = Backup { globals: Some(self.globals().await?), ..Backup::default() };
        let scenes = self.hsm.is_some_and(|i| i.scenes());
        for patch in 0..PATCHES {
            if !progress(usize::from(patch)) {
                return Err(Error::Refused("backup cancelled"));
            }
            let preset = self.stored(Bank::User, patch).await?;
            if preset.bank() != Bank::User || preset.patch() != patch {
                return Err(Error::Refused("the pedal sent a different preset than asked"));
            }
            backup.presets.push(preset);
            if scenes {
                if let Some(data) = self.slot_scenes(patch).await? {
                    backup.scenes.insert(patch, data);
                }
            }
        }
        Ok(backup)
    }

    /// Writes presets back to their own slots, reads each one again to check it, and
    /// returns to the preset that was selected before.
    pub async fn restore(
        &mut self,
        presets: &[Preset],
        scenes: &BTreeMap<u8, SceneData>,
        mut progress: impl FnMut(usize) -> bool,
    ) -> Result<Restored, Error> {
        let one_tempo = self.one_tempo().await;
        let (_, bank, selected) = self.download(Source::Current).await?;
        let takes_scenes = self.hsm.is_some_and(|i| i.scenes());
        let mut result = Restored { written: 0, different: Vec::new(), scenes: 0, scenes_left_out: 0 };
        let mut outcome = Ok(());
        for (done, preset) in presets.iter().enumerate() {
            if !progress(done) {
                break;
            }
            outcome = self.restore_one(preset, scenes, takes_scenes, one_tempo, &mut result).await;
            if outcome.is_err() {
                break;
            }
        }
        self.select(bank, selected).await?;
        outcome.map(|()| result)
    }

    async fn restore_one(
        &mut self,
        preset: &Preset,
        scenes: &BTreeMap<u8, SceneData>,
        takes_scenes: bool,
        one_tempo: bool,
        result: &mut Restored,
    ) -> Result<(), Error> {
        let patch = preset.patch();
        self.write(preset, patch).await?;
        result.written += 1;
        let mut same = self.stored(Bank::User, patch).await?.same_sound_with(preset, one_tempo);
        match scenes.get(&patch) {
            Some(data) if takes_scenes => {
                // the pedal is on the slot just written
                self.write_scenes(patch, data).await?;
                result.scenes += 1;
                same &= self.slot_scenes(patch).await?.is_some_and(|back| back.same(data));
            }
            Some(_) => result.scenes_left_out += 1,
            None => {}
        }
        if !same {
            result.different.push(patch);
        }
        Ok(())
    }
}
