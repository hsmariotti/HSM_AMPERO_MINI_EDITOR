// No drawing needs a font: every text in them is a shape, also the names under the knobs.
//   node check_lettering.js [algorithm_50.xml]
// The list of models and of knobs is read from the official editor on this computer; none of it is kept here.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const INSTALLED = '/Library/Application Support/Hotone/Ampero Editor/File/algorithm_50.xml';
const xml = fs.readFileSync(process.argv[2] || INSTALLED, 'utf8');
const source = ['glyphs.js', 'art.js', 'designs.js'].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n;\n');
const lib = vm.runInNewContext(`${source}\n;({ art, DESIGNS, GLYPHS })`, { window: {} });

let failed = 0;
const fail = message => { console.log('FAIL', message); failed++; };

// every model, with the names of its knobs, as the editor gives them to the drawing
const models = [...xml.matchAll(/<Algorithm\b[^>]*\bName\s*=\s*"([^"]*)"[^>]*?(?:\/>|>([\s\S]*?)<\/Algorithm>)/g)]
  .map(m => ({ name: m[1], labels: [...(m[2] || '').matchAll(/<Knob\b[^>]*\bName\s*=\s*"([^"]*)"/g)].map(k => k[1]) }));
if (models.length < 100) fail(`only ${models.length} models read`);

const live = svg => [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map(m => m[1]);
const left = new Map();
for (const { name, labels } of models) {
  const svg = lib.art('clean', name, 0, labels);
  for (const text of live(svg)) left.set(text, (left.get(text) || 0) + 1);
  if (/<text /.test(svg)) fail(`${name}: has text that is not a shape`);
}
// the player's own files: every badge shape (the slot picks it) and a name of every sort
const NAMES = ['My Marshall', 'JCM lead', 'Plexi Crunch', 'AC30 TB', 'Fender Twin', 'Room 9000 (2x12)', '4x12 V30 SM57',
  'ZZ Top 100% "tone" & more!', 'a very very long name of a capture that does not fit'];
for (const kind of ['nam', 'ir']) for (const name of NAMES) for (let slot = 0; slot < 10; slot++) {
  const text = live(lib.art(kind, name, slot));
  if (text.length) fail(`${kind} "${name}" (slot ${slot}): live text left: ${text.join(' | ')}`);
}
// a name with a letter that glyphs.js does not have is written as text, never left out
const odd = lib.art('ir', 'Töne ✓', 2);
if (!/<text [^>]*>Töne ✓<\/text>/.test(odd)) fail('a text with letters that are not in glyphs.js must still be written');

console.log(`${models.length} models with their knob names:`, left.size ? `live text left: ${[...left.keys()].slice(0, 20).join(' | ')}` : 'every text is a shape');
console.log(failed ? `${failed} failures` : 'all fine');
process.exit(failed ? 1 : 0);
