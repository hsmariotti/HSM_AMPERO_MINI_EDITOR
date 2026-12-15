//! The editor's backup file: one line of text per item, so it can be inspected and survives
//! being copied between systems.
//!
//! ```text
//! HSM-AMPERO-MINI-BACKUP 1
//! globals <200 hex digits>
//! preset <918 hex digits>
//! scenes <slot> <52 hex digits> <1772 hex digits, or ->     (HSM STUDIO only)
//! end <number of presets>
//! ```
//!
//! Lines of a kind this version does not know are skipped, so later versions can add more.

use crate::globals::Globals;
use crate::hsm::SceneData;
use crate::preset::Preset;
use crate::Bank;
use std::collections::BTreeMap;

pub const MAGIC: &str = "HSM-AMPERO-MINI-BACKUP 1";

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Backup {
    pub globals: Option<Globals>,
    /// User presets; each record knows its own slot.
    pub presets: Vec<Preset>,
    /// HSM STUDIO scenes, by user slot.
    pub scenes: BTreeMap<u8, SceneData>,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(text: &str) -> Option<Vec<u8>> {
    if text.len() % 2 != 0 || !text.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    (0..text.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&text[i..i + 2], 16).ok())
        .collect()
}

impl Backup {
    pub fn to_text(&self) -> String {
        let mut out = format!("{MAGIC}\n");
        if let Some(globals) = &self.globals {
            out += &format!("globals {}\n", hex(globals.as_bytes()));
        }
        for preset in &self.presets {
            out += &format!("preset {}\n", hex(preset.as_bytes()));
        }
        for (slot, data) in &self.scenes {
            let values = data.values().map_or_else(|| "-".to_string(), hex);
            out += &format!("scenes {slot} {} {values}\n", hex(data.record()));
        }
        out += &format!("end {}\n", self.presets.len());
        out
    }

    pub fn from_text(text: &str) -> Result<Backup, String> {
        let mut lines = text.lines().map(str::trim).filter(|l| !l.is_empty());
        if lines.next() != Some(MAGIC) {
            return Err("this is not an HSM Ampero Mini backup".into());
        }
        let mut backup = Backup::default();
        let mut complete = false;
        let mut used = [false; crate::PATCHES as usize];
        for (number, line) in lines.enumerate() {
            let (kind, value) = line.split_once(' ').unwrap_or((line, ""));
            let damaged = || format!("the backup is damaged at line {}", number + 2);
            match kind {
                "globals" => {
                    let bytes = unhex(value).ok_or_else(damaged)?;
                    backup.globals = Some(Globals::from_bytes(&bytes).ok_or_else(damaged)?);
                }
                "preset" => {
                    let bytes = unhex(value).ok_or_else(damaged)?;
                    let preset = Preset::from_bytes(&bytes).ok_or_else(damaged)?;
                    let slot = usize::from(preset.patch());
                    if preset.bank() != Bank::User || slot >= used.len() || used[slot] {
                        return Err(damaged());
                    }
                    used[slot] = true;
                    backup.presets.push(preset);
                }
                "scenes" => {
                    let mut fields = value.split(' ');
                    let mut field = || fields.next().ok_or_else(damaged);
                    let slot: u8 = field()?.parse().map_err(|_| damaged())?;
                    let record = unhex(field()?).ok_or_else(damaged)?;
                    let mut data = SceneData::new(record).ok_or_else(damaged)?;
                    let values = field()?;
                    if values != "-" && !data.set_values(unhex(values).ok_or_else(damaged)?) {
                        return Err(damaged());
                    }
                    if slot >= crate::PATCHES || backup.scenes.insert(slot, data).is_some() {
                        return Err(damaged());
                    }
                }
                "end" => {
                    complete = value.parse() == Ok(backup.presets.len());
                    break;
                }
                _ => {}
            }
        }
        if !complete {
            return Err("the backup file is incomplete".into());
        }
        Ok(backup)
    }
}

/// `YYYY-MM-DD_HH-MM` (UTC) from seconds since 1970, for file names.
pub fn timestamp(seconds: u64) -> String {
    let days = (seconds / 86_400) as i64;
    let rest = seconds % 86_400;
    // civil date from a day count (Howard Hinnant's algorithm)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let day_of_era = z.rem_euclid(146_097);
    let year_of_era = (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_shifted = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_shifted + 2) / 5 + 1;
    let month = if month_shifted < 10 { month_shifted + 3 } else { month_shifted - 9 };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}_{:02}-{:02}", rest / 3600, rest % 3600 / 60)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::preset::RECORD_LEN;

    fn preset(patch: u8) -> Preset {
        let mut p = Preset::from_bytes(&[0; RECORD_LEN]).unwrap();
        p.move_to_user_slot(patch);
        p.set_name("TESTE");
        p
    }

    fn scenes() -> SceneData {
        let mut record = vec![0; crate::hsm::RECORD_LEN];
        record[..2].copy_from_slice(&0x4854u16.to_le_bytes());
        record[2] = 1;
        let check = crate::hsm::checksum(&record[..24]);
        record[24..].copy_from_slice(&check.to_le_bytes());
        SceneData::new(record).unwrap()
    }

    #[test]
    fn round_trip() {
        let backup = Backup {
            globals: Globals::from_bytes(&[7; 100]),
            presets: vec![preset(0), preset(98)],
            scenes: BTreeMap::from([(98, scenes())]),
        };
        assert_eq!(Backup::from_text(&backup.to_text()).unwrap(), backup);
    }

    #[test]
    fn refuses_what_it_should() {
        assert!(Backup::from_text("hello").is_err());
        let text = Backup { presets: vec![preset(0)], ..Backup::default() }.to_text();
        assert!(Backup::from_text(&text.replace("end 1\n", "")).is_err(), "truncated");
        assert!(Backup::from_text(&text.replace("preset 01", "preset 0x")).is_err());
        let twice = Backup { presets: vec![preset(3), preset(3)], ..Backup::default() }.to_text();
        assert!(Backup::from_text(&twice).is_err(), "same slot twice");
    }

    #[test]
    fn later_lines_are_skipped() {
        let text = format!("{MAGIC}\nsomething new\nend 0\n");
        assert_eq!(Backup::from_text(&text).unwrap(), Backup::default());
    }

    #[test]
    fn dates() {
        assert_eq!(timestamp(0), "1970-01-01_00-00");
        assert_eq!(timestamp(1_000_000_000), "2001-09-09_01-46");
        assert_eq!(timestamp(1_709_164_800), "2024-02-29_00-00");
    }
}
