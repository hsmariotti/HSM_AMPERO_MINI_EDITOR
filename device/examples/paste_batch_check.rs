//! The two writes that are left to prove on a real pedal, run through the editor's own code:
//!
//! * `paste <from> <to>`: what Paste does. The original is selected and saved under another
//!   number ("save as"); the scenes are checked and written if they did not come along.
//! * `restore <file.hsmbackup> <slot,slot,...>`: what Import and Restore do, for those slots of a
//!   backup file, one after the other, scenes included.
//!
//! Both print what the editor checks itself. Close the editor first.
//!
//! ```text
//! cargo run --release -p hsm-device --example paste_batch_check -- paste 40 5
//! cargo run --release -p hsm-device --example paste_batch_check -- restore backup.hsmbackup 45,46,47
//! AMPERO_SIM_FIRMWARE=<firmware.bin> ...   (the simulated pedal instead of the real one)
//! ```

use hsm_device::{block_on, Blocking, MidiTransport, Pedal, SimTransport, Transport};
use hsm_proto::backup::Backup;
use hsm_proto::{patch_label, Bank};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::Instant;

fn run(transport: impl Transport + 'static, args: &[String]) -> Result<(), Box<dyn std::error::Error>> {
    let mut pedal: Pedal = block_on(Pedal::connect(Blocking::new(transport)))?;
    let takes_scenes = pedal.hsm().is_some_and(|i| i.scenes());
    let start = Instant::now();
    match args.first().map(String::as_str) {
        Some("paste") => {
            let from: u8 = args.get(1).ok_or("from")?.parse()?;
            let to: u8 = args.get(2).ok_or("to")?.parse()?;
            let expected = block_on(pedal.stored(Bank::User, from))?;
            let scenes = if takes_scenes { block_on(pedal.slot_scenes(from))? } else { None };
            println!(
                "copying {} \"{}\" ({} scenes) to {}",
                patch_label(Bank::User, from),
                expected.name(),
                if scenes.is_some() { "with" } else { "without" },
                patch_label(Bank::User, to)
            );
            let copied = block_on(pedal.copy_slot((Bank::User, from), to, &expected, scenes.as_ref(), takes_scenes))?;
            println!("pasted \"{}\": reads back the same: {}, sets of scenes written: {}", copied.name, copied.same, copied.scenes);
            if takes_scenes {
                let back = block_on(pedal.slot_scenes(to))?;
                let ok = match (&scenes, &back) {
                    (Some(a), Some(b)) => a.same(b),
                    (None, None) => true,
                    (None, Some(b)) => !b.has_more_than_base(),
                    _ => false,
                };
                println!("scenes of the new slot match the original: {ok}");
            }
        }
        Some("restore") => {
            let text = std::fs::read_to_string(args.get(1).ok_or("file")?)?;
            let backup = Backup::from_text(&text)?;
            let slots: Vec<u8> = args.get(2).ok_or("slots")?.split(',').map(str::parse).collect::<Result<_, _>>()?;
            let presets: Vec<_> = backup.presets.iter().filter(|p| slots.contains(&p.patch())).cloned().collect();
            let scenes: BTreeMap<_, _> = backup.scenes.iter().filter(|(k, _)| slots.contains(k)).map(|(k, v)| (*k, v.clone())).collect();
            println!("{} presets, {} with scenes", presets.len(), scenes.len());
            let result = block_on(pedal.restore(&presets, &scenes, |done| {
                println!("{:>7.1}s  {done} done", start.elapsed().as_secs_f64());
                true
            }))?;
            println!(
                "{} written, {} sets of scenes, different: {:?}, scenes left out: {}",
                result.written, result.scenes, result.different, result.scenes_left_out
            );
        }
        _ => return Err("paste <from> <to> | restore <file> <slots>".into()),
    }
    println!("{:.1} s", start.elapsed().as_secs_f64());
    let (_, bank, selected) = block_on(pedal.current())?;
    println!("in use afterwards: {}", patch_label(bank, selected));
    Ok(())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match std::env::var("AMPERO_SIM_FIRMWARE") {
        Ok(firmware) => {
            let script = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../sim/pedal_sim.py");
            run(SimTransport::start(&script, &PathBuf::from(firmware))?, &args)
        }
        Err(_) => run(MidiTransport::open()?, &args),
    }
}
