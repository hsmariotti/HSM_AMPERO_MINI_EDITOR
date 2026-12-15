// The WebAssembly core (web-core): text and bytes pass through its memory.
'use strict';

const Core = (() => {
  let wasm;
  const utf8 = new TextEncoder(), decode = new TextDecoder();

  async function load(url) {
    const bytes = await (await fetch(url)).arrayBuffer();
    wasm = (await WebAssembly.instantiate(bytes, {})).instance.exports;
  }

  /** Lends `bytes` to the core for one call. */
  function give(bytes, call) {
    const at = wasm.alloc(bytes.length);
    new Uint8Array(wasm.memory.buffer, at, bytes.length).set(bytes);
    const answer = call(at, bytes.length);
    wasm.dealloc(at, bytes.length);
    return answer;
  }

  /** Copies an answer out: 4 bytes of length, then the bytes. */
  function take(at) {
    const length = new DataView(wasm.memory.buffer).getUint32(at, true);
    return new Uint8Array(wasm.memory.buffer, at + 4, length).slice();
  }

  const json = at => JSON.parse(decode.decode(take(at)));

  return {
    load,
    reset: () => wasm.reset(),
    command: line => give(utf8.encode(line), (at, n) => wasm.command(at, n)),
    midiIn: frame => give(frame, (at, n) => wasm.midi_in(at, n)),
    poll: now => wasm.poll(now),
    takeMidi() {
      const all = take(wasm.take_midi()), view = new DataView(all.buffer), frames = [];
      for (let at = 0; at < all.length;) {
        const length = view.getUint32(at, true);
        frames.push(all.subarray(at + 4, at + 4 + length));
        at += 4 + length;
      }
      return frames;
    },
    takeEvents: () => json(wasm.take_events()),
    catalog: bytes => give(bytes, (at, n) => json(wasm.catalog(at, n))),
    backupInfo: text => give(utf8.encode(text), (at, n) => json(wasm.backup_info(at, n))),
    eqText: (band, raw) => decode.decode(take(wasm.eq_text(band, raw))),
  };
})();
