//! Commands that change the preset in use, save it, or change a global setting.
//! Each function returns the MIDI messages to send, in order.

use crate::preset::{clean_name, invert, Aim, BLOCKS, KNOBS_ON_PEDAL, NAME_CHARS, PEDALS, TARGETS};
use crate::sysex::{addr, encode, REQUEST, SEND};
use crate::Bank;

const CONTROL_CHANGE: u8 = 0xB0;
const PROGRAM_CHANGE: u8 = 0xC0;
const CC_BANK: u8 = 0;
const CC_VOLUME: u8 = 7;
const CC_FIRST_BLOCK: u8 = 48;

fn split(value: u16) -> [u8; 2] {
    [(value / 128) as u8 & 0x7F, (value % 128) as u8]
}

/// Asks whether a pedal is there. It answers with `[state, machine type]`.
pub fn identify() -> Vec<u8> {
    encode(REQUEST, addr::SOFTWARE_STATE, &[])
}

/// Asks the pedal to report changes made on the pedal itself, as the official editor does.
pub fn start_sync() -> Vec<u8> {
    encode(REQUEST, addr::SOFTWARE_SYNC, &[])
}

pub fn read_globals() -> Vec<u8> {
    encode(REQUEST, addr::GLOBALS, &[])
}

/// Selects a preset: bank by CC 0, then Program Change.
pub fn select(bank: Bank, patch: u8) -> [Vec<u8>; 2] {
    [
        vec![CONTROL_CHANGE, CC_BANK, bank as u8],
        vec![PROGRAM_CHANGE, patch.min(crate::PATCHES - 1)],
    ]
}

pub fn block_power(block: usize, on: bool) -> Vec<u8> {
    assert!(block < BLOCKS);
    vec![CONTROL_CHANGE, CC_FIRST_BLOCK + block as u8, if on { 127 } else { 0 }]
}

pub fn volume(value: u8) -> Vec<u8> {
    vec![CONTROL_CHANGE, CC_VOLUME, value.min(99)]
}

fn slot(block: usize) -> u32 {
    assert!(block < BLOCKS);
    (block as u32 + 1) << 16
}

/// `code` must come from the official list: the official editor closes on unknown models.
pub fn model(block: usize, code: u16) -> Vec<u8> {
    encode(SEND, addr::BLOCK_MODEL | slot(block), &split(code))
}

pub fn param(block: usize, code: u16, index: u8, value: u16) -> Vec<u8> {
    let [code_high, code_low] = split(code);
    let [high, low] = split(value);
    encode(
        SEND,
        addr::BLOCK_PARAM | slot(block),
        &[code_high, code_low, index, high, low],
    )
}

pub fn rename(bank: Bank, patch: u8, name: &str) -> Vec<u8> {
    let mut data = vec![bank as u8, patch];
    data.extend(clean_name(name).bytes());
    // the pedal copies what it gets and no more: without the zeros the tail of a longer
    // old name would stay
    data.resize(2 + NAME_CHARS, 0);
    encode(SEND, addr::NAME, &data)
}

/// Saves the preset in use into a user slot.
pub fn save(patch: u8) -> Vec<u8> {
    encode(SEND, addr::SAVE, &[Bank::User as u8, patch.min(crate::PATCHES - 1)])
}

pub fn tempo(bpm: u16) -> Vec<u8> {
    let bpm = bpm.clamp(40, 250);
    encode(SEND, addr::TEMPO, &[0, 0, (bpm >> 4) as u8 & 0x0F, bpm as u8 & 0x0F])
}

/// `order` lists the blocks from first to last.
pub fn chain_order(order: &[u8; BLOCKS]) -> Vec<u8> {
    encode(SEND, addr::CHAIN_ORDER, &invert(order))
}

/// Which CTRL switches turn `block` on and off: bit 0 is CTRL 1, bit 1 CTRL 2, bit 2 CTRL 3.
pub fn ctrl_blocks(block: usize, mask: u8) -> Vec<u8> {
    assert!(block < BLOCKS);
    encode(SEND, addr::CTRL_BLOCKS + block as u32, &[mask & 7])
}

fn aim_data(aim: Aim) -> [u8; 4] {
    let [high, low] = split(aim.effect);
    [aim.module & 0x7F, high, low, aim.param & 0x7F]
}

/// What quick access knob `index` (0 to 2) points at.
pub fn knob(index: usize, aim: Aim) -> Vec<u8> {
    assert!(index < KNOBS_ON_PEDAL);
    encode(SEND, addr::KNOB + 0x100 * index as u32, &aim_data(aim))
}

