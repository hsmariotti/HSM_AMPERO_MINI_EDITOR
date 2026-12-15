// Where the microphone is in the drawings of the speaker, and the values of the pedal it stands for.
'use strict';
const assert = require('assert');
const C = require('./cabsim.js');

// the middle of the speaker is X = 0 and Y = 0, whatever the side
assert.deepStrictEqual(C.fromFront(C.MID, C.MID), { x: 0, y: 0, sx: 1, sy: 1 });
// the edge of the cone is 100, and going past it stays at 100
assert.strictEqual(C.fromFront(C.MID + C.REACH, C.MID).x, 100);
assert.strictEqual(C.fromFront(C.MID + 5 * C.REACH, C.MID - 5 * C.REACH).x, 100);
assert.strictEqual(C.fromFront(C.MID + 5 * C.REACH, C.MID - 5 * C.REACH).y, 100);
// the side is only remembered: the same distance to either side is the same value
const left = C.fromFront(C.MID - 35, C.MID - 14), right = C.fromFront(C.MID + 35, C.MID + 14);
assert.strictEqual(left.x, right.x); assert.strictEqual(left.y, right.y);
assert.deepStrictEqual([left.sx, left.sy, right.sx, right.sy], [-1, -1, 1, 1]);
// a value goes to a point and back to the same value, on every side
for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
  for (let x = 0; x <= 100; x += 7) for (let y = 0; y <= 100; y += 9) {
    const [px, py] = C.toFront(x, y, sx, sy), back = C.fromFront(px, py);
    assert.strictEqual(back.x, x, `x ${x}`); assert.strictEqual(back.y, y, `y ${y}`);
  }
}
// Z grows away from the speaker; Y is the same in the side view as in the front
let last = -1;
for (let z = 0; z <= 100; z += 5) {
  const [px, py] = C.toSide(40, z, -1);
  assert(px > last, 'Z does not grow to the right'); last = px;
  const back = C.fromSide(px, py);
  assert.strictEqual(back.z, z); assert.strictEqual(back.y, 40); assert.strictEqual(back.sy, -1);
}
assert.strictEqual(C.fromSide(0, C.MID).z, 0);
assert.strictEqual(C.fromSide(10000, C.MID).z, 100);
// a microphone at the cone is not inside the cabinet
assert(C.toSide(0, 0, 1)[0] > C.SIDE.baffle, 'the microphone is inside the baffle');
console.log('microphone position maths: ok');
