//! The commands that HSM STUDIO v1.1 adds to the pedal (see the firmware's `usb.c`).
//!
//! Hotone's envelope with a command byte of its own, so neither Hotone's firmware nor
//! Hotone's editor ever acts on them. The pedal only answers when asked.

use crate::sysex::{decode, encode};

/// Command bytes: the editor asks, the pedal answers.
pub const ASK: u8 = 0x51;
pub const ANSWER: u8 = 0x52;
/// "HSM" in the three first bytes of the address; the fourth is the operation.
const BASE: u32 = 0x4853_4D00;

pub mod op {
    pub const HELLO: u8 = 0x01;
    pub const SETTINGS: u8 = 0x02;
    pub const SET: u8 = 0x03;
    pub const EQ: u8 = 0x04;
    pub const SET_EQ: u8 = 0x05;
    pub const STRING: u8 = 0x06;
    pub const SCENES: u8 = 0x10;
    pub const SCENE_DO: u8 = 0x11;
    pub const SLOT_READ: u8 = 0x20;
    pub const SCENE_BEGIN: u8 = 0x21;
    pub const SCENE_PUT: u8 = 0x22;
    pub const SCENE_COMMIT: u8 = 0x23;
}

pub fn request(op: u8, data: &[u8]) -> Vec<u8> {
    encode(ASK, BASE | u32::from(op), data)
}

/// The operation and data (status first) of an HSM answer.
pub fn answer(frame: &[u8]) -> Option<(u8, &[u8])> {
    let message = decode(frame)?;
    (message.command == ANSWER && message.address & 0xFFFF_FF00 == BASE)
        .then_some((message.address as u8, message.data))
}

fn split(value: u16) -> [u8; 2] {
    [(value >> 7) as u8 & 0x7F, (value & 0x7F) as u8]
}

fn join(high: u8, low: u8) -> u16 {
    u16::from(high) << 7 | u16::from(low)
}

pub fn nibbles(bytes: &[u8]) -> Vec<u8> {
    bytes.iter().flat_map(|b| [b >> 4, b & 15]).collect()
}

pub fn from_nibbles(data: &[u8]) -> Option<Vec<u8>> {
    if data.len() % 2 != 0 || data.iter().any(|n| *n > 15) {
        return None;
    }
    Some(data.chunks(2).map(|c| c[0] << 4 | c[1]).collect())
}

// ------------------------------------------------------------------ who ----

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Info {
    pub major: u8,
    pub minor: u8,
    features: u8,
}

impl Info {
    pub fn settings(&self) -> bool {
        self.features & 1 != 0
    }
    pub fn eq(&self) -> bool {
        self.features & 2 != 0
    }
    pub fn scenes(&self) -> bool {
        self.features & 4 != 0
    }
}

/// `payload` is an answer's data after the status byte. Only protocol 1 is understood.
pub fn parse_info(payload: &[u8]) -> Option<Info> {
    match payload {
        [1, major, minor, features, ..] => Some(Info { major: *major, minor: *minor, features: *features }),
        _ => None,
    }
}

// ------------------------------------------------------------- settings ----

/// The global options HSM STUDIO adds, in the order of the pedal's answer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Choice {
    /// EXP/FS jack: 0 EXP, 1 Single FS, 2 Dual FS, 3 LATCH as FS3, 4 LATCH as FS4.
    Jack,
    SceneSwitch,
    /// Which scene the single external switch goes to: 0 scene 3, 1 scene 4.
    SceneTap,
    /// 0 tap tempo, 1 to 3 CTRL 1 to 3.
    Fs2Hold,
    /// 0 pulse 1, 1 pulse 2, 2 static, 3 blink.
    ActiveLed,
    TapLed,
    /// Colours: red, green, blue, yellow, cyan, purple, white.
    Fs1Colour,
    Fs2Colour,
    IdleColour,
    /// 0 each preset has its tempo, 1 one tempo for all.
    GlobalTap,
    Fs3Function,
    Fs4Function,
}

pub const OPTIONS: usize = 12;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Settings(pub [u8; OPTIONS]);

