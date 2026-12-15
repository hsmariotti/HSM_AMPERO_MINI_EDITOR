// Turns the lettering of the drawings into shapes, so that no font has to be loaded to see them.
//   node bake/bake.js        (on a Mac: the fonts are read from the system, and written into glyphs.js)
// Every text that art.js and designs.js ask for is written with the system's text engine, in the font a
// browser on this computer picks for it; the outline of each letter goes into glyphs.js. Only
// what the drawings use is kept; where a drawing meets a text that is not there (a name the player typed),
// art.js writes it as live text, as before.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const { toTtf } = require('./woff2totf');

const WEB = path.join(__dirname, '..');
const WORK = process.env.BAKE_WORK || fs.mkdtempSync('/tmp/bake-');
fs.mkdirSync(WORK, { recursive: true });

// the face a browser on a Mac picks for each of art.js's fonts (family, weight, italic) -> how to open it
const FACES = {
  sans: { file: 'noto800' },
  edo: { file: path.join(WEB, 'assets/fonts/edo.ttf') },
  serif: { ps: 'Georgia-Bold' }, 'serif-i': { ps: 'Georgia-BoldItalic' },
  mono: { mono: 'heavy' },
  print: { ps: 'DINCondensed-Bold' },
  hand: { ps: process.env.HAND_PS || 'SignPainter-HouseScriptSemibold' },
  brush: { ps: 'BrushScriptMT' },
  round: { ps: 'SnellRoundhand-Black' },
  plate: { ps: 'Copperplate-Bold' },
  slab: { ps: 'Superclarendon-Black' },
  geo: { ps: 'Futura-Bold' }, 'geo-i': { ps: 'Futura-Bold', oblique: 14 },   // Futura has no bold italic: Safari leans the bold itself
  block: { ps: 'Impact' },
};
const FAMILY = { 'Noto Sans': 'sans', Edo: 'edo', Georgia: 'serif', 'ui-monospace': 'mono', 'DIN Condensed': 'print', SignPainter: 'hand',
  'Brush Script MT': 'brush', 'Snell Roundhand': 'round', Copperplate: 'plate', Superclarendon: 'slab', Futura: 'geo', Impact: 'block' };
const WEIGHT = { sans: 800, edo: 400, serif: 800, mono: 800, print: 700, hand: 600, brush: 400, round: 900, plate: 700, slab: 800, geo: 700, block: 400 };

// faces that Safari has to make bolder itself, because the one it finds has no bold mark (SignPainter's semibold): it
// draws the letters twice, this much of the size apart; found by comparing with what Safari draws
const HEAVIER = { hand: Number(process.env.HEAVIER || 0.026) };

// letters that a text typed by the player (or read from the player's own list) can have, written once each, in every face
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
// (the badge on a capture is written in the style of the amplifier its name speaks of, so every face may be asked for any name)
const EVERYWHERE = Object.fromEntries(Object.keys(FACES).map(face => [face, ASCII + '…']));

function drawings() {
  const source = fs.readFileSync(path.join(WEB, 'art.js'), 'utf8').replace(/^'use strict';/m, '') + '\n' +
    fs.readFileSync(path.join(WEB, 'designs.js'), 'utf8') + '\n;globalThis.__api = { art, DESIGNS };';
  const ctx = {};
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(source, ctx);            // no glyphs here: every text comes out as <text>
  const { art, DESIGNS } = ctx.__api;
  const all = [...Object.keys(DESIGNS).map(n => ['clean', n, 0]),
    ...[0, 1, 2, 3, 4].map(i => ['nam', `My capture ${i + 1}`, i]), ...[0, 1, 2, 3, 4].map(i => ['ir', `My cabinet ${i + 1}`, i])];
  return all.map(([k, n, s]) => art(k, n, s, ['Gain', 'Tone', 'Level', 'Bass', 'Mid', 'Treble', 'Presence', 'Master', 'Volume']));
}

const unescape = s => s.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');

