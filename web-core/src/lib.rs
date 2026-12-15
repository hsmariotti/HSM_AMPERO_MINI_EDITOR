//! The editor's core inside a web page, compiled to WebAssembly without any generated glue.
//!
//! The page owns the MIDI ports and the clock. It hands in text commands and the frames that
//! arrive, calls `poll`, and collects the frames to send and the events (as JSON). Nothing
//! here ever blocks: the shared conversation runs as one future, advanced by `poll`.
//!
//! Buffers that come out of an export start with their length (4 bytes, little endian) and
//! stay valid until the next call.

mod command;
mod json;

use hsm_proto::backup::Backup;
use hsm_proto::catalog::Catalog;
use hsm_session::{Controller, Error, Link, Request};
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::future::{poll_fn, Future};
use std::pin::Pin;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::task::{Context, Poll, Waker};
use std::time::Duration;

/// What the page and the running conversation pass each other.
#[derive(Default)]
struct Shared {
    /// The page's clock, in milliseconds, as of the last call.
    now: Cell<u64>,
    /// The next moment the conversation wants to be polled.
    wake: Cell<Option<u64>>,
    frames: RefCell<VecDeque<Vec<u8>>>,
    requests: RefCell<VecDeque<Request>>,
    send: RefCell<Vec<Vec<u8>>>,
    events: RefCell<Vec<String>>,
    cancel: Arc<AtomicBool>,
}

impl Shared {
    fn wake_at(&self, moment: u64) {
        self.wake.set(Some(self.wake.get().map_or(moment, |w| w.min(moment))));
    }

    fn after(&self, duration: Duration) -> u64 {
        self.now.get() + duration.as_micros().div_ceil(1000) as u64
    }
}

struct WebLink(Rc<Shared>);

impl Link for WebLink {
    fn send(&mut self, message: &[u8]) -> Result<(), Error> {
        self.0.send.borrow_mut().push(message.to_vec());
        Ok(())
    }

    fn receive(&mut self, timeout: Duration) -> impl Future<Output = Result<Option<Vec<u8>>, Error>> {
        let shared = self.0.clone();
        let deadline = shared.after(timeout);
        poll_fn(move |_| {
            if let Some(frame) = shared.frames.borrow_mut().pop_front() {
                return Poll::Ready(Ok(Some(frame)));
            }
            if shared.now.get() >= deadline {
                return Poll::Ready(Ok(None));
            }
            shared.wake_at(deadline);
            Poll::Pending
        })
    }

    fn sleep(&mut self, duration: Duration) -> impl Future<Output = ()> {
        let shared = self.0.clone();
        let deadline = shared.after(duration);
        poll_fn(move |_| {
            if shared.now.get() >= deadline {
                return Poll::Ready(());
            }
            shared.wake_at(deadline);
            Poll::Pending
        })
    }

    fn now(&self) -> Duration {
        Duration::from_millis(self.0.now.get())
    }
}

/// The conversation: wait for something to do, do it, for ever.
async fn run(shared: Rc<Shared>) {
    let open = {
        let shared = shared.clone();
        move || {
            shared.frames.borrow_mut().clear();
            Ok(WebLink(shared.clone()))
        }
    };
    let emit = {
        let shared = shared.clone();
        move |event| shared.events.borrow_mut().push(json::event(&event))
    };
    let mut controller = Controller::new(open, emit, shared.cancel.clone());
    loop {
        let deadline = shared.after(controller.wait());
        let mut waited = false;
        let queue = poll_fn(|_| {
            let mut requests = shared.requests.borrow_mut();
            // always give the page a turn before going on by ourselves
            if !requests.is_empty() || (waited && shared.now.get() >= deadline) {
                return Poll::Ready(std::mem::take(&mut *requests));
            }
            waited = true;
            shared.wake_at(deadline);
            Poll::Pending
        })
        .await;
        controller.step(queue).await;
    }
}

struct App {
    shared: Rc<Shared>,
    task: Pin<Box<dyn Future<Output = ()>>>,
}

impl App {
    fn new() -> App {
        let shared = Rc::new(Shared::default());
        App { task: Box::pin(run(shared.clone())), shared }
    }
}

thread_local! {
    static APP: RefCell<App> = RefCell::new(App::new());
    static OUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static CATALOG: RefCell<Catalog> = RefCell::new(Catalog::default());
}

/// Puts `bytes` where the page can read them, behind their length.
fn out(bytes: &[u8]) -> *const u8 {
    OUT.with_borrow_mut(|buffer| {
        buffer.clear();
        buffer.extend((bytes.len() as u32).to_le_bytes());
        buffer.extend(bytes);
        buffer.as_ptr()
    })
}

