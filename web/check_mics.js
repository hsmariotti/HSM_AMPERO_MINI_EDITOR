// Every choice of "Mic Type" has a drawing of its own, with no writing on it and the same size as the others.
'use strict';
const assert = require('assert');
const Mics = require('./mics.js');

const CHOICES = ['Off', 'Dyn57', 'Dyn58', 'Dyn421', 'Dyn16', 'Dyn112', 'Dyn609', 'ConU67', 'Con87A', 'Con U87', 'Rib 121'];
const seen = new Map();
for (const name of CHOICES) {
  const svg = Mics.svg(name);
  assert(/viewBox="0 0 120 140"/.test(svg), `${name}: not 120 x 140`);
  assert(!/<text|<tspan|<image|href=/.test(svg), `${name}: carries writing or a picture`);
  assert(Mics.BASIS[Mics.key(name)] && Mics.KINDS[Mics.key(name)], `${name}: no name of the gear it stands for`);
  // ids differ from one drawing to the next, so that two can share a page: compare the shapes without them
  const shape = svg.replace(/id="[^"]*"/g, '').replace(/url\(#[^)]*\)/g, '').replace(/aria-label="[^"]*"/, '');
  assert(!seen.has(shape), `${name} is drawn the same as ${seen.get(shape)}`);
  seen.set(shape, name);
  const face = Mics.face(name);
  assert(face.r > 0 && face.svg.length > 20, `${name}: no front`);
  assert(Mics.group(name).includes('<defs>'), `${name}: no group`);
}
// two drawings of one microphone on one page do not share paints
const a = Mics.svg('Dyn58'), b = Mics.svg('Dyn58');
const ids = s => [...s.matchAll(/id="([^"]+)"/g)].map(m => m[1]);
assert(ids(a).every(i => !ids(b).includes(i)), 'paints are shared between drawings');
// the ones the pedal does not list fall back to a drawing instead of failing
assert(Mics.svg('Something else').includes('<svg'), 'no fall back');
console.log(`${CHOICES.length} microphones, all different, 120 x 140, no writing: ok`);