impl Settings {
    pub fn parse(payload: &[u8]) -> Option<Settings> {
        payload.get(..OPTIONS)?.try_into().ok().map(Settings)
    }

    pub fn get(&self, which: Choice) -> u8 {
        self.0[which as usize]
    }

    pub fn set(&mut self, which: Choice, value: u8) {
        self.0[which as usize] = value;
    }
}

pub fn set_option(which: Choice, value: u8) -> Vec<u8> {
    request(op::SET, &[which as u8, value & 0x7F])
}

// ------------------------------------------------------------ global EQ ----

pub const EQ_NAMES: [&str; 8] = [
    "Low freq", "Low gain", "Mid freq", "Mid Q", "Mid gain", "High freq", "High gain", "EQ volume",
];

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Band {
    pub value: u16,
    pub min: u16,
    pub max: u16,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Equaliser {
    pub on: bool,
    pub bands: [Band; 8],
}

impl Equaliser {
    pub fn parse(payload: &[u8]) -> Option<Equaliser> {
        let data = payload.get(..49)?;
        let mut eq = Equaliser { on: data[0] != 0, ..Equaliser::default() };
        for (i, band) in eq.bands.iter_mut().enumerate() {
            let d = &data[1 + 6 * i..];
            *band = Band { value: join(d[0], d[1]), min: join(d[2], d[3]), max: join(d[4], d[5]) };
        }
        Some(eq)
    }
}

/// What a raw value of band `index` means. The pedal stores the value plus 100.
pub fn eq_text(index: usize, raw: f64) -> String {
    let k = raw.round() as i32 - 100;
    match index {
        0 | 2 | 5 => {
            let hz = if k <= 1000 { k } else { 1000 + (k - 1000) * 100 };
            if hz < 1000 {
                format!("{hz} Hz")
            } else {
                format!("{}.{} kHz", hz / 1000, hz % 1000 / 100)
            }
        }
        3 => format!("{}.{}", (k + 1) / 10, (k + 1) % 10),
        7 => k.to_string(),
        _ => format!("{:+} dB", k - 12),
    }
}

/// `value` of band `index`, or `None` to switch the EQ on or off.
pub fn set_eq(index: Option<usize>, value: u16) -> Vec<u8> {
    let [high, low] = split(value);
    request(op::SET_EQ, &[index.map_or(127, |i| i as u8), high, low])
}

// ---------------------------------------------------------------- texts ----

/// Names the pedal holds: its footswitch functions and screen themes.
pub const FUNCTION_STRINGS: std::ops::RangeInclusive<u16> = 0xA8..=0xBE;
pub const THEME_STRINGS: std::ops::RangeInclusive<u16> = 0xC9..=0xCF;

pub fn string(id: u16) -> Vec<u8> {
    request(op::STRING, &split(id))
}

// --------------------------------------------------------------- scenes ----

pub const SCENES: usize = 4;
pub const SCENE_TITLES: [&str; SCENES] = ["BASE", "SCENE 2", "SCENE 3", "SCENE 4"];
/// Names a scene can be given; 0 means none, `n` is `SCENE_NAMES[n - 1]`.
pub const SCENE_NAMES: [&str; 14] = [
    "CLEAN", "DRIVE", "DIST", "BGMFF", "FUZZ", "8FUZZ", "SOLO", "8CTVE", "CHRUS", "PHASR",
    "FLNGR", "TREML", "DELAY", "RVERB",
];
/// Colours a scene can be given; 0 means its own, `n` is `SCENE_COLOURS[n - 1]` (RGB).
pub const SCENE_COLOURS: [(&str, [u8; 3]); 7] = [
    ("Cyan", [0x00, 0xC8, 0xE0]),
    ("Yellow", [0xFC, 0xB7, 0x12]),
    ("Red", [0xE5, 0x39, 0x35]),
    ("Purple", [0xAE, 0x6A, 0xF5]),
    ("Green", [0x2E, 0xCC, 0x54]),
    ("Blue", [0x34, 0x80, 0xFF]),
    ("White", [0xEC, 0xEE, 0xF2]),
];

/// The scenes of the preset on stage.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Scenes {
    /// The pedal's number of the preset: 0 to 98 user, 99 to 197 factory.
    pub preset: u16,
    pub current: u8,
    /// Bit `n`: scene `n` exists. BASE always does.
    pub present: u8,
    /// Whether this preset carries anything of the scene system yet.
    pub has_record: bool,
    pub blocks: [u16; SCENES],
    pub names: [u8; SCENES],
    pub colours: [u8; SCENES],
}

