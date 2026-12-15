//! The 459-byte preset record, as the pedal sends and accepts it.

use crate::Bank;

pub const RECORD_LEN: usize = 459;
pub const BLOCKS: usize = 9;
pub const BLOCK_NAMES: [&str; BLOCKS] = ["FX1", "FX2", "AMP", "NR", "CAB", "EQ", "FX3", "DLY", "RVB"];
/// Parameter slots per block in the record.
pub const PARAMS: usize = 15;
/// The pedal keeps 16 characters when a preset is renamed.
pub const NAME_CHARS: usize = 16;

const BANK: usize = 0;
const PATCH: usize = 1;
const DELETE_STATE: usize = 2;
const VOLUME: usize = 3;
const NAME: usize = 4;
const NAME_FIELD: usize = 20;
const FIRST_BLOCK: usize = 95;
const BLOCK_LEN: usize = 3 + 2 * PARAMS;
const TEMPO: usize = 392;
const CHAIN: usize = 409;
const CTRL_BLOCKS: usize = 26;
const EXPRESSION: usize = 39;
const EXPRESSION_LEN: usize = 7;
const KNOBS: usize = 396;
const PEDAL_USE: usize = 428;

/// Quick access knobs on the pedal, each pointing at one parameter.
pub const KNOBS_ON_PEDAL: usize = 3;
/// Expression pedals the record has room for.
pub const PEDALS: usize = 2;
/// The one the Mini's EXP/FS jack drives: the second.
pub const JACK_PEDAL: usize = 1;
/// Parameters one expression pedal can move.
pub const TARGETS: usize = 4;

/// What a quick access knob or an expression target points at.
///
/// `module` is the pedal's own numbering, which differs between the two:
/// * expression target: 0 off, 1 to 9 the blocks FX1 to RVB;
/// * quick access knob: 0 off, 1 tempo, 2 volume, 3 to 11 the blocks FX1 to RVB.
///
/// `effect` is the model code (as in the official list) and `param` the position of the parameter in the
/// model's own list, counted from 0.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Aim {
    pub module: u8,
    pub effect: u16,
    pub param: u8,
}

/// One target of an expression pedal: what it moves and between which values, 0 to 100, with its curve.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Expression {
    pub aim: Aim,
    pub min: u8,
    pub max: u8,
    pub curve: u8,
}

#[derive(Clone, PartialEq, Eq)]
pub struct Preset {
    raw: Vec<u8>,
}

impl std::fmt::Debug for Preset {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Preset({} {:?})", self.label(), self.name())
    }
}

impl Preset {
    pub fn from_bytes(bytes: &[u8]) -> Option<Preset> {
        (bytes.len() == RECORD_LEN).then(|| Preset { raw: bytes.to_vec() })
    }

    pub fn as_bytes(&self) -> &[u8] {
        &self.raw
    }

    pub fn bank(&self) -> Bank {
        Bank::from_byte(self.raw[BANK])
    }

    pub fn patch(&self) -> u8 {
        self.raw[PATCH]
    }

    pub fn label(&self) -> String {
        crate::patch_label(self.bank(), self.patch())
    }

    /// Where the record is to be written: a user slot.
    pub fn move_to_user_slot(&mut self, patch: u8) {
        self.raw[BANK] = Bank::User as u8;
        self.raw[PATCH] = patch;
        self.raw[DELETE_STATE] = 0;
    }

    pub fn volume(&self) -> u8 {
        self.raw[VOLUME]
    }

    pub fn set_volume(&mut self, volume: u8) {
        self.raw[VOLUME] = volume;
    }

    pub fn name(&self) -> String {
        self.raw[NAME..NAME + NAME_FIELD]
            .iter()
            .take_while(|c| **c != 0)
            .map(|c| if (0x20..0x7F).contains(c) { *c as char } else { '?' })
            .collect()
    }

    pub fn set_name(&mut self, name: &str) {
        let field = &mut self.raw[NAME..NAME + NAME_FIELD];
        field.fill(0);
        for (to, from) in field.iter_mut().zip(clean_name(name).bytes()) {
            *to = from;
        }
    }

    fn block_at(&self, block: usize) -> usize {
        assert!(block < BLOCKS);
        FIRST_BLOCK + BLOCK_LEN * block
    }

    pub fn block_on(&self, block: usize) -> bool {
        self.raw[self.block_at(block)] != 0
    }

    pub fn set_block_on(&mut self, block: usize, on: bool) {
        let at = self.block_at(block);
        self.raw[at] = on as u8;
    }

    /// The model code, numbered as in the official editor's list.
    pub fn model(&self, block: usize) -> u16 {
        self.pair(self.block_at(block) + 1)
    }

