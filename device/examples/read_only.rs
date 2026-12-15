//! A first contact with a real pedal that changes nothing on it: says what answered,
//! reads the preset in use and saves a backup of the user presets to a new file.
//!
//! ```text
//! cargo run --release -p hsm-device --example read_only -- <file.hsmbackup>
//! ```

use hsm_device::{block_on, Blocking, MidiTransport, Pedal};
use std::io::Write;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let path = std::env::args().nth(1).ok_or("give the backup file to create")?;
    // never over an existing file
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&path)?;

    let mut pedal = block_on(Pedal::connect(Blocking::new(MidiTransport::open()?)))?;
    match pedal.hsm() {
        Some(info) => println!("HSM STUDIO {}.{}", info.major, info.minor),
        None => println!("a Mini without the HSM STUDIO 1.1 commands"),
    }
    let (preset, bank, patch) = block_on(pedal.current())?;
    println!(
        "in use: {} \"{}\", volume {}, {} BPM, chain {:?}",
        hsm_proto::patch_label(bank, patch),
        preset.name(),
        preset.volume(),
        preset.bpm(),
        preset.chain()
    );
    let (reported, ..) = block_on(pedal.current_as_reported())?;
    let saved = block_on(pedal.stored(bank, patch))?;
    let raw = |p: &hsm_proto::preset::Preset| p.as_bytes()[409..427].iter().skip(1).step_by(2).copied().collect::<Vec<u8>>();
    println!("order, position of each block: saved {:?}, audio processor {:?}", raw(&saved), raw(&reported));
    let backup = block_on(pedal.backup(|done| {
        if done % 20 == 0 {
            println!("read {done} of 99");
        }
        true
    }))?;
    file.write_all(backup.to_text().as_bytes())?;
    for preset in backup.presets.iter().take(6) {
        println!("  {} {}", preset.label(), preset.name());
    }
    println!("{} presets saved to {path}", backup.presets.len());
    Ok(())
}
