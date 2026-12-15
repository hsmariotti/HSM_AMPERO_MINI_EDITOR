//! Reading and writing whole presets: a short conversation of acknowledged packets.
//!
//! Both sides are written without I/O. Send `first()`, then hand every frame that arrives to
//! `feed()` and act on what it returns. Frames that belong to something else are ignored.

use crate::nibble;
use crate::preset::{Preset, RECORD_LEN};
use crate::sysex::{addr, decode, encode, Message, REQUEST, SEND};
use crate::Bank;

/// Nibbles per packet in what the pedal sends.
const PACKET: usize = 192;
/// Nibbles per packet in what is sent to the pedal. It takes messages up to about 180 bytes and
/// silently drops longer ones, so the 192 it uses itself (210 bytes) never gets an answer: a real
/// pedal acknowledged packets of 160 nibbles and ignored 176 and 192. 128 leaves a margin.
const UPLOAD_PACKET: usize = 128;
/// A record as nibbles, with its checksum.
const SEALED: usize = RECORD_LEN * 2 + 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    /// The preset in use, unsaved changes included.
    Current,
    Stored(Bank, u8),
}

#[derive(Debug, PartialEq, Eq)]
pub enum Step<T> {
    /// Not part of this conversation.
    Ignored,
    Reply(Vec<u8>),
    Done(T),
    Failed(&'static str),
}

pub struct Download {
    source: Source,
    family: u32,
    id: [u8; 2],
    started: bool,
    buffer: Vec<u8>,
}

impl Download {
    pub fn new(source: Source) -> Download {
        let family = match source {
            Source::Current => addr::CURRENT_TRANSFER,
            Source::Stored(..) => addr::STORED_TRANSFER,
        };
        Download { source, family, id: [0; 2], started: false, buffer: Vec::with_capacity(SEALED) }
    }

    pub fn first(&self) -> Vec<u8> {
        match self.source {
            Source::Current => encode(REQUEST, addr::CURRENT, &[]),
            Source::Stored(bank, patch) => encode(REQUEST, addr::PRESET, &[bank as u8, patch]),
        }
    }

    pub fn feed(&mut self, frame: &[u8]) -> Step<Preset> {
        let Some(Message { command: SEND, address, data }) = decode(frame) else {
            return Step::Ignored;
        };
        if address == self.family + addr::START && !self.started && data.len() >= 6 {
            if let Source::Stored(bank, patch) = self.source {
                if data[..2] != [bank as u8, patch] {
                    return Step::Ignored;
                }
            }
            if usize::from(data[2]) * 128 + usize::from(data[3]) != SEALED {
                return Step::Failed("the pedal announced a preset of an unexpected size");
            }
            self.started = true;
            self.id = [data[0], data[1]];
            return Step::Reply(encode(SEND, self.family + addr::START_ACK, &self.id));
        }
        if !self.started {
            return Step::Ignored;
        }
        if address == self.family + addr::DATA && data.len() > 4 && data[..2] == self.id {
            let number = usize::from(data[2]) * 128 + usize::from(data[3]);
            let expected = self.buffer.len() / PACKET;
            if number != expected || self.buffer.len() + data.len() - 4 > SEALED {
                return Step::Failed("preset packets arrived out of order");
            }
            self.buffer.extend_from_slice(&data[4..]);
            let ack = [self.id[0], self.id[1], data[2], data[3], 1];
            return Step::Reply(encode(SEND, self.family + addr::DATA_ACK, &ack));
        }
        if address == self.family + addr::END {
            if self.buffer.len() != SEALED {
                return Step::Failed("the preset arrived incomplete");
            }
            return match nibble::open(&self.buffer).and_then(|raw| Preset::from_bytes(&raw)) {
                Some(preset) => Step::Done(preset),
                None => Step::Failed("the preset failed its checksum"),
            };
        }
        Step::Ignored
    }

    /// `[bank, patch]` as announced by the pedal, once the transfer has begun.
    pub fn announced(&self) -> Option<(Bank, u8)> {
        self.started.then(|| (Bank::from_byte(self.id[0]), self.id[1]))
    }
}

/// Writes a record into a user slot. The pedal also switches to that slot.
pub struct Upload {
    id: [u8; 2],
    payload: Vec<u8>,
    next: usize,
}

impl Upload {
    pub fn new(preset: &Preset, patch: u8) -> Upload {
        let mut record = preset.clone();
        record.move_to_user_slot(patch);
        Upload { id: [Bank::User as u8, patch], payload: nibble::seal(record.as_bytes()), next: 0 }
    }

    pub fn first(&self) -> Vec<u8> {
        let size = self.payload.len();
        let data = [
            self.id[0],
            self.id[1],
            (size / 128) as u8,
            (size % 128) as u8,
            (UPLOAD_PACKET / 128) as u8,
            (UPLOAD_PACKET % 128) as u8,
        ];
        encode(SEND, addr::STORED_TRANSFER + addr::START, &data)
    }

