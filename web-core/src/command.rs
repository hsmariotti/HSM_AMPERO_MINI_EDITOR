//! The page's requests, as one line of text each. An import carries the backup file after
//! the first line.

use hsm_proto::backup::Backup;
use hsm_proto::hsm::{Choice, SceneAction};
use hsm_proto::names::{Kind, SLOTS};
use hsm_proto::preset::{Aim, BLOCKS, KNOBS_ON_PEDAL, TARGETS};
use hsm_proto::Bank;
use hsm_session::{Edit, Request};
use std::path::PathBuf;
use std::str::{FromStr, SplitWhitespace};

const CHOICES: [Choice; 12] = [
    Choice::Jack,
    Choice::SceneSwitch,
    Choice::SceneTap,
    Choice::Fs2Hold,
    Choice::ActiveLed,
    Choice::TapLed,
    Choice::Fs1Colour,
    Choice::Fs2Colour,
    Choice::IdleColour,
    Choice::GlobalTap,
    Choice::Fs3Function,
    Choice::Fs4Function,
];

fn next<T: FromStr>(words: &mut SplitWhitespace<'_>) -> Option<T> {
    words.next()?.parse().ok()
}

fn bank(words: &mut SplitWhitespace<'_>) -> Option<Bank> {
    next::<u8>(words).map(Bank::from_byte)
}

fn user_slot(words: &mut SplitWhitespace<'_>) -> Option<u8> {
    next::<u8>(words).filter(|p| *p < hsm_proto::PATCHES)
}

fn file_kind(words: &mut SplitWhitespace<'_>) -> Option<Kind> {
    match words.next()? {
        "ir" => Some(Kind::Ir),
        "nam" => Some(Kind::Clone),
        _ => None,
    }
}

fn file_slot(words: &mut SplitWhitespace<'_>) -> Option<u8> {
    next::<u8>(words).filter(|s| *s < SLOTS)
}

/// The bytes of a file, written as hexadecimal digits.
fn from_hex(text: &str) -> Option<Vec<u8>> {
    let digits: Vec<u8> = text.trim().bytes().collect();
    if digits.len() % 2 != 0 {
        return None;
    }
    digits
        .chunks(2)
        .map(|pair| u8::from_str_radix(std::str::from_utf8(pair).ok()?, 16).ok())
        .collect()
}

fn block(words: &mut SplitWhitespace<'_>) -> Option<usize> {
    next::<usize>(words).filter(|b| *b < BLOCKS)
}

fn aim(words: &mut SplitWhitespace<'_>) -> Option<Aim> {
    Some(Aim { module: next(words)?, effect: next(words)?, param: next(words)? })
}

fn order(words: &mut SplitWhitespace<'_>) -> Option<[u8; BLOCKS]> {
    let mut order = [0u8; BLOCKS];
    let mut seen = [false; BLOCKS];
    for slot in &mut order {
        *slot = next(words)?;
        let taken = seen.get_mut(usize::from(*slot))?;
        if std::mem::replace(taken, true) {
            return None;
        }
    }
    Some(order)
}

