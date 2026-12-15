//! The whole device layer against the simulated pedal running a real firmware.
//!
//! ```text
//! AMPERO_SIM_FIRMWARE=/path/to/official-or-HSM.bin|zip cargo test --release -p hsm-device -- --ignored --nocapture
//! ```

use hsm_device::{block_on as run, Blocking, Pedal, SimTransport};
use hsm_proto::backup::Backup;
use hsm_proto::hsm::{Choice, SceneAction};
use hsm_proto::preset::Aim;
use hsm_proto::{edit, Bank};
use std::path::PathBuf;

fn pedal() -> Pedal {
    let firmware = PathBuf::from(std::env::var("AMPERO_SIM_FIRMWARE").expect("set AMPERO_SIM_FIRMWARE"));
    let script = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../sim/pedal_sim.py");
    let transport = SimTransport::start(&script, &firmware).expect("simulator");
    run(Pedal::connect(Blocking::new(transport))).expect("connect")
}

#[test]
#[ignore = "needs a firmware file and takes minutes"]
fn read_edit_save_backup_restore() {
    let mut pedal = pedal();
    let globals = run(pedal.globals()).expect("globals");
    println!("globals: theme {} jack {} input {}", globals.theme(), globals.jack_mode(), globals.input_level());

    run(pedal.select(Bank::User, 7)).expect("select");
    let (preset, bank, patch) = run(pedal.current()).expect("current");
    assert_eq!((bank, patch), (Bank::User, 7));
    println!("current: {preset:?} chain {:?}", preset.chain());
    // the order shown is the saved one, whatever the audio processor answers
    let (reported, ..) = run(pedal.current_as_reported()).expect("as reported");
    assert_eq!(reported.chain(), Some([8, 7, 6, 5, 4, 3, 2, 1, 0]));
    assert_eq!(preset.chain(), run(pedal.stored(Bank::User, 7)).expect("stored").chain());

    // live edits
    run(pedal.command(&edit::block_power(1, true))).unwrap();
    run(pedal.command(&edit::model(2, 160))).unwrap();
    run(pedal.command(&edit::param(2, 160, 0, 33))).unwrap();
    run(pedal.command(&edit::volume(42))).unwrap();
    run(pedal.command(&edit::tempo(150))).unwrap();
    run(pedal.command(&edit::chain_order(&[1, 2, 0, 3, 4, 5, 6, 7, 8]))).unwrap();
    run(pedal.command(&edit::rename(Bank::User, 7, "Editor Test"))).unwrap();
    let (edited, ..) = run(pedal.current()).expect("current after edits");
    assert!(edited.block_on(1));
    assert_eq!(edited.model(2), 160);
    assert_eq!(edited.param(2, 0), 33);
    assert_eq!(edited.volume(), 42);
    assert_eq!(edited.bpm(), 150);
    assert_eq!(edited.name(), "Editor Test");
    assert!(edited.as_bytes()[15..24].iter().all(|b| *b == 0), "no tail of the old name");

    run(pedal.reorder(Bank::User, 7, [1, 2, 0, 3, 4, 5, 6, 7, 8])).unwrap();
    assert_eq!(run(pedal.current()).unwrap().0.chain(), Some([1, 2, 0, 3, 4, 5, 6, 7, 8]), "unsaved order");
    run(pedal.save(7)).expect("save");
    let saved = run(pedal.stored(Bank::User, 7)).expect("stored");
    assert_eq!(saved.name(), "Editor Test");
    assert_eq!(saved.model(2), 160);
    assert_eq!(saved.chain(), Some([1, 2, 0, 3, 4, 5, 6, 7, 8]));
    assert!(run(pedal.stored(Bank::Factory, 7)).unwrap().name() != "Editor Test");

    // HSM STUDIO 1.1: settings and scenes; anything older only gets stock messages
    let hsm = pedal.hsm();
    println!("HSM: {hsm:?}");
    if hsm.is_some() {
        let factory = run(pedal.settings()).expect("settings");
        assert_eq!(factory.get(Choice::Jack), 0);
        let changed = run(pedal.set_option(Choice::Jack, 4)).unwrap();
        assert_eq!(changed.get(Choice::Jack), 4);
        assert_eq!(run(pedal.set_option(Choice::Fs4Function, 2)).unwrap().get(Choice::Fs4Function), 2);
        assert!(run(pedal.set_option(Choice::Jack, 5)).is_err());
        assert_eq!(run(pedal.globals()).unwrap().jack_mode(), 1, "Hotone's editor still sees 1");
        let eq = run(pedal.equaliser()).expect("eq");
        assert!(!eq.on);
        assert_eq!(run(pedal.set_equaliser(Some(1), 118)).unwrap().bands[1].value, 118);
        assert_eq!(run(pedal.text(0xA8)).unwrap(), "CTRL 1");
        assert_eq!(run(pedal.text(0xC9)).unwrap(), "Gold");

        run(pedal.select(Bank::User, 7)).unwrap();
        let scenes = run(pedal.scene(SceneAction::Go(1))).expect("new scene");
        assert_eq!((scenes.current, scenes.present, scenes.preset), (1, 3, 7));
        run(pedal.command(&edit::param(2, 160, 0, 80))).unwrap();
        run(pedal.scene(SceneAction::Name(1, 7))).unwrap();
        run(pedal.scene(SceneAction::Colour(1, 3))).unwrap();
        run(pedal.save(7)).unwrap();
        let stored = run(pedal.slot_scenes(7)).unwrap().expect("scenes in slot 7");
        assert!(stored.has_more_than_base() && stored.values().is_some());
    }

    // backup, damage two slots, restore them
    run(pedal.select(Bank::User, 3)).unwrap();
    let backup = run(pedal.backup(|_| true)).expect("backup");
    assert_eq!(backup.presets.len(), 99);
    assert_eq!(backup.presets[7], saved);
    let text = backup.to_text();
    let loaded = Backup::from_text(&text).expect("backup file");
    assert_eq!(loaded, backup);

    let mut wrong = loaded.presets[20].clone();
    wrong.set_name("WRONG");
    run(pedal.write(&wrong, 7)).expect("write");
    if hsm.is_some() {
        assert_eq!(run(pedal.slot_scenes(7)).unwrap(), None, "an import drops the scenes");
    }
    assert_eq!(run(pedal.stored(Bank::User, 7)).unwrap().name(), "WRONG");
    run(pedal.select(Bank::User, 3)).unwrap();

    let restored = run(pedal.restore(&loaded.presets[7..9], &loaded.scenes, |_| true)).expect("restore");
    assert_eq!(restored.written, 2);
    assert!(restored.different.is_empty(), "differences in {:?}", restored.different);
    assert_eq!(run(pedal.stored(Bank::User, 7)).unwrap().name(), "Editor Test");
    if hsm.is_some() {
        assert_eq!((restored.scenes, restored.scenes_left_out), (1, 0));
        let back = run(pedal.slot_scenes(7)).unwrap().expect("scenes back");
        assert!(back.same(&loaded.scenes[&7]));
        run(pedal.select(Bank::User, 7)).unwrap();
        let scenes = run(pedal.scenes()).unwrap();
        assert_eq!((scenes.present, scenes.names[1], scenes.colours[1]), (3, 7, 3));
        run(pedal.scene(SceneAction::Go(1))).unwrap();
        assert_eq!(run(pedal.current()).unwrap().0.param(2, 0), 80, "scene 2 sounds its own way");
        run(pedal.scene(SceneAction::Go(0))).unwrap();
        assert_eq!(run(pedal.current()).unwrap().0.param(2, 0), 33);
        run(pedal.select(Bank::User, 3)).unwrap();
    }
    let (_, bank, patch) = run(pedal.current()).unwrap();
    assert_eq!((bank, patch), (Bank::User, 3), "the selection comes back");
}

