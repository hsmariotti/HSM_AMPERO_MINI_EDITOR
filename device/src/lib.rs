//! USB MIDI from a computer: the real pedal through the system's driver, or the simulated one.
//! Both block while they wait, so `block_on` runs the conversation straight through.

mod midi;
mod sim;

pub use hsm_session::{block_on, Error, Link, Restored};
pub use midi::{MidiPorts, MidiTransport};
pub use sim::SimTransport;

use std::time::{Duration, Instant};

pub type Pedal = hsm_session::Pedal<Blocking>;

pub trait Transport: Send {
    fn send(&mut self, message: &[u8]) -> Result<(), Error>;
    /// The next SysEx frame from the pedal, or `None` once `timeout` has passed.
    fn receive(&mut self, timeout: Duration) -> Result<Option<Vec<u8>>, Error>;
}

/// A transport as the shared conversation sees it.
pub struct Blocking {
    transport: Box<dyn Transport>,
    start: Instant,
}

impl Blocking {
    pub fn new(transport: impl Transport + 'static) -> Blocking {
        Blocking { transport: Box::new(transport), start: Instant::now() }
    }
}

impl Link for Blocking {
    fn send(&mut self, message: &[u8]) -> Result<(), Error> {
        self.transport.send(message)
    }

    async fn receive(&mut self, timeout: Duration) -> Result<Option<Vec<u8>>, Error> {
        self.transport.receive(timeout)
    }

    async fn sleep(&mut self, duration: Duration) {
        std::thread::sleep(duration);
    }

    fn now(&self) -> Duration {
        self.start.elapsed()
    }
}
