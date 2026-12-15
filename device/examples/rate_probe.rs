//! What the pedal reports for a synced RATE when its block is switched off.
//!
//! Puts a chorus with Sync on and RATE on a note in FX1 (block 0), then switches the block off and on
//! and prints what the pedal says the preset in use holds, after each step. The preset is not saved;
//! the one that was in use is selected again at the end, which throws the changes away.
//!
//! ```text
//! AMPERO_SIM_FIRMWARE=<firmware.bin> cargo run --release -p hsm-device --example rate_probe
//! cargo run --release -p hsm-device --example rate_probe -- --real     (the pedal; close the editors first)
//! ```

use hsm_device::{block_on, Blocking, MidiTransport, Pedal, SimTransport, Transport};
use hsm_proto::{edit, patch_label};
use std::path::PathBuf;

const CHORUS: u16 = 128; // Aozora Chorus: Depth 0, Rate 1 (a note with Sync on), Tone 2, Sync 3
const RATE: u8 = 1;
const SYNC: u8 = 3;
const QUARTER: u16 = 4;

fn show(pedal: &mut Pedal, step: &str) -> Result<(), Box<dyn std::error::Error>> {
    let (preset, bank, patch) = block_on(pedal.current_as_reported())?;
    let params: Vec<u16> = (0..6).map(|i| preset.param(0, i)).collect();
    println!(
        "{step:<34} {} block 0: model {} on {} params {params:?}  (Rate {}, Sync {})",
        patch_label(bank, patch),
        preset.model(0),
        preset.block_on(0),
        preset.param(0, RATE as usize),
        preset.param(0, SYNC as usize)
    );
    Ok(())
}

/// For every model whose RATE or TIME can follow the tap tempo: which values does the pedal keep
/// when Sync is on? Needs the official editor's `algorithm_50.xml` (path in AMPERO_XML).
fn grid(pedal: &mut Pedal) -> Result<(), Box<dyn std::error::Error>> {
    use hsm_proto::catalog::{Catalog, Control};
    let xml = std::env::var("AMPERO_XML")
        .unwrap_or_else(|_| "/Library/Application Support/Hotone/Ampero Editor/File/algorithm_50.xml".into());
    let catalog = Catalog::parse(&String::from_utf8_lossy(&std::fs::read(xml)?));
    let samples: [u16; 20] = [0, 1, 4, 5, 9, 10, 11, 15, 19, 20, 21, 30, 50, 99, 100, 101, 110, 300, 1000, 3000];
    for block in 0..9 {
        for model in catalog.models(block) {
            for follower in model.params.iter().filter(|p| p.follows.is_some()) {
                let Some(sync) = model.params.iter().find(|p| Some(&p.name) == follower.follows.as_ref()) else { continue };
                let (raw_max, shown) = match &follower.control {
                    Control::Range { raw_max, shown_max, .. } => (*raw_max, *shown_max),
                    _ => continue,
                };
                block_on(pedal.command(&edit::model(block, model.code)))?;
                block_on(pedal.command(&edit::param(block, model.code, sync.index, 1)))?;
                let mut kept = Vec::new();
                for value in samples.iter().copied().filter(|v| *v <= raw_max) {
                    block_on(pedal.command(&edit::param(block, model.code, follower.index, value)))?;
                    let (preset, ..) = block_on(pedal.current_as_reported())?;
                    kept.push(format!("{value}>{}", preset.param(block, follower.index as usize)));
                }
                println!("block {block} {:<22} {:<5} raw max {raw_max:<5} shown max {shown:<7} {}", model.name, follower.name, kept.join(" "));
            }
        }
    }
    Ok(())
}