/// What target `target` (0 to 3) of expression pedal `pedal` points at.
pub fn expression_aim(pedal: usize, target: usize, aim: Aim) -> Vec<u8> {
    assert!(pedal < PEDALS && target < TARGETS);
    encode(SEND, addr::EXPRESSION_AIM + 0x200 * pedal as u32 + 3 * target as u32, &aim_data(aim))
}

/// The lowest value (`which` 0), highest value (1) or curve (2) of a target.
pub fn expression_range(pedal: usize, target: usize, which: u8, value: u8) -> Vec<u8> {
    assert!(pedal < PEDALS && target < TARGETS && which < 3);
    encode(
        SEND,
        addr::EXPRESSION_RANGE + 0x200 * pedal as u32 + 3 * target as u32 + u32::from(which),
        &[value & 0x7F],
    )
}

/// What an expression pedal does: its targets, or the preset's volume.
pub fn pedal_use(pedal: usize, volume: bool) -> Vec<u8> {
    assert!(pedal < PEDALS);
    encode(SEND, addr::PEDAL_USE, &[pedal as u8, u8::from(!volume)])
}

/// Global settings that take a single byte.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Setting {
    InputLevel,
    OutputUnbalanced,
    OutputBalanced,
    Brightness,
    UsbAudioLeft,
    UsbAudioRight,
    UsbOutGain,
    NameNumberSelect,
    Theme,
    Language,
}

impl Setting {
    fn address(self) -> u32 {
        match self {
            Setting::InputLevel => addr::INPUT_LEVEL,
            Setting::OutputUnbalanced => addr::OUTPUT_UNBALANCED,
            Setting::OutputBalanced => addr::OUTPUT_BALANCED,
            Setting::Brightness => addr::BRIGHTNESS,
            Setting::UsbAudioLeft => addr::USB_AUDIO_LEFT,
            Setting::UsbAudioRight => addr::USB_AUDIO_RIGHT,
            Setting::UsbOutGain => addr::USB_OUT_GAIN,
            Setting::NameNumberSelect => addr::NAME_NUMBER_SELECT,
            Setting::Theme => addr::THEME,
            Setting::Language => addr::LANGUAGE,
        }
    }
}

pub fn setting(which: Setting, value: u8) -> Vec<u8> {
    encode(SEND, which.address(), &[value & 0x7F])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn model_codes_split_in_sevens() {
        assert_eq!(&model(2, 160)[9..15], &[0x10, 0x03, 0x00, 0x01, 1, 32]);
        assert_eq!(&param(1, 5, 1, 150)[13..18], &[0, 5, 1, 1, 22]);
    }

    #[test]
    fn switches_and_pedals_have_their_addresses() {
        let aim = Aim { module: 7, effect: 195, param: 1 };
        assert_eq!(&ctrl_blocks(6, 5)[9..14], &[0, 0, 0, 6, 5]);
        assert_eq!(&expression_aim(1, 2, aim)[9..17], &[0, 0, 3, 6, 7, 1, 67, 1]);
        assert_eq!(&expression_range(1, 3, 1, 80)[9..14], &[0, 0, 4, 0x0A, 80]);
        assert_eq!(&knob(2, aim)[9..17], &[0, 2, 4, 0, 7, 1, 67, 1]);
        assert_eq!(&pedal_use(1, true)[9..15], &[0, 2, 6, 0x24, 1, 0]);
    }

    #[test]
    fn a_short_name_clears_the_rest() {
        let frame = rename(Bank::User, 3, "MS800");
        assert_eq!(&frame[13..31], b"\x01\x03MS800\0\0\0\0\0\0\0\0\0\0\0");
        assert_eq!(frame.len(), 32);
    }

    #[test]
    fn select_sends_bank_then_patch() {
        assert_eq!(select(Bank::User, 7), [vec![0xB0, 0, 1], vec![0xC0, 7]]);
        assert_eq!(select(Bank::Factory, 200)[1], vec![0xC0, 98]);
    }

    #[test]
    fn every_data_byte_is_seven_bit() {
        for frame in [model(0, 199), param(8, 199, 14, 16000), tempo(250), rename(Bank::User, 98, "~~~~")] {
            assert!(frame[1..frame.len() - 1].iter().all(|b| *b < 0x80), "{frame:?}");
        }
    }
}
