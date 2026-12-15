// node web/check_ctrlexp.js
'use strict';
const assert = require('assert');
const C = require('./ctrlexp.js');

// module numbers, as the pedal sends them
assert.strictEqual(C.expModule(0), 1); assert.strictEqual(C.expModule(8), 9);
assert.strictEqual(C.expBlock(0), -1); assert.strictEqual(C.expBlock(7), 6); assert.strictEqual(C.expBlock(10), -1);
assert.strictEqual(C.knobModule(2), 5); assert.strictEqual(C.knobBlock(5), 2);
assert.strictEqual(C.knobBlock(1), -1); assert.strictEqual(C.knobBlock(2), -1); assert.strictEqual(C.knobBlock(12), -1);
for (let b = 0; b < 9; b++) { assert.strictEqual(C.expBlock(C.expModule(b)), b); assert.strictEqual(C.knobBlock(C.knobModule(b)), b); }

// the CTRL bits, as a real preset keeps them: 5 is CTRL 1 and CTRL 3
assert.ok(C.has(5, 0) && !C.has(5, 1) && C.has(5, 2));
assert.strictEqual(C.set(0, 1, true), 2); assert.strictEqual(C.set(5, 0, false), 4); assert.strictEqual(C.set(7, 2, false), 3);
assert.strictEqual(C.set(5, 0, true), 5, 'setting a bit twice changes nothing');

// words, with the values of a real backup: ORGAN's pedal moves the Rate of its FX3 (a Green Phaser, code 13)
const catalog = Array.from({ length: 9 }, () => []);
catalog[6] = [{ code: 13, params: [{ i: 0, name: 'Depth', type: 'range' }, { i: 1, name: 'Rate', type: 'range' }, { i: 2, name: 'Sync', type: 'switch' }] }];
catalog[2] = [{ code: 195, params: [{ i: 0, name: 'Gain', type: 'range' }] }];
assert.strictEqual(C.say('exp', { module: 7, effect: 13, param: 1 }, catalog), 'FX3 Rate');
assert.strictEqual(C.say('exp', { module: 0, effect: 45, param: 0 }, catalog), 'OFF');
assert.strictEqual(C.say('knob', { module: 5, effect: 195, param: 0 }, catalog), 'AMP Gain');
assert.strictEqual(C.say('knob', { module: 2, effect: 0, param: 0 }, catalog), 'VOLUME');
assert.strictEqual(C.say('knob', { module: 1, effect: 0, param: 0 }, catalog), 'TEMPO');
assert.strictEqual(C.say('exp', { module: 7, effect: 99, param: 4 }, catalog), 'FX3 parameter 5', 'a model the list does not have');
assert.deepStrictEqual(C.movable(catalog[6][0]).map(p => p.name), ['Depth', 'Rate'], 'a switch is not a target');
assert.deepStrictEqual(C.movable(undefined), []);
console.log('ctrl/exp: all checks passed');
