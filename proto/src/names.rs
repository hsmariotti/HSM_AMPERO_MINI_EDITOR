//! The names of the user's own IRs and clones (NAM captures). Only the pedal has them: the
//! official effect list calls these slots "Sound Clone 1…10" or leaves them blank.
//!
//! Found by asking the V2.2 firmware in the simulator: each answer carries the slot number,
//! the first 32 bytes of the file's record (its name), one more byte and a checksum.
//! Which list is which was settled by the file the firmware loads when a model is chosen:
//! "Sound Clone N" reads the records that 0x20500 names, a user IR of the CAB block those
//! that 0x20700 names.

use crate::catalog::Model;
use crate::nibble;
use crate::sysex::{self, REQUEST};

/// Slots of each kind on the pedal.
pub const SLOTS: u8 = 10;
/// Codes of the user IR slots in the CAB block.
const IR_CODES: std::ops::Range<u16> = 144..154;
const CAB_BLOCK: usize = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Ir,
    Clone,
}

impl Kind {
    /// Where the pedal answers about a file and takes the file's packets.
    pub fn address(self) -> u32 {
        match self {
            Kind::Ir => 0x0002_0700,
            Kind::Clone => 0x0002_0500,
        }
    }

    /// Where it takes a new name for a file.
    pub fn rename_address(self) -> u32 {
        match self {
            Kind::Ir => 0x0002_0620,
            Kind::Clone => 0x0002_0520,
        }
    }

    /// Where it takes the order to empty a slot.
    pub fn delete_address(self) -> u32 {
        match self {
            Kind::Ir => 0x0002_0621,
            Kind::Clone => 0x0002_0521,
        }
    }

    /// Bytes of data after the 32-byte name: 1024 samples of an IR, 2048 words of a clone.
    pub fn payload_len(self) -> usize {
        match self {
            Kind::Ir => 4096,
            Kind::Clone => 8192,
        }
    }
}

pub fn request(kind: Kind, slot: u8) -> Vec<u8> {
    sysex::encode(REQUEST, kind.address(), &[slot])
}

/// What an answer says about one slot.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Record {
    pub slot: u8,
    /// Empty for an empty slot.
    pub name: String,
    /// The pedal's own checksum of the file's data: the 8-bit sum of its nibbles. It is how
    /// the editor of the pedal's maker checks a file it has just written, and so does this one.
    pub sum: u8,
}

/// The data of an answer.
pub fn parse_record(data: &[u8]) -> Option<Record> {
    let (body, sum) = data.split_at(data.len().checked_sub(2)?);
    if body.len() < 67 || body.iter().chain(sum).any(|b| *b > 0x7F) || nibble::checksum(body) != (sum[0] << 4 | sum[1]) {
        return None;
    }
    let raw: Vec<u8> = body[1..65].chunks(2).map(|p| p[0] << 4 | p[1]).collect();
    let end = raw.iter().position(|b| *b == 0 || *b == 0xFF).unwrap_or(raw.len());
    Some(Record {
        slot: body[0],
        name: String::from_utf8_lossy(&raw[..end]).trim().to_string(),
        sum: body[65] << 4 | body[66],
    })
}

/// The data of an answer: which slot, and its name (empty for an empty slot).
pub fn parse(data: &[u8]) -> Option<(u8, String)> {
    parse_record(data).map(|r| (r.slot, r.name))
}

/// Which of the user's files a model of the official list stands for, if any.
pub fn user_slot(block: usize, model: &Model) -> Option<(Kind, u8)> {
    if let Some(number) = model.name.strip_prefix("Sound Clone ") {
        let number: u8 = number.trim().parse().ok()?;
        return (1..=SLOTS).contains(&number).then(|| (Kind::Clone, number - 1));
    }
    (block == CAB_BLOCK && IR_CODES.contains(&model.code)).then(|| (Kind::Ir, (model.code - IR_CODES.start) as u8))
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct UserNames {
    pub irs: [String; SLOTS as usize],
    pub clones: [String; SLOTS as usize],
}

impl UserNames {
    pub fn set(&mut self, kind: Kind, slot: u8, name: String) {
        let list = match kind {
            Kind::Ir => &mut self.irs,
            Kind::Clone => &mut self.clones,
        };
        if let Some(entry) = list.get_mut(usize::from(slot)) {
            *entry = name;
        }
    }

    /// What to call a model in place of the official list's name.
    pub fn label(&self, block: usize, model: &Model) -> String {
        let Some((kind, slot)) = user_slot(block, model) else { return model.name.clone() };
        let list = match kind {
            Kind::Ir => &self.irs,
            Kind::Clone => &self.clones,
        };
        match list.get(usize::from(slot)) {
            Some(name) if !name.is_empty() => name.clone(),
            _ => format!("Empty slot {}", slot + 1),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answer(slot: u8, name: &[u8], extra: u8) -> Vec<u8> {
        let mut raw = name.to_vec();
        raw.resize(32, 0xFF);
        raw.push(extra);
        let mut body = vec![slot];
        body.extend(nibble::pack(&raw));
        let sum = nibble::checksum(&body);
        body.extend([sum >> 4, sum & 0x0F]);
        body
    }

    #[test]
    fn a_name_and_an_empty_slot() {
        assert_eq!(parse(&answer(3, b"JCM800 Crunch\0", 0x52)), Some((3, "JCM800 Crunch".into())));
        assert_eq!(parse_record(&answer(3, b"JCM800 Crunch\0", 0x52)).map(|r| r.sum), Some(0x52));
        assert_eq!(parse(&answer(9, b"", 0)), Some((9, String::new())));
        // as the firmware sent it for an empty first slot
        let mut empty = vec![0u8];
        empty.extend([0x0F; 64]);
        empty.extend([0, 0, 0x0C, 0]);
        assert_eq!(parse(&empty), Some((0, String::new())));
        let mut damaged = answer(1, b"x", 0);
        damaged[5] ^= 1;
        assert_eq!(parse(&damaged), None);
    }

    #[test]
    fn each_kind_asks_its_own_list() {
        assert_eq!(request(Kind::Clone, 3), sysex::encode(REQUEST, 0x0002_0500, &[3]));
        assert_eq!(request(Kind::Ir, 3), sysex::encode(REQUEST, 0x0002_0700, &[3]));
    }

    #[test]
    fn official_slots_are_renamed() {
        let mut names = UserNames::default();
        names.set(Kind::Clone, 5, "JCM800".into());
        names.set(Kind::Ir, 0, "V30 57".into());
        let model = |code, name: &str| Model { code, name: name.into(), params: Vec::new() };
        assert_eq!(names.label(2, &model(195, "Sound Clone 6")), "JCM800");
        assert_eq!(names.label(1, &model(130, "Sound Clone 1")), "Empty slot 1");
        assert_eq!(names.label(4, &model(144, "User 1")), "V30 57");
        assert_eq!(names.label(4, &model(153, "User 10")), "Empty slot 10");
        assert_eq!(names.label(2, &model(2, "Marshell 900")), "Marshell 900");
    }
}
