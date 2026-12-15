//! Which values a synced RATE or TIME has in a backup file (nothing is sent anywhere).
//!
//! ```text
//! cargo run --release -p hsm-device --example rate_scan -- backup.hsmbackup algorithm_50.xml
//! ```

use hsm_proto::backup::Backup;
use hsm_proto::catalog::Catalog;
use hsm_proto::preset::BLOCKS;
use std::collections::BTreeMap;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let backup = Backup::from_text(&std::fs::read_to_string(args.first().ok_or("backup file")?)?)?;
    let catalog = Catalog::parse(&String::from_utf8_lossy(&std::fs::read(args.get(1).ok_or("algorithm_50.xml")?)?));
    let mut seen: BTreeMap<(bool, u16), usize> = BTreeMap::new();
    let mut examples = Vec::new();
    for preset in &backup.presets {
        for block in 0..BLOCKS {
            let Some(model) = catalog.model(block, preset.model(block)) else { continue };
            for follower in model.params.iter().filter(|p| p.follows.is_some()) {
                let Some(sync) = model.params.iter().find(|p| Some(&p.name) == follower.follows.as_ref()) else { continue };
                let on = preset.param(block, sync.index as usize) != 0;
                let value = preset.param(block, follower.index as usize);
                *seen.entry((on, value)).or_default() += 1;
                if on && examples.len() < 14 {
                    examples.push(format!("patch {} block {block} {} {}: Sync on, value {value}", preset.patch(), model.name, follower.name));
                }
            }
        }
    }
    println!("Sync on?  value  how many blocks");
    for ((on, value), n) in &seen {
        if *on || *value > 100 {
            println!("{:<9} {value:<6} {n}", on);
        }
    }
    let off: usize = seen.iter().filter(|((on, _), _)| !*on).map(|(_, n)| n).sum();
    println!("(and {off} blocks with Sync off)");
    for e in examples {
        println!("{e}");
    }
    Ok(())
}
