'use strict';
// node web/check_ir.js: the IR conversion on made-up WAV files.
const IR = require('./ir.js');

let failures = 0;
const check = (ok, what) => { if (!ok) { failures++; console.log('FAIL', what); } };

/** A WAV file from channels of samples between -1 and 1. */
function wav(channels, rate, bits, float = false) {
  const per = bits / 8, frames = channels[0].length;
  const size = frames * channels.length * per;
  const out = new Uint8Array(44 + size), view = new DataView(out.buffer);
  const put = (o, s) => [...s].forEach((c, i) => { out[o + i] = c.charCodeAt(0); });
  put(0, 'RIFF'); view.setUint32(4, 36 + size, true); put(8, 'WAVE'); put(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, float ? 3 : 1, true); view.setUint16(22, channels.length, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * channels.length * per, true);
  view.setUint16(32, channels.length * per, true); view.setUint16(34, bits, true);
  put(36, 'data'); view.setUint32(40, size, true);
  for (let i = 0; i < frames; i++) channels.forEach((ch, c) => {
    const o = 44 + (i * channels.length + c) * per, v = ch[i];
    if (float) view.setFloat32(o, v, true);
    else if (bits === 16) view.setInt16(o, Math.round(v * 32767), true);
    else if (bits === 24) { const n = Math.round(v * 8388607); out[o] = n & 255; out[o + 1] = (n >> 8) & 255; out[o + 2] = (n >> 16) & 255; }
  });
  return out;
}

/** A burst that starts after `lead` samples and dies away with time constant `tau` seconds. */
const burst = (rate, seconds, lead, tau) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => (i < lead ? 0 : Math.exp(-(i - lead) / (rate * tau)) * (i % 2 ? 0.9 : 1)));

// 48 kHz, mono, 24 bits, 0.5 s, starting 100 samples in
const a = IR.convert(wav([burst(48000, 0.5, 100, 0.004)], 48000, 24), 'My Cab (SM57).wav');
check(a.samples.length === 1024, 'always 1024 samples');
const peak = Math.max(...a.samples.map(Math.abs));
check(Math.abs(peak - Math.round(IR.PEAK * IR.FULL)) <= 1, `peak is -0.1 dBFS (got ${peak / IR.FULL})`);
const at = a.samples.findIndex(v => Math.abs(v) === peak);
check(at >= 2 && at <= 4, `the peak sits near the start (at ${at})`);
check(a.samples[1023] === 0 || Math.abs(a.samples[1023]) < 2000, 'the end has faded out');
check(a.name === 'My Cab (SM57)', `the name loses its extension (got ${a.name})`);
check(a.info.resampled && !a.info.mixed && a.info.cut, 'it was resampled and cut');
// resampling keeps the decay: 5 ms after the peak the burst is exp(-5/4) down (the 0.9 alternation averages out)
const lag = Math.round(0.005 * IR.RATE);
const ratio = Math.abs(a.samples[at + lag] + a.samples[at + lag + 1]) / Math.abs(a.samples[at] + a.samples[at + 1]);
check(Math.abs(ratio - Math.exp(-0.005 / 0.004)) < 0.06, `the decay time is kept (ratio ${ratio.toFixed(3)})`);

// the same thing at 44.1 kHz, stereo with the same signal in both: unchanged by mixing, nothing resampled
const mono = burst(44100, 0.02, 10, 0.004);
const b = IR.convert(wav([mono, mono], 44100, 16), 'x.wav');
const c = IR.convert(wav([mono], 44100, 16), 'x.wav');
check(b.info.mixed && !b.info.resampled && !b.info.cut, 'stereo is mixed, 44.1 kHz is left alone, a short IR is not cut');
check(b.samples.every((v, i) => v === c.samples[i]), 'two identical channels give the mono result');
check(b.samples[1023] === 0, 'a short IR ends in silence');

// float, 96 kHz
const d = IR.convert(wav([burst(96000, 0.2, 50, 0.002)], 96000, 32, true), 'f.wav');
check(d.samples.length === 1024 && Math.max(...d.samples.map(Math.abs)) >= IR.PEAK * IR.FULL - 1, '96 kHz float works');

// a negative main peak keeps its polarity
const e = IR.convert(wav([burst(48000, 0.1, 20, 0.003).map(v => -v)], 48000, 24), 'neg.wav');
check(Math.min(...e.samples) < 0 && Math.max(...e.samples) < Math.abs(Math.min(...e.samples)), 'polarity is kept');

// errors say what is wrong
const fails = (bytes, word) => { try { IR.convert(bytes, 'x'); return false; } catch (error) { return error.message.includes(word); } };
check(fails(new Uint8Array(100), 'not a WAV'), 'a file that is not a WAV');
check(fails(wav([new Float32Array(100)], 48000, 16), 'silent'), 'a silent IR');
check(fails(wav([Float32Array.from([1, 0, 0])], 48000, 16).subarray(0, 30), 'not a WAV'), 'a cut-off file');

// names
check(IR.cleanName('Fender Twin - Mic 1 (close).wav') === 'Fender Twin - Mi', 'names are cut to 16');
check(IR.cleanName('Café テスト.wav') === 'Cafe ___', 'accents and other scripts');
check(IR.cleanName('   .wav') === 'IR', 'nothing left: IR');

// the bytes sent
const hex = IR.toHex(Int32Array.from([1, -2, 0x00800000]));
check(hex === '01000000' + 'feffffff' + '00008000', `little-endian words (${hex})`);
check(IR.toHex(a.samples).length === 8192, '4096 bytes as 8192 digits');

console.log(failures ? `${failures} failures` : 'IR conversion: all checks passed');
process.exit(failures ? 1 : 0);