/// With Sync on, a RATE or a TIME is one of eleven steps: the note's place times 10 for a rate and 398 for a
/// time (`web/notes.js` says the same). The note's place alone is rounded down to the first step, 1/1.
/// Run it on HSM STUDIO: on Hotone's own file the simulator, which has no audio processor to answer, stops
/// at the Sync switch ("instruction limit reached").
#[test]
#[ignore = "needs an HSM STUDIO firmware file"]
fn a_synced_rate_or_time_is_kept_in_steps() {
    let mut pedal = pedal();
    // (block, model, the value that follows the Sync, the Sync, its step, what the pedal puts when Sync goes on or off)
    for (block, code, follower, sync, step, on, off) in [(0usize, 128u16, 1u8, 3u8, 10u16, 40u16, 20u16), (7, 0, 2, 3, 398, 1592, 430)] {
        run(pedal.command(&edit::model(block, code))).unwrap();
        let read = |pedal: &mut Pedal| run(pedal.current_as_reported()).unwrap().0.param(block, follower as usize);
        run(pedal.command(&edit::param(block, code, sync, 1))).unwrap();
        assert_eq!(read(&mut pedal), on, "Sync on puts a quarter note ({code})");
        for note in 0..=10u16 {
            run(pedal.command(&edit::param(block, code, follower, note * step))).unwrap();
            assert_eq!(read(&mut pedal), note * step, "note {note} of model {code}");
        }
        // the number of the note alone is not a step: it falls to 1/1
        run(pedal.command(&edit::param(block, code, follower, 4))).unwrap();
        assert_eq!(read(&mut pedal), 0, "4 is rounded down to the first step");
        run(pedal.command(&edit::param(block, code, sync, 0))).unwrap();
        assert_eq!(read(&mut pedal), off, "Sync off puts the model's own value ({code})");
    }
}

