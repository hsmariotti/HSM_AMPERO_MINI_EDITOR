// Every model of the official list has a drawing of its own, and no two drawings are alike.
//   node check_art.js [algorithm_50.xml]
// The list is read from the official editor on this computer; none of it is kept here.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const INSTALLED = '/Library/Application Support/Hotone/Ampero Editor/File/algorithm_50.xml';
const source = ['glyphs.js', 'art.js', 'designs.js', 'gear.js'].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n;\n');
const lib = vm.runInNewContext(`${source}\n;({ art, DESIGNS, GEAR })`, { window: {} });

let failed = 0;
const fail = message => { console.log('FAIL', message); failed++; };

// the same seed for all, so that only what the design says can tell two drawings apart
function bare(name) {
  const [type, spec] = lib.DESIGNS[name];
  const size = (/\dx\d+/.exec(name) || [''])[0];
  const { sheet, DRAWERS } = lib.art.parts;
  const g = sheet('same');
  DRAWERS[type](g, `X ${size}`, spec);
  return g.svg().replace(/art\d+/g, 'art').replace(/<text[^>]*>[^<]*<\/text>/g, '');
}

// an amp capture looks like the amplifier its name speaks of: a name, and a colour only that
// family's layout has
const FAMILY = {
  'JTM45 crunch': '#cba94e', 'Plexi 1959': '#cba94e', 'MSPLEXI lead': '#cba94e', 'My Marshall': '#cba94e',
  'My JCM800': '#c8a24a', 'JCM lead': '#c8a24a', 'Lead 800': '#c8a24a', 'JCM900 dist': '#e9d9a8', 'Crunch 900': '#e9d9a8',
  'LANEY-LA100BL': '#e6e8eb', 'Laney clean': '#e6e8eb',
  'VOX top': '#d9b45f', 'AC30 TB': '#d9b45f', 'ac15': '#d9b45f', 'Tweed 5E3': '#d9dce1', 'Fender Twin': '#0d0d0f',
  'Dual Rectifier': '#0e0e10', 'Mesa Mark V': '#b9935a', 'Orange RV': '#ee7326', 'Friedman BE-100': '#e4cf9c',
};
for (const [name, colour] of Object.entries(FAMILY)) {
  const svg = lib.art('nam', name, 5);
  if (!svg.includes(colour) || svg.includes('#35e0ff" stroke-width="2"')) fail(`${name}: not drawn after its name`);
  if (/NaN|undefined|Infinity/.test(svg)) fail(`${name}: broken numbers or values in its drawing`);
}
// the 45s are dark purple (the 50s are black), the Laney is dark grey outside, never pale
for (const name of ['JTM45', 'JTM45/100', 'jtm 45 crunch', 'Marshall 45+']) {
  for (let slot = 5; slot < 10; slot++) {
    const svg = lib.art('nam', name, slot);
    if (!/#2b1739|#35194a/.test(svg)) fail(`${name} (slot ${slot}): not dark purple`);
  }
}
for (const name of ['LANEY-LA100BL', 'Laney clean']) {
  for (let slot = 5; slot < 10; slot++) {
    if (lib.art('nam', name, slot).includes('#d9dce1')) fail(`${name} (slot ${slot}): pale outside`);
  }
}
for (const name of ['Marshell 45', 'Marshell 45+', 'Marshell 45 Jump', 'Marshell 50', 'Marshell 50+', 'Marshell 50 Jump']) {
  const svg = lib.art('clean', name);
  const purple = /#2b1739|#3b1c52/.test(svg);
  if (name.includes('45') !== purple) fail(`${name}: ${purple ? 'purple, but only the 45s are' : 'not dark purple'}`);
  if (/Jump/.test(name) !== svg.includes('#17181a" stroke-width="2.6"') && /Jump/.test(name)) fail(`${name}: no lead between the inputs`);
}
for (const name of ['My amp', 'Tube 100', 'AC/DC tone', 'English Muffin', 'Goods', 'Take 1800', 'Room 9000']) {
  if (lib.art.parts.LOOKS.some(([says]) => says.test(name))) fail(`${name}: taken for an amplifier it does not name`);
}
// no two controls on top of one another on any of these either
for (const name of Object.keys(FAMILY)) {
  for (let slot = 5; slot < 10; slot++) {
    const marks = lib.art.parts.marks('nam', name, slot);
    if (marks.some(([, one], i) => marks.slice(i + 1).some(([, two]) => !lib.art.parts.apart(one, two)))) fail(`${name} (slot ${slot}): overlapping controls`);
  }
}

const seen = new Map();
for (const name of Object.keys(lib.DESIGNS)) {
  const drawing = bare(name);
  if (seen.has(drawing)) fail(`${name} is drawn like ${seen.get(drawing)}`);
  seen.set(drawing, name);
  const svg = lib.art('clean', name);
  if (/NaN|undefined|Infinity/.test(svg)) fail(`${name}: broken numbers or values in its drawing`);
}

// no two controls on top of one another
function crowded(kind, name, slot) {
  const marks = lib.art.parts.marks(kind, name, slot);
  const pairs = [];
  marks.forEach(([a, one], i) => marks.slice(i + 1).forEach(([b, two]) => { if (!lib.art.parts.apart(one, two)) pairs.push(`${a}+${b}`); }));
  if (pairs.length) fail(`${name}${kind === 'clean' ? '' : ` (${kind} ${slot})`}: ${pairs.length} overlapping: ${[...new Set(pairs)].join(' ')}`);
}
for (const name of Object.keys(lib.DESIGNS)) crowded('clean', name, 0);
for (let slot = 0; slot < 10; slot++) crowded('nam', 'My Capture', slot);

// the player's own files: ten captures and ten impulse responses, all different
for (const kind of ['nam', 'ir']) {
  const own = new Set(Array.from({ length: 10 }, (_, slot) =>
    lib.art(kind, 'X', slot).replace(/art\d+/g, 'art').replace(/<text[^>]*>[^<]*<\/text>/g, '')));
  if (own.size !== 10) fail(`${kind}: only ${own.size} different drawings for 10 slots`);
}

const list = process.argv[2] || INSTALLED;
let checked = 0;
if (fs.existsSync(list)) {
  const xml = fs.readFileSync(list, 'utf8');
  const names = new Set([...xml.matchAll(/<Algorithm\b[^>]*?\sName\s*=\s*"([^"]*)"/g)].map(m => m[1].replace(/&amp;/g, '&')));
  for (const name of names) {
    // the player's own slots: captures, and impulse responses, which have no name there
    if (/^Sound Clone \d+$/.test(name) || name === '') continue;
    checked++;
    if (!lib.DESIGNS[name]) fail(`no drawing for "${name}"`);
  }
  for (const name of Object.keys(lib.DESIGNS)) {
    if (!names.has(name)) fail(`"${name}" is drawn but is not in the list`);
  }
} else {
  console.log('(official list not found: names not compared)');
}

console.log(`${Object.keys(lib.DESIGNS).length} designs, ${checked} names of the official list checked, ${failed} failures`);
process.exit(failed ? 1 : 0);
