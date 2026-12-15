//! USB MIDI through the system's own driver (CoreMIDI, WinMM or ALSA).

use crate::{Error, Transport};
use midir::{Ignore, MidiInput, MidiInputConnection, MidiOutput, MidiOutputConnection};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError};
use std::time::Duration;

const CLIENT: &str = "HSM Ampero Mini Editor";

/// The open ports: what arrives goes to the callback given to `open`.
pub struct MidiPorts {
    output: MidiOutputConnection,
    // dropping the connection stops the callback, so it lives as long as the ports
    _input: MidiInputConnection<()>,
}

/// The ports with a queue, for a caller that waits for each answer.
pub struct MidiTransport {
    ports: MidiPorts,
    frames: Receiver<Vec<u8>>,
}

fn connection(error: impl std::fmt::Display) -> Error {
    Error::Connection(error.to_string())
}

/// The Mini shows up under its product name; the operating systems decorate it differently.
fn is_pedal(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    name.contains("ampero") && !name.contains("ampero ii")
}

impl MidiPorts {
    /// Finds the pedal and calls `on_frame` with every SysEx message it sends.
    pub fn open(mut on_frame: impl FnMut(Vec<u8>) + Send + 'static) -> Result<MidiPorts, Error> {
        let mut input = MidiInput::new(CLIENT).map_err(connection)?;
        input.ignore(Ignore::None);
        let output = MidiOutput::new(CLIENT).map_err(connection)?;

        let in_port = input
            .ports()
            .into_iter()
            .find(|p| input.port_name(p).is_ok_and(|n| is_pedal(&n)))
            .ok_or(Error::NotFound)?;
        let out_port = output
            .ports()
            .into_iter()
            .find(|p| output.port_name(p).is_ok_and(|n| is_pedal(&n)))
            .ok_or(Error::NotFound)?;

        let mut partial: Vec<u8> = Vec::new();
        let input = input
            .connect(
                &in_port,
                "in",
                move |_stamp, bytes, _| {
                    // some drivers deliver a long SysEx in pieces
                    for &byte in bytes {
                        match byte {
                            0xF0 => partial = vec![byte],
                            0xF8..=0xFF => {} // real-time bytes may interleave
                            _ if !partial.is_empty() => {
                                partial.push(byte);
                                if byte == 0xF7 {
                                    on_frame(std::mem::take(&mut partial));
                                } else if byte >= 0x80 || partial.len() > 4096 {
                                    partial.clear();
                                }
                            }
                            _ => {}
                        }
                    }
                },
                (),
            )
            .map_err(connection)?;
        let output = output.connect(&out_port, "out").map_err(connection)?;
        Ok(MidiPorts { output, _input: input })
    }

    pub fn send(&mut self, message: &[u8]) -> Result<(), Error> {
        self.output.send(message).map_err(connection)
    }
}

impl MidiTransport {
    pub fn open() -> Result<MidiTransport, Error> {
        let (sender, frames) = channel();
        let ports = MidiPorts::open(move |frame| {
            let _ = sender.send(frame);
        })?;
        Ok(MidiTransport { ports, frames })
    }
}

impl Transport for MidiTransport {
    fn send(&mut self, message: &[u8]) -> Result<(), Error> {
        self.ports.send(message)
    }

    fn receive(&mut self, timeout: Duration) -> Result<Option<Vec<u8>>, Error> {
        match self.frames.recv_timeout(timeout) {
            Ok(frame) => Ok(Some(frame)),
            Err(RecvTimeoutError::Timeout) => Ok(None),
            Err(RecvTimeoutError::Disconnected) => Err(Error::Connection("the MIDI port closed".into())),
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn recognises_the_mini_only() {
        assert!(super::is_pedal("Ampero Mini"));
        assert!(super::is_pedal("Ampero Mini:Ampero Mini MIDI 1 24:0"));
        assert!(!super::is_pedal("Ampero II Stomp"));
        assert!(!super::is_pedal("IAC Driver Bus 1"));
    }
}