/// The CTRL switches, the quick access knobs and the expression pedal: edits sent as the official editor sends them
/// must come back in the preset record, and survive a save.
#[test]
#[ignore = "needs a firmware file"]
fn ctrl_knobs_and_expression_edits_reach_the_preset() {
    let mut pedal = pedal();
    run(pedal.select(Bank::User, 7)).unwrap();
    let read = |pedal: &mut Pedal| run(pedal.current_as_reported()).unwrap().0;
    let before = read(&mut pedal);

    // CTRL 1 and CTRL 3 turn the delay, CTRL 2 turns FX3
    run(pedal.command(&edit::ctrl_blocks(7, 0b101))).unwrap();
    run(pedal.command(&edit::ctrl_blocks(6, 0b010))).unwrap();
    let p = read(&mut pedal);
    assert_eq!((p.ctrl_blocks()[7], p.ctrl_blocks()[6], p.ctrl_blocks()[0]), (5, 2, before.ctrl_blocks()[0]));

    // knob 2 on the amplifier's parameter 2, knob 3 on the tempo, knob 1 off. The amplifier's code is above 127.
    run(pedal.command(&edit::model(2, 195))).unwrap();
    let amp = read(&mut pedal).model(2);
    assert_eq!(amp, 195);
    let aim = Aim { module: 5, effect: amp, param: 2 };
    run(pedal.command(&edit::knob(1, aim))).unwrap();
    run(pedal.command(&edit::knob(2, Aim { module: 1, effect: 0, param: 0 }))).unwrap();
    let p = read(&mut pedal);
    assert_eq!(p.knob(1), aim, "knob 2");
    assert_eq!(p.knob(2).module, 1, "knob 3 is the tempo");
    // a knob always follows the model loaded in its block, whatever the message says
    run(pedal.command(&edit::knob(0, Aim { module: 5, effect: 160, param: 1 }))).unwrap();
    assert_eq!(read(&mut pedal).knob(0), Aim { module: 5, effect: amp, param: 1 }, "the model that is loaded");

    // the expression pedal of the jack (the second): target 1 on the delay's parameter 1, then its range
    let delay = p.model(7);
    let target = Aim { module: 8, effect: delay, param: 1 };
    run(pedal.command(&edit::expression_aim(1, 0, target))).unwrap();
    run(pedal.command(&edit::expression_range(1, 0, 0, 20))).unwrap();
    run(pedal.command(&edit::expression_range(1, 0, 1, 90))).unwrap();
    run(pedal.command(&edit::expression_range(1, 0, 2, 1))).unwrap();
    let p = read(&mut pedal);
    let e = p.expression(1, 0);
    assert_eq!((e.aim, e.min, e.max, e.curve), (target, 20, 90, 1), "target 1 of the jack's pedal");
    // a model whose code does not fit in seven bits
    let high = Aim { module: 3, effect: 195, param: 2 };
    run(pedal.command(&edit::expression_aim(1, 2, high))).unwrap();
    assert_eq!(read(&mut pedal).expression(1, 2).aim, high, "a code above 127");
    // a target that names a model other than the one loaded (it keeps what it was told)
    run(pedal.command(&edit::expression_aim(1, 3, Aim { module: 3, effect: 160, param: 1 }))).unwrap();
    assert_eq!(read(&mut pedal).expression(1, 3).aim, Aim { module: 3, effect: 160, param: 1 });
    run(pedal.command(&edit::expression_aim(1, 3, Aim::default()))).unwrap();
    // the other targets and the first pedal did not move
    assert_eq!(p.expression(1, 1), before.expression(1, 1));
    assert_eq!(p.expression(0, 0), before.expression(0, 0));
    // target 2 off: module 0
    run(pedal.command(&edit::expression_aim(1, 1, Aim::default()))).unwrap();
    assert_eq!(read(&mut pedal).expression(1, 1).aim.module, 0);

    // the pedal as the volume, and back
    run(pedal.command(&edit::pedal_use(1, true))).unwrap();
    assert_eq!(read(&mut pedal).pedal_use(1), 0);
    run(pedal.command(&edit::pedal_use(1, false))).unwrap();
    assert_eq!(read(&mut pedal).pedal_use(1), 1);

    // saved with the preset
    run(pedal.save(7)).unwrap();
    let saved = run(pedal.stored(Bank::User, 7)).unwrap();
    assert_eq!((saved.ctrl_blocks()[7], saved.ctrl_blocks()[6]), (5, 2));
    assert_eq!(saved.knob(1), aim);
    let e = saved.expression(1, 0);
    assert_eq!((e.aim, e.min, e.max, e.curve), (target, 20, 90, 1));
}
