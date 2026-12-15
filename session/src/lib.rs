//! What the editor asks of a pedal, written once for every host.
//!
//! The only thing a host provides is a [`Link`]: MIDI in and out, and the time. On a desktop
//! the link simply blocks, and [`block_on`] runs the futures. In a web page, where nothing may
//! block, the link's futures stay pending until the page has something for them.

mod controller;
mod pedal;

pub use controller::{Controller, Edit, Event, HsmState, Request};
pub use pedal::{Pedal, Restored};

use std::future::Future;
use std::pin::pin;
use std::sync::Arc;
use std::task::{Context, Poll, Wake, Waker};
use std::time::Duration;

#[derive(Debug)]
pub enum Error {
    /// No pedal is connected.
    NotFound,
    /// The system refused or lost the MIDI connection.
    Connection(String),
    /// The pedal did not answer.
    Silent(&'static str),
    /// The pedal answered something this editor does not accept.
    Refused(&'static str),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::NotFound => write!(f, "no Ampero Mini found on USB"),
            Error::Connection(why) => write!(f, "MIDI connection failed: {why}"),
            Error::Silent(what) => write!(f, "the pedal did not answer ({what})"),
            Error::Refused(what) => write!(f, "{what}"),
        }
    }
}

impl std::error::Error for Error {}

/// One open connection to a pedal.
pub trait Link {
    fn send(&mut self, message: &[u8]) -> Result<(), Error>;
    /// The next SysEx frame from the pedal, or `None` once `timeout` has passed.
    fn receive(&mut self, timeout: Duration) -> impl Future<Output = Result<Option<Vec<u8>>, Error>>;
    fn sleep(&mut self, duration: Duration) -> impl Future<Output = ()>;
    /// Time since an arbitrary start; it never goes back.
    fn now(&self) -> Duration;
}

/// Runs a future whose link blocks inside: it is never left waiting.
pub fn block_on<F: Future>(future: F) -> F::Output {
    struct Nothing;
    impl Wake for Nothing {
        fn wake(self: Arc<Self>) {}
    }
    let waker = Waker::from(Arc::new(Nothing));
    let mut context = Context::from_waker(&waker);
    let mut future = pin!(future);
    loop {
        if let Poll::Ready(value) = future.as_mut().poll(&mut context) {
            return value;
        }
        std::thread::yield_now();
    }
}
