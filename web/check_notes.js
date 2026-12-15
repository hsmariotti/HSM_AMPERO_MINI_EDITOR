'use strict';
// node web/check_notes.js: the notes of a synced rate or time, against what the pedal was seen to keep.
const Notes = require('./notes.js');

let failures = 0;
const check = (ok, what) => { if (!ok) { failures++; console.log('FAIL', what); } };

// what a pedal running the real firmware kept when a value was sent with Sync on: [sent, kept, top of the range]
const SEEN = [
  [0, 0, 100], [1, 0, 100], [9, 0, 100], [10, 10, 100], [11, 10, 100], [19, 10, 100], [20, 20, 100], [21, 20, 100],
  [30, 30, 100], [50, 50, 100], [99, 90, 100], [100, 100, 100],
  [0, 0, 3980], [10, 0, 3980], [300, 0, 3980], [400, 398, 3980], [1000, 796, 3980], [1200, 1194, 3980],
  [2000, 1990, 3980], [3000, 2786, 3980], [3980, 3980, 3980],
  [1000, 796, 1980], [300, 0, 1980],   // a shorter delay has the same steps
];
for (const [sent, kept, max] of SEEN) {
  check(Notes.valueOf(Notes.noteOf(sent, max), max) === kept, `${sent} of ${max} is kept as ${kept}, got ${Notes.valueOf(Notes.noteOf(sent, max), max)}`);
}

check(Notes.valueOf(Notes.QUARTER, 100) === 40, 'a quarter note is 40 for a rate');
check(Notes.valueOf(Notes.QUARTER, 3980) === 1592, 'a quarter note is 1592 for a time');
check(Notes.valueOf(8, 3980) === 3184 && Notes.noteOf(3184, 3980) === 8, 'a stored time of 3184 is the ninth note, 1/8D');
check(Notes.NAMES[Notes.noteOf(20, 100)] === '1/2D' && Notes.NAMES[Notes.noteOf(40, 100)] === '1/4', 'rates of 20 and 40');

// every note comes back as itself, and is a value the pedal keeps
for (const max of [100, 3980, 1980]) {
  for (let n = 0; n < Notes.NAMES.length; n++) {
    const v = Notes.valueOf(n, max);
    check(Notes.noteOf(v, max) === n, `note ${n} of ${max} comes back`);
    check(v % Notes.step(max) === 0, `note ${n} of ${max} is on a step`);
  }
}
check(Notes.noteOf(99999, 3980) === 10 && Notes.noteOf(-5, 100) === 0, 'out of range values stay inside the list');
check(Notes.valueOf(4, 100) !== 4, 'the note number alone is never what is sent');

console.log(failures ? `${failures} failures` : 'notes: all checks passed');
process.exit(failures ? 1 : 0);
