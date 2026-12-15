'use strict';
// Turns a WAV file into what the pedal keeps for a cabinet IR: 1024 samples at 44.1 kHz, as
// 32-bit integers with 8 388 608 for full scale. The shape follows the pedal's own cabinets
// (read from the firmware that ships with it): the loudest sample sits a few samples from the
// start and is 0.9886 (-0.1 dBFS), and nothing is left running at the end.

const IR = (() => {
  const TAPS = 1024;
  const RATE = 44100;
  const FULL = 8388608;
  /** -0.1 dBFS, where the pedal's own IRs peak. */
  const PEAK = 0.98855;
  /** Samples kept before the loudest one. */
  const LEAD = 3;
  /** Samples over which the end fades out. */
  const FADE = 96;

  const text = (bytes, at, n) => String.fromCharCode(...bytes.subarray(at, at + n));

  /** Reads a WAV (PCM 8/16/24/32-bit or float) as one array of samples per channel. */
  function readWav(bytes) {
    if (bytes.length < 44 || text(bytes, 0, 4) !== 'RIFF' || text(bytes, 8, 4) !== 'WAVE') {
      throw new Error('This is not a WAV file.');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = 12, fmt = null, data = null;
    while (at + 8 <= bytes.length) {
      const id = text(bytes, at, 4);
      const size = view.getUint32(at + 4, true);
      const body = at + 8;
      if (id === 'fmt ' && size >= 16) {
        fmt = { format: view.getUint16(body, true), channels: view.getUint16(body + 2, true), rate: view.getUint32(body + 4, true), bits: view.getUint16(body + 14, true) };
        // WAVE_FORMAT_EXTENSIBLE keeps the real format in its sub-format
        if (fmt.format === 0xFFFE && size >= 26) fmt.format = view.getUint16(body + 24, true);
      } else if (id === 'data') {
        data = [body, Math.min(size, bytes.length - body)];
        break;
      }
      at = body + size + (size & 1);
    }
    if (!fmt || !data) throw new Error('This WAV file is damaged: it has no audio.');
    const { format, channels, rate, bits } = fmt;
    const float = format === 3;
    if (!(format === 1 || float) || !channels || !rate) throw new Error('Only plain WAV files work: no compressed audio.');
    const bytesPer = bits / 8;
    if (!(float ? [4, 8] : [1, 2, 3, 4]).includes(bytesPer)) throw new Error(`${bits}-bit WAV files are not supported.`);
    const frames = Math.floor(data[1] / (bytesPer * channels));
    const out = Array.from({ length: channels }, () => new Float32Array(frames));
    for (let i = 0; i < frames; i++) {
      for (let c = 0; c < channels; c++) {
        const o = data[0] + (i * channels + c) * bytesPer;
        let v;
        if (float) v = bytesPer === 4 ? view.getFloat32(o, true) : view.getFloat64(o, true);
        else if (bytesPer === 1) v = (bytes[o] - 128) / 128;
        else if (bytesPer === 2) v = view.getInt16(o, true) / 32768;
        else if (bytesPer === 3) v = ((bytes[o] | bytes[o + 1] << 8 | bytes[o + 2] << 16) << 8 >> 8) / 8388608;
        else v = view.getInt32(o, true) / 2147483648;
        out[c][i] = Number.isFinite(v) ? v : 0;
      }
    }
    return { rate, channels: out, frames, bits, float };
  }

  /** One channel from several: their average (a single one is left as it is). */
  function mix(channels) {
    if (channels.length === 1) return channels[0];
    const out = new Float32Array(channels[0].length);
    for (const channel of channels) for (let i = 0; i < out.length; i++) out[i] += channel[i] / channels.length;
    return out;
  }

  /** Windowed-sinc resampling. The first `limit` output samples are all that is made. */
  function resample(x, from, to, limit = Infinity) {
    if (from === to) return Float32Array.from(x.subarray(0, Math.min(x.length, limit)));
    const ratio = to / from;
    const n = Math.min(Math.ceil(x.length * ratio), limit);
    const cutoff = Math.min(1, ratio);
    const half = 24;
    const reach = half / cutoff;
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / ratio;
      let sum = 0;
      for (let j = Math.max(0, Math.ceil(t - reach)); j <= Math.min(x.length - 1, Math.floor(t + reach)); j++) {
        const d = (t - j) * cutoff;
        const sinc = d === 0 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d);
        sum += x[j] * sinc * (0.5 + 0.5 * Math.cos(Math.PI * d / half)) * cutoff;
      }
      out[i] = sum;
    }
    return out;
  }

  const loudest = x => {
    let at = 0;
    for (let i = 1; i < x.length; i++) if (Math.abs(x[i]) > Math.abs(x[at])) at = i;
    return at;
  };

  /** The name the pedal can show: plain letters and digits, 16 characters. */
  function cleanName(text, fallback = 'IR', extension = true) {
    const plain = String(extension ? String(text).replace(/\.[A-Za-z0-9]{1,5}$/, '') : text).normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^ -~]/g, '_').replace(/\s+/g, ' ').trim();
    return plain.slice(0, 16).trim() || fallback;
  }

  /** The file's bytes as the pedal's IR, with what was done to it, for the screen. */
  function convert(bytes, fileName = 'IR') {
    const wav = readWav(bytes);
    const mono = mix(wav.channels);
    if (!mono.length || mono.every(v => v === 0)) throw new Error('This IR is silent.');
    // keep only what can end up in the result, so a long file is not resampled for nothing
    const ratio = RATE / wav.rate;
    const first = Math.max(0, loudest(mono) - Math.ceil((LEAD + 48) / ratio));
    const last = Math.min(mono.length, first + Math.ceil((TAPS + LEAD + 100) / ratio) + 100);
    const rough = mono.subarray(first, last);
    const fine = resample(rough, wav.rate, RATE);
    const peak = loudest(fine);
    const start = Math.max(0, peak - LEAD);
    const taken = fine.subarray(start, start + TAPS);
    const kept = Float32Array.from({ length: TAPS }, (_, i) => (i < taken.length ? taken[i] : 0));
    const cut = fine.length - start > TAPS;
    // close the end softly, so cutting a long tail does not click
    const from = cut ? TAPS - FADE : Math.max(0, Math.min(TAPS, taken.length) - Math.min(FADE, taken.length));
    for (let i = from; i < TAPS; i++) kept[i] *= 0.5 + 0.5 * Math.cos(Math.PI * (i - from) / (TAPS - from));
    const top = Math.abs(kept[loudest(kept)]);
    const gain = top > 0 ? PEAK / top : 0;
    const samples = Int32Array.from(kept, v => Math.max(-FULL + 1, Math.min(FULL - 1, Math.round(v * gain * FULL))));
    return {
      name: cleanName(fileName),
      samples,
      info: {
        rate: wav.rate, channels: wav.channels.length, bits: wav.bits, float: wav.float,
        seconds: wav.frames / wav.rate, cut, resampled: wav.rate !== RATE, mixed: wav.channels.length > 1,
        gain: 20 * Math.log10(gain),
      },
    };
  }

  /** The samples as the bytes the pedal keeps (little-endian), in hexadecimal. */
  function toHex(samples) {
    const bytes = new Uint8Array(samples.length * 4);
    const view = new DataView(bytes.buffer);
    samples.forEach((v, i) => view.setInt32(i * 4, v, true));
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }

  return { TAPS, RATE, FULL, PEAK, readWav, convert, resample, cleanName, toHex };
})();

if (typeof module !== 'undefined') module.exports = IR;