function wanted() {
  const seen = new Map();                     // "font\0lig\0text" -> request
  const add = (font, text, lig) => seen.set(`${font}\0${lig}\0${text}`, { font, text, lig });
  for (const svg of drawings()) {
    for (const m of svg.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)) {
      const at = Object.fromEntries([...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map(x => [x[1], x[2]]));
      const base = FAMILY[at['font-family'].split(',')[0].replace(/'/g, '')];
      if (!base) throw new Error('unknown family ' + at['font-family']);
      if (Number(at['font-weight']) !== WEIGHT[base]) throw new Error(`weight ${at['font-weight']} for ${base}`);
      const font = base + (at['font-style'] === 'italic' || /font-style="italic"/.test(m[1]) ? '-i' : '');
      if (!FACES[font]) throw new Error('no face for ' + font);
      add(font, unescape(m[2]), Number(at['letter-spacing'] || 0) === 0);
    }
  }
  for (const [font, set] of Object.entries(EVERYWHERE)) for (const ch of set) add(font, ch, true);
  return [...seen.values()];
}

function main() {
  const requests = wanted();
  const noto = path.join(WORK, 'NotoSans-800.ttf');
  fs.writeFileSync(noto, toTtf(fs.readFileSync(path.join(WEB, 'assets/fonts/notosans-800-latin.woff2'))));
  const fonts = {};
  for (const [id, f] of Object.entries(FACES)) fonts[id] = f.file === 'noto800' ? { file: noto } : f;
  const tool = path.join(WORK, 'outline');
  execFileSync('swiftc', ['-O', path.join(__dirname, 'outline.swift'), '-o', tool], { stdio: 'inherit' });
  const jobs = path.join(WORK, 'jobs.json'), shapes = path.join(WORK, 'shapes.json');
  fs.writeFileSync(jobs, JSON.stringify({ fonts, jobs: requests }));
  execFileSync(tool, [jobs, shapes], { stdio: 'inherit' });
  const out = JSON.parse(fs.readFileSync(shapes, 'utf8'));

  // what each font really was
  for (const [id, faces] of Object.entries(out.faces)) console.log(id.padEnd(8), faces.join(', '));
  const bad = out.strings.filter(s => s.missing && !(s.font in EVERYWHERE && s.text.length === 1));
  if (bad.length) console.log('missing letters in:', bad.map(s => `${s.font}:${s.text}`).join(' | '));
  // a letter a face does not have is not kept: a text with it is written as live text, and the browser finds the letter elsewhere
  const empty = out.strings.filter(s => !s.g.length && s.text.trim());
  const lost = empty.filter(s => s.font in EVERYWHERE && s.text.length === 1);
  if (empty.length > lost.length) throw new Error('nothing drawn for ' + empty.filter(s => !lost.includes(s)).map(s => s.text).join(' | '));
  for (const s of lost) console.log(`  ${s.font} has no "${s.text}"`);
  out.strings = out.strings.filter(s => !lost.includes(s));

  // short names for the letters
  const short = new Map();
  const letters = {};
  for (const s of out.strings) for (const g of s.g) {
    if (!short.has(g[0])) { short.set(g[0], short.size.toString(36)); letters[short.get(g[0])] = out.glyphs[g[0]]; }
  }
  const table = { t: {}, n: {} };
  for (const s of out.strings) {
    const side = s.lig ? table.t : table.n;
    (side[s.font] = side[s.font] || {})[s.text] = [s.w, ...s.g.flatMap(g => [short.get(g[0]), g[1], g[2]])];
  }
  const sorted = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
  for (const side of ['t', 'n']) for (const f of Object.keys(table[side])) table[side][f] = sorted(table[side][f]);
  const text = '// The lettering of the drawings as shapes, made by bake/bake.js from the fonts of a Mac: with these\n' +
    '// no font has to be loaded to see them. Do not edit by hand.\n' +
    '// l: the outline of each letter (1000 units to the em, y down); t: texts, as [width, letter, x, place in the text, ...];\n' +
    '// n: the same, for texts whose letters are spaced out (no ligatures); b: faces drawn twice, a little apart, to look bolder.\n' +
    "'use strict';\nconst GLYPHS = " + JSON.stringify({ l: letters, b: HEAVIER, t: sorted(table.t), n: sorted(table.n) }) + ';\n';
  fs.writeFileSync(path.join(WEB, 'glyphs.js'), text);
  console.log(`glyphs.js: ${out.strings.length} texts, ${Object.keys(letters).length} letters, ${(text.length / 1024).toFixed(0)} KB`);
}
main();
