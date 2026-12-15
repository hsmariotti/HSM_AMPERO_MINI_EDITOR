//! The Ampero Mini's USB MIDI protocol.
//!
//! Frames and addresses follow Hotone's published source (`Components/MIDI/MidiDeal.c`) and
//! were checked against the official V2.2 firmware running in the project's simulator.
//! Nothing here performs I/O: every function builds or parses bytes.

pub mod backup;
pub mod catalog;
pub mod edit;
pub mod files;
pub mod globals;
pub mod hsm;
pub mod names;
pub mod nibble;
pub mod preset;
pub mod sysex;
pub mod transfer;

/// Presets in each bank (user and factory).
pub const PATCHES: u8 = 99;

/// Bank numbers as the pedal uses them in requests, records and CC 0.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Bank {
    Factory = 0,
    User = 1,
}

impl Bank {
    pub fn from_byte(value: u8) -> Bank {
        if value == 0 {
            Bank::Factory
        } else {
            Bank::User
        }
    }
}

/// The pedal's label for a patch index: three patches per page, as on its screen.
pub fn patch_label(bank: Bank, patch: u8) -> String {
    let letter = match bank {
        Bank::User => 'P',
        Bank::Factory => 'F',
    };
    format!("{}{:02}-{}", letter, patch / 3 + 1, patch % 3 + 1)
}
