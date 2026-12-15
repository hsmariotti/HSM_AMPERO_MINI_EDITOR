//! Finds out where a bulk preset write stops, if it does. It reads one user preset and sends the
//! very same bytes back to the same slot, one message at a time, printing when each answer
//! arrives. If the pedal goes quiet, the last line says after which message.
//!
//! Without `--write` it only reads. With `--no-end` it sends the start and the data packets but
//! never the end, which is the message that makes the pedal apply and save the preset: nothing
//! is stored then, whatever happens.
//!
//! ```text
//! cargo run --release -p hsm-device --example write_probe -- <slot 0 to 98> [--write]
//!     [--packet NIBBLES] [--pace MILLISECONDS] [--wait SECONDS] [--no-end]
//! AMPERO_SIM_FIRMWARE=<firmware.bin> ...   (the simulated pedal instead of the real one)
//! ```

use hsm_device::{MidiTransport, SimTransport, Transport};
use hsm_proto::nibble;
use hsm_proto::sysex::{addr, decode, encode, Message, REQUEST, SEND};
use hsm_proto::transfer::{Download, Source, Step};
use hsm_proto::{patch_label, Bank};
use std::path::PathBuf;
use std::time::{Duration, Instant};

fn open() -> Result<Box<dyn Transport>, Box<dyn std::error::Error>> {
    match std::env::var("AMPERO_SIM_FIRMWARE") {
        Ok(firmware) => {
            let script = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../sim/pedal_sim.py");
            Ok(Box::new(SimTransport::start(&script, &PathBuf::from(firmware))?))
        }
        Err(_) => Ok(Box::new(MidiTransport::open()?)),
    }
}

fn number(args: &[String], flag: &str, default: u64) -> u64 {
    args.iter().position(|a| a == flag).and_then(|i| args.get(i + 1)).and_then(|v| v.parse().ok()).unwrap_or(default)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let patch: u8 = args.first().ok_or("give the slot, 0 to 98")?.parse()?;
    let write = args.iter().any(|a| a == "--write");
    let no_end = args.iter().any(|a| a == "--no-end");
    let packet = number(&args, "--packet", 192) as usize;
    let pace = Duration::from_millis(number(&args, "--pace", 0));
    let wait = Duration::from_secs(number(&args, "--wait", 20));
    let mut link = open()?;
    let start = Instant::now();
    let stamp = |what: &str| println!("{:>8.3}s  {what}", start.elapsed().as_secs_f64());

    // read the slot
    let mut download = Download::new(Source::Stored(Bank::User, patch));
    link.send(&download.first())?;
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut preset = loop {
        let left = deadline.saturating_duration_since(Instant::now());
        let Some(frame) = link.receive(left.max(Duration::from_millis(1)))? else {
            return Err("the pedal did not send the preset".into());
        };
        match download.feed(&frame) {
            Step::Ignored => {}
            Step::Reply(next) => link.send(&next)?,
            Step::Done(preset) => break preset,
            Step::Failed(why) => return Err(why.into()),
        }
    };
    stamp(&format!("read {} \"{}\"", patch_label(Bank::User, patch), preset.name()));
    if !write {
        println!("(read only: add --write to send it back to the same slot)");
        return Ok(());
    }

    // the same bytes back, built by hand so that the size of a packet can be varied
    preset.move_to_user_slot(patch);
    let payload = nibble::seal(preset.as_bytes());
    let id = [Bank::User as u8, patch];
    let total = payload.len();
    let count = total.div_ceil(packet);
    let family = addr::STORED_TRANSFER;
    let mut messages = vec![encode(
        SEND,
        family + addr::START,
        &[id[0], id[1], (total / 128) as u8, (total % 128) as u8, (packet / 128) as u8, (packet % 128) as u8],
    )];
    for (n, chunk) in payload.chunks(packet).enumerate() {
        let mut data = vec![id[0], id[1], (n / 128) as u8, (n % 128) as u8];
        data.extend_from_slice(chunk);
        messages.push(encode(SEND, family + addr::DATA, &data));
    }
    if !no_end {
        messages.push(encode(SEND, family + addr::END, &[id[0], id[1], (count / 128) as u8, (count % 128) as u8]));
    }
    println!("{total} nibbles in {count} packets of {packet}; {} messages, longest {} bytes", messages.len(), messages.iter().map(Vec::len).max().unwrap_or(0));

    for (index, message) in messages.iter().enumerate() {
        std::thread::sleep(pace);
        link.send(message)?;
        let what = if index == 0 { "start".to_string() } else if index <= count { format!("packet {}", index - 1) } else { "end".into() };
        stamp(&format!("sent {what} ({} bytes)", message.len()));
        let expected = match index {
            0 => family + addr::START_ACK,
            i if i <= count => family + addr::DATA_ACK,
            _ => family + addr::END_ACK,
        };
        let limit = Instant::now() + wait;
        let mut answered = false;
        while !answered {
            let left = limit.saturating_duration_since(Instant::now());
            if left.is_zero() {
                break;
            }
            match link.receive(left)? {
                Some(frame) => {
                    if let Some(Message { command: SEND, address, data }) = decode(&frame) {
                        if address == expected {
                            answered = true;
                            let ok = data.get(4).copied().or(data.get(2).copied());
                            stamp(&format!("  answer 0x{address:x}, status {ok:?}"));
                        } else {
                            stamp(&format!("  other message 0x{address:x}, {} bytes", frame.len()));
                        }
                    }
                }
                None => break,
            }
        }
        if !answered {
            stamp(&format!("NO ANSWER within {} s after {what}", wait.as_secs()));
            break;
        }
    }

    // is the main loop alive afterwards?
    std::thread::sleep(Duration::from_millis(500));
    link.send(&encode(REQUEST, addr::CURRENT, &[]))?;
    match link.receive(Duration::from_secs(5))? {
        Some(_) => stamp("the pedal answers a request afterwards"),
        None => stamp("NO ANSWER to a request afterwards"),
    }
    Ok(())
}