pub fn parse(text: &str) -> Option<Request> {
    let (line, rest) = text.split_once('\n').unwrap_or((text, ""));
    let mut words = line.split_whitespace();
    let request = match words.next()? {
        "connect" => Request::Connect,
        "select" => Request::Select(bank(&mut words)?, next(&mut words)?),
        "power" => Request::Edit(Edit::Power(block(&mut words)?, next::<u8>(&mut words)? != 0)),
        "model" => Request::Edit(Edit::Model(block(&mut words)?, next(&mut words)?)),
        "param" => Request::Edit(Edit::Param {
            block: block(&mut words)?,
            code: next(&mut words)?,
            index: next(&mut words)?,
            value: next(&mut words)?,
        }),
        // "ctrl <block> <mask>": which of CTRL 1 to 3 (bits 0 to 2) turn the block on and off
        "ctrl" => Request::Edit(Edit::Ctrl { block: block(&mut words)?, mask: next::<u8>(&mut words).filter(|m| *m < 8)? }),
        // "knob <0 to 2> <module> <effect> <param>" and "exp <0 to 3> <module> <effect> <param>"
        "knob" => Request::Edit(Edit::Knob { index: next::<usize>(&mut words).filter(|i| *i < KNOBS_ON_PEDAL)?, aim: aim(&mut words)? }),
        "exp" => Request::Edit(Edit::Expression { target: next::<usize>(&mut words).filter(|t| *t < TARGETS)?, aim: aim(&mut words)? }),
        // "exprange <0 to 3> <0 lowest, 1 highest, 2 curve> <value>"
        "exprange" => Request::Edit(Edit::ExpressionRange {
            target: next::<usize>(&mut words).filter(|t| *t < TARGETS)?,
            which: next::<u8>(&mut words).filter(|w| *w < 3)?,
            value: next::<u8>(&mut words).filter(|v| *v < 128)?,
        }),
        "expvolume" => Request::Edit(Edit::PedalVolume(next::<u8>(&mut words)? != 0)),
        "volume" => Request::Edit(Edit::Volume(next(&mut words)?)),
        "tempo" => Request::Edit(Edit::Tempo(next(&mut words)?)),
        "chain" => {
            let (bank, patch) = (bank(&mut words)?, next(&mut words)?);
            Request::Edit(Edit::Chain(bank, patch, order(&mut words)?))
        }
        // the name is the rest of the line, spaces included
        "name" => {
            let mut parts = line.splitn(4, ' ').skip(1);
            let bank = Bank::from_byte(parts.next()?.parse().ok()?);
            let patch = parts.next()?.parse().ok()?;
            Request::Edit(Edit::Name(bank, patch, parts.next().unwrap_or("").to_string()))
        }
        "save" => Request::Save(next(&mut words)?),
        "names" => Request::Names(bank(&mut words)?),
        "backup" => Request::Backup(PathBuf::new()),
        // "restore <slot,slot,…>" and the file: only the ticked presets and their scenes
        "restore" => {
            let slots: Vec<u8> = words.next()?.split(',').filter_map(|s| s.parse().ok()).collect();
            let backup = Backup::from_text(rest).ok()?;
            let presets = backup.presets.into_iter().filter(|p| slots.contains(&p.patch())).collect();
            Request::Restore(presets, backup.scenes)
        }
        "copy" => Request::Copy(bank(&mut words)?, next(&mut words)?),
        "export" => Request::Export(bank(&mut words)?, next(&mut words)?),
        "paste" => Request::Paste(user_slot(&mut words)?),
        // "put <slot in the file> <slot on the pedal>" and the file: one preset, anywhere
        "put" => {
            let (from, to) = (user_slot(&mut words)?, user_slot(&mut words)?);
            let mut backup = Backup::from_text(rest).ok()?;
            let mut preset = backup.presets.into_iter().find(|p| p.patch() == from)?;
            preset.move_to_user_slot(to);
            let scenes = backup.scenes.remove(&from).map(|data| (to, data)).into_iter().collect();
            Request::Restore(vec![preset], scenes)
        }
        // "rename <slot> <name>", spaces included
        "rename" => {
            let patch = user_slot(&mut words)?;
            let name = line.splitn(3, ' ').nth(2)?;
            Request::Rename(patch, name.to_string())
        }
        // "fileput ir <slot> <name>" and the file's bytes as hexadecimal on the next line: an IR only
        "fileput" => {
            let (kind, slot) = (file_kind(&mut words)?, file_slot(&mut words)?);
            if kind != Kind::Ir {
                return None;
            }
            let name = line.splitn(4, ' ').nth(3)?;
            Request::FilePut(kind, slot, name.to_string(), from_hex(rest)?)
        }
        // "filename <ir|nam> <slot> <name>", spaces included
        "filename" => {
            let (kind, slot) = (file_kind(&mut words)?, file_slot(&mut words)?);
            let name = line.splitn(4, ' ').nth(3)?;
            Request::FileRename(kind, slot, name.to_string())
        }
        "filedel" => Request::FileDelete(file_kind(&mut words)?, file_slot(&mut words)?),
        "readhsm" => Request::ReadHsm,
        "set" => {
            let which = *CHOICES.get(next::<usize>(&mut words)?)?;
            Request::HsmSet(which, next(&mut words)?)
        }
        // band -1 is the on / off switch
        "eq" => {
            let band: i32 = next(&mut words)?;
            Request::EqSet(usize::try_from(band).ok(), next(&mut words)?)
        }
        "theme" => Request::Theme(next(&mut words)?),
        "scene" => {
            let verb = words.next()?;
            let first: u8 = next::<u8>(&mut words)?.min(3);
            Request::Scene(match verb {
                "go" => SceneAction::Go(first),
                "name" => SceneAction::Name(first, next(&mut words)?),
                "colour" => SceneAction::Colour(first, next(&mut words)?),
                "copy" => SceneAction::Copy(first, next::<u8>(&mut words)?.min(3)),
                "remove" => SceneAction::Remove(first),
                _ => return None,
            })
        }
        _ => return None,
    };
    Some(request)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lines_become_requests() {
        assert!(matches!(parse("select 1 4"), Some(Request::Select(Bank::User, 4))));
        assert!(matches!(parse("name 1 4 My  Tone "), Some(Request::Edit(Edit::Name(Bank::User, 4, n))) if n == "My  Tone "));
        assert!(matches!(parse("eq -1 1"), Some(Request::EqSet(None, 1))));
        assert!(matches!(parse("set 3 2"), Some(Request::HsmSet(Choice::Fs2Hold, 2))));
        assert!(matches!(parse("chain 1 0 1 0 2 3 4 5 6 7 8"), Some(Request::Edit(Edit::Chain(..)))));
        assert!(matches!(parse("rename 4 My  Tone "), Some(Request::Rename(4, n)) if n == "My  Tone "));
        assert!(matches!(parse("copy 0 98"), Some(Request::Copy(Bank::Factory, 98))));
        assert!(matches!(parse("paste 98"), Some(Request::Paste(98))));
        assert!(matches!(parse("filedel ir 3"), Some(Request::FileDelete(Kind::Ir, 3))));
        assert!(matches!(parse("filedel nam 9"), Some(Request::FileDelete(Kind::Clone, 9))));
        assert!(matches!(parse("filename ir 0 Two  Words"), Some(Request::FileRename(Kind::Ir, 0, n)) if n == "Two  Words"));
        assert!(matches!(parse("fileput ir 2 Cab A\n0a0B"), Some(Request::FilePut(Kind::Ir, 2, n, d)) if n == "Cab A" && d == [10, 11]));
        assert!(matches!(parse("ctrl 7 5"), Some(Request::Edit(Edit::Ctrl { block: 7, mask: 5 }))));
        assert!(matches!(parse("knob 2 5 195 1"), Some(Request::Edit(Edit::Knob { index: 2, aim: Aim { module: 5, effect: 195, param: 1 } }))));
        assert!(matches!(parse("exp 3 8 10 1"), Some(Request::Edit(Edit::Expression { target: 3, .. }))));
        assert!(matches!(parse("exprange 0 2 1"), Some(Request::Edit(Edit::ExpressionRange { target: 0, which: 2, value: 1 }))));
        assert!(matches!(parse("expvolume 1"), Some(Request::Edit(Edit::PedalVolume(true)))));
        for bad in ["ctrl 9 1", "ctrl 1 8", "knob 3 0 0 0", "exp 4 0 0 0", "exprange 0 3 1", "exprange 0 1 200", "exp 0 1 2",
            "fileput ir 10 x\n00", "fileput nam 1 x\n00", "fileput ir 1 x\n0", "fileput ir 1 x\nzz", "filedel dat 1", "filedel ir 10", "filename ir 1"] {
            assert!(parse(bad).is_none(), "{bad:?}");
        }
        for bad in ["", "chain 1 0 1 1 2 3 4 5 6 7 8", "power 9 1", "set 12 0", "select 1", "erase", "paste 99", "put 0 1", "rename 4"] {
            assert!(parse(bad).is_none(), "{bad:?}");
        }
    }
}
