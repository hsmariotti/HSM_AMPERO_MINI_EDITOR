//! The 100-byte block of global settings.

pub const GLOBALS_LEN: usize = 100;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Globals {
    raw: Vec<u8>,
}

macro_rules! fields {
    ($($name:ident = $offset:expr;)*) => {
        $(pub fn $name(&self) -> u8 { self.raw[$offset] })*
    };
}

impl Globals {
    pub fn from_bytes(bytes: &[u8]) -> Option<Globals> {
        (bytes.len() == GLOBALS_LEN).then(|| Globals { raw: bytes.to_vec() })
    }

    pub fn as_bytes(&self) -> &[u8] {
        &self.raw
    }

    fields! {
        input_level = 9;
        output_unbalanced = 10;
        output_balanced = 11;
        brightness = 27;
        midi_channel = 29;
        usb_audio_left = 32;
        usb_audio_right = 33;
        jack_mode = 38;
        name_number_select = 46;
        usb_out_gain = 47;
        theme = 48;
        language = 49;
    }
}
