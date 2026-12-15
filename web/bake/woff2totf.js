// Turns a WOFF2 file into a plain TrueType file, so that the system's text engine can read it.
//   node woff2totf.js in.woff2 out.ttf
// Written from the W3C WOFF2 specification (the glyf/loca/hmtx transforms and brotli); it handles
// what static TrueType-flavoured fonts such as the Noto Sans files in assets/fonts need.
'use strict';
const fs = require('fs');
const zlib = require('zlib');

const KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ',
  'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC',
  'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat',
  'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

function reader(buf, at = 0) {
  const r = {
    at,
    u8: () => buf[r.at++],
    u16: () => { const v = buf.readUInt16BE(r.at); r.at += 2; return v; },
    i16: () => { const v = buf.readInt16BE(r.at); r.at += 2; return v; },
    u32: () => { const v = buf.readUInt32BE(r.at); r.at += 4; return v; },
    base128() {
      let v = 0;
      for (let i = 0; i < 5; i++) {
        const b = r.u8();
        v = v * 128 + (b & 0x7f);
        if (!(b & 0x80)) return v;
      }
      throw new Error('bad UIntBase128');
    },
    u255() {
      const c = r.u8();
      if (c === 253) return r.u16();
      if (c === 255) return r.u8() + 253;
      if (c === 254) return r.u8() + 506;
      return c;
    },
    bytes(n) { const v = buf.subarray(r.at, r.at + n); r.at += n; return v; },
  };
  return r;
}

function decode(file) {
  const head = reader(file);
  if (file.toString('latin1', 0, 4) !== 'wOF2') throw new Error('not a WOFF2 file');
  head.at = 4;
  const flavor = head.u32();
  head.u32();                      // length
  const count = head.u16();
  head.at = 20;
  head.u32();                      // total sfnt size
  const compressed = head.u32();
  head.at = 48;
  const tables = [];
  for (let i = 0; i < count; i++) {
    const flags = head.u8();
    const index = flags & 0x3f, version = flags >> 6;
    const tag = index === 63 ? file.toString('latin1', head.at, (head.at += 4)) : KNOWN[index];
    const orig = head.base128();
    const glyphLike = tag === 'glyf' || tag === 'loca';
    const transformed = glyphLike ? version === 0 : version !== 0;
    const length = transformed ? head.base128() : orig;
    tables.push({ tag, orig, transformed, length, version });
  }
  const blob = zlib.brotliDecompressSync(file.subarray(head.at, head.at + compressed));
  let at = 0;
  for (const t of tables) { t.data = blob.subarray(at, at + t.length); at += t.length; }
  return { flavor, tables };
}

/** The transformed glyf table, back into the glyphs of a normal one: [{ simple, points, ends, composite, bbox }]. */
function glyphs(data, numHMetricsOf) {
  const h = reader(data);
  h.u16(); h.u16();
  const numGlyphs = h.u16(), indexFormat = h.u16();
  const sizes = Array.from({ length: 7 }, () => h.u32());
  const next = size => { const s = reader(data, h.at); s.end = h.at + size; h.at += size; return s; };
  const [nContour, nPoints, flagS, glyphS, compS, bboxS, instrS] = sizes.map(next);
  const bitmapBytes = 4 * Math.ceil(numGlyphs / 32);
  const bitmap = bboxS.bytes(bitmapBytes);
  const out = [];
  const sign = (flag, v) => (flag & 1) ? v : -v;
  for (let g = 0; g < numGlyphs; g++) {
    const n = nContour.i16();
    const explicit = Boolean(bitmap[g >> 3] & (0x80 >> (g & 7)));
    if (n === 0) { out.push({ empty: true }); continue; }
    if (n > 0) {
      const ends = [];
      let total = 0;
      for (let c = 0; c < n; c++) { total += nPoints.u255(); ends.push(total - 1); }
      const flags = Array.from({ length: total }, () => flagS.u8());
      const points = [];
      let x = 0, y = 0;
      for (const f of flags) {
        const flag = f & 0x7f;
        let dx, dy;
        if (flag < 10) { dx = 0; dy = sign(flag, ((flag & 14) << 7) + glyphS.u8()); }
        else if (flag < 20) { dx = sign(flag, (((flag - 10) & 14) << 7) + glyphS.u8()); dy = 0; }
        else if (flag < 84) {
          const b0 = flag - 20, b1 = glyphS.u8();
          dx = sign(flag, 1 + (b0 & 0x30) + (b1 >> 4));
          dy = sign(flag >> 1, 1 + ((b0 & 0x0c) << 2) + (b1 & 0x0f));
        } else if (flag < 120) {
          const b0 = flag - 84, a = glyphS.u8(), b = glyphS.u8();
          dx = sign(flag, 1 + ((b0 / 12 | 0) << 8) + a);
          dy = sign(flag >> 1, 1 + (((b0 % 12) >> 2) << 8) + b);
        } else if (flag < 124) {
          const a = glyphS.u8(), b = glyphS.u8(), c = glyphS.u8();
          dx = sign(flag, (a << 4) + (b >> 4));
          dy = sign(flag >> 1, ((b & 0x0f) << 8) + c);
        } else {
          const a = glyphS.u8(), b = glyphS.u8(), c = glyphS.u8(), d = glyphS.u8();
          dx = sign(flag, (a << 8) + b);
          dy = sign(flag >> 1, (c << 8) + d);
        }
        x += dx; y += dy;
        points.push([x, y, !(f & 0x80)]);
      }
      const skip = glyphS.u255();
      instrS.at += skip;
      let bbox;
      if (explicit) bbox = [bboxS.i16(), bboxS.i16(), bboxS.i16(), bboxS.i16()];
      else bbox = [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])),
        Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))];
      out.push({ points, ends, bbox });
    } else {
      // composite: kept as it was in the file; only its length has to be found
      const start = compS.at;
      let more = true, instructions = false;
      while (more) {
        const flags = compS.u16();
        compS.u16();
        compS.at += (flags & 1) ? 4 : 2;
        if (flags & 8) compS.at += 2; else if (flags & 0x40) compS.at += 4; else if (flags & 0x80) compS.at += 8;
        more = Boolean(flags & 0x20);
        if (flags & 0x100) instructions = true;
      }
      const raw = data.subarray(start, compS.at);
      if (instructions) instrS.at += glyphS.u255();
      out.push({ composite: Buffer.from(raw), bbox: [bboxS.i16(), bboxS.i16(), bboxS.i16(), bboxS.i16()] });
    }
  }
  return { out, indexFormat };
}

