//! The user's own files on the pedal: IRs (cabinet impulse responses) and clones (the pedal's
//! own small neural models). Both travel the same way, as read in Hotone's published source
//! (`Components/MIDI/MidiDeal.c`): a record of a 32-byte name and the data, cut into packets of
//! 14 bytes, each answered by the pedal.
//!
//! An IR is 1024 samples, 32 bits each, little-endian, scaled so that 8 388 608 is full scale.
//! The pedal's audio runs at 44.1 kHz. A clone is 2048 words; what they mean is Hotone's, and
//! nothing here looks inside them.

use crate::names::Kind;
use crate::nibble;
use crate::sysex::{encode, SEND};

/// Bytes of the name in a record. The pedal keeps the first 16 and blanks the rest.
pub const NAME_BYTES: usize = 32;
pub const NAME_CHARS: usize = 16;
/// Bytes of a record that each packet carries.
const PACK: usize = 14;
/// Samples of an IR.
pub const IR_TAPS: usize = 1024;
/// The sample rate the pedal plays an IR at.
pub const IR_RATE: u32 = 44_100;
/// An IR's full scale (1.0).
pub const IR_FULL_SCALE: f32 = 8_388_608.0;

/// The name as a record holds it: printable ASCII, 16 characters at most, padded with zeros.
/// `None` if nothing printable is left.
pub fn clean_name(name: &str) -> Option<String> {
    let kept: String = name
        .trim()
        .chars()
        .map(|c| if c.is_ascii() && !c.is_ascii_control() { c } else { '_' })
        .take(NAME_CHARS)
        .collect();
    let kept = kept.trim().to_string();
    (!kept.is_empty()).then_some(kept)
}

fn padded_name(name: &str) -> [u8; NAME_BYTES] {
    let mut out = [0u8; NAME_BYTES];
    for (slot, byte) in out.iter_mut().zip(name.bytes().take(NAME_CHARS)) {
        *slot = byte;
    }
    out
}

/// A whole record: the name, then the data.
pub fn record(name: &str, payload: &[u8]) -> Vec<u8> {
    let mut out = padded_name(name).to_vec();
    out.extend_from_slice(payload);
    out
}

/// The pedal's checksum of a file's data, as it reports it.
pub fn data_sum(payload: &[u8]) -> u8 {
    nibble::checksum(&nibble::pack(payload))
}

