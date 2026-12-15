//! SysEx frames: `F0 21 25 7F 4D 50 2D 32 <command> <address, 4 bytes> <data> F7`.

/// Manufacturer and product header ("MP-2" spells the Mini).
pub const HEADER: [u8; 8] = [0xF0, 0x21, 0x25, 0x7F, 0x4D, 0x50, 0x2D, 0x32];

/// The computer asks for something.
pub const REQUEST: u8 = 0x11;
/// Somebody sends something (both directions).
pub const SEND: u8 = 0x12;

/// Addresses used by this editor.
pub mod addr {
    pub const SOFTWARE_STATE: u32 = 0x0000_0500;
    pub const SOFTWARE_SYNC: u32 = 0x0000_0501;
    // 0x0502 (SOFTWARE_JUMP) reboots the pedal. It is deliberately not listed.

    pub const PRESET: u32 = 0x0002_0800;
    pub const GLOBALS: u32 = 0x0002_0900;
    pub const CURRENT: u32 = 0x0002_0A00;

    /// First address of the two transfer families (stored preset, current preset).
    pub const STORED_TRANSFER: u32 = 0x0002_0C00;
    pub const CURRENT_TRANSFER: u32 = 0x0002_1200;
    // Offsets from the start of a family.
    pub const START: u32 = 0x000;
    pub const START_ACK: u32 = 0x100;
    pub const DATA: u32 = 0x200;
    pub const DATA_ACK: u32 = 0x300;
    pub const END: u32 = 0x400;
    pub const END_ACK: u32 = 0x500;

    /// Which CTRL switches turn block `n` (0 to 8) on and off, as bits.
    pub const CTRL_BLOCKS: u32 = 0x0000_0000;
    /// What an expression pedal target points at: add 0x200 for the second pedal and 3 for each target.
    pub const EXPRESSION_AIM: u32 = 0x0000_0100;
    /// Its lowest value, highest value and curve (in that order): same steps as above, plus 0, 1 or 2.
    pub const EXPRESSION_RANGE: u32 = 0x0000_0200;
    /// What a quick access knob points at: add 0x100 for each knob.
    pub const KNOB: u32 = 0x0002_0200;
    /// What an expression pedal does: the pedal, then 1 for its targets or 0 for the volume.
    pub const PEDAL_USE: u32 = 0x0002_0624;

    pub const INPUT_LEVEL: u32 = 0x0002_0000;
    pub const OUTPUT_UNBALANCED: u32 = 0x0002_0010;
    pub const OUTPUT_BALANCED: u32 = 0x0002_0011;
    pub const NAME_NUMBER_SELECT: u32 = 0x0002_0111;
    pub const USB_OUT_GAIN: u32 = 0x0002_0112;
    pub const THEME: u32 = 0x0002_0120;
    pub const LANGUAGE: u32 = 0x0002_0121;
    pub const BRIGHTNESS: u32 = 0x0002_0600;
    pub const PATCH_REPORT: u32 = 0x0002_0604;
    pub const TEMPO: u32 = 0x0002_0605;
    pub const SAVE: u32 = 0x0002_0607;
    pub const USB_AUDIO_LEFT: u32 = 0x0002_060A;
    pub const USB_AUDIO_RIGHT: u32 = 0x0002_060B;
    pub const CHAIN_ORDER: u32 = 0x0002_060D;

    pub const NAME: u32 = 0x1000_0000;
    /// Block on/off, model and parameter of slot `n` (1 to 9): add `n << 16`.
    pub const BLOCK_POWER: u32 = 0x1000_0000;
    pub const BLOCK_MODEL: u32 = 0x1000_0001;
    pub const BLOCK_PARAM: u32 = 0x1000_0002;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Message<'a> {
    pub command: u8,
    pub address: u32,
    pub data: &'a [u8],
}

pub fn encode(command: u8, address: u32, data: &[u8]) -> Vec<u8> {
    let mut frame = Vec::with_capacity(14 + data.len());
    frame.extend_from_slice(&HEADER);
    frame.push(command);
    frame.extend_from_slice(&address.to_be_bytes());
    frame.extend_from_slice(data);
    frame.push(0xF7);
    frame
}

/// `None` for anything that is not an Ampero Mini frame.
pub fn decode(frame: &[u8]) -> Option<Message<'_>> {
    if frame.len() < 14 || frame[..8] != HEADER || frame[frame.len() - 1] != 0xF7 {
        return None;
    }
    Some(Message {
        command: frame[8],
        address: u32::from_be_bytes([frame[9], frame[10], frame[11], frame[12]]),
        data: &frame[13..frame.len() - 1],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frame_round_trip() {
        let frame = encode(REQUEST, addr::GLOBALS, &[]);
        assert_eq!(frame, [0xF0, 0x21, 0x25, 0x7F, 0x4D, 0x50, 0x2D, 0x32, 0x11, 0, 2, 9, 0, 0xF7]);
        let message = decode(&frame).unwrap();
        assert_eq!(message.command, REQUEST);
        assert_eq!(message.address, addr::GLOBALS);
        assert!(message.data.is_empty());
    }

    #[test]
    fn foreign_frames_are_ignored() {
        assert_eq!(decode(&[0xF0, 0x7E, 0xF7]), None);
        let mut frame = encode(SEND, addr::GLOBALS, &[1]);
        frame[7] = 0x64; // another Hotone model
        assert_eq!(decode(&frame), None);
    }
}