    fn packets(&self) -> usize {
        self.payload.len().div_ceil(UPLOAD_PACKET)
    }

    fn packet(&self, number: usize) -> Vec<u8> {
        let mut data = vec![self.id[0], self.id[1], (number / 128) as u8, (number % 128) as u8];
        let from = number * UPLOAD_PACKET;
        let to = (from + UPLOAD_PACKET).min(self.payload.len());
        data.extend_from_slice(&self.payload[from..to]);
        encode(SEND, addr::STORED_TRANSFER + addr::DATA, &data)
    }

    pub fn feed(&mut self, frame: &[u8]) -> Step<()> {
        let Some(Message { command: SEND, address, data }) = decode(frame) else {
            return Step::Ignored;
        };
        if data.len() < 3 || data[..2] != self.id {
            return Step::Ignored;
        }
        let family = addr::STORED_TRANSFER;
        if address == family + addr::START_ACK && self.next == 0 {
            self.next = 1;
            return Step::Reply(self.packet(0));
        }
        if address == family + addr::DATA_ACK && data.len() >= 5 && self.next > 0 {
            let number = usize::from(data[2]) * 128 + usize::from(data[3]);
            if number + 1 != self.next || data[4] == 0 {
                return Step::Failed("the pedal refused a preset packet");
            }
            if self.next < self.packets() {
                self.next += 1;
                return Step::Reply(self.packet(self.next - 1));
            }
            let count = self.packets();
            let data = [self.id[0], self.id[1], (count / 128) as u8, (count % 128) as u8];
            return Step::Reply(encode(SEND, family + addr::END, &data));
        }
        if address == family + addr::END_ACK && data.len() >= 5 {
            return if data[4] != 0 {
                Step::Done(())
            } else {
                Step::Failed("the pedal rejected the preset (checksum)")
            };
        }
        Step::Ignored
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Preset {
        let mut raw = vec![0u8; RECORD_LEN];
        for (i, b) in raw.iter_mut().enumerate() {
            *b = (i % 251) as u8;
        }
        Preset::from_bytes(&raw).unwrap()
    }

    /// The pedal's side of a read, as observed in the simulator.
    #[test]
    fn download() {
        let mut preset = sample();
        preset.move_to_user_slot(5);
        let sealed = nibble::seal(preset.as_bytes());
        let mut download = Download::new(Source::Stored(Bank::User, 5));
        assert_eq!(download.first(), encode(REQUEST, addr::PRESET, &[1, 5]));
        let start = encode(SEND, addr::STORED_TRANSFER, &[1, 5, 7, 24, 1, 64]);
        assert_eq!(download.feed(&start), Step::Reply(encode(SEND, 0x20D00, &[1, 5])));
        for (n, chunk) in sealed.chunks(PACKET).enumerate() {
            let mut data = vec![1, 5, 0, n as u8];
            data.extend_from_slice(chunk);
            let step = download.feed(&encode(SEND, 0x20E00, &data));
            assert_eq!(step, Step::Reply(encode(SEND, 0x20F00, &[1, 5, 0, n as u8, 1])));
        }
        assert_eq!(download.feed(&encode(SEND, 0x21000, &[1, 5, 0, 5])), Step::Done(preset));
    }

    #[test]
    fn unrelated_reports_are_ignored() {
        let mut download = Download::new(Source::Current);
        assert_eq!(download.feed(&encode(SEND, addr::TEMPO, &[0, 0, 7, 8])), Step::Ignored);
        assert_eq!(download.feed(&encode(SEND, 0x21400, &[1, 0, 0, 0, 1])), Step::Ignored);
    }

    #[test]
    fn upload() {
        let mut upload = Upload::new(&sample(), 7);
        assert_eq!(upload.first(), encode(SEND, 0x20C00, &[1, 7, 7, 24, 1, 0]));
        let mut step = upload.feed(&encode(SEND, 0x20D00, &[1, 7, 1]));
        let mut sent = Vec::new();
        for n in 0..8u8 {
            let Step::Reply(frame) = step else { panic!("{step:?}") };
            // a real pedal drops anything longer than about 180 bytes, without a word
            assert!(frame.len() <= 160, "{} bytes", frame.len());
            let message = decode(&frame).unwrap();
            assert_eq!(message.address, 0x20E00);
            assert_eq!(message.data[..4], [1, 7, 0, n]);
            sent.extend_from_slice(&message.data[4..]);
            step = upload.feed(&encode(SEND, 0x20F00, &[1, 7, 0, n, 1]));
        }
        assert_eq!(step, Step::Reply(encode(SEND, 0x21000, &[1, 7, 0, 8])));
        assert_eq!(upload.feed(&encode(SEND, 0x21100, &[1, 7, 0, 8, 1])), Step::Done(()));
        let written = Preset::from_bytes(&nibble::open(&sent).unwrap()).unwrap();
        assert_eq!((written.bank(), written.patch()), (Bank::User, 7));
    }
}
