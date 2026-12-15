// Where the MIDI goes (the browser's WebMIDI, the desktop app's bridge or, only while
// developing, the simulated pedal) and the loop that moves the core's conversation along.
'use strict';

const DESKTOP = Boolean(window.__TAURI__);
const SIMULATED = ['127.0.0.1', 'localhost'].includes(location.hostname)
  && new URLSearchParams(location.search).has('sim');

/** A clock for the core that stands still while a message is still on its way out, so a
 *  busy computer (or the slow simulator) is not taken for a silent pedal. */
function patientClock() {
  let waiting = 0, since = 0, stood = 0;
  return {
    now: () => (waiting ? since : performance.now()) - stood,
    during(promise) {
      if (!waiting++) since = performance.now();
      return promise.finally(() => { if (!--waiting) stood += performance.now() - since; });
    },
  };
}

const isPedal = name => /ampero/i.test(name) && !/ampero ii/i.test(name);

/** Every opener returns `{ send, close, now? }` and calls `onFrame` with each SysEx. */
async function openWebMidi(onFrame, onLost) {
  if (!navigator.requestMIDIAccess) throw new Error('unsupported');
  let access;
  try {
    access = await navigator.requestMIDIAccess({ sysex: true });
  } catch {
    throw new Error('denied');
  }
  const input = [...access.inputs.values()].find(p => isPedal(p.name));
  const output = [...access.outputs.values()].find(p => isPedal(p.name));
  if (!input || !output) throw new Error('notfound');
  await Promise.all([input.open(), output.open()]);
  input.onmidimessage = e => { if (e.data[0] === 0xF0) onFrame(e.data); };
  access.onstatechange = e => {
    if ((e.port.id === input.id || e.port.id === output.id) && e.port.state === 'disconnected') onLost();
  };
  return {
    send: bytes => output.send(bytes),
    close() { input.onmidimessage = null; access.onstatechange = null; input.close(); output.close(); },
  };
}

async function openDesktop(onFrame, onLost) {
  const { invoke } = window.__TAURI__.core;
  const off = await window.__TAURI__.event.listen('midi-in', e => onFrame(Uint8Array.from(e.payload)));
  try {
    await invoke('midi_open');
  } catch (why) {
    off();
    throw new Error(String(why));
  }
  const clock = patientClock();
  return {
    send: bytes => { clock.during(invoke('midi_send', { bytes: Array.from(bytes) })).catch(onLost); },
    now: clock.now,
    close() { off(); invoke('midi_close'); },
  };
}

async function openSimulator(onFrame) {
  const clock = patientClock();
  let queue = Promise.resolve();
  return {
    send(bytes) {
      const body = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
      // one at a time, in order
      queue = clock.during(queue.then(async () => {
        const answer = await (await fetch('/midi', { method: 'POST', body })).text();
        for (const line of answer.split('\n').filter(Boolean)) {
          onFrame(Uint8Array.from(line.match(/../g), h => parseInt(h, 16)));
        }
      }));
    },
    now: clock.now,
    close() {},
  };
}

const openLink = SIMULATED ? openSimulator : DESKTOP ? openDesktop : openWebMidi;

/** One connection to the pedal. `onEvents` receives what the core has to tell. */
class Session {
  constructor(onEvents) {
    this.onEvents = onEvents;
    this.link = null;
    this.timer = 0;
    // a message to ourselves is not slowed down like a short timer
    this.channel = new MessageChannel();
    this.channel.port1.onmessage = () => { this.posted = false; this.pump(); };
  }

  async connect() {
    this.close();
    Core.reset();
    this.link = await openLink(frame => { Core.midiIn(frame); this.pump(); }, () => this.lost());
    Core.command('connect');
    this.pump();
  }

  command(line) {
    if (!this.link) return;
    Core.command(line);
    this.pump();
  }

  pump() {
    if (!this.link) return;
    if (this.pumping) { this.again = true; return; }
    this.pumping = true;
    do {
      this.again = false;
      const wake = Core.poll(this.link.now ? this.link.now() : performance.now());
      try {
        for (const frame of Core.takeMidi()) this.link.send(frame);
      } catch {
        this.pumping = false;
        return this.lost();
      }
      const events = Core.takeEvents();
      if (events.some(e => e.type === 'disconnected')) this.close();
      else this.schedule(wake);
      if (events.length) this.onEvents(events);
    } while (this.again && this.link);
    this.pumping = false;
  }

  schedule(wake) {
    clearTimeout(this.timer);
    if (wake < 0) return;
    if (wake > 12) this.timer = setTimeout(() => this.pump(), wake);
    else if (!this.posted) { this.posted = true; this.channel.port2.postMessage(0); }
  }

  lost() {
    if (!this.link) return;
    this.close();
    this.onEvents([{ type: 'disconnected', why: 'the pedal was unplugged' }]);
  }

  close() {
    clearTimeout(this.timer);
    const link = this.link;
    this.link = null;
    if (link) link.close();
  }
}
