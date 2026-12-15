//! The simulated pedal: `sim/pedal_sim.py` running a real firmware image in an emulator.
//! It is for development: it needs Python, clang and objdump, and it is slow.

use crate::{Error, Transport};
use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::time::Duration;

pub struct SimTransport {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    frames: VecDeque<Vec<u8>>,
}

fn failed(error: impl std::fmt::Display) -> Error {
    Error::Connection(format!("simulator: {error}"))
}

impl SimTransport {
    pub fn start(script: &Path, firmware: &Path) -> Result<SimTransport, Error> {
        let mut child = Command::new("python3")
            .arg("-I")
            .arg("-B")
            .arg(script)
            .arg(firmware)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(failed)?;
        let input = child.stdin.take().expect("piped");
        let output = BufReader::new(child.stdout.take().expect("piped"));
        let mut sim = SimTransport { child, input, output, frames: VecDeque::new() };
        if sim.line()? != "ready" {
            return Err(failed("did not start"));
        }
        Ok(sim)
    }

    fn line(&mut self) -> Result<String, Error> {
        let mut line = String::new();
        if self.output.read_line(&mut line).map_err(failed)? == 0 {
            return Err(failed("stopped"));
        }
        Ok(line.trim().to_string())
    }
}

impl Transport for SimTransport {
    fn send(&mut self, message: &[u8]) -> Result<(), Error> {
        let hex: String = message.iter().map(|b| format!("{b:02x}")).collect();
        writeln!(self.input, "{hex}").map_err(failed)?;
        self.input.flush().map_err(failed)?;
        loop {
            let line = self.line()?;
            if line == "ok" {
                return Ok(());
            }
            if line.starts_with("error") {
                return Err(failed(line));
            }
            let frame = (0..line.len() / 2)
                .map(|i| u8::from_str_radix(&line[2 * i..2 * i + 2], 16))
                .collect::<Result<Vec<u8>, _>>()
                .map_err(failed)?;
            self.frames.push_back(frame);
        }
    }

    /// Everything the pedal had to say arrived while sending, so there is nothing to wait for.
    fn receive(&mut self, _timeout: Duration) -> Result<Option<Vec<u8>>, Error> {
        Ok(self.frames.pop_front())
    }
}

impl Drop for SimTransport {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