/// # Safety
/// `pointer` and `length` describe a buffer obtained from `alloc` and filled by the page.
unsafe fn input<'a>(pointer: *const u8, length: usize) -> &'a [u8] {
    if length == 0 {
        &[]
    } else {
        std::slice::from_raw_parts(pointer, length)
    }
}

/// # Safety
/// As `input`.
unsafe fn text<'a>(pointer: *const u8, length: usize) -> &'a str {
    std::str::from_utf8(input(pointer, length)).unwrap_or("")
}

#[no_mangle]
pub extern "C" fn alloc(length: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; length].into_boxed_slice()) as *mut u8
}

/// # Safety
/// `pointer` and `length` come from one `alloc`, not released before.
#[no_mangle]
pub unsafe extern "C" fn dealloc(pointer: *mut u8, length: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(pointer, length)));
}

/// Forgets the connection and everything waiting: the page starts over.
#[no_mangle]
pub extern "C" fn reset() {
    APP.with_borrow_mut(|app| *app = App::new());
}

/// # Safety
/// The buffer is valid (see `input`).
#[no_mangle]
pub unsafe extern "C" fn command(pointer: *const u8, length: usize) {
    let line = text(pointer, length);
    APP.with_borrow(|app| {
        if line == "cancel" {
            app.shared.cancel.store(true, Ordering::Relaxed);
        } else if let Some(request) = command::parse(line) {
            app.shared.requests.borrow_mut().push_back(request);
        }
    });
}

/// A SysEx frame arrived from the pedal.
///
/// # Safety
/// The buffer is valid (see `input`).
#[no_mangle]
pub unsafe extern "C" fn midi_in(pointer: *const u8, length: usize) {
    let frame = input(pointer, length).to_vec();
    APP.with_borrow(|app| app.shared.frames.borrow_mut().push_back(frame));
}

/// Advances the conversation. Returns in how many milliseconds to call again (-1: only when
/// something arrives).
#[no_mangle]
pub extern "C" fn poll(now: f64) -> f64 {
    APP.with_borrow_mut(|app| {
        app.shared.now.set(app.shared.now.get().max(now as u64));
        app.shared.wake.set(None);
        let mut context = Context::from_waker(Waker::noop());
        let _ = app.task.as_mut().poll(&mut context);
        app.shared.wake.get().map_or(-1.0, |wake| wake.saturating_sub(app.shared.now.get()) as f64)
    })
}

/// The frames to send, each behind its length (4 bytes).
#[no_mangle]
pub extern "C" fn take_midi() -> *const u8 {
    let frames = APP.with_borrow(|app| std::mem::take(&mut *app.shared.send.borrow_mut()));
    let mut bytes = Vec::new();
    for frame in frames {
        bytes.extend((frame.len() as u32).to_le_bytes());
        bytes.extend(frame);
    }
    out(&bytes)
}

/// The events since the last call, as a JSON array.
#[no_mangle]
pub extern "C" fn take_events() -> *const u8 {
    let events = APP.with_borrow(|app| std::mem::take(&mut *app.shared.events.borrow_mut()));
    out(format!("[{}]", events.join(",")).as_bytes())
}

/// Reads the official editor's effect list and returns it as JSON, one list per block.
///
/// # Safety
/// The buffer is valid (see `input`).
#[no_mangle]
pub unsafe extern "C" fn catalog(pointer: *const u8, length: usize) -> *const u8 {
    let parsed = Catalog::parse(&String::from_utf8_lossy(input(pointer, length)));
    let answer = if parsed.is_empty() { "null".to_string() } else { json::catalog(&parsed) };
    CATALOG.set(parsed);
    out(answer.as_bytes())
}

/// What a backup file holds, or why it cannot be used.
///
/// # Safety
/// The buffer is valid (see `input`).
#[no_mangle]
pub unsafe extern "C" fn backup_info(pointer: *const u8, length: usize) -> *const u8 {
    let answer = match Backup::from_text(text(pointer, length)) {
        Ok(backup) => json::backup(&backup),
        Err(why) => format!("{{\"error\":{}}}", json::string(&why)),
    };
    out(answer.as_bytes())
}

/// What the raw value of equaliser band `index` means.
#[no_mangle]
pub extern "C" fn eq_text(index: usize, raw: f64) -> *const u8 {
    out(hsm_proto::hsm::eq_text(index, raw).as_bytes())
}