impl Scenes {
    pub fn parse(payload: &[u8]) -> Option<Scenes> {
        let d = payload.get(..21)?;
        let mut scenes = Scenes {
            preset: join(d[0], d[1]),
            current: d[2],
            present: d[3],
            has_record: d[4] != 0,
            ..Scenes::default()
        };
        for n in 0..SCENES {
            scenes.blocks[n] = join(d[5 + 2 * n], d[6 + 2 * n]);
            scenes.names[n] = d[13 + n];
            scenes.colours[n] = d[17 + n];
        }
        Some(scenes)
    }

    pub fn exists(&self, n: usize) -> bool {
        self.present >> n & 1 != 0
    }

    /// The colour scene `n` shows.
    pub fn colour(&self, n: usize) -> [u8; 3] {
        let index = match self.colours[n] {
            0 => n,
            c => usize::from(c - 1),
        };
        SCENE_COLOURS[index.min(SCENE_COLOURS.len() - 1)].1
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SceneAction {
    /// Go there; a scene that does not exist is created from the one on stage.
    Go(u8),
    Name(u8, u8),
    Colour(u8, u8),
    Copy(u8, u8),
    Remove(u8),
}

pub fn scene(action: SceneAction) -> Vec<u8> {
    let data = match action {
        SceneAction::Go(n) => [0, n, 0],
        SceneAction::Name(n, name) => [1, n, name],
        SceneAction::Colour(n, colour) => [2, n, colour],
        SceneAction::Copy(from, to) => [3, from, to],
        SceneAction::Remove(n) => [4, n, 0],
    };
    request(op::SCENE_DO, &data)
}

// ------------------------------------------------------- stored scenes ----

pub const RECORD_LEN: usize = 26;
pub const VALUES_LEN: usize = 886;
/// Bytes of a record or of the values in one message.
pub const CHUNK: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Part {
    Record = 0,
    Values = 1,
}

impl Part {
    pub fn len(self) -> usize {
        match self {
            Part::Record => RECORD_LEN,
            Part::Values => VALUES_LEN,
        }
    }
}

pub fn read_slot(patch: u8, part: Part, at: usize) -> Vec<u8> {
    let [high, low] = split(at as u16);
    request(op::SLOT_READ, &[patch, part as u8, high, low])
}

/// The bytes of an answer to `read_slot` (payload after the status).
pub fn slot_bytes(payload: &[u8]) -> Option<Vec<u8>> {
    let count = usize::from(*payload.get(4)?);
    let bytes = from_nibbles(payload.get(5..)?)?;
    (bytes.len() == count).then_some(bytes)
}

pub fn put(part: Part, at: usize, bytes: &[u8]) -> Vec<u8> {
    let [high, low] = split(at as u16);
    let mut data = vec![part as u8, high, low];
    data.extend(nibbles(bytes));
    request(op::SCENE_PUT, &data)
}

/// The firmware's 16 bit checksum of a record or of the values.
pub fn checksum(data: &[u8]) -> u16 {
    let sum = data
        .iter()
        .fold(0xA5C3u32, |sum, b| sum.rotate_left(5).wrapping_add(u32::from(*b)));
    (sum ^ sum >> 16) as u16
}

fn word(data: &[u8], at: usize) -> u16 {
    u16::from_le_bytes([data[at], data[at + 1]])
}

/// The scenes stored with one user preset.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SceneData {
    record: Vec<u8>,
    values: Option<Vec<u8>>,
}

impl SceneData {
    /// `None` when `record` is not a good scene record (a preset without scenes).
    pub fn new(record: Vec<u8>) -> Option<SceneData> {
        let good = record.len() == RECORD_LEN
            && word(&record, 0) == 0x4854
            && word(&record, 2) & 1 != 0
            && word(&record, 2) < 1 << SCENES
            && record[12..16].iter().all(|n| usize::from(*n) <= SCENE_NAMES.len())
            && record[16..20].iter().all(|c| usize::from(*c) <= SCENE_COLOURS.len())
            && word(&record, 24) == checksum(&record[..24]);
        good.then_some(SceneData { record, values: None })
    }

