//! Runs the real editor path for writing a preset (the one Import and Restore use) on one slot:
//! reads the slot, writes the same preset back with `Pedal::restore`, reads it again, and goes
//! back to the preset that was in use. Nothing changes in the slot except what the pedal itself
//! does to a preset it receives.
//!
//! ```text
//! cargo run --release -p hsm-device --example restore_check -- <slot 0 to 98> [--read] [--scenes]
//! AMPERO_SIM_FIRMWARE=<firmware.bin> ...   (the simulated pedal instead of the real one)
//! ```

use hsm_device::{block_on, Blocking, MidiTransport, Pedal, SimTransport, Transport};
use hsm_proto::{patch_label, Bank};
use std::collections::BTreeMap;
use std::path::PathBuf;

fn run(transport: impl Transport + 'static, patch: u8) -> Result<(), Box<dyn std::error::Error>> {
    let mut pedal: Pedal = block_on(Pedal::connect(Blocking::new(transport)))?;
    let settings = block_on(pedal.settings())?;
    println!("one tempo for all presets (global tap): {}", settings.get(hsm_proto::hsm::Choice::GlobalTap) == 1);
    if std::env::args().any(|a| a == "--read") {
        return Ok(());
    }
    let (_, bank, selected) = block_on(pedal.current())?;
    let before = block_on(pedal.stored(Bank::User, patch))?;
    println!("read {} \"{}\", {} BPM; in use now: {}", patch_label(Bank::User, patch), before.name(), before.bpm(), patch_label(bank, selected));
    // with --scenes, the scenes of the slot go back as well
    let mut scenes = BTreeMap::new();
    let mut had = None;
    if std::env::args().any(|a| a == "--scenes") {
        had = block_on(pedal.slot_scenes(patch))?;
        match &had {
            Some(data) => {
                println!("scenes of the slot: {} bytes of record, values {}", data.record().len(), data.values().map_or(0, |v| v.len()));
                scenes.insert(patch, data.clone());
            }
            None => println!("the slot has no scenes"),
        }
    }
    let result = block_on(pedal.restore(std::slice::from_ref(&before), &scenes, |_| true))?;
    println!("restored: {} written, {} with scenes, different {:?}", result.written, result.scenes, result.different);
    let after = block_on(pedal.stored(Bank::User, patch))?;
    println!("read again: \"{}\", {} BPM, same sound: {}", after.name(), after.bpm(), after.same_sound(&before));
    if let Some(data) = &had {
        let back = block_on(pedal.slot_scenes(patch))?;
        println!("scenes read again: {}", back.as_ref().is_some_and(|b| b.same(data)));
    }
    let (_, bank, selected) = block_on(pedal.current())?;
    println!("in use afterwards: {}", patch_label(bank, selected));
    Ok(())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let patch: u8 = std::env::args().nth(1).ok_or("give the slot, 0 to 98")?.parse()?;
    match std::env::var("AMPERO_SIM_FIRMWARE") {
        Ok(firmware) => {
            let script = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../sim/pedal_sim.py");
            run(SimTransport::start(&script, &PathBuf::from(firmware))?, patch)
        }
        Err(_) => run(MidiTransport::open()?, patch),
    }
}
