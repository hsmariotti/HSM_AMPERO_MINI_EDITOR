//! The player's own files show under the blocks that load them. In a file of its own: it asks
//! the simulator for made-up files through the environment.
//!
//! ```text
//! AMPERO_SIM_FIRMWARE=/path/to/official-or-HSM.bin|zip cargo test --release -p hsm-device -- --ignored
//! ```

use hsm_device::{block_on as run, Blocking, Pedal, SimTransport};
use std::path::PathBuf;

#[test]
#[ignore = "needs a firmware file"]
fn user_files_are_listed_under_the_blocks_that_load_them() {
    std::env::set_var("AMPERO_SIM_DEMO", "1");
    let firmware = PathBuf::from(std::env::var("AMPERO_SIM_FIRMWARE").expect("set AMPERO_SIM_FIRMWARE"));
    let script = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../sim/pedal_sim.py");
    let transport = SimTransport::start(&script, &firmware).expect("simulator");
    let mut pedal = run(Pedal::connect(Blocking::new(transport))).expect("connect");

    // the demo writes these straight into the files the firmware loads for each model
    let names = run(pedal.user_names()).expect("names");
    assert_eq!((names.clones[0].as_str(), names.clones[5].as_str()), ("TS Boost", "Plexi Crunch"));
    assert_eq!((names.irs[0].as_str(), names.irs[1].as_str()), ("V30 SM57", "Greenback Room"));
}

/// Writing an IR into a slot the pedal's way, reading it back, renaming it, emptying it.
#[test]
#[ignore = "needs a firmware file"]
fn an_ir_can_be_written_renamed_and_removed() {
    use hsm_proto::files;
    use hsm_proto::names::Kind;

    std::env::set_var("AMPERO_SIM_DEMO", "1");
    let firmware = PathBuf::from(std::env::var("AMPERO_SIM_FIRMWARE").expect("set AMPERO_SIM_FIRMWARE"));
    let script = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../sim/pedal_sim.py");
    let transport = SimTransport::start(&script, &firmware).expect("simulator");
    let mut pedal = run(Pedal::connect(Blocking::new(transport))).expect("connect");

    // a short decaying burst, peak 0.988 as the pedal's own IRs are
    let samples: Vec<i32> = (0..1024)
        .map(|i| (0.988 * files::IR_FULL_SCALE * (-(i as f32) / 40.0).exp() * if i % 2 == 0 { 1.0 } else { -0.6 }) as i32)
        .collect();
    let payload = files::ir_payload(&samples);

    let mut steps = 0;
    let name = run(pedal.put_file(Kind::Ir, 4, "Test burst", &payload, |_, _| {
        steps += 1;
        true
    }))
    .expect("write");
    assert_eq!(name, "Test burst");
    assert_eq!(steps, files::packet_count(files::NAME_BYTES + payload.len()));

    let read = run(pedal.file(Kind::Ir, 4)).expect("read back");
    assert_eq!((read.name.as_str(), read.sum), ("Test burst", files::data_sum(&payload)));
    // the other slots are as the demo left them
    assert_eq!(run(pedal.file(Kind::Ir, 0)).expect("slot 0").name, "V30 SM57");

    assert_eq!(run(pedal.rename_file(Kind::Ir, 4, "Renamed IR")).expect("rename"), "Renamed IR");
    assert_eq!(run(pedal.file(Kind::Ir, 4)).expect("read").sum, files::data_sum(&payload));

    run(pedal.delete_file(Kind::Ir, 4)).expect("delete");
    assert_eq!(run(pedal.file(Kind::Ir, 4)).expect("read").name, "");

    // stopping halfway leaves the slot alone
    let stopped = run(pedal.put_file(Kind::Ir, 5, "Never", &payload, |done, _| done < 10));
    assert!(stopped.is_err());
    assert_eq!(run(pedal.file(Kind::Ir, 5)).expect("read").name, "");
}