    /// Takes the parameter values only if they belong to this record.
    pub fn set_values(&mut self, values: Vec<u8>) -> bool {
        let good = values.len() == VALUES_LEN
            && word(&values, 0) == 0x5354
            && word(&values, 2) == word(&self.record, 20)
            && checksum(&values) == word(&self.record, 22);
        if good {
            self.values = Some(values);
        }
        good
    }

    pub fn record(&self) -> &[u8] {
        &self.record
    }

    pub fn values(&self) -> Option<&[u8]> {
        self.values.as_deref()
    }

    /// Scenes beyond BASE, the only case that needs the values.
    pub fn has_more_than_base(&self) -> bool {
        word(&self.record, 2) > 1
    }

    /// Same scenes, whatever the pairing stamp and checksums say: they change on every save.
    pub fn same(&self, other: &SceneData) -> bool {
        self.record[..20] == other.record[..20]
            && match (&self.values, &other.values) {
                (Some(a), Some(b)) => a[4..] == b[4..],
                (a, b) => a.is_none() && b.is_none(),
            }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A real pedal drops, without a word, any message longer than about 180 bytes.
    #[test]
    fn a_scene_chunk_fits_in_a_message_the_pedal_takes() {
        assert!(put(Part::Values, 0, &[0xFF; CHUNK]).len() <= 160);
    }

    fn record(present: u16) -> Vec<u8> {
        let mut r = vec![0; RECORD_LEN];
        r[..2].copy_from_slice(&0x4854u16.to_le_bytes());
        r[2..4].copy_from_slice(&present.to_le_bytes());
        r[20] = 7;
        let check = checksum(&r[..24]);
        r[24..].copy_from_slice(&check.to_le_bytes());
        r
    }

    #[test]
    fn only_good_records_are_taken() {
        assert!(SceneData::new(record(3)).unwrap().has_more_than_base());
        assert!(SceneData::new(vec![0xFF; RECORD_LEN]).is_none());
        let mut damaged = record(3);
        damaged[5] ^= 1;
        assert!(SceneData::new(damaged).is_none());
    }

    #[test]
    fn values_must_match_the_record() {
        let mut values = vec![0; VALUES_LEN];
        values[..2].copy_from_slice(&0x5354u16.to_le_bytes());
        values[2] = 7;
        let mut r = record(3);
        r[22..24].copy_from_slice(&checksum(&values).to_le_bytes());
        let check = checksum(&r[..24]);
        r[24..].copy_from_slice(&check.to_le_bytes());
        let mut data = SceneData::new(r).unwrap();
        assert!(!data.set_values(vec![0; VALUES_LEN]));
        assert!(data.set_values(values));
    }

    #[test]
    fn answers_are_told_apart_from_stock_frames() {
        let frame = encode(ANSWER, BASE | 0x10, &[0, 1]);
        assert_eq!(answer(&frame), Some((0x10, &[0u8, 1][..])));
        assert_eq!(answer(&encode(0x12, BASE | 0x10, &[0])), None);
        assert_eq!(answer(&request(op::HELLO, &[])), None);
    }

    #[test]
    fn equaliser_texts() {
        assert_eq!(eq_text(0, 200.0), "100 Hz");
        assert_eq!(eq_text(2, 1100.0), "1.0 kHz");
        assert_eq!(eq_text(5, 1140.0), "5.0 kHz");
        assert_eq!(eq_text(1, 112.0), "+0 dB");
        assert_eq!(eq_text(3, 106.0), "0.7");
    }
}