/// The samples of an IR as the bytes the pedal keeps.
pub fn ir_payload(samples: &[i32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(samples.len() * 4);
    for sample in samples.iter().take(IR_TAPS) {
        out.extend_from_slice(&sample.to_le_bytes());
    }
    out.resize(Kind::Ir.payload_len(), 0);
    out
}

/// How many packets a record takes. The last one is the pedal's cue to write the file, so it is
/// always sent, even when it only carries padding.
pub fn packet_count(record_len: usize) -> usize {
    record_len / PACK + 1
}

/// One packet of a record: slot, packet number (two 7-bit halves), 28 nibbles, their sum.
pub fn packet(kind: Kind, slot: u8, record: &[u8], number: usize) -> Vec<u8> {
    let mut bytes = [0u8; PACK];
    let from = (number * PACK).min(record.len());
    let to = (from + PACK).min(record.len());
    bytes[..to - from].copy_from_slice(&record[from..to]);
    let nibbles = nibble::pack(&bytes);
    let sum = nibble::checksum(&nibbles);
    let mut data = vec![slot, (number >> 7) as u8 & 0x7F, (number & 0x7F) as u8];
    data.extend_from_slice(&nibbles);
    data.extend_from_slice(&[sum >> 4, sum & 0x0F]);
    encode(SEND, kind.address(), &data)
}

/// The pedal's answer to a packet: `Some(true)` if it took it, `Some(false)` if it did not,
/// `None` if the data is not an answer to this packet.
pub fn acknowledged(data: &[u8], slot: u8, number: usize) -> Option<bool> {
    match data {
        [s, hi, lo, result] if *s == slot && usize::from(*hi) << 7 | usize::from(*lo) == number => Some(*result == 1),
        _ => None,
    }
}

/// Gives a slot another name.
pub fn rename(kind: Kind, slot: u8, name: &str) -> Vec<u8> {
    let mut data = vec![slot];
    data.extend_from_slice(&padded_name(name));
    encode(SEND, kind.rename_address(), &data)
}

/// Empties a slot.
pub fn delete(kind: Kind, slot: u8) -> Vec<u8> {
    encode(SEND, kind.delete_address(), &[slot])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sysex::decode;

    #[test]
    fn names_are_made_fit() {
        assert_eq!(clean_name("  V30 SM57 close mic  ").as_deref(), Some("V30 SM57 close m"));
        assert_eq!(clean_name("Caf\u{e9}\tIR").as_deref(), Some("Caf__IR"));
        assert_eq!(clean_name("   "), None);
        assert_eq!(clean_name(""), None);
    }

    #[test]
    fn an_ir_is_four_kilobytes_of_little_endian_words() {
        let bytes = ir_payload(&[1, -2, 0x0080_0000]);
        assert_eq!(bytes.len(), 4096);
        assert_eq!(&bytes[..12], &[1, 0, 0, 0, 0xFE, 0xFF, 0xFF, 0xFF, 0, 0, 0x80, 0]);
        assert!(bytes[12..].iter().all(|b| *b == 0));
    }

    #[test]
    fn the_packets_cover_the_record_and_the_last_is_the_cue() {
        // 32 + 4096 bytes: 294 full packets, one with 12 bytes and the cue is packet 294
        let rec = record("Test", &ir_payload(&[]));
        assert_eq!(rec.len(), 4128);
        assert_eq!(packet_count(rec.len()), 295);
        let first = packet(Kind::Ir, 3, &rec, 0);
        let message = decode(&first).unwrap();
        assert_eq!((message.command, message.address), (SEND, 0x0002_0700));
        assert_eq!(&message.data[..3], &[3, 0, 0]);
        assert_eq!(message.data.len(), 3 + 28 + 2);
        // the name's first bytes, as nibbles
        assert_eq!(&message.data[3..11], &[5, 4, 6, 5, 7, 3, 7, 4]);
        // the sum at the end is the sum of the 28 nibbles
        let body = &message.data[3..31];
        assert_eq!(nibble::checksum(body), message.data[31] << 4 | message.data[32]);
        let cue = packet(Kind::Ir, 3, &rec, 294);
        let last = decode(&cue).unwrap();
        assert_eq!(&last.data[..3], &[3, 2, 38]); // 294 = 2 * 128 + 38
        // a clone takes 8224 bytes: 587 full packets and the cue
        assert_eq!(packet_count(NAME_BYTES + Kind::Clone.payload_len()), 588);
        let frame = packet(Kind::Clone, 0, &rec, 5);
        assert!(frame[1..frame.len() - 1].iter().all(|b| *b < 0x80));
    }

    #[test]
    fn acknowledgements() {
        assert_eq!(acknowledged(&[3, 2, 38, 1], 3, 294), Some(true));
        assert_eq!(acknowledged(&[3, 2, 38, 0], 3, 294), Some(false));
        assert_eq!(acknowledged(&[3, 2, 38, 1], 3, 293), None);
        assert_eq!(acknowledged(&[4, 2, 38, 1], 3, 294), None);
        assert_eq!(acknowledged(&[3, 2], 3, 294), None);
    }

    #[test]
    fn data_sum_adds_the_nibbles() {
        assert_eq!(data_sum(&[0x12, 0x34]), 1 + 2 + 3 + 4);
        assert_eq!(data_sum(&[0xFF; 20]), (20u32 * 30 % 256) as u8);
    }

    #[test]
    fn rename_and_delete() {
        let message = rename(Kind::Clone, 2, "Hello");
        let m = decode(&message).unwrap();
        assert_eq!(m.address, 0x0002_0520);
        assert_eq!(m.data.len(), 1 + 32);
        assert_eq!(&m.data[..6], &[2, b'H', b'e', b'l', b'l', b'o']);
        assert!(m.data.iter().all(|b| *b < 0x80));
        assert_eq!(decode(&delete(Kind::Ir, 7)).unwrap().address, 0x0002_0621);
    }
}