fn run(transport: impl Transport + 'static) -> Result<(), Box<dyn std::error::Error>> {
    let mut pedal: Pedal = block_on(Pedal::connect(Blocking::new(transport)))?;
    let (_, bank, patch) = block_on(pedal.current_as_reported())?;
    println!("in use: {}", patch_label(bank, patch));
    if let Some(at) = std::env::args().position(|a| a == "--dense") {
        // block, model code, follower index, sync index, step: every value the pedal keeps with Sync on
        let n: Vec<u16> = std::env::args().skip(at + 1).take(5).map(|s| s.parse().unwrap()).collect();
        let (block, code, follower, sync, step) = (n[0] as usize, n[1], n[2] as u8, n[3] as u8, n[4]);
        block_on(pedal.command(&edit::model(block, code)))?;
        block_on(pedal.command(&edit::param(block, code, sync, 1)))?;
        let mut kept: Vec<u16> = Vec::new();
        let mut value = 0u16;
        while value <= 4000 {
            block_on(pedal.command(&edit::param(block, code, follower, value)))?;
            let (preset, ..) = block_on(pedal.current_as_reported())?;
            let now = preset.param(block, follower as usize);
            if kept.last() != Some(&now) {
                kept.push(now);
                println!("sent {value:>4} -> kept {now}");
            }
            value += step;
        }
        println!("{} distinct values: {kept:?}", kept.len());
        block_on(pedal.select(bank, patch))?;
        return Ok(());
    }
    if let Some(at) = std::env::args().position(|a| a == "--flip") {
        // block, model code, follower index, sync index, plain value: what the pedal does to the value when Sync goes on and off
        let n: Vec<u16> = std::env::args().skip(at + 1).take(5).map(|s| s.parse().unwrap()).collect();
        let (block, code, follower, sync, plain) = (n[0] as usize, n[1], n[2] as u8, n[3] as u8, n[4]);
        block_on(pedal.command(&edit::model(block, code)))?;
        let read = |pedal: &mut Pedal| -> Result<u16, Box<dyn std::error::Error>> {
            let (preset, ..) = block_on(pedal.current_as_reported())?;
            Ok(preset.param(block, follower as usize))
        };
        println!("model's own value        {}", read(&mut pedal)?);
        block_on(pedal.command(&edit::param(block, code, follower, plain)))?;
        println!("plain {plain} sent          {}", read(&mut pedal)?);
        block_on(pedal.command(&edit::param(block, code, sync, 1)))?;
        println!("Sync on                  {}", read(&mut pedal)?);
        block_on(pedal.command(&edit::param(block, code, follower, 3 * 398 / if code == 128 { 40 } else { 1 })))?;
        println!("a note (3rd) sent        {}", read(&mut pedal)?);
        block_on(pedal.command(&edit::param(block, code, sync, 0)))?;
        println!("Sync off again           {}", read(&mut pedal)?);
        block_on(pedal.command(&edit::param(block, code, sync, 1)))?;
        println!("Sync on again            {}", read(&mut pedal)?);
        block_on(pedal.select(bank, patch))?;
        return Ok(());
    }
    if std::env::args().any(|a| a == "--grid") {
        grid(&mut pedal)?;
        block_on(pedal.select(bank, patch))?;
        return Ok(());
    }
    show(&mut pedal, "as it is")?;
    block_on(pedal.command(&edit::model(0, CHORUS)))?;
    block_on(pedal.command(&edit::param(0, CHORUS, SYNC, 1)))?;
    block_on(pedal.command(&edit::param(0, CHORUS, RATE, QUARTER)))?;
    block_on(pedal.command(&edit::block_power(0, true)))?;
    show(&mut pedal, "chorus, Sync on, Rate 1/4, on")?;
    block_on(pedal.command(&edit::block_power(0, false)))?;
    show(&mut pedal, "switched off")?;
    block_on(pedal.command(&edit::block_power(0, true)))?;
    show(&mut pedal, "switched on again")?;
    // one edit at a time: which values does the pedal keep for RATE?
    block_on(pedal.command(&edit::param(0, CHORUS, SYNC, 0)))?;
    show(&mut pedal, "Sync off")?;
    for value in [4u16, 30] {
        block_on(pedal.command(&edit::param(0, CHORUS, RATE, value)))?;
        show(&mut pedal, &format!("Sync off, Rate {value}"))?;
    }
    block_on(pedal.command(&edit::param(0, CHORUS, SYNC, 1)))?;
    show(&mut pedal, "then Sync on")?;
    for value in [4u16, 7, 10, 11, 30] {
        block_on(pedal.command(&edit::param(0, CHORUS, RATE, value)))?;
        show(&mut pedal, &format!("Sync on, Rate {value}"))?;
    }
    if std::env::args().any(|a| a == "--scan") {
        for sync in [0u16, 1] {
            block_on(pedal.command(&edit::param(0, CHORUS, SYNC, sync)))?;
            let mut row = Vec::new();
            for value in (0u16..=14).chain([20, 30, 50, 100]) {
                block_on(pedal.command(&edit::param(0, CHORUS, RATE, value)))?;
                let (preset, ..) = block_on(pedal.current_as_reported())?;
                row.push(format!("{value}>{}", preset.param(0, RATE as usize)));
            }
            println!("Sync {sync}: sent>kept  {}", row.join("  "));
        }
    }
    block_on(pedal.select(bank, patch))?;
    show(&mut pedal, "preset selected again (changes gone)")?;
    Ok(())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    match std::env::var("AMPERO_SIM_FIRMWARE") {
        Ok(firmware) => {
            let script = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../sim/pedal_sim.py");
            run(SimTransport::start(&script, &PathBuf::from(firmware))?)
        }
        Err(_) if std::env::args().any(|a| a == "--real") => run(MidiTransport::open()?),
        Err(_) => Err("set AMPERO_SIM_FIRMWARE, or pass --real to use the pedal".into()),
    }
}