    pub fn set_model(&mut self, block: usize, code: u16) {
        let at = self.block_at(block) + 1;
        self.set_pair(at, code);
    }

    pub fn param(&self, block: usize, index: usize) -> u16 {
        assert!(index < PARAMS);
        self.pair(self.block_at(block) + 3 + 2 * index)
    }

    pub fn set_param(&mut self, block: usize, index: usize, value: u16) {
        assert!(index < PARAMS);
        let at = self.block_at(block) + 3 + 2 * index;
        self.set_pair(at, value);
    }

    /// Two 7-bit halves, high first.
    fn pair(&self, at: usize) -> u16 {
        u16::from(self.raw[at]) * 128 + u16::from(self.raw[at + 1])
    }

    fn set_pair(&mut self, at: usize, value: u16) {
        self.raw[at] = (value / 128) as u8;
        self.raw[at + 1] = (value % 128) as u8;
    }

    pub fn bpm(&self) -> u32 {
        u32::from_be_bytes([self.raw[TEMPO], self.raw[TEMPO + 1], self.raw[TEMPO + 2], self.raw[TEMPO + 3]])
    }

    pub fn set_bpm(&mut self, bpm: u32) {
        self.raw[TEMPO..TEMPO + 4].copy_from_slice(&bpm.to_be_bytes());
    }

    /// `order` lists the blocks from first to last.
    pub fn set_chain(&mut self, order: &[u8; BLOCKS]) {
        for (i, position) in invert(order).iter().enumerate() {
            self.raw[CHAIN + 2 * i] = 0;
            self.raw[CHAIN + 2 * i + 1] = *position;
        }
    }

    /// Whether the settings this editor shows are the same in both records.
    pub fn same_sound(&self, other: &Preset) -> bool {
        self.same_sound_with(other, false)
    }

    /// As `same_sound`, and with `ignore_tempo` the tempo does not count: a pedal set to one tempo
    /// for all presets gives that tempo to any preset it receives or saves.
    pub fn same_sound_with(&self, other: &Preset, ignore_tempo: bool) -> bool {
        self.name() == other.name()
            && self.volume() == other.volume()
            && (ignore_tempo || self.bpm() == other.bpm())
            && self.chain() == other.chain()
            && self.raw[FIRST_BLOCK..TEMPO] == other.raw[FIRST_BLOCK..TEMPO]
    }

    /// For each block, which CTRL switches turn it on and off: bit 0 is CTRL 1, bit 1 CTRL 2, bit 2 CTRL 3.
    pub fn ctrl_blocks(&self) -> [u8; BLOCKS] {
        std::array::from_fn(|b| self.raw[CTRL_BLOCKS + b] & 7)
    }

    pub fn set_ctrl_blocks(&mut self, block: usize, mask: u8) {
        assert!(block < BLOCKS);
        self.raw[CTRL_BLOCKS + block] = mask & 7;
    }

    pub fn knob(&self, index: usize) -> Aim {
        assert!(index < KNOBS_ON_PEDAL);
        let at = KNOBS + 4 * index;
        Aim { module: self.raw[at], effect: self.pair(at + 1), param: self.raw[at + 3] }
    }

    pub fn set_knob(&mut self, index: usize, aim: Aim) {
        assert!(index < KNOBS_ON_PEDAL);
        let at = KNOBS + 4 * index;
        self.raw[at] = aim.module;
        self.set_pair(at + 1, aim.effect);
        self.raw[at + 3] = aim.param;
    }

    fn expression_at(pedal: usize, target: usize) -> usize {
        assert!(pedal < PEDALS && target < TARGETS);
        EXPRESSION + EXPRESSION_LEN * (pedal * TARGETS + target)
    }

    pub fn expression(&self, pedal: usize, target: usize) -> Expression {
        let at = Self::expression_at(pedal, target);
        Expression {
            aim: Aim { module: self.raw[at], effect: self.pair(at + 1), param: self.raw[at + 3] },
            min: self.raw[at + 4],
            max: self.raw[at + 5],
            curve: self.raw[at + 6],
        }
    }

    pub fn set_expression(&mut self, pedal: usize, target: usize, e: Expression) {
        let at = Self::expression_at(pedal, target);
        self.raw[at] = e.aim.module;
        self.set_pair(at + 1, e.aim.effect);
        self.raw[at + 3] = e.aim.param;
        self.raw[at + 4] = e.min;
        self.raw[at + 5] = e.max;
        self.raw[at + 6] = e.curve;
    }

    /// What a pedal does: 1 moves its targets, 0 is the preset's volume.
    pub fn pedal_use(&self, pedal: usize) -> u8 {
        assert!(pedal < PEDALS);
        self.raw[PEDAL_USE + pedal]
    }