/** A simple glyph in the plain TrueType format (no instructions; every coordinate in 16 bits). */
function plainGlyph(g) {
  const parts = [];
  const head = Buffer.alloc(10);
  head.writeInt16BE(g.ends.length, 0);
  g.bbox.forEach((v, i) => head.writeInt16BE(v, 2 + i * 2));
  parts.push(head);
  const ends = Buffer.alloc(g.ends.length * 2);
  g.ends.forEach((v, i) => ends.writeUInt16BE(v, i * 2));
  parts.push(ends, Buffer.alloc(2));   // instruction length 0
  const flags = Buffer.alloc(g.points.length);
  g.points.forEach((p, i) => { flags[i] = p[2] ? 1 : 0; });          // on-curve bit; x and y as 16-bit deltas
  const xs = Buffer.alloc(g.points.length * 2), ys = Buffer.alloc(g.points.length * 2);
  let px = 0, py = 0;
  g.points.forEach((p, i) => { xs.writeInt16BE(p[0] - px, i * 2); ys.writeInt16BE(p[1] - py, i * 2); px = p[0]; py = p[1]; });
  parts.push(flags, xs, ys);
  return Buffer.concat(parts);
}

function toTtf(woff) {
  const { flavor, tables } = decode(woff);
  const by = Object.fromEntries(tables.map(t => [t.tag, t]));
  if (flavor !== 0x00010000 || !by.glyf) throw new Error('only TrueType-flavoured fonts are handled');
  if (by.fvar) throw new Error('variable font: not handled');
  const { out: list } = glyphs(by.glyf.data);
  const loca = [], body = [];
  let size = 0;
  for (const g of list) {
    loca.push(size);
    if (g.empty) continue;
    let b;
    if (g.points) b = plainGlyph(g);
    else {
      b = Buffer.alloc(10);
      b.writeInt16BE(-1, 0);
      g.bbox.forEach((v, i) => b.writeInt16BE(v, 2 + i * 2));
      b = Buffer.concat([b, g.composite]);
    }
    const pad = (4 - b.length % 4) % 4;
    body.push(b, Buffer.alloc(pad));
    size += b.length + pad;
  }
  loca.push(size);
  const locaBuf = Buffer.alloc(loca.length * 4);
  loca.forEach((v, i) => locaBuf.writeUInt32BE(v, i * 4));
  const head = Buffer.from(by.head.data);
  head.writeInt16BE(1, 50);                      // long loca offsets
  const result = {};
  for (const t of tables) result[t.tag] = t.data;
  result.glyf = Buffer.concat(body);
  result.loca = locaBuf;
  result.head = head;
  if (by.hmtx.transformed) {
    // advance widths first; the left side bearings come from the glyphs' own boxes
    const numMetrics = by.hhea.data.readUInt16BE(34);
    const r = reader(by.hmtx.data);
    const flags = r.u8();
    const advances = Array.from({ length: numMetrics }, () => r.u16());
    const lsbs = (flags & 1) ? list.slice(0, numMetrics).map(g => (g.empty ? 0 : g.bbox[0])) : Array.from({ length: numMetrics }, () => r.i16());
    const rest = (flags & 2) ? list.slice(numMetrics).map(g => (g.empty ? 0 : g.bbox[0])) : Array.from({ length: list.length - numMetrics }, () => r.i16());
    const m = Buffer.alloc(numMetrics * 4 + rest.length * 2);
    advances.forEach((a, i) => { m.writeUInt16BE(a, i * 4); m.writeInt16BE(lsbs[i], i * 4 + 2); });
    rest.forEach((v, i) => m.writeInt16BE(v, numMetrics * 4 + i * 2));
    result.hmtx = m;
  }
  const tags = Object.keys(result).sort();
  const n = tags.length;
  const dir = Buffer.alloc(12 + n * 16);
  dir.writeUInt32BE(0x00010000, 0);
  dir.writeUInt16BE(n, 4);
  const p = Math.floor(Math.log2(n));
  dir.writeUInt16BE((1 << p) * 16, 6); dir.writeUInt16BE(p, 8); dir.writeUInt16BE(n * 16 - (1 << p) * 16, 10);
  let offset = dir.length;
  const chunks = [dir];
  tags.forEach((tag, i) => {
    const d = result[tag];
    const e = 12 + i * 16;
    dir.write(tag, e, 'latin1');
    dir.writeUInt32BE(0, e + 4);                  // checksums are not checked by the system
    dir.writeUInt32BE(offset, e + 8);
    dir.writeUInt32BE(d.length, e + 12);
    const pad = (4 - d.length % 4) % 4;
    chunks.push(d, Buffer.alloc(pad));
    offset += d.length + pad;
  });
  return Buffer.concat(chunks);
}

module.exports = { toTtf };
if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  const ttf = toTtf(fs.readFileSync(input));
  fs.writeFileSync(output, ttf);
  console.log(`${input}: ${ttf.length} bytes of TrueType written to ${output}`);
}
