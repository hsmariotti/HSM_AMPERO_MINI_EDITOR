// What each model looks like. Every entry is its own design, drawn after the gear the model is
// based on where the official editor names one, and made up for the rest. No brand marks.
// check_art.js fails if a model has no design or if two drawings come out the same.
'use strict';

const DESIGNS = (() => {

// pedal: shape, paint, knob layout, knob cap, the rest
const P = (s, c, k, ks, more) => ['pedal', { s, c, k, ks, ...more }];
// amp: head or combo, covering, control panel "place colour ink", grille "weave colour", the rest
const A = (t, c, p, g, more) => ['amp', { t, c, p, g, ...more }];
// cabinet: covering, grille, the rest
const C = (c, g, more) => ['cab', { c, g, ...more }];
// rack or tape machine: size, covering, parts [kind, x, y, a, b, colour, more]
const U = (w, h, c, parts, x) => ['unit', { w, h, c, parts, x }];
const B = (shape, wood, more) => ['body', { shape, wood, ...more }];
// the families that share a layout
const TWEED = more => A('combo', more.c || '#c9a35a', 'mid none #222222', more.g || 'cloth #4a2f1c', { x: 'tweed', plain: true, up: '#d9dce1', k: 'chicken', strap: '#5a3a1c', ...more });
// the British chime combo: a black brow with the name in small gold letters, wine cloth with a gold lattice, no speaker to be seen,
// the controls on the top face in printed frames, a carrying handle in front of them
const AC = more => A('combo', more.c, 'top #0f0f10 #c9a96a', more.g || 'vox #4a1c1f', { plain: true, hide: true, noline: true, depth: 46, rise: 0.7, ppw: 1.1, k: 'chicken', up: '#0b0b0c', un: 8, upr: 5.2, upf: [0.42, 0.95], jacks: 4, lampTop: '#ff3b30', groups: [[0, 2], [2, 2], [4, 2], [6, 2]], sp: 2, w: 194, pp: '#e9e2cf', strap: '#2a1a10', brow: [24, '#0f0f10', '#c9a96a'], ...more });
// the 45+ in dark purple; the 45 Jump is this same drawing with a short lead between two inputs
const M45P = { k: 'gold', n: 6, in: 4, inAt: 'right', sw: 2, pp: '#f1ead6', cr: '#222222', logo: { text: 'Marshell 45+', font: 'hand', size: 19, plate: 'rect #141210 #e2c36a', ink: '#f6e3a8', max: 112 } };
const PLEXI = (c, more) => A('head', c, 'bottom #cba94e #1d1400', 'cloth #232323', { cover: true, k: 'gold', n: 6, kr: 5.8, w: 206, h: 94, ph: 24, inset: 13, in: 4, inAt: 'right', sw: 2, split: more.pp, cr: '#222222', logo: { text: 'Marshell', font: 'hand', size: 33, at: [0.5, 0.5] }, ...more });

return {
  // ---------- compressors, boosts and gates ----------
  'Comprosso': P('wedge', '#8a9099', 'two', 'blk', { fin: 'hammer', ti: '#f4f5f6', t: [0.52, 12, 'sans'], d: [['frame', 0.5, 0.52, 0.8, 0.13, '#f4f5f6'], ['band', 0.5, 0.3, 0.9, 0.012, '#15161a']], screws: true }),
  'Squeezer': P('wide', '#2456a6', 'seven', 'white', { d: [['zig', 0.5, 0.5, 0.5, 0.06, '#9fd0ff']] }),
  'Affinity Boost': P('mxr', '#e8c21a', 'four', 'blk', { ti: '#17181c', d: [['band', 0.5, 0.485, 0.8, 0.008, '#17181c'], ['band', 0.5, 0.615, 0.8, 0.008, '#17181c']] }),
  'FET Boost': P('mini', '#c98a1e', 'tri', 'cream', { fin: 'sparkle', sw: [[0.5, 0.47]], led: [0.2, 0.47], t: [0.62, 13, 'edo'] }),
  'Enhancer': P('mini', '#17181b', 'one', 'white', { ti: '#17181c', d: [['band', 0.5, 0.65, 0.86, 0.12, '#f2f3f5']], led: [0.5, 0.47], t: [0.65, 12, 'sans'], lc: '#3aa0ff' }),
  'Gated Boost': P('mxr', '#556b2f', 'tri', 'blk', { fin: 'matte', d: [['square', 0.5, 0.5, 0.5, 0.05, '#dfe8c8']] }),
  'Smart Gate': P('mxr', '#181a1f', 'one', 'silver', { ti: '#6fc2ff', lc: '#3aa0ff', d: [['band', 0.5, 0.53, 0.86, 0.12, '#14406e'], ['wave', 0.5, 0.63, 0.5, 0.03, '#6fc2ff']], t: [0.53, 11, 'sans'], screws: true }),
  'Fast Gate': P('mini', '#eceef0', 'one', 'blk', { ti: '#141518', sw: [[0.5, 0.47]], led: [0.2, 0.47], t: [0.61, 13, 'print'], li: '#ffffff', d: [['band', 0.5, 0.2, 0.86, 0.36, '#141518'], ['band', 0.5, 0.405, 0.86, 0.012, '#141518'], ['bolt', 0.5, 0.69, 0.2, 0.09, '#141518']], screws: true }),
  'AC Sim': P('boss', '#cbb68a', 'four', 'boss', { d: [['rings', 0.86, 0.45, 0.16, 0.09, '#7a5a2a']] }),
  'Sweller': P('mxr', '#2d6f7e', 'two', 'white', { d: [['tri', 0.5, 0.45, 0.6, 0.09, '#bfeef5']] }),

  // ---------- wah, filter, pitch and special effects ----------
  'Voxy Wah': ['pedal', { s: 'treadle', c: '#c9ced5', pc: '#aeb4bd', fin: 'metal', ti: '#15161a', kp: [] }],
  'Cry Wah': ['pedal', { s: 'treadle', c: '#17181b', pc: '#202126', ks: 'blk', kp: [[1, 0.34, 0.08]] }],
  'Bass Press': ['pedal', { s: 'minitreadle', c: '#e9ebef', pc: '#e9ebef', rubber: '#2b63ad', ti: '#1d3f70', kp: [] }],
  'Classic PS': P('big', '#c4161c', 'none', 'davies', { kp: [[0.23, 0.22, 0.12]], d: [['treadle', 0.73, 0.47, 0.42, 0.8, '#17181b'], ['dots', 0.24, 0.42, 0.34, 0.028, '#ffd36b']], tx: 0.25, tw: 0.42, t: [0.56, 12, 'sans'], fp: [0.23, 0.8], led: [0.1, 0.1] }),
  'Pitch Shift': ['pedal', { s: 'treadle', c: '#1d3f8f', ks: 'silver', fin: 'sparkle', kp: [[0.02, 0.085, 0.075], [0.98, 0.085, 0.075]] }],
  'Toucher': P('stomp', '#e98b1d', 'five', 'blk', { ti: '#17181c', d: [['wave', 0.5, 0.462, 0.6, 0.06, '#7a2d08']] }),
  'Crier': P('slab', '#6d2f86', 'six', 'cream', { d: [['rings', 0.12, 0.6, 0.14, 0.18, '#d9a8ee'], ['rings', 0.88, 0.6, 0.14, 0.18, '#d9a8ee']], t: [0.66, 14, 'edo'] }),
  'Clean Octa': P('stomp', '#d8dce2', 'row3', 'mxr', { fin: 'metal', ti: '#15161a', d: [['dots', 0.5, 0.42, 0.7, 0.07, '#c0261f']], screws: true }),
  'Harmony': P('stomp', '#4b2e83', 'five', 'white', { d: [['staff', 0.5, 0.45, 0.66, 0.072, '#d8c8ff']] }),
  'Detune': P('stomp', '#9a7bd1', 'row3', 'white', { d: [['waves', 0.5, 0.43, 0.66, 0.11, '#2e1a52']] }),
  'Telephone Line': P('stomp', '#b3202a', 'two', 'cream', { d: [['handset', 0.5, 0.44, 0.6, 0.09, '#141416']], t: [0.61, 11, 'serif'] }),
  'Satisfaction': P('wide', '#6a4526', 'four', 'silver', { fin: 'wood', d: [['band', 0.5, 0.55, 0.82, 0.24, '#1d1a17'], ['reels', 0.5, 0.52, 0.5, 0.12, '#cfd4da']], t: [0.64, 12, 'serif'], led: [0.5, 0.42] }),
  'Path Filter': P('wide', '#101113', 'none', 'red', { sl: 4, kp: [[0.83, 0.56, 0.085]], d: [['square', 0.36, 0.56, 0.4, 0.07, '#35e0ff']], t: [0.66, 13, 'edo'], led: [0.14, 0.45], lc: '#35e0ff' }),
  'Bit Krusher': P('stomp', '#2f7d32', 'five', 'white', { d: [['grid', 0.5, 0.46, 0.66, 0.1, '#b8ff7a']], t: [0.6, 11, 'mono'], led: [0.5, 0.395] }),
  'Ring Mod': P('big', '#5b4636', 'four', 'cream', { d: [['meter', 0.5, 0.45, 0.56, 0.11], ['rings', 0.12, 0.62, 0.12, 0.11, '#d9c08a']], led: [0.88, 0.45], t: [0.62, 14, 'serif'], screws: true }),

  // ---------- overdrive, distortion and fuzz ----------
  'Green Drive': P('ts', '#33a064', 'ts', 'blk', { f: 'plate', ti: '#d6d9db', t: [0.535, 14, 'edo'], led: [0.5, 0.11] }),
  'Super Drive': P('boss', '#f2c318', 'row3', 'blk', { ti: '#17181c', d: [['band', 0.5, 0.32, 0.82, 0.008, '#17181c']] }),
  'Screamood': P('ts', '#1d6f6c', 'ts', 'silver', { f: 'plate', sw: [[0.18, 0.42], [0.82, 0.42]], d: [['waves', 0.5, 0.6, 0.5, 0.05, '#8ff0e8']], t: [0.52, 14, 'edo'], led: [0.5, 0.42] }),
  'Zen Garden': P('stomp', '#c9ced4', 'four', 'blk', { fin: 'metal', ti: '#17181c', d: [['yinyang', 0.5, 0.52, 0.3, 0.17, '#15161a']], t: [0.66, 12, 'serif'], led: [0.14, 0.44] }),
  // the small blue overdrive: a slim blue box, four black knobs in two rows, the name in white
  'Magic T': P('mini', '#1c88d2', 'four', 'blk', { ti: '#ffffff', t: [0.6, 15, 'serif'] }),
  'Blues Butter': P('big', '#141518', 'row3', 'blk', { d: [['band', 0.5, 0.56, 0.86, 0.17, '#e2c36a'], ['frame', 0.5, 0.56, 0.8, 0.13, '#141518']], ti: '#141518', t: [0.56, 15, 'edo'], tw: 0.72, led: [0.5, 0.39], screws: true }),
  'Dr. Blues': P('boss', '#1f5fb4', 'bd', 'gold', { ti: '#f2c318', d: [['band', 0.5, 0.32, 0.5, 0.008, '#f2c318'], ['arrows', 0.82, 0.32, 0.13, 0.022, '#f2c318']] }),
  'Precise Attack': P('stomp', '#2b2f34', 'five', 'mxr', { fin: 'matte', ti: '#38d0c0', lc: '#38d0c0', d: [['band', 0.5, 0.52, 0.76, 0.008, '#38d0c0'], ['band', 0.5, 0.62, 0.76, 0.008, '#38d0c0'], ['arrows', 0.5, 0.48, 0.3, 0.04, '#38d0c0']], led: [0.14, 0.45], t: [0.57, 11, 'sans'] }),
  'Smooth Dist': P('boss', '#ef7d1a', 'row3', 'blk', { ti: '#17181c', d: [['band', 0.5, 0.31, 0.86, 0.016, '#17181c']] }),
  'Black Tail': P('wide', '#131416', 'row3', 'blk', { d: [['frame', 0.5, 0.56, 0.72, 0.19, '#f2f2f2']], t: [0.56, 22, 'edo'], screws: true }),
  'Governor': P('wide', '#141416', 'row5', 'gold', { d: [['disc', 0.5, 0.56, 0.66, 0.22, '#d8b25c'], ['band', 0.5, 0.56, 0.8, 0.12, '#d8b25c']], ti: '#1d1813', t: [0.56, 17, 'edo'], tw: 0.68, led: [0.5, 0.36] }),
  'Crunchist': P('stomp', '#b6361f', 'tri', 'silver', { fin: 'hammer', d: [['bolt', 0.82, 0.55, 0.2, 0.13, '#f6e27a']], t: [0.6, 13, 'edo'] }),
  'Bass Crusher': P('boss', '#e6b400', 'five', 'boss', { ti: '#17181c', d: [['band', 0.5, 0.32, 0.86, 0.006, '#17181c']], t: [0.435, 11, 'sans'] }),
  'Solid Steel': P('stomp', '#9aa3ad', 'five', 'blk', { fin: 'metal', ti: '#111216', d: [['stripes', 0.5, 0.5, 0.7, 0.07, '#4d545d']], t: [0.62, 13, 'sans'], screws: true }),
  'Big Pie': P('big', '#d9dcdf', 'row3', 'davies', { fin: 'metal', title: 'BIG PIE \u03c0', ti: '#c4241c', t: [0.56, 20, 'serif'], led: [0.14, 0.41], screws: true }),
  'Face Fuzz': ['pedal', { s: 'round', c: '#a8242c', k: 'face', ks: 'blk', kp: [[0.22, 0.4, 0.095], [0.78, 0.4, 0.095]], d: [['fan', 0.5, 0.69, 0.54, 0.5, '#17181c']], t: [0.27, 15, 'edo'], led: [0.5, 0.11] }],
  'Bend Fuzz': P('wedge', '#8b8e88', 'two', 'blk', { fin: 'hammer', ti: '#f2f2f2', d: [['band', 0.5, 0.5, 0.84, 0.17, '#141416'], ['frame', 0.5, 0.5, 0.76, 0.12, '#d8d8d8']], t: [0.5, 12, 'sans'], led: [0.5, 0.2], screws: true }),

  // ---------- modulation ----------
  'Aozora Chorus': P('boss', '#1c1e22', 'row3', 'blk', { fin: 'matte', f: 'arion', word: 'AOZORA', title: 'STEREO CHORUS', tw: 0.74, ti: '#ffffff', t: [0.49, 11.5, 'block'], led: [0.8, 0.07], lc: '#ff3b30', d: [['slide', 0.22, 0.07, 0.22, 0.042, '#0b0c0e'], ['band', 0.5, 0.49, 0.94, 0.18, '#1f63b5'], ['band', 0.5, 0.403, 0.94, 0.008, '#dfe6ee']], tags: [[0.24, 0.036, 'DIRECT ▸ STEREO', 5, '#c9ced6'], [0.8, 0.12, 'CHECK', 5, '#c9ced6'], [0.17, 0.575, '◂ OUT 1', 5, '#ffffff'], [0.83, 0.575, 'IN ◂', 5, '#ffffff'], [0.17, 0.44, '◂ OUT 2', 5, '#ffffff']] }),
  // the 1976 chorus ensemble: a dark hammered case, a pale brushed panel with three black knobs, a slide switch and a red lamp, two footswitches
  'Grand Choruium': P('slab', '#4a4d49', 'none', 'blk', { fin: 'hammer', f: 'twin', kp: [[0.36, 0.2, 0.068], [0.56, 0.2, 0.068], [0.76, 0.2, 0.068]], d: [['band', 0.5, 0.29, 0.94, 0.5, '#cbcdcd'], ['band', 0.93, 0.27, 0.035, 0.24, '#17181a']], ti: '#b3262b', t: [0.43, 13, 'edo'], led: [0.1, 0.2], lc: '#ff4a2a', tags: [[0.36, 0.335, 'RATE', 4.6, '#2a2c2e'], [0.56, 0.335, 'DEPTH', 4.6, '#2a2c2e'], [0.76, 0.335, 'LEVEL', 4.6, '#2a2c2e']] }),
  'Grand Vibrato': P('slab', '#6f757c', 'row4', 'blk', { fin: 'hammer', f: 'twin', d: [['band', 0.5, 0.55, 0.9, 0.13, '#23385e'], ['wave', 0.5, 0.82, 0.3, 0.12, '#9fd0ff']], ti: '#e9eef7', t: [0.55, 16, 'edo'], led: [0.5, 0.36] }),
  'Liquid C': P('boss', '#b9a4dc', 'none', 'blk', { d: [['buttons', 0.5, 0.18, 0.76, 0.1, '#141417']], ti: '#0e0e10', t: [0.4, 15, 'edo'] }),
  'Choruium B': P('boss', '#6a4a30', 'row3', 'boss', { ti: '#f2e6c4', d: [['waves', 0.5, 0.32, 0.7, 0.045, '#f2e6c4']] }),
  'Jetter': P('boss', '#7b4ea3', 'four', 'boss', { d: [['arrows', 0.5, 0.32, 0.34, 0.028, '#e6d2f7']], t: [0.44, 13, 'edo'] }),
  'Jetter B': P('wide', '#432a66', 'four', 'silver', { d: [['arches', 0.5, 0.52, 0.6, 0.11, '#c9aef0']], t: [0.66, 15, 'edo'], led: [0.5, 0.42] }),
  'Jetter N': P('big', '#b9bfc6', 'four', 'blk', { fin: 'metal', ti: '#14213a', d: [['band', 0.5, 0.48, 0.88, 0.02, '#1d4f9c'], ['band', 0.5, 0.64, 0.88, 0.02, '#c0261f']], led: [0.5, 0.43], t: [0.56, 17, 'edo'], screws: true }),
  'Trem Jet': P('stomp', '#14324a', 'four', 'white', { d: [['zig', 0.5, 0.462, 0.6, 0.06, '#ff9f43'], ['wave', 0.5, 0.658, 0.6, 0.04, '#6fe0ff']] }),
  'Shiver T': P('stomp', '#e3d3a5', 'two', 'chicken', { fin: 'wood', ti: '#3a2810', d: [['wave', 0.5, 0.46, 0.64, 0.07, '#8a5a22']], t: [0.6, 14, 'serif'] }),
  'Pulser': P('boss', '#3f93d6', 'row3', 'boss', { ti: '#06202c', sw: [[0.5, 0.33]], d: [['square', 0.5, 0.385, 0.5, 0.022, '#06202c']] }),
  '90 Phaser': P('mxr', '#f07d13', 'one', 'davies', { ti: '#17181c', t: [0.56, 14, 'sans'], led: [0.5, 0.42], screws: true }),
  'Green Phaser': P('boss', '#2e8b47', 'two', 'boss', { d: [['rings', 0.5, 0.19, 0.14, 0.09, '#d8ffd8']] }),
  'Revolver': P('slab', '#1a1a1f', 'two', 'davies', { kp: [[0.2, 0.17, 0.085], [0.8, 0.17, 0.085]], d: [['rocker', 0.5, 0.21, 0.2, 0.08, '#c0261f'], ['jacks', 0.5, 0.42, 0.62, 0.055, '#c9ced6']], t: [0.62, 20, 'serif'], screws: true, led: [0.5, 0.085] }),
  'Helicopter': P('mxr', '#17181b', 'two', 'red', { d: [['band', 0.5, 0.52, 0.84, 0.006, '#c9ced6'], ['band', 0.5, 0.62, 0.84, 0.006, '#c9ced6']], t: [0.57, 12, 'serif'] }),
  'Custom Trem': P('wide', '#7a5532', 'seven', 'cream', { fin: 'wood', d: [['square', 0.5, 0.49, 0.5, 0.05, '#f2dfb4']], t: [0.62, 16, 'serif'], screws: true }),
  'Acoustic Refiner': P('stomp', '#a9713e', 'one', 'cream', { fin: 'wood', ti: '#2a1708', d: [['disc', 0.5, 0.48, 0.24, 0.15, '#20100a'], ['rings', 0.5, 0.48, 0.36, 0.225, '#f2dfb4']], t: [0.64, 11, 'serif'], led: [0.14, 0.4] }),

  // ---------- equalisers ----------
  'Guitar EQ 1': P('boss', '#c6cad0', 'none', 'blk', { sl: 6, ti: '#17181c', fin: 'metal' }),
  'Guitar EQ 2': P('mxr', '#1d2733', 'none', 'blk', { sl: 6, ti: '#8fd0ff', d: [['band', 0.5, 0.5, 0.8, 0.006, '#8fd0ff']], screws: true }),
  'Bass EQ 1': P('boss', '#ededea', 'none', 'blk', { sl: 6, ti: '#17181c', d: [['band', 0.5, 0.49, 0.82, 0.006, '#17181c']] }),
  'Bass EQ 2': P('stomp', '#7a1f24', 'none', 'blk', { sl: 6, fin: 'matte', t: [0.6, 13, 'sans'] }),
  'Para EQ': P('slab', '#2b3a55', 'grid15', 'white', { led: [0.5, 0.56], t: [0.69, 15, 'sans'], screws: true }),
  'Graphic EQ': P('wide', '#1f6fb2', 'none', 'blk', { sl: 11, fin: 'gloss', t: [0.58, 15, 'sans'], led: [0.5, 0.45] }),
  'V-EQ': P('wide', '#4a2c17', 'none', 'blk', { sl: 5, fin: 'wood', d: [['frame', 0.5, 0.22, 0.92, 0.38, '#d8b25c']], ti: '#f2d9a0', t: [0.6, 18, 'serif'] }),

  // ---------- delays ----------
  'Sweetie': P('boss', '#b02a66', 'row3', 'boss', { ti: '#2a0616', d: [['band', 0.5, 0.32, 0.82, 0.008, '#2a0616']] }),
  // the big analogue delay: a silver case with a black face, six black knobs along the top edge, the name in big white letters
  'Recaller': P('big', '#c6c9cd', 'row6', 'blk', { fin: 'metal', d: [['band', 0.5, 0.55, 0.92, 0.7, '#141517']], title: 'RECALLER', ti: '#f1f2f2', t: [0.52, 21, 'block'], led: [0.86, 0.4], tags: [[0.14, 0.385, 'DELUXE', 6, '#e0343a'], [0.5, 0.67, 'ECHO \u00b7 CHORUS \u00b7 VIBRATO', 5.4, '#c7cacd']] }),
  'Pure Eko': P('boss', '#f1f2f4', 'row3', 'boss', { ti: '#17181c', d: [['dots', 0.5, 0.32, 0.6, 0.035, '#1f5fb4']] }),
  'Analog Eko': P('mxr', '#3d6b52', 'row3', 'cream', { ti: '#f2e9d0', d: [['wave', 0.5, 0.5, 0.6, 0.045, '#f2e9d0']], t: [0.61, 13, 'sans'] }),
  'Mag Eko': U(236, 118, '#17191a', [['face', 8, 8, 220, 102, '#24533f'], ['meter', 18, 16, 42, 28], ['knobs', 26, 68, 3, 26, 'blk', 9], ['knobs', 115, 56, 1, 0, 'chicken', 15], ['knobs', 150, 30, 3, 29, 'blk', 9], ['knobs', 150, 66, 3, 29, 'blk', 9], ['jacks', 26, 95, 7, 30], ['lamp', 68, 30, 0, 0, '#ff3b30'], ['label', 110, 26, 11, 68, '#f2f4ef']]),
  'Tube Eko': U(206, 130, '#6f7276', [['face', 8, 8, 190, 114, '#c4c7cb'], ['face', 16, 14, 174, 50, '#2a2c30'], ['tape', 56, 19, 150, 19], ['tape', 56, 59, 150, 59], ['reel', 56, 39, 20, 0, '#2a2c30'], ['reel', 150, 39, 20, 0, '#2a2c30'], ['slot', 90, 27, 26, 24], ['knobs', 44, 88, 3, 56, 'chicken', 11], ['lamp', 184, 88, 0, 0, '#ffb020'], ['label', 103, 116, 13, 150, '#1d1f23', 'serif']]),
  'Backmask': P('stomp', '#1b1030', 'row3', 'silver', { d: [['arrows', 0.5, 0.455, 0.55, 0.1, '#c08cff']], lc: '#c08cff' }),
  'Ping Pong': P('slab', '#eef1f4', 'row3', 'red', { ti: '#17181c', d: [['disc', 0.14, 0.6, 0.13, 0.17, '#d03a31'], ['disc', 0.86, 0.6, 0.13, 0.17, '#1f5fb4'], ['dots', 0.5, 0.67, 0.4, 0.07, '#9aa1ab']] }),
  'Multi Head': U(220, 116, '#3c4a3a', [['face', 8, 8, 204, 100, '#59684f'], ['eye', 38, 34, 14, 0, '#3ddc75'], ['knobs', 82, 34, 4, 36, 'cream', 11], ['keys', 26, 60, 4, 38, '#e8e4d0'], ['label', 110, 98, 15, 150, '#f2e6c4', 'serif']]),
  'Slapback': P('mxr', '#c0392b', 'row3', 'cream', { d: [['band', 0.5, 0.53, 0.84, 0.1, '#f3e7c2']], ti: '#7a1a12', t: [0.53, 13, 'edo'], screws: true }),
  'Vintage Rack': U(248, 70, '#202226', [['face', 14, 6, 220, 58, '#2b2e34'], ['ears', 0, 0, 0, 0], ['screen', 24, 14, 52, 20, '#5dff8a', '375'], ['knobs', 98, 26, 4, 26, 'silver', 8], ['keys', 26, 42, 4, 10, '#c9ced6'], ['vents', 204, 14, 5, 26], ['label', 142, 56, 12, 130, '#e8eaf0', 'sans']]),
  '2290 Mod': U(252, 66, '#0f1012', [['face', 14, 5, 224, 56, '#17181b'], ['ears', 0, 0, 0, 0], ['screen', 22, 12, 46, 18, '#ff3b30', '2290'], ['screen', 74, 12, 34, 18, '#ff3b30', '42'], ['keys', 116, 14, 9, 11, '#3f6fbf'], ['keys', 116, 30, 9, 11, '#d9dde3'], ['label', 66, 52, 12, 100, '#e8eaf0', 'sans'], ['lamp', 228, 46, 0, 0, '#ff3b30']]),
  'Sweep Eko': P('stomp', '#2f9aa6', 'six', 'white', { d: [['wave', 0.5, 0.462, 0.7, 0.07, '#063b41'], ['arrows', 0.5, 0.64, 0.3, 0.04, '#d8fbff']], led: [0.14, 0.44] }),
  'Trem Eko': P('stomp', '#8a5a9e', 'six', 'silver', { d: [['zig', 0.5, 0.49, 0.7, 0.07, '#f1dcfa']], led: [0.86, 0.44], t: [0.62, 13, 'sans'] }),
  'Lofi Eko': P('stomp', '#d9822b', 'five', 'blk', { fin: 'hammer', ti: '#2a1604', d: [['cassette', 0.5, 0.47, 0.5, 0.11, '#2a1604']], t: [0.61, 13, 'mono'], led: [0.14, 0.43] }),
  'Ring Eko': P('stomp', '#114b5f', 'six', 'gold', { d: [['rings', 0.5, 0.525, 0.34, 0.135, '#ffd166']], t: [0.66, 12, 'sans'], led: [0.14, 0.45] }),
  'Ekoverb': P('wide', '#3f6fbf', 'six', 'white', { d: [['band', 0.5, 0.71, 0.9, 0.4, '#b8456e'], ['waves', 0.5, 0.64, 0.6, 0.09, '#ffd5e2']], t: [0.54, 16, 'edo'], led: [0.5, 0.45] }),

  // ---------- reverbs ----------
  'Room': P('stomp', '#8d9aa8', 'row3', 'blk', { fin: 'metal', ti: '#111216', d: [['frame', 0.5, 0.45, 0.5, 0.14, '#1d242e'], ['frame', 0.5, 0.45, 0.24, 0.07, '#1d242e']], t: [0.6, 15, 'edo'], led: [0.14, 0.4] }),
  'Hall': P('stomp', '#23356b', 'row3', 'gold', { d: [['arches', 0.5, 0.46, 0.7, 0.12, '#e2c36a']], t: [0.62, 16, 'serif'], led: [0.5, 0.33] }),
  'Church': P('stomp', '#4a2f5e', 'row3', 'cream', { d: [['window', 0.5, 0.46, 0.34, 0.18, '#7fb8e0']], t: [0.62, 15, 'serif'], led: [0.14, 0.4] }),
  'Plate': P('wide', '#b4bac1', 'row3', 'silver', { fin: 'metal', ti: '#1b1e24', d: [['frame', 0.5, 0.53, 0.7, 0.22, '#4b515a'], ['disc', 0.17, 0.44, 0.03, 0.028, '#4b515a'], ['disc', 0.83, 0.44, 0.03, 0.028, '#4b515a'], ['disc', 0.17, 0.62, 0.03, 0.028, '#4b515a'], ['disc', 0.83, 0.62, 0.03, 0.028, '#4b515a']], t: [0.53, 20, 'edo'], led: [0.5, 0.36] }),
  'Spring': P('wide', '#868b93', 'row3', 'fender', { fin: 'metal', kp: [[0.2, 0.19, 0.1], [0.5, 0.19, 0.1], [0.8, 0.19, 0.1]], ti: '#ffffff', li: '#1b1e23', d: [['band', 0.5, 0.165, 0.92, 0.3, '#c6cad0'], ['band', 0.5, 0.322, 0.92, 0.014, '#33363c'], ['cloth', 0.5, 0.585, 0.92, 0.22, '#3d4147'], ['spring', 0.5, 0.425, 0.2, 0.036, '#2c2f35']], t: [0.595, 24, 'hand'], led: [0.14, 0.43], screws: true }),
  'Izumi': P('stomp', '#2f8f9d', 'two', 'white', { d: [['drops', 0.5, 0.45, 0.6, 0.13, '#d9fbff']], t: [0.62, 16, 'edo'], led: [0.5, 0.2] }),
  'Northstar': P('stomp', '#101a3a', 'two', 'silver', { d: [['star', 0.5, 0.45, 0.34, 0.2, '#f6e27a'], ['twinkle', 0.5, 0.5, 0.8, 0.2, '#ffffff']], t: [0.63, 13, 'sans'], led: [0.5, 0.2], lc: '#f6e27a' }),
  'Oceandeep': P('stomp', '#0b4f6c', 'two', 'white', { d: [['band', 0.5, 0.49, 0.88, 0.17, '#063043'], ['waves', 0.5, 0.49, 0.76, 0.13, '#4fd0ff']], t: [0.64, 12, 'sans'], led: [0.5, 0.2], lc: '#4fd0ff' }),
  'Sweet Space': P('wide', '#6b3fa0', 'five', 'white', { fin: 'sparkle', d: [['disc', 0.5, 0.56, 0.24, 0.2, '#e88ac0'], ['frame', 0.5, 0.56, 0.5, 0.02, '#ffd5ee']], t: [0.66, 15, 'edo'], led: [0.5, 0.43] }),
  'Shimmer': P('wide', '#d9b6ea', 'five', 'silver', { fin: 'sparkle', ti: '#3a1a52', d: [['twinkle', 0.5, 0.56, 0.8, 0.2, '#ffffff']], t: [0.57, 20, 'edo'], led: [0.5, 0.43], lc: '#c060ff' }),
  'Cloud': P('big', '#c9ddf2', 'six', 'blk', { ti: '#1b3350', d: [['cloud', 0.5, 0.52, 0.56, 0.17, '#ffffff']], t: [0.66, 19, 'edo'], led: [0.12, 0.46], lc: '#3aa0ff' }),

  // ---------- amps ----------
  // Each follows the layout of what it is after: where the panel is, how many controls, what
  // the front is covered with, and lettering of the same kind as the maker's, with no logo copied.

  // tweed combos: controls on top, a cloth window, a small nameplate above it
  'Tweed Lux': TWEED({ n: 3, logo: { font: 'round', size: 12, plate: 'rect metal #6b5a34', ink: '#1a1206', studs: true, panel: true } }),
  'Tweed Prince': TWEED({ n: 2, w: 134, h: 124, g: 'cloth #5a3b22', c: '#d3ae62', logo: { text: 'Tweed Prince', font: 'round', size: 11, plate: 'rect metal #6b5a34', ink: '#1a1206', panel: true } }),
  'Baseman Norm': TWEED({ n: 6, sp: 4, w: 182, h: 156, g: 'cloth #7b3a2a', c: '#c29a50', logo: { font: 'round', size: 13, plate: 'rect metal #6b5a34', ink: '#1a1206', studs: true, panel: true } }),
  // the blond piggyback head: brown panel, wheat cloth, flat chrome script
  'Baseman Bright': A('head', '#e3d3a4', 'bottom #6b3a22 #f6ead0', 'wheat #9a6a3a', { k: 'cream', n: 6, in: 4, sw: 2, pp: '#f3e9c8', strap: '#6b3a22', logo: { font: 'round', size: 17, ink: '#eef1f5', outline: '#4b515a', swoosh: true, tilt: -5, at: [0.38, 0.46] } }),
  // blackface: black panel above, silver sparkle cloth, the name leaning across it
  'Black Twin': A('combo', '#151517', 'top #0d0d0f #e8e8e8', 'silver #9ea4aa', { k: 'davies', n: 8, kr: 5, sp: 2, w: 212, in: 4, lampAt: 'right', pt: 'Black Twin|Reverb-Amp', ptf: 'round', ptw: 40, ptAt: 'right', cr: '#c9cdd2', pp: '#c9cdd2', logo: { font: 'round', size: 19, ink: '#f4f6fa', outline: '#33363d', swoosh: true, tilt: -8, max: 84, at: [0.24, 0.2] } }),
  'Black Prince': A('combo', '#17171a', 'top #0f0f11 #eeeeee', 'silver #858b93', { k: 'davies', n: 4, w: 156, h: 128, in: 2, pp: '#bfc3c8', logo: { font: 'round', size: 15, ink: '#f4f6fa', outline: '#33363d', swoosh: true, tilt: -8, max: 84, at: [0.36, 0.2] }, tags: [[0.7, 0.9, 'Reverb-Amp', 8, '#17181c', 'round']] }),

  // the chime combos: a dark brow with gold block letters over brown diamond cloth
  'Voxy 30HW Norm': AC({ c: '#141415', logo: { text: 'VOXY', font: 'serif', size: 10, space: 2.4, ink: '#d9b45f', area: [9, 9, 176, 24], at: [0.18, 0.52], max: 56 }, tags: [[0.8, 0.155, 'HAND-WIRED', 5.6, '#d6b97c']] }),
  'Voxy 30HW TB': AC({ c: '#c4aa7c', g: 'vox #3b2417', pp: '#5a3a20', brow: [24, '#2a1a10', '#c9a96a'], logo: { text: 'VOXY', font: 'serif', size: 10, space: 2.4, ink: '#e6c777', area: [9, 9, 176, 24], at: [0.18, 0.52], max: 56 }, tags: [[0.8, 0.155, 'TOP BOOST', 5.6, '#d6b97c']] }),

  // the solid-state chorus combo: black panel with silver caps, a white grid, a slanted name
  'Jazz Clean': A('combo', '#17181a', 'top #121316 #e9ecf1', 'grid #26282c', { k: 'silver', n: 9, kr: 4.8, sp: 2, w: 206, in: 2, pt: 'JAZZ CHORUS', ptw: 46, ptAt: 'right', cr: '#d0d4da', lamp: '#ff8a1f', logo: { font: 'geo', italic: true, size: 12, ink: '#eef1f6', outline: '#15161a', max: 76, at: [0.22, 0.88] } }),

  // black with cream piping and a lit nameplate in the cloth
  'Emperor Clean': A('combo', '#1c1c20', 'top #c7a34e #2a1d00', 'cloth #34343a', { k: 'chicken', n: 6, sp: 2, w: 190, pp: '#e7d9a8', logo: { font: 'geo', size: 13, space: 1.4, plate: 'rect #101012 #e7d9a8', ink: '#ffe9a8', max: 118 } }),
  'Emperor Drive': A('head', '#4a1620', 'bottom #c7a34e #2a1d00', 'salt #333036', { k: 'chicken', n: 6, pp: '#e7d9a8', logo: { font: 'geo', size: 13, space: 1.4, plate: 'rect #101012 #e7d9a8', ink: '#ffe9a8', max: 130 } }),
  'Match 30 Clean': A('combo', '#111113', 'top #141416 #e9d9a8', 'cloth #43242a', { k: 'chicken', n: 6, sp: 2, w: 186, pp: '#e9e2cf', extra: 'vents', lamp: '#2fd0c0', logo: { font: 'geo', size: 12, space: 1.6, plate: 'rect #0e3f3a #e9d9a8', ink: '#dffaf2', max: 116 } }),
  'Hot Kitty Drive': A('combo', '#131317', 'top #cfd3d8 #1a1a1a', 'cloth #32283a', { k: 'silver', n: 6, pp: '#d8456a', lamp: '#ff4f8a', logo: { font: 'brush', size: 27, ink: '#ffe3ec', outline: '#c42a59', swoosh: true, tilt: -6 } }),

  // wicker cloth, a metal nameplate
  'Superstar Clean': A('combo', '#e4dac0', 'top #c9ced6 #17181c', 'wicker #8a6a3a', { k: 'cream', n: 7, strap: '#5a3a20', logo: { text: 'SUPERSTAR', font: 'plate', size: 10, space: 1, plate: 'rect metal #6b727c', ink: '#17181c', studs: true, max: 120, at: [0.5, 0.2] }, tags: [[0.5, 0.86, 'Clean', 13, '#fff6df', 'round']] }),
  'Superstar Drive': A('combo', '#7a4a24', 'top #15161a #eeeeee', 'wicker #c9a46a', { x: 'wood', k: 'blk', n: 8, logo: { text: 'SUPERSTAR', font: 'plate', size: 10, space: 1, plate: 'rect metal #6b727c', ink: '#17181c', studs: true, max: 120, at: [0.5, 0.2] }, tags: [[0.5, 0.86, 'Drive', 13, '#2a1606', 'round']] }),

  // the German-born boutique heads: gold or chrome panel, a big script on tan cloth
  'Glacian Clean': A('head', '#e9e4d6', 'top #c9a64c #241a00', 'wheat #a98a5c', { k: 'blk', n: 8, sw: 2, pp: '#b8a36a', logo: { font: 'round', size: 23, ink: '#f7f8fb', outline: '#4b515a', swoosh: true } }),
  'Glacian Drive': A('head', '#1d1f23', 'top #c9a64c #241a00', 'wheat #8a6c44', { k: 'blk', n: 8, sw: 2, pp: '#b61f2e', logo: { font: 'round', size: 23, ink: '#f7f8fb', outline: '#4b515a', swoosh: true } }),
  'Boger XT Blue M': A('head', '#151c36', 'bottom #c3c8cf #111111', 'salt #222a52', { k: 'blk', n: 10, kr: 5.4, w: 208, sw: 1, pp: '#4a7dff', lamp: '#4a9dff', logo: { font: 'round', size: 24, ink: '#e6efff', outline: '#2a4a9a', swoosh: true } }),

  // the British stacks. Before the plexi: checked cloth and the little coffin-shaped nameplate
  'Marshell 45': A('head', '#2b1739', 'bottom #c9a64c #241a00', 'checker #57544c', { k: 'gold', n: 6, in: 4, inAt: 'right', sw: 2, pp: '#c9a64c', cr: '#222222', logo: { text: 'Marshell 45', font: 'hand', size: 19, plate: 'rect #141210 #e2c36a', ink: '#f6e3a8', max: 108 } }),
  'Marshell 45+': A('head', '#3b1c52', 'bottom #c9a64c #241a00', 'checker #a89f86', M45P),
  'Marshell 45 Jump': A('head', '#3b1c52', 'bottom #c9a64c #241a00', 'checker #a89f86', { ...M45P, jumper: true }),
  // the plexi: covering all over the front, gold piping in two parts, a narrow gold plexiglass panel
  'Marshell 50': PLEXI('#151515', { pp: '#c9a64c', tags: [[0.86, 0.19, '50', 11, '#e2c36a', 'hand']] }),
  'Marshell 50+': PLEXI('#202023', { pp: '#b8a36a', tags: [[0.86, 0.19, '50+', 11, '#e2c36a', 'hand']] }),
  'Marshell 50 Jump': PLEXI('#202023', { pp: '#b8a36a', jumper: true, tags: [[0.86, 0.19, '50+', 11, '#e2c36a', 'hand']] }),
  // the eighties head: white piping, the big script in the middle, series name on the gold panel
  'Marshell 800': A('head', '#121213', 'bottom #c8a24a #1d1400', 'cloth #232323', { cover: true, k: 'gold', n: 7, w: 214, h: 94, in: 2, inAt: 'right', sw: 2, pt: '800|LEAD SERIES', ptw: 40, pp: '#f1ede0', split: '#f1ede0', cr: '#222222', logo: { text: 'Marshell', font: 'hand', size: 38, at: [0.5, 0.52], max: 140 } }),
  'Marshell 900': A('head', '#151518', 'bottom #17181c #e9d9a8', 'mesh #34373c', { k: 'gold', n: 9, w: 214, h: 102, ph: 30, in: 2, sw: 1, lampAt: 'left', pt: '900|HI GAIN', ptw: 34, ptAt: 'right', pp: '#9aa0a8', cr: '#222222', logo: { text: 'Marshell', font: 'hand', size: 36, max: 130 } }),

  // the Californian heads and combos: hardwood or leather, wicker, many small controls
  'Messe IIC+ 1': A('head', '#8b5a2b', 'bottom #151517 #eeeeee', 'wicker #b9935a', { x: 'wood', k: 'blk', n: 9, kr: 4.8, in: 1, sw: 2, logo: { text: 'Messe', font: 'round', size: 25, ink: '#1c1208', outline: '#f2d9a8', swoosh: true }, tags: [[0.8, 0.52, 'IIC+', 9, '#1c1208', 'geo']] }),
  'Messe IIC+ 2': A('combo', '#151517', 'top #151517 #eeeeee', 'wicker #a9854e', { k: 'blk', n: 8, kr: 4.6, w: 160, h: 134, in: 1, logo: { text: 'Messe', font: 'round', size: 23, ink: '#1c1208', outline: '#f2d9a8', swoosh: true, at: [0.5, 0.22] }, tags: [[0.78, 0.9, 'IIC+', 9, '#1c1208', 'geo']] }),
  'Messe IIC+ 3': A('head', '#5b2f17', 'bottom #1a1a1c #eeeeee', 'wicker #7a5a34', { x: 'wood', k: 'silver', n: 9, kr: 4.8, h: 104, in: 1, sw: 2, logo: { text: 'Messe', font: 'round', size: 27, ink: '#f6e3b8', outline: '#2a1606', swoosh: true }, tags: [[0.8, 0.58, 'IIC+', 9, '#f6e3b8', 'geo']] }),
  'Messe IV Lead 1': A('head', '#1d1d21', 'bottom #101012 #eeeeee', 'wicker #c0985c', { k: 'blk', n: 16, rows: 2, ph: 34, kr: 4.4, w: 214, h: 102, in: 1, sw: 1, logo: { text: 'MESSE', font: 'plate', size: 11, space: 2, plate: 'rect metal #6b727c', ink: '#17181c', studs: true, max: 92 }, tags: [[0.83, 0.3, 'MARK IV', 8, '#1c1208', 'geo']] }),
  'Messe IV Lead 2': A('combo', '#6b3f1f', 'top #111111 #eeeeee', 'wicker #d0aa6c', { x: 'wood', k: 'blk', n: 14, rows: 2, ph: 34, kr: 4.2, w: 170, h: 142, in: 1, logo: { text: 'MESSE', font: 'plate', size: 10, space: 2, plate: 'rect metal #6b727c', ink: '#17181c', studs: true, max: 90, at: [0.5, 0.18] }, tags: [[0.5, 0.91, 'MARK IV', 8, '#1c1208', 'geo']] }),
  'Messe IV Lead 3': A('combo', '#1b1b1f', 'top #101012 #d9b45a', 'mesh #26262c', { k: 'gold', n: 14, rows: 2, ph: 34, kr: 4.2, w: 170, h: 142, in: 1, pp: '#d9b45a', logo: { text: 'MESSE', font: 'plate', size: 10, space: 2, plate: 'rect gold #6b5210', ink: '#17181c', studs: true, max: 90, at: [0.5, 0.18] }, tags: [[0.5, 0.91, 'MARK IV', 8, '#f2d9a8', 'geo']] }),
  // diamond plate, a long steel nameplate, two rows of controls
  'Rector Dual V': A('head', '#131315', 'bottom #0e0e10 #eeeeee', 'plate #9aa0a8', { k: 'silver', n: 14, rows: 2, ph: 36, kr: 4.6, w: 214, h: 106, in: 1, sw: 2, cr: '#222222', pt: 'DUAL|RECTOR', ptw: 34, ptAt: 'right', logo: { text: 'RECTOR', font: 'geo', size: 13, space: 3, plate: 'rect metal #41464e', ink: '#17181c', studs: true, max: 120 } }),
  'Rector Dual M': A('head', '#18181a', 'bottom #a81f24 #ffffff', 'plate #6f757e', { k: 'blk', n: 14, rows: 2, ph: 36, kr: 4.6, w: 214, h: 106, in: 1, sw: 2, cr: '#c9cdd3', pt: 'DUAL|RECTOR', ptw: 34, ptAt: 'right', logo: { text: 'RECTOR', font: 'geo', size: 13, space: 3, plate: 'rect metal #41464e', ink: '#17181c', studs: true, max: 120 } }),
  'Messe Bass 400': A('head', '#111113', 'bottom #16171b #cccccc', 'mesh #3a3a3e', { k: 'silver', n: 16, rows: 2, ph: 36, kr: 4.4, w: 220, h: 108, in: 2, sw: 2, cr: '#c9cdd3', logo: { text: 'MESSE BASS', font: 'plate', size: 11, space: 2, plate: 'rect metal #41464e', ink: '#17181c', studs: true, max: 130 } }),

  // the hundred-watt American lead: chrome panel, slots, wide small letters
  'Soloist 100 Crunch': A('head', '#19191c', 'bottom #c9ccd1 #111111', 'slots #2a2d31', { k: 'blk', n: 9, kr: 5.6, w: 208, in: 1, sw: 2, logo: { text: 'soloist', font: 'geo', size: 26, space: 2.4, ink: '#f4f6f9', outline: '#101113', max: 150 }, tags: [[0.86, 0.6, '100', 9, '#f4f6f9', 'geo']] }),
  'Soloist 100 Lead': A('head', '#4a3560', 'bottom #c9ccd1 #111111', 'slots #3a2c4a', { x: 'snake', k: 'blk', n: 9, kr: 5.6, w: 208, in: 1, sw: 2, cr: '#c9ccd1', logo: { text: 'soloist', font: 'geo', size: 26, space: 2.4, ink: '#f4f6f9', outline: '#241536', max: 150 }, tags: [[0.86, 0.6, '100', 9, '#f4f6f9', 'geo']] }),

  // the modded-British heads: a flowing script with a line under it
  'Fryman B1': A('head', '#e4cf9c', 'bottom #c9a64c #1d1400', 'salt #2f2b26', { k: 'cream', n: 7, sw: 2, pp: '#f6ecd0', logo: { font: 'hand', size: 29, ink: '#f6e3a8', swoosh: true } }),
  'Fryman B2': A('head', '#dcc48c', 'bottom #15161a #d9b45a', 'cloth #5a1f1f', { k: 'gold', n: 7, sw: 2, pp: '#15161a', logo: { font: 'hand', size: 29, ink: '#ffe9b0', swoosh: true } }),
  'Fryman HB': A('head', '#151517', 'bottom #e4cf9c #222222', 'checker #8f805c', { k: 'blk', n: 7, sw: 2, pp: '#e4cf9c', logo: { font: 'hand', size: 29, ink: '#fff1c8', outline: '#1a1508', swoosh: true } }),
  'Fryman HB+': A('head', '#eadcb2', 'bottom #6e1f2a #ffffff', 'basket #2b2823', { k: 'chicken', n: 7, sw: 2, cr: '#222222', logo: { font: 'hand', size: 29, ink: '#fff1c8', swoosh: true } }),

  // brushed aluminium and spaced capitals
  'Dizzle VH B': A('head', '#17181c', 'bottom #c3c8cf #111111', 'grid #24272c', { k: 'blk', n: 11, kr: 5, w: 216, h: 96, in: 1, cr: '#b9bec5', lamp: '#3ac0ff', logo: { text: 'DIZZLE', font: 'geo', size: 17, space: 6, plate: 'rect metal #6b727c', ink: '#15161a', max: 140 }, tags: [[0.89, 0.34, 'VH B', 8, '#eef1f6', 'geo']] }),
  'Dizzle VH S': A('head', '#c3c8cf', 'bottom #17181c #7fd3ff', 'grid #1a1c21', { x: 'smooth', k: 'blk', n: 11, kr: 5, w: 216, h: 96, in: 1, lamp: '#3ac0ff', logo: { text: 'DIZZLE', font: 'geo', size: 17, space: 6, ink: '#e9f6ff', outline: '#0e1014', max: 140 }, tags: [[0.89, 0.34, 'VH S', 8, '#7fd3ff', 'geo']] }),
  'Dizzle VH+ B': A('head', '#10213c', 'bottom #c3c8cf #111111', 'mesh #1d2740', { k: 'silver', n: 11, kr: 5, w: 216, h: 96, in: 1, pp: '#4aa8ff', lamp: '#3ac0ff', logo: { text: 'DIZZLE', font: 'geo', size: 17, space: 6, ink: '#ffffff', outline: '#0b1730', max: 140 }, tags: [[0.89, 0.34, 'VH+ B', 8, '#9fd2ff', 'geo']] }),
  'Dizzle VH+ S': A('head', '#34363c', 'bottom #c3c8cf #111111', 'grid #121316', { k: 'davies', n: 11, kr: 4.8, w: 216, h: 96, in: 1, pp: '#d9dde3', logo: { text: 'DIZZLE', font: 'geo', size: 17, space: 6, plate: 'rect #101113 #c9ced6', ink: '#eef1f6', max: 140 }, tags: [[0.89, 0.34, 'VH+ S', 8, '#eef1f6', 'geo']] }),

  // metal mesh and tall chrome letters
  'Engle Saga 1': A('head', '#131315', 'bottom #101012 #e5e5e5', 'slots #2e3136', { k: 'silver', n: 11, kr: 5.2, w: 218, h: 100, in: 1, sw: 1, cr: '#d0d4da', logo: { text: 'ENGLE', font: 'block', size: 27, space: 4, ink: '#e8ecf2', outline: '#5b626c', max: 130 }, tags: [[0.86, 0.5, 'SAGA 1', 8, '#e8ecf2', 'geo']] }),
  'Engle Saga 2': A('head', '#1b1b1e', 'bottom #b9bec5 #111111', 'slots #3a3e45', { k: 'blk', n: 11, kr: 5.2, w: 218, h: 100, in: 1, sw: 1, cr: '#d0d4da', pp: '#b0221f', logo: { text: 'ENGLE', font: 'block', size: 27, space: 4, ink: '#e8ecf2', outline: '#7a1512', max: 130 }, tags: [[0.86, 0.5, 'SAGA 2', 8, '#e8ecf2', 'geo']] }),

  // the high-gain American: an oval badge, a steel panel, the number big in a corner
  'Eddie 51': A('head', '#111113', 'top #b9bec5 #111111', 'mesh #2a2a2e', { k: 'blk', n: 9, kr: 5.6, w: 210, h: 96, in: 2, cr: '#222222', logo: { text: 'Eddie', font: 'hand', size: 17, plate: 'oval metal #6b727c', ink: '#15161a', max: 80, at: [0.5, 0.3] }, tags: [[0.85, 0.88, '51', 20, '#f2f3f5', 'block']] }),

  // orange covering, woven cloth, a white panel
  'Tangerine R100': A('head', '#ee7326', 'bottom #f5f0e4 #222222', 'wheat #d8c19a', { k: 'blk', n: 8, sw: 2, pp: '#f5f0e4', strap: '#151517', logo: { text: 'Tangerine', font: 'slab', size: 17, plate: 'round #f7f2e6 #222222', ink: '#151517', max: 108 } }),

  // the bass heads and the flip-top
  'Ampage Classic': A('head', '#1c1e23', 'top #d4d8de #111111', 'silver #7f98b0', { k: 'blk', n: 9, w: 210, h: 118, in: 2, sw: 2, cr: '#c9cdd3', lamp: '#ff8a1f', logo: { text: 'Ampage', font: 'hand', size: 17, plate: 'rect #15161a #d4d8de', ink: '#f4f6f9', max: 76, at: [0.2, 0.2] }, tags: [[0.78, 0.9, 'CLASSIC', 9, '#f4f6f9', 'geo']] }),
  'Ampage Flip': A('combo', '#1b2440', 'top #d4d8de #111111', 'checker #56688c', { k: 'blk', n: 4, w: 148, h: 156, in: 2, pp: '#d4d8de', logo: { text: 'Ampage', font: 'hand', size: 16, plate: 'oval #15161a #d4d8de', ink: '#f4f6f9', max: 70, at: [0.5, 0.2] }, tags: [[0.5, 0.91, 'FLIP TOP', 7, '#f4f6f9', 'geo']] }),
  'Voxy Bass': A('head', '#161617', 'top #c9a64c #1d1400', 'vox #3b2417', { k: 'chicken', n: 7, h: 104, kl: ['VOL', 'GAIN', 'BASS', 'LOW', 'MID', 'HIGH', 'MASTER'], pp: '#eeeeee', logo: { text: 'VOXY', font: 'serif', size: 18, space: 5, ink: '#d9b45f', outline: '#1a1206', max: 110, plate: 'rect #0f0f10 #c9a96a' }, tags: [[0.86, 0.9, 'BASS', 8, '#d6b97c', 'serif']] }),
  // small acoustic boxes
  'Acoustic Preamp 1': A('combo', '#bd8a4e', 'top #2a2a2a #eeeeee', 'mesh #303032', { x: 'wood', k: 'silver', n: 5, w: 130, h: 118, lamp: '#35d060', logo: { text: 'acoustic 1', font: 'geo', size: 10, plate: 'rect #2a2a2a #c9ced6', ink: '#ffffff', max: 84 } }),
  'Acoustic Preamp 2': U(176, 104, '#b9bec5', [['face', 8, 8, 160, 88, '#2d3036'], ['knobs', 30, 30, 4, 38, 'white', 10], ['knobs', 50, 58, 2, 76, 'cream', 9], ['lamp', 88, 58, 0, 0, '#35d060'], ['label', 88, 86, 12, 150, '#e8eaf0', 'sans']]),
  'Alchemy Pre': U(248, 80, '#14161a', [['face', 14, 6, 220, 68, '#20242c'], ['ears', 0, 0, 0, 0], ['knobs', 40, 30, 3, 26, 'silver', 9], ['knobs', 150, 30, 3, 26, 'silver', 9], ['lamp', 124, 30, 0, 0, '#3ac0ff'], ['keys', 34, 46, 2, 10, '#c9ced6'], ['keys', 190, 46, 2, 10, '#c9ced6'], ['label', 124, 68, 13, 140, '#cfe0f4', 'serif']]),

  // ---------- cabinets ----------
  'Super Zep 1x6': C('#2b3a55', 'stripes #aab6c9', { pp: '#e8e8e8', lg: 'tag #e8e8e8 #2b3a55 top' }),
  'Tweed Chap 1x8': C('#c9a35a', 'cloth #6b4a2a', { x: 'tweed', lg: 'tag #f3e3b5 #2b1a0e top' }),
  'Black Lux 1x12': C('#151517', 'silver #9da2a8', { pp: '#cfd3d8', lg: 'script - #ffffff top' }),
  'Black Vint 1x12': C('#19191c', 'silver #6f88a0', { pp: '#cfd3d8', cr: '#c9cdd2', lg: 'script - #dfeaff corner' }),
  'Glacian 1x12': C('#e9e4d6', 'cloth #6b6f76', { pp: '#b8a36a', lg: 'script - #ffffff top' }),
  'Bad Kitty 1x12': C('#131317', 'cloth #32283a', { pp: '#d8456a', lg: 'round #d8456a #ffffff top' }),
  'Voxy 1x12': C('#141415', 'vox #4a1c1f', { pp: '#e9e2cf', ppw: 1.1, hide: true, brow: [20, '#0f0f10', '#c9a96a'], logo: { text: 'VOXY', font: 'serif', size: 9, space: 2.2, ink: '#d9b45f', at: [0.2, 0.5], max: 46 } }),
  'Tweed Lux 1x12': C('#c29a50', 'cloth #4a2f1c', { x: 'tweed', lg: 'tag #f3e3b5 #2b1a0e corner' }),
  'Ace 20 1x12': C('#1f4a3a', 'wheat #cbb689', { pp: '#e9e2cf', lg: 'oval #e9e2cf #1f4a3a top' }),
  'UK G12M 1x12': C('#131313', 'salt #57544c', { pp: '#f1ead6', lg: 'coffin #f1ead6 #141414 top' }),
  'Voxy 2x12': C('#141415', 'vox #3b2417', { pp: '#e9e2cf', ppw: 1.1, hide: true, brow: [20, '#0f0f10', '#c9a96a'], logo: { text: 'VOXY', font: 'serif', size: 9, space: 2.2, ink: '#d9b45f', at: [0.15, 0.5], max: 46 } }),
  'Emperor 2x12': C('#4a1620', 'cloth #2a2426', { pp: '#c7a34e', lg: 'oval #f2e7c4 #4a1620 mid' }),
  'Jazz Twin 2x12': C('#18191b', 'mesh #4a4e55', { cr: '#d0d4da', lg: 'bar #b9bec5 #15161a top' }),
  'Black Twin 2x12': C('#121214', 'silver #aeb3b9', { cr: '#d0d4da', pp: '#c9cdd2', lg: 'script - #ffffff top' }),
  'Tweed Super 2x10': C('#bd9550', 'cloth #7b3a2a', { x: 'tweed', lg: 'script - #f5e7bd top' }),
  'Boutique 2x12': C('#6b3a1c', 'wicker #d9b87a', { x: 'wood', lg: 'bar #20120a #f2d9a8 mid' }),
  'Baseman 2x12': C('#dcc894', 'wheat #9d7c46', { pp: '#7a5a30', lg: 'bar #6b4a2a #fff3d6 top' }),
  'Superb 2x12': C('#28457a', 'stripes #c5d0e2', { pp: '#dfe6f0', lg: 'tag #dfe6f0 #28457a mid' }),
  'Superstar 2x12': C('#e4dac0', 'wicker #8a6a3a', { lg: 'bar #2a2a2a #ffffff mid' }),
  'Twin Rock 2x12': C('#7a4a24', 'salt #2f2b26', { x: 'wood', pp: '#e4cf9c', lg: 'oval #e4cf9c #2a1708 top' }),
  'Bluesky 2x12': C('#79aed8', 'salt #1d2733', { pp: '#f2f7ff', lg: 'tag #ffffff #1d4f7c top' }),
  'Baseman 4x10': C('#c7a056', 'cloth #6e2f24', { x: 'tweed', lg: 'script - #f5e7bd mid' }),
  'UK Lead 4x12': C('#131313', 'checker #4a473f', { pp: '#f1ead6', slant: true, lg: 'script - #ffffff mid' }),
  'UK Trad 4x12': C('#181818', 'basket #6f6752', { pp: '#f1ead6', lg: 'script - #ffffff top' }),
  'UK Modern 4x12': C('#17171a', 'mesh #2a2a2e', { pp: '#c8a24a', slant: true, cr: '#222222', lg: 'bar #c8a24a #1d1400 top' }),
  'UK Green 4x12': C('#121212', 'salt #2f4a34', { pp: '#f1ead6', lg: 'coffin #2f6b3b #ffffff mid' }),
  'Eddie 4x12': C('#111113', 'stripes #2e2e33', { pp: '#b0221f', extra: 'stripes', lg: 'italic - #ffffff top' }),
  'Rector 4x12': C('#131315', 'plate #8d939c', { cr: '#c9cdd3', lg: 'bar #0e0e10 #ffffff top' }),
  'Boger 4x12': C('#151c36', 'cloth #222a52', { pp: '#4a7dff', lg: 'script - #a8c8ff mid' }),
  'Engle 4x12': C('#161619', 'mesh #43474e', { cr: '#d0d4da', lg: 'bar #d0d4da #111111 mid' }),
  'Urban 4x12': C('#55595f', 'grid #1f2126', { x: 'smooth', pp: '#111111', cr: '#222222', lg: 'bar #111111 #ffffff top' }),
  'Soloist 4x12': C('#4a3560', 'stripes #221c2c', { x: 'snake', slant: true, lg: 'bar #c9ccd1 #111111 top' }),
  'Tang 4x12': C('#ee7326', 'wicker #d8c19a', { pp: '#222222', lg: 'bar #f5f0e4 #e0621a top' }),
  'Hiway 4x12': C('#141414', 'salt #2f3033', { pp: '#e8e8e8', cr: '#d0d4da', lg: 'bar #141414 #ffffff mid' }),
  'UK Black 4x12': C('#0f0f10', 'basket #1c1c1c', { pp: '#bbbbbb', lg: 'coffin #e8e0c8 #111111 mid' }),
  'The Way 4x12': C('#161616', 'silver #c2c6cb', { cr: '#222222', lg: 'oval #111111 #ffffff mid' }),
  'Dizzle 4x12': C('#1d1e22', 'grid #16181c', { pp: '#c3c8cf', cr: '#c3c8cf', lg: 'bar #c3c8cf #111111 mid' }),
  'Triple 4x12': C('#2c2e33', 'mesh #55595f', { pp: '#d8a018', lg: 'bar #d8a018 #17181c top' }),
  'UK T75 4x12': C('#141414', 'checker #6f6a5c', { pp: '#f1ead6', lg: 'tag #f1ead6 #141414 corner' }),
  'US King 4x12': C('#121214', 'mesh #1d1e23', { pp: '#c9cdd3', cr: '#c9cdd3', extra: 'stripes', lg: 'bar #c9cdd3 #111111 top' }),
  'Adam 1x15': C('#1c1c1f', 'mesh #6f767e', { cr: '#222222', lg: 'oval #e8eaf0 #17181c top' }),
  'Worker 1x15': C('#111113', 'grid #3a3d42', { cr: '#c9cdd3', lg: 'bar #c9cdd3 #111111 top' }),
  'Flip Top 1x15': C('#1b2440', 'checker #56688c', { pp: '#d4d8de', lg: 'bar #1b2440 #ffffff top' }),
  'US Bass 2x10': C('#2c2e33', 'wicker #a9854e', { lg: 'bar #17181c #e9d9a8 top' }),
  'Mark 2x10': C('#111113', 'mesh #2c2c30', { pp: '#f2c318', lg: 'tag #f2c318 #111113 mid' }),
  'Adam 4x10': C('#212327', 'mesh #8a9199', { cr: '#222222', lg: 'oval #e8eaf0 #17181c mid' }),
  'Ampage 4x10': C('#17191d', 'silver #7f98b0', { cr: '#c9cdd3', lg: 'italic - #ffffff mid' }),
  'Worker 4x10': C('#161618', 'grid #55595f', { pp: '#777777', lg: 'bar #c9cdd3 #111111 mid' }),
  'Hacker 4x12': C('#3b3e44', 'mesh #2a2c31', { cone: '#c3c8cf', see: 0.85, lg: 'bar #15161a #ffffff top' }),
  'Ampage 8x10': C('#15171a', 'silver #8fa8bf', { cr: '#c9cdd3', wheels: true, lg: 'italic - #ffffff top' }),

  // ---------- acoustic bodies ----------
  'Dreadnought 1': B('dreadnought', '#dda860', { guard: '#2a1a10' }),
  'Dreadnought 2': B('dreadnought', '#8a4323', { edge: '#2a0f05', guard: '#0f0a08', bind: '#c9a64c', rosette: '#2f7d6b' }),
  'Orchestal': B('om', '#d09550', { guard: '#3a2012', rosette: '#8a1f24' }),
  'Jumbo': B('jumbo', '#d9932f', { edge: '#3a0d05', guard: '#17100c' }),
  'Hum Bird': B('dreadnought', '#e0902c', { edge: '#8a1508', guard: '#7a2a12', art: 'bird' }),
  'Auditorium': B('cutaway', '#e3b878', { rosette: '#2a5a8a' }),
  'Classical': B('classical', '#c98a40', { rosette: '#1f6b55', bind: '#3a1f0d' }),
  'Mandolin': B('mandolin', '#b0521d', { edge: '#2a0d04', strings: 8 }),
  'Fretless Bass': B('jumbo', '#6a371a', { edge: '#1a0803', strings: 4, fretless: true, bind: '#c9b48a' }),
  'Double Bass': B('upright', '#a4612b', { edge: '#3a1404', strings: 4, fretless: true, bind: '#2a1408' }),
};
})();