    pub fn set_pedal_use(&mut self, pedal: usize, volume: bool) {
        assert!(pedal < PEDALS);
        self.raw[PEDAL_USE + pedal] = u8::from(!volume);
    }

    /// The blocks from first to last, as the pedal's screen shows them; `None` when the
    /// record does not carry a valid order (the pedal leaves it empty for the preset in use).
    pub fn chain(&self) -> Option<[u8; BLOCKS]> {
        let mut positions = [0u8; BLOCKS];
        let mut seen = [false; BLOCKS];
        for (i, slot) in positions.iter_mut().enumerate() {
            let value = u16::from_be_bytes([self.raw[CHAIN + 2 * i], self.raw[CHAIN + 2 * i + 1]]);
            let value = usize::from(value);
            if value >= BLOCKS || seen[value] {
                return None;
            }
            seen[value] = true;
            *slot = value as u8;
        }
        Some(invert(&positions))
    }
}

/// The pedal keeps the order as the position of each block (block 0 goes to position `x[0]`,
/// and so on); everything else here speaks of the blocks from first to last. This turns one
/// into the other, either way.
pub(crate) fn invert(order: &[u8; BLOCKS]) -> [u8; BLOCKS] {
    let mut inverse = [0u8; BLOCKS];
    for (i, &value) in order.iter().enumerate() {
        if let Some(slot) = inverse.get_mut(usize::from(value)) {
            *slot = i as u8;
        }
    }
    inverse
}

/// Printable ASCII, at most `NAME_CHARS` characters.
pub fn clean_name(name: &str) -> String {
    name.chars()
        .filter(|c| (' '..='~').contains(c))
        .take(NAME_CHARS)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn blank() -> Preset {
        Preset::from_bytes(&[0; RECORD_LEN]).unwrap()
    }

    #[test]
    fn the_tempo_can_be_left_out_of_the_comparison() {
        let mut a = blank();
        a.set_bpm(130);
        let mut b = a.clone();
        b.set_bpm(120);
        assert!(!a.same_sound(&b));
        assert!(a.same_sound_with(&b, true));
        // anything else still counts
        b.set_param(2, 1, 150);
        assert!(!a.same_sound_with(&b, true));
    }

    #[test]
    fn fields() {
        let mut p = blank();
        p.set_name("HSM CLEAN");
        p.move_to_user_slot(7);
        p.set_model(2, 160);
        p.set_param(2, 1, 150);
        p.set_block_on(8, true);
        assert_eq!(p.name(), "HSM CLEAN");
        assert_eq!(p.label(), "P03-2");
        assert_eq!(p.model(2), 160);
        // 160 travels and is stored as 1, 32
        assert_eq!(&p.as_bytes()[95 + 66 + 1..95 + 66 + 3], &[1, 32]);
        assert_eq!(p.param(2, 1), 150);
        assert!(p.block_on(8));
        assert!(!p.block_on(7));
    }

    #[test]
    fn last_block_ends_where_the_tempo_begins() {
        assert_eq!(FIRST_BLOCK + BLOCK_LEN * BLOCKS, TEMPO);
    }

    #[test]
    fn chain_must_be_a_permutation() {
        let mut p = blank();
        assert_eq!(p.chain(), None);
        for i in 0..BLOCKS {
            p.raw[CHAIN + 2 * i + 1] = (BLOCKS - 1 - i) as u8;
        }
        assert_eq!(p.chain(), Some([8, 7, 6, 5, 4, 3, 2, 1, 0]));
    }

    /// The bytes of a real preset, and what the pedal's screen shows for them (drawn by the
    /// firmware in the emulator): NR, FX1, AMP, EQ, FX2, FX3, CAB, DLY, RVB.
    #[test]
    fn chain_is_kept_as_the_position_of_each_block() {
        let positions = [1, 4, 2, 0, 6, 3, 5, 7, 8];
        let shown = [3, 0, 2, 5, 1, 6, 4, 7, 8];
        let mut p = blank();
        for (i, position) in positions.iter().enumerate() {
            p.raw[CHAIN + 2 * i + 1] = *position;
        }
        assert_eq!(p.chain(), Some(shown));
        let mut other = blank();
        other.set_chain(&shown);
        assert_eq!(other.raw, p.raw);
        assert_eq!(crate::edit::chain_order(&shown), crate::sysex::encode(crate::sysex::SEND, crate::sysex::addr::CHAIN_ORDER, &positions));
    }

    #[test]
    fn names_are_cut_and_cleaned() {
        assert_eq!(clean_name("abcdefghijklmnopqrst"), "abcdefghijklmnop");
        assert_eq!(clean_name("ação\n1"), "ao1");
    }
}
