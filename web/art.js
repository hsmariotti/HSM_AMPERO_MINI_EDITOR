// Our own drawings of the gear, one for every model, with no brand marks: the model's name is
// what is written on it. designs.js says what each one looks like; this file turns that into
// SVG with a little depth.
'use strict';

const { PAINT, art } = (() => {

// the colour of a block in the chain, by family
const PAINT = {
  comp: '#3f7fd1', boost: '#d9c7a0', overdrive: '#3fa66a', distortion: '#e2782f', fuzz: '#b8452f', wah: '#3a3f49',
  chorus: '#4fb6d6', flanger: '#8a62c9', phaser: '#e9912d', vibrato: '#d0538f', tremolo: '#5d8f4e', vibe: '#7a5a3a',
  pitch: '#c9384f', synth: '#5b6b7f', tape: '#8a6a45', gate: '#8b929c', acsim: '#c59a5b', eq: '#4f8f6b', delay: '#2f9aa6',
  reverb: '#4a63c4', clean: '#d8c9a8', crunch: '#b88a2e', lead: '#8f1f24', bassamp: '#2d4a6b', preamp: '#7b5b3a',
};

// ---------- small tools ----------

const n1 = n => Math.round(n * 10) / 10;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => {
  const to = rgb(b);
  return '#' + rgb(a).map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('');
};
const lit = (c, t) => mix(c, '#ffffff', t);
const dim = (c, t) => mix(c, '#000000', t);
const dark = c => rgb(c).reduce((sum, v, i) => sum + v * [0.3, 0.59, 0.11][i], 0) < 128;

/** A repeatable random source, so a model always looks the same. */
function chance(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const FONTS = {
  sans: "'Noto Sans', sans-serif", edo: "Edo, 'Noto Sans', sans-serif",
  serif: "Georgia, 'Times New Roman', serif", mono: 'ui-monospace, Menlo, monospace',
  // screen printing on metal
  print: "'DIN Condensed', 'Oswald', 'Roboto Condensed', 'Arial Narrow', 'Noto Sans', sans-serif",
  // lettering in the manner of the makers'; each falls back to something of the same kind
  hand: "'SignPainter', 'Brush Script MT', 'Segoe Script', cursive",
  brush: "'Brush Script MT', 'SignPainter', 'Segoe Script', cursive",
  round: "'Snell Roundhand', 'Brush Script MT', 'Segoe Script', cursive",
  plate: "Copperplate, 'Copperplate Gothic Bold', Rockwell, Georgia, serif",
  slab: "'Superclarendon', 'Cooper Black', Rockwell, Georgia, serif",
  geo: "Futura, 'Century Gothic', 'Avenir Next', 'Noto Sans', sans-serif",
  block: "Impact, 'Haettenschweiler', 'Arial Narrow Bold', 'Noto Sans', sans-serif",
};
// how wide a letter is, for each, as a share of its height; and how heavy it is drawn
const WIDE = { edo: 0.56, print: 0.5, hand: 0.42, brush: 0.44, round: 0.52, plate: 0.72, slab: 0.68, geo: 0.62, block: 0.54 };
const WEIGHT = { edo: 400, hand: 600, brush: 400, round: 900, block: 400, geo: 700, plate: 700, slab: 800, print: 700 };

// ---------- lettering as shapes ----------

/** The outlines of the lettering (glyphs.js, written by bake/bake.js), if that file is there. */
const LETTERS = typeof GLYPHS === 'undefined' ? null : GLYPHS;
const cut = new Map();
/** The outline of a letter as a list: a command letter, then its numbers (x, y, x, y ...). */
function outline(id) {
  let list = cut.get(id);
  if (!list) {
    list = LETTERS.l[id].match(/[MLQCZ]|-?[\d.]+/g).map(t => (/[A-Z]/.test(t) ? t : Number(t)));
    cut.set(id, list);
  }
  return list;
}

/**
 * How a text is written, as [width, letter, x, place in the text, ...]: as it was made in glyphs.js, or, for a text
 * that was not (a name the player typed), letter by letter. Null when a letter is missing.
 */
function lettering(font, string, spacing) {
  const baked = (spacing === 0 ? LETTERS.t : LETTERS.n)[font];
  if (baked && baked[string]) return baked[string];
  const single = LETTERS.t[font];
  if (!single) return null;
  const run = [0];
  let place = 0;
  for (const ch of string) {
    const one = single[ch];
    if (!one) return null;
    for (let i = 1; i < one.length; i += 3) run.push(one[i], one[i + 1] + run[0], place);
    run[0] += one[0];
    place += ch.length;
  }
  return run;
}

/** The path of a text, centred on x, written on the baseline y. `squeeze` is the length it is made to fill (0: its own). */
function inked(run, count, size, spacing, squeeze, x, y, transform, fill, extra, heavier = 0) {
  const k = size / 1000;
  const more = heavier * size;                 // a face with no bold of its own: a browser draws it twice, a little apart
  const natural = run[0] * k + spacing * count + more * count;
  const stretch = squeeze ? squeeze / natural : 1;
  const start = x - natural * stretch / 2;
  const r2 = v => Math.round(v * 100) / 100;
  let d = '';
  for (let i = 1; i < run.length; i += 3) {
    for (const shift of more ? [0, more] : [0]) {
      const ox = start + (run[i + 1] * k + run[i + 2] * (spacing + more) + shift) * stretch;
      let isY = false, afterNumber = false;
      for (const t of outline(run[i])) {
        if (typeof t === 'string') { d += t; isY = afterNumber = false; continue; }
        d += (afterNumber ? ' ' : '') + r2(isY ? y + t * k : ox + t * k * stretch);
        isY = !isY;
        afterNumber = true;
      }
    }
  }
  return `<path ${transform ? `transform="${transform}" ` : ''}d="${d}" fill="${fill}" ${extra}/>`;
}

let serial = 0;

/** One drawing: it gathers shapes and paints, and keeps the box around all that was drawn. */
function sheet(name) {
  const defs = [], parts = [];
  const box = [1e9, 1e9, -1e9, -1e9];
  let turned = null;
  const see = (x, y) => {
    if (turned) [x, y] = turned(x, y);
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
  };
  const id = () => `art${++serial}`;
  const stops = list => list.map(([o, c, a]) =>
    `<stop offset="${o}" stop-color="${c}"${a === undefined ? '' : ` stop-opacity="${a}"`}/>`).join('');
  const d = points => 'M' + points.map(p => `${n1(p[0])} ${n1(p[1])}`).join('L');
  const g = {
    rnd: chance(name),
    see,
    // the room each control takes, for check_art.js: [what it is, its outline]
    marks: [],
    mark(kind, points) { g.marks.push([kind, hull(points)]); },
    add: s => parts.push(s),
    /** Draws what `draw` draws, turned by `degrees` around a point. */
    turn(degrees, cx, cy, draw) {
      const [sin, cos] = [Math.sin(degrees * Math.PI / 180), Math.cos(degrees * Math.PI / 180)];
      turned = (x, y) => [cx + cos * (x - cx) - sin * (y - cy), cy + sin * (x - cx) + cos * (y - cy)];
      parts.push(`<g transform="rotate(${degrees} ${cx} ${cy})">`);
      draw();
      parts.push('</g>');
      turned = null;
    },
    linear(list, x1 = 0, y1 = 0, x2 = 1, y2 = 1) {
      const i = id();
      defs.push(`<linearGradient id="${i}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops(list)}</linearGradient>`);
      return `url(#${i})`;
    },
    radial(list, cx = 0.5, cy = 0.5, r = 0.5) {
      const i = id();
      defs.push(`<radialGradient id="${i}" cx="${cx}" cy="${cy}" r="${r}">${stops(list)}</radialGradient>`);
      return `url(#${i})`;
    },
    pattern(w, h, body, transform = '') {
      const i = id();
      defs.push(`<pattern id="${i}" width="${w}" height="${h}" patternUnits="userSpaceOnUse"${transform && ` patternTransform="${transform}"`}>${body}</pattern>`);
      return `url(#${i})`;
    },
    poly(points, fill, extra = '') {
      points.forEach(p => see(p[0], p[1]));
      parts.push(`<path d="${d(points)}Z" fill="${fill}" ${extra}/>`);
    },
    line(points, stroke, width, extra = '') {
      points.forEach(p => see(p[0], p[1]));
      parts.push(`<path d="${d(points)}" fill="none" stroke="${stroke}" stroke-width="${n1(width)}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`);
    },
    path(data, fill, extra = '') { parts.push(`<path d="${data}" fill="${fill}" ${extra}/>`); },
    rect(x, y, w, h, fill, rx = 0, extra = '') {
      see(x, y); see(x + w, y + h);
      parts.push(`<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="${rx}" fill="${fill}" ${extra}/>`);
    },
    circle(x, y, r, fill, extra = '') {
      see(x - r, y - r); see(x + r, y + r);
      parts.push(`<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="${fill}" ${extra}/>`);
    },
    oval(x, y, rx, ry, fill, extra = '') {
      see(x - rx, y - ry); see(x + rx, y + ry);
      parts.push(`<ellipse cx="${n1(x)}" cy="${n1(y)}" rx="${n1(rx)}" ry="${n1(ry)}" fill="${fill}" ${extra}/>`);
    },
    text(x, y, string, size, fill, { font = 'sans', max = 0, transform = '', spacing = 0, extra = '' } = {}) {
      const wide = string.length * size * (WIDE[font] || 0.62);
      const squeeze = max && wide > max;
      // lettering as shapes, when glyphs.js has every letter of it: nothing to load, the same on every computer
      const face = /font-style="italic"/.test(extra) ? font + '-i' : font;
      const run = LETTERS && lettering(face, string, spacing);
      if (run) {
        parts.push(inked(run, string.length, size, spacing, squeeze ? max : 0, transform ? 0 : x, transform ? 0 : y,
          transform && `translate(${n1(x)} ${n1(y)}) ${transform}`, fill, extra.replace(/\s*font-style="italic"/, ''), LETTERS.b[face] || 0));
        return;
      }
      const fit = squeeze ? ` textLength="${n1(max)}" lengthAdjust="spacingAndGlyphs"` : '';
      const place = transform ? `transform="translate(${n1(x)} ${n1(y)}) ${transform}"` : `x="${n1(x)}" y="${n1(y)}"`;
      parts.push(`<text ${place} text-anchor="middle" font-family="${FONTS[font]}" font-size="${size}" font-weight="${WEIGHT[font] || 800}"` +
        ` letter-spacing="${spacing}" fill="${fill}"${fit} ${extra}>${esc(string)}</text>`);
    },
    svg(margin = 5) {
      const [a, b, c, e] = box;
      return `<svg viewBox="${n1(a - margin)} ${n1(b - margin)} ${n1(c - a + 2 * margin)} ${n1(e - b + 2 * margin)}" aria-hidden="true">` +
        `<defs>${defs.join('')}</defs>${parts.join('')}</svg>`;
    },
  };
  return g;
}

/** The outline around a set of points. */
function hull(points) {
  const list = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = from => from.reduce((out, p) => {
    while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
    out.push(p);
    return out;
  }, []);
  return half(list).slice(0, -1).concat(half([...list].reverse()).slice(0, -1));
}

/** A rounded rectangle as points, for shapes that are seen at an angle. */
function rounded(u0, v0, u1, v1, r, n = 5) {
  return [[u1 - r, v0 + r, -90], [u1 - r, v1 - r, 0], [u0 + r, v1 - r, 90], [u0 + r, v0 + r, 180]].flatMap(([cu, cv, from]) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a = (from + i * 90 / n) * Math.PI / 180;
      return [cu + r * Math.cos(a), cv + r * Math.sin(a)];
    }));
}
const ring = (u, v, ru, rv = ru, n = 26) => Array.from({ length: n }, (_, i) =>
  [u + ru * Math.cos(i / n * 2 * Math.PI), v + rv * Math.sin(i / n * 2 * Math.PI)]);

// ---------- materials ----------

/** Enamelled metal: the room is seen in it, as a band of light across the face. */
const enamel = (g, c, gloss = 1) => g.linear([[0, lit(c, 0.34 * gloss)], [0.2, lit(c, 0.12 * gloss)], [0.42, c],
  [0.52, lit(c, 0.2 * gloss)], [0.6, lit(c, 0.04)], [0.82, dim(c, 0.12)], [1, dim(c, 0.34)]], 0, 0, 0.55, 1);

/** The fine grain of metal flake under the lacquer. */
function flake(g, strength = 1) {
  let dots = '';
  for (let i = 0; i < 70; i++) {
    const light = g.rnd() > 0.45;
    dots += `<circle cx="${n1(g.rnd() * 24)}" cy="${n1(g.rnd() * 24)}" r="${n1(0.25 + g.rnd() * 0.35)}" fill="${light ? '#fff' : '#000'}" opacity="${n1((light ? 0.18 + g.rnd() * 0.35 : 0.14 + g.rnd() * 0.2) * strength)}"/>`;
  }
  return g.pattern(24, 24, dots);
}

/** Lines left by a brush on bare metal. */
function brushed(g) {
  let lines = '';
  for (let i = 0; i < 26; i++) {
    const y = i * 0.9 + g.rnd() * 0.4, x = g.rnd() * 60;
    lines += `<path d="M${n1(x - 40)} ${n1(y)}h${n1(14 + g.rnd() * 40)}" stroke="${g.rnd() > 0.5 ? '#fff' : '#000'}" stroke-width="0.45" opacity="${n1(0.12 + g.rnd() * 0.3)}"/>`;
  }
  return g.pattern(60, 24, lines);
}

/** A bright edge on top, a dark one underneath: what makes a surface read as solid. */
const bevel = g => g.linear([[0, '#fff', 0.75], [0.35, '#fff', 0.16], [0.65, '#000', 0.12], [1, '#000', 0.55]], 0, 0, 0.6, 1);

/** A soft shadow under a flat outline. */
function cast(g, points, dx = 8, dy = 7) {
  for (const [k, a] of [[1.35, 0.07], [1.05, 0.1], [0.75, 0.12], [0.45, 0.13]]) {
    g.poly(points.map(([x, y]) => [x + dx * k, y + dy * k]), '#000', `opacity="${a}"`);
  }
}

/** A cross-headed screw. */
function screw(g, x, y, r = 2.7) {
  g.circle(x + 0.4, y + 0.6, r, '#000', 'opacity="0.4"');
  g.circle(x, y, r, g.radial([[0, '#fbfcfd'], [0.6, '#aeb5be'], [1, '#5b626c']], 0.35, 0.3, 0.75), 'stroke="#000" stroke-opacity="0.35" stroke-width="0.5"');
  const a = g.rnd() * Math.PI;
  for (const turn of [0, Math.PI / 2]) {
    const [cx, cy] = [Math.cos(a + turn) * r * 0.62, Math.sin(a + turn) * r * 0.62];
    g.line([[x - cx, y - cy], [x + cx, y + cy]], '#3a3f47', r * 0.26);
  }
}

// ---------- room for the controls ----------

/** Whether two convex outlines keep clear of each other: a side of one of them parts them. */
function apart(a, b, slack = 0.3) {
  return [a, b].some(shape => shape.some((p, i) => {
    const q = shape[(i + 1) % shape.length];
    const axis = [q[1] - p[1], p[0] - q[0]];
    const span = points => points.map(([x, y]) => x * axis[0] + y * axis[1]);
    const [s, u] = [span(a), span(b)];
    const room = slack * Math.hypot(...axis);
    return Math.max(...s) <= Math.min(...u) + room || Math.max(...u) <= Math.min(...s) + room;
  }));
}

/**
 * Knobs stand up from the box, so one in front can hide one behind. This keeps a layout's shape
 * and moves its rows apart (and, if need be, its columns), making the knobs smaller only as far
 * as it must. `knobs` are [u, v, radius]; `top` and `floor` are the band they may use, and
 * `taken` the outlines of what is already there.
 */
function fit(knobs, { W, P, z, style, top, floor, taken, lift }) {
  const k = style.pointer ? 1.55 : style.skirt ? 1.34 : 1;
  const outline = ([u, v, r]) => {
    const base = ring(u, v, r * k, r * k);
    return hull([...base.map(([a, b]) => P(a, b, z(v))), ...base.map(([a, b]) => P(a, b, z(v) + r * lift))]);
  };
  const clear = (a, b) => apart(outline(a), outline(b), -1.5);
  const rows = [...new Set(knobs.map(n => n[1]))].sort((a, b) => a - b);
  let last = knobs;
  for (let shrink = 1; shrink > 0.45; shrink -= 0.02) {
    for (const wide of [1, 1.05, 1.1, 1.15]) {
      const set = rows.map(v => knobs.filter(n => n[1] === v)
        .map(([u, , r]) => [W / 2 + (u - W / 2) * wide, v, r * shrink]));
      if (!set.every(row => row.every((a, i) => a[0] - a[2] * k >= 2 && a[0] + a[2] * k <= W - 2 &&
        row.slice(i + 1).every(b => clear(a, b))))) continue;
      // each row goes down as far as it must to clear the rows behind it
      for (let j = 1; j < set.length; j++) {
        const behind = set.slice(0, j).flat();
        let move = 0;
        while (move < 60 && !set[j].every(([u, v, r]) => behind.every(b => clear(b, [u, v + move, r])))) move += 0.5;
        for (const row of set.slice(j)) for (const n of row) n[1] += move;
      }
      const all = set.flat();
      last = all;
      const lo = Math.min(...all.map(n => n[1] - n[2] * k)), hi = Math.max(...all.map(n => n[1] + n[2] * k));
      if (hi - lo > floor - top) continue;
      // then the whole block moves as little as it can to stay in its band
      const shift = Math.min(floor - hi, Math.max(top - lo, 0));
      for (let extra = 0; extra <= floor - hi - shift; extra += 1) {
        const moved = all.map(([u, v, r]) => [u, v + shift + extra, r]);
        if (moved.every(n => taken.every(o => apart(outline(n), o)))) return moved;
      }
      for (let extra = 1; extra <= shift + lo - top; extra += 1) {
        const moved = all.map(([u, v, r]) => [u, v + shift - extra, r]);
        if (moved.every(n => taken.every(o => apart(outline(n), o)))) return moved;
      }
    }
  }
  return last;
}

// ---------- pedals ----------

const SHAPES = {
  stomp: { W: 84, L: 134, H: 24, r: 10 },
  mxr: { W: 74, L: 120, H: 26, r: 9 },
  mini: { W: 58, L: 122, H: 24, r: 8 },
  wide: { W: 118, L: 128, H: 26, r: 8 },
  big: { W: 128, L: 142, H: 24, r: 4 },
  slab: { W: 156, L: 118, H: 24, r: 10 },
  boss: { W: 86, L: 148, H: 24, r: 9 },
  ts: { W: 88, L: 142, H: 26, r: 5 },
  round: { W: 136, L: 136, H: 24, r: 0 },
  wedge: { W: 104, L: 140, H: 36, r: 5 },
  treadle: { W: 90, L: 182, H: 22, r: 10 },
  minitreadle: { W: 68, L: 134, H: 20, r: 12 },
};

const LAYOUTS = {
  one: [[0.5, 0.22, 0.2]],
  two: [[0.28, 0.2, 0.15], [0.72, 0.2, 0.15]],
  row3: [[0.2, 0.18, 0.12], [0.5, 0.18, 0.12], [0.8, 0.18, 0.12]],
  ts: [[0.24, 0.14, 0.14], [0.76, 0.14, 0.14], [0.5, 0.28, 0.095]],
  tri: [[0.25, 0.15, 0.125], [0.75, 0.15, 0.125], [0.5, 0.3, 0.125]],
  four: [[0.27, 0.13, 0.12], [0.73, 0.13, 0.12], [0.27, 0.31, 0.12], [0.73, 0.31, 0.12]],
  row4: [[0.14, 0.18, 0.09], [0.38, 0.18, 0.09], [0.62, 0.18, 0.09], [0.86, 0.18, 0.09]],
  row5: [[0.12, 0.17, 0.075], [0.31, 0.17, 0.075], [0.5, 0.17, 0.075], [0.69, 0.17, 0.075], [0.88, 0.17, 0.075]],
  bd: [[0.23, 0.16, 0.13], [0.5, 0.2, 0.09], [0.77, 0.16, 0.13]],
  five: [[0.19, 0.12, 0.1], [0.5, 0.12, 0.1], [0.81, 0.12, 0.1], [0.34, 0.29, 0.1], [0.66, 0.29, 0.1]],
  six: [[0.19, 0.12, 0.1], [0.5, 0.12, 0.1], [0.81, 0.12, 0.1], [0.19, 0.3, 0.1], [0.5, 0.3, 0.1], [0.81, 0.3, 0.1]],
  row6: [0.1, 0.26, 0.42, 0.58, 0.74, 0.9].map(u => [u, 0.14, 0.066]),
  seven: [[0.14, 0.11, 0.08], [0.38, 0.11, 0.08], [0.62, 0.11, 0.08], [0.86, 0.11, 0.08], [0.26, 0.29, 0.08], [0.5, 0.29, 0.08], [0.74, 0.29, 0.08]],
  face: [[0.29, 0.34, 0.11], [0.71, 0.34, 0.11]],
  grid15: [0, 1, 2].flatMap(j => [0, 1, 2, 3, 4].map(i => [0.12 + i * 0.19, 0.08 + j * 0.15, 0.05])),
  none: [],
};

const KNOBS = {
  blk: { cap: '#26282d', side: '#0e0f11', mark: '#ffffff' },
  boss: { cap: '#232428', side: '#0c0d0f', mark: '#16171a', insert: ['#cfd4da', 0.64] },
  mxr: { cap: '#1d1f23', side: '#0b0c0e', mark: '#111216', insert: ['#c9ced6', 0.55], ridges: true },
  silver: { cap: '#dde1e6', side: '#7f868f', mark: '#1d1f23' },
  cream: { cap: '#f0e6cc', side: '#a5987a', mark: '#3b2a12' },
  white: { cap: '#f4f4f1', side: '#a9aaa5', mark: '#222327' },
  red: { cap: '#d03a31', side: '#6f1612', mark: '#ffffff' },
  gold: { cap: '#221f19', side: '#0e0c09', mark: '#3a2c06', insert: ['#dcb65a', 0.62] },
  davies: { cap: '#24262b', side: '#0c0d10', mark: '#ffffff', skirt: '#17181c' },
  chicken: { cap: '#1c1d20', side: '#060607', mark: '#ffffff', pointer: true },
  // grey cap with a thin black rim all round
  rim: { cap: '#9a9fa6', side: '#6a6f77', mark: '#0e0f11', rim: true },
  fender: { cap: '#4a4e55', side: '#2c2f34', mark: '#f4f5f6', insert: ['#a7adb6', 0.46], skirt: '#34373d', ridges: true },
};

function pedal(g, name, d, labels) {
  const S = SHAPES[d.s || 'stomp'];
  const { W, L } = S;
  const c = d.c;
  const treadle = d.s === 'treadle' || d.s === 'minitreadle';
  const height = d.s === 'wedge' ? v => S.H - (S.H - 14) * (v / L) : () => S.H;
  const scale = v => 0.9 + 0.1 * (v / L);
  // seen from the front and a little from the side: the far end is narrower
  const P = (u, v, z = height(v)) => [W / 2 + (u - W / 2) * scale(v) - z * 0.28, v * 0.84 - z];
  const on = (outline, z) => outline.map(([u, v]) => P(u, v, z === undefined ? height(v) : z));
  const solid = (outline, z0, z1, top, side, edge = 0.4) => {
    g.poly(hull([...on(outline, z0), ...on(outline, z1)]), side, `stroke="#000" stroke-opacity="${edge}" stroke-width="0.9"`);
    g.poly(on(outline, z1), top);
  };
  const outline = d.s === 'round' ? ring(W / 2, L / 2, W / 2, L / 2, 44) : rounded(0, 0, W, L, S.r);
  const steel = g.linear([[0, '#eef1f4'], [0.45, '#aeb5be'], [0.55, '#d7dbe0'], [1, '#737a84']]);
  const ink = d.ink || (dark(c) ? '#ffffff' : '#17181c');

  // shadow on the floor, then the sockets on the sides
  cast(g, on(outline, 0), 9, 7);
  if (d.s !== 'round' && !treadle) {
    for (const u of [-3, W + 3]) {
      solid(rounded(u - 4, L * 0.2, u + 4, L * 0.3, 2, 2), S.H * 0.25, S.H * 0.62, steel, '#4b515a');
      g.oval(...P(u, L * 0.25, S.H * 0.63), 2.2, 1.7, '#0b0c0e');
    }
  }

  // the box itself: cast metal, lacquered
  const gloss = d.fin === 'matte' ? 0.45 : 1;
  const top = enamel(g, c, gloss);
  const side = g.linear([[0, lit(c, 0.04)], [0.18, dim(c, 0.24)], [0.62, dim(c, 0.46)], [1, dim(c, 0.66)]], 0, 0, 0, 1);
  g.poly(hull([...on(outline, 0), ...on(outline)]), side, 'stroke="#000" stroke-opacity="0.45" stroke-width="0.8"');
  g.poly(on(outline), top);
  if (d.fin !== 'matte') g.poly(on(outline), flake(g, d.fin === 'sparkle' ? 1.3 : 0.75));
  if (d.fin === 'metal') g.poly(on(outline), brushed(g));

  // what the paint is like
  const spot = margin => [margin + g.rnd() * (W - 2 * margin), margin + g.rnd() * (L - 2 * margin)];
  const inset = d.s === 'round' ? 26 : 6;
  if (d.fin === 'sparkle') {
    for (let i = 0; i < 150; i++) g.circle(...P(...spot(inset)), 0.4 + g.rnd() * 0.7, '#fff', `opacity="${n1(0.25 + g.rnd() * 0.6)}"`);
  } else if (d.fin === 'hammer') {
    for (let i = 0; i < 90; i++) g.circle(...P(...spot(inset)), 1 + g.rnd() * 2.2, g.rnd() > 0.5 ? '#fff' : '#000', 'opacity="0.13"');
  } else if (d.fin === 'wood') {
    for (let u = inset; u < W - inset; u += 6) {
      const phase = g.rnd() * 6;
      g.line(Array.from({ length: 9 }, (_, i) => {
        const v = inset + i * (L - 2 * inset) / 8;
        return P(u + Math.sin(v / 17 + phase) * 2.4, v);
      }), dim(c, 0.45), 1.1, 'opacity="0.55"');
    }
  }
  // the edge, and the glare of a window on the lacquer
  g.line([...on(outline), on(outline)[0]], bevel(g), 1.5);
  if (gloss === 1) g.poly(on(outline), g.linear([[0, '#fff', 0.2], [0.3, '#fff', 0.02], [0.44, '#fff', 0.11], [0.5, '#fff', 0]], 0, 0, 1, 0.8));

  decorate(g, d.d || [], (x, y) => P(x * W, y * L), W, ink);

  if (treadle) return rocker(g, name, d, S, P, on, solid, ink, steel);

  // switches, sliders and knobs
  for (const [u, v] of d.sw || []) {
    g.circle(...P(u * W, v * L), 4.2, steel, 'stroke="#000" stroke-opacity="0.5"');
    g.line([P(u * W, v * L), P(u * W + 2, v * L - 7, height(v * L) + 7)], '#cfd4da', 3);
    g.circle(...P(u * W + 2, v * L - 7, height(v * L) + 7), 2.6, '#eef1f4');
  }
  if (d.sl) {
    const short = d.s === 'boss' ? 0.83 : 1;   // the tread plate takes the lower half
    g.poly(on(rounded(W * 0.07, L * 0.055 * short, W * 0.93, L * 0.4 * short, 4)), '#0d0e11', 'opacity="0.55"');
    for (let i = 0; i < d.sl; i++) {
      const u = W * (0.13 + 0.74 * i / Math.max(1, d.sl - 1));
      const v = L * short * (0.12 + 0.22 * g.rnd());
      g.line([P(u, L * 0.09 * short), P(u, L * 0.37 * short)], '#000', Math.min(3, W * 0.3 / d.sl));
      const half = Math.min(5, W * 0.3 / d.sl);
      solid(rounded(u - half, v - 3, u + half, v + 3, 1.5, 2), S.H, S.H + 5, '#f2f3f5', '#8a9099');
      g.line([P(u - half + 1, v, S.H + 5.2), P(u + half - 1, v, S.H + 5.2)], c, 1.2);
    }
  }
  const layout = d.kp || LAYOUTS[d.k || 'none'];
  const style = KNOBS[d.ks || 'blk'];
  const squeeze = d.s === 'boss' ? 0.72 : 1;
  // the name, the light that says it is on, and the knobs: each needs its own room
  const rows = new Set(layout.map(n => n[1])).size;
  const [tv, size, font] = d.t || [{ boss: 0.43, ts: 0.53, round: 0.66, big: 0.56, slab: 0.58 }[d.s] || 0.57, 13, 'edo'];
  const tall = d.s === 'mini' ? size - 3 : size;
  // a name printed on a plate sits in the middle of it, not with its foot there
  const plated = (d.d || []).some(([kind, , y]) => (kind === 'band' || kind === 'frame' || kind === 'cloth') && Math.abs(y - tv) < 0.02);
  const tx = P((d.tx || 0.5) * W, tv * L)[0];
  const ty = P((d.tx || 0.5) * W, tv * L)[1] + (plated ? tall * 0.34 : 0);
  const roomy = (d.tw ? d.tw * W : d.s === 'round' ? W * 0.66 : W - 14) * scale(tv * L);
  const title = d.title || name;
  const wide = Math.min(roomy, title.length * tall * (WIDE[font] || 0.62));
  const [lu, lv] = d.led || (d.s === 'boss' ? [0.5, 0.045] : d.s === 'round' ? [0.5, 0.56] : [0.5, d.sl ? 0.46 : (d.k === 'one' || d.k === 'two') ? 0.4 : 0.44]);
  const spot_ = (x, y, r) => ring(x, y, r, r);
  const taken = [rounded(tx - wide / 2, ty - tall * 0.66, tx + wide / 2, ty + 1, 2, 2)];
  // a light that was not placed by hand can give way to the knobs
  const fixed = d.led || d.s === 'boss' || d.s === 'round';
  if (fixed) taken.push(spot_(...P(lu * W, lv * L), 4));
  for (const [u, v] of d.sw || []) {
    const [x, y] = P(u * W, v * L);
    taken.push(spot_(x, y - 3, 7.5));
  }
  const under = fixed ? tv * L : tv * L - tall * 0.66 / 0.84 - 9;
  const lift = rows > 1 ? 0.66 : 0.95;
  const placed = fit(layout.map(([x, y, r]) => [x * W, y * squeeze * L, r * W]), {
    W, P, z: height, style, taken, lift,
    top: d.s === 'boss' ? lv * L + 3 : d.s === 'round' ? L * 0.06 : 1,
    // a name that is above the knobs does not limit them from below
    floor: layout.every(n => n[1] * squeeze > tv) ? 0.66 * L : Math.max(under, 0.3 * L),
  });
  // the dots of each dial, printed on the face under its knob
  for (const [u, v, r] of placed) {
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * (0.75 + i * 0.1875);
      const k = style.skirt ? 1.58 : style.pointer ? 1.5 : 1.34;
      const [du, dv] = [u + r * k * Math.cos(a), v + r * k * Math.sin(a)];
      if (du > 3 && du < W - 3 && dv > 3) g.circle(...P(du, dv), 0.55, ink, 'opacity="0.6"');
    }
  }
  placed.forEach(([u, v, r]) => knob(g, P, solid, u, v, r, style, height(v), steel, lift));
  names_(g, placed, style, d.labels || labels, { W, P, ink: d.li || ink, taken, lift, z: height });

  // the light that says it is on
  let lamp_v = lv * L;
  if (!fixed && placed.length) lamp_v = Math.max(lamp_v, Math.max(...placed.map(n => n[1] + n[2])) + 4.5);
  const lamp = d.lc || '#ff3b30';
  g.mark('light', spot_(...P(lu * W, lamp_v), 3.2));
  const [ex, ey] = P(lu * W, lamp_v);
  g.circle(ex, ey, 9, g.radial([[0, lamp, 0.6], [1, lamp, 0]]));
  g.circle(ex, ey, 3.6, g.linear([[0, '#f4f6f8'], [0.5, '#8d949e'], [1, '#3b4048']]), 'stroke="#000" stroke-opacity="0.4" stroke-width="0.5"');
  g.circle(ex, ey, 2.4, g.radial([[0, '#fff'], [0.35, lit(lamp, 0.2)], [1, dim(lamp, 0.45)]], 0.38, 0.34, 0.68));
  g.circle(ex - 0.8, ey - 0.9, 0.55, '#fff', 'opacity="0.9"');

  // the name, printed: a shade under light letters, a light under dark ones
  const letters = font === 'edo' || font === 'sans' ? 'print' : font;
  const said = letters === 'print' ? title.toUpperCase() : title;
  const inked = d.ti || ink;
  g.text(tx + 0.35, ty + 0.5, said, tall, dark(inked) ? '#fff' : '#000', { font: letters, max: roomy, transform: 'scale(1 0.92)', spacing: 0.3, extra: 'opacity="0.4"' });
  g.text(tx, ty, said, tall, inked, { font: letters, max: roomy, transform: 'scale(1 0.92)', spacing: 0.3 });

  footswitch(g, d, S, P, on, solid, steel, ink, height);
  for (const [u, v, words, size, color] of d.tags || []) g.text(...P(u * W, v * L), words, size, color, { font: 'print', spacing: 0.2 });

  if (d.screws) {
    for (const [u, v] of [[6.5, 6.5], [W - 6.5, 6.5], [6.5, L - 6.5], [W - 6.5, L - 6.5]]) screw(g, ...P(u, v));
  }
}

/** Each control's own name under its knob, wherever there is room for the word. */
function names_(g, placed, style, labels, { W, P, ink, taken, lift, z }) {
  if (!labels) return;
  const k = style.pointer ? 1.55 : style.skirt ? 1.34 : 1;
  const knobs = placed.map(([u, v, r]) => hull([...ring(u, v, r * k).map(([a, b]) => P(a, b, z(v))), ...ring(u, v, r * k).map(([a, b]) => P(a, b, z(v) + r * lift))]));
  const printed = [...taken];
  placed.forEach(([u, v, r], i) => {
    const word = String(labels[i] || '').toUpperCase().slice(0, 9);
    if (!word) return;
    const [x, y] = P(u, v + r * k + 1);
    const half = word.length * 1.5 + 0.5;
    const box = [[x - half, y + 0.5], [x + half, y + 0.5], [x + half, y + 6.5], [x - half, y + 6.5]];
    if (x - half < 0 || x + half > W || ![...knobs, ...printed].every(o => apart(box, o, -0.6))) return;
    printed.push(box);
    g.text(x, y + 5.8, word, 6.2, ink, { font: 'print', max: half * 2, spacing: 0.2 });
  });
}

function knob(g, P, solid, u, v, r, style, z, steel, lift = 0.95) {
  const turn = (g.rnd() * 240 - 120) * Math.PI / 180;
  for (const [k, a] of [[1.3, 0.1], [1.14, 0.14], [1, 0.18]]) {
    g.poly(ring(u + r * 0.42 * k, v + r * 0.5 * k, r * 1.05 * k).map(([x, y]) => P(x, y, z)), '#000', `opacity="${a}"`);
  }
  const high = z + r * lift;
  const wide = style.skirt ? r * 1.34 : r;
  g.mark('knob', [...ring(u, v, wide).map(([a, b]) => P(a, b, z)), ...ring(u, v, style.pointer ? r : wide).map(([a, b]) => P(a, b, high)),
    ...(style.pointer ? [P(u + r * 1.55 * Math.sin(turn), v - r * 1.55 * Math.cos(turn), high)] : [])]);
  const at = (a, k, h) => P(u + r * k * Math.cos(a), v + r * k * Math.sin(a), h);
  if (style.skirt) {
    solid(ring(u, v, r * 1.34), z, z + r * 0.2, g.linear([[0, lit(style.skirt, 0.28)], [0.5, style.skirt], [1, dim(style.skirt, 0.35)]]), '#08080a', 0.3);
    for (let i = 0; i <= 10; i++) {   // the numbers round the skirt
      const a = Math.PI * (0.75 + i * 0.15);
      g.line([at(a, 1.13, z + r * 0.21), at(a, 1.26, z + r * 0.21)], '#e8eaee', 0.45, 'opacity="0.8"');
    }
  }
  const side = g.linear([[0, dim(style.side, 0.2)], [0.22, lit(style.side, 0.42)], [0.42, style.side], [0.75, lit(style.side, 0.14)], [1, dim(style.side, 0.45)]], 0, 0, 1, 0);
  const cap = g.radial([[0, lit(style.cap, 0.3)], [0.6, style.cap], [1, dim(style.cap, 0.3)]], 0.36, 0.3, 0.75);
  if (style.pointer) {
    // a "chicken head": a pointed grip on a round base
    solid(ring(u, v, r * 0.85), z, z + r * 0.35, cap, side, 0.3);
    const grip = [[0, -1.55], [0.42, -0.45], [0.52, 0.55], [0, 0.9], [-0.52, 0.55], [-0.42, -0.45]]
      .map(([x, y]) => [u + r * (x * Math.cos(turn) - y * Math.sin(turn)), v + r * (x * Math.sin(turn) + y * Math.cos(turn))]);
    solid(grip, z + r * 0.35, high, cap, side, 0.3);
    g.line([...grip, grip[0]].map(([a, b]) => P(a, b, high)), '#fff', 0.5, 'opacity="0.3"');
  } else {
    solid(ring(u, v, r), z, high, cap, side, 0.3);
    // the grip: flutes down the side that faces the player
    const flutes = style.ridges ? 15 : 22;
    for (let i = 0; i <= flutes; i++) {
      const a = -0.12 + (Math.PI + 0.24) * i / flutes;
      g.line([at(a, 1, z + 0.6), at(a, 0.97, high - 0.8)], '#fff', style.ridges ? 0.8 : 0.45, `opacity="${n1(0.1 + 0.22 * Math.max(0, Math.cos(a - 2.2)))}"`);
      g.line([at(a + 0.07, 1, z + 0.6), at(a + 0.07, 0.97, high - 0.8)], '#000', 0.6, 'opacity="0.35"');
    }
    const rim = ring(u, v, r * 0.97).map(([a, b]) => P(a, b, high + 0.1));
    g.line([...rim, rim[0]], bevel(g), 0.9);
    const face = style.insert ? r * style.insert[1] : r * 0.8;
    if (style.insert) {
      // turned metal: two bows of light and two of shade round its middle
      const metal = style.insert[0];
      g.poly(ring(u, v, face).map(([a, b]) => P(a, b, high + 0.2)), g.radial([[0, lit(metal, 0.3)], [1, dim(metal, 0.12)]], 0.5, 0.5, 0.6), 'stroke="#000" stroke-opacity="0.45" stroke-width="0.5"');
      for (const [mid, paint, k] of [[-2.35, '#fff', 0.55], [0.8, '#fff', 0.35], [-0.75, '#000', 0.25], [2.4, '#000', 0.22]]) {
        g.poly([P(u, v, high + 0.3), ...[-0.34, 0, 0.34].map(d => at(mid + d, face / r, high + 0.3))], paint, `opacity="${k}"`);
      }
    } else {
      g.poly(ring(u, v, face).map(([a, b]) => P(a, b, high + 0.2)), g.linear([[0, lit(style.cap, 0.16)], [1, dim(style.cap, 0.12)]], 0, 0, 0.4, 1));
    }
    g.line([at(3.6, 0.62, high + 0.4), at(4.3, 0.66, high + 0.4), at(4.9, 0.62, high + 0.4)], '#fff', Math.max(0.5, r * 0.09), 'opacity="0.45"');
  }
  const end = k => P(u + r * k * Math.sin(turn), v - r * k * Math.cos(turn), high + 0.5);
  g.line([end(style.pointer ? 0.12 : 0.34), end(style.pointer ? 1.35 : 0.93)], style.mark, Math.max(0.9, r * 0.13));
}

function footswitch(g, d, S, P, on, solid, steel, ink, height) {
  const { W, L } = S;
  let H = S.H;
  const c = d.c;
  const chrome = () => g.linear([[0, '#ffffff'], [0.28, '#c6ccd4'], [0.46, '#6f7681'], [0.58, '#e9ecf0'], [0.8, '#9aa1ab'], [1, '#545b65']], 0, 0, 0.7, 1);
  const stomp = (u, v, r = 9.5) => {
    H = height(v);
    for (const [k, a] of [[1.7, 0.1], [1.45, 0.14], [1.2, 0.2]]) g.poly(ring(u + 4 * k, v + 4.5 * k, r * k).map(([a2, b]) => P(a2, b)), '#000', `opacity="${a}"`);
    g.poly(ring(u, v, r * 1.6).map(([a, b]) => P(a, b)), chrome(), 'stroke="#000" stroke-opacity="0.35" stroke-width="0.5"');   // the washer
    const corner = i => [u + r * 1.34 * Math.cos(i * Math.PI / 3 + 0.3), v + r * 1.34 * Math.sin(i * Math.PI / 3 + 0.3)];
    solid(Array.from({ length: 6 }, (_, i) => corner(i)), H, H + 3.4, chrome(), '#5a616b', 0.35);
    for (let i = 0; i < 4; i++) {   // the faces of the nut, each lit differently
      const [a, b] = [corner(i), corner(i + 1)];
      g.poly([P(...a, H), P(...b, H), P(...b, H + 3.4), P(...a, H + 3.4)], ['#8d949e', '#c3c9d1', '#6b727c', '#4b515a'][i], 'opacity="0.9"');
    }
    solid(ring(u, v, r), H + 3.4, H + 5.4, chrome(), '#565d67', 0.35);
    solid(ring(u, v, r * 0.72), H + 5.4, H + 9.4, g.radial([[0, '#ffffff'], [0.3, '#eef1f4'], [0.55, '#aeb5be'], [0.82, '#e3e6ea'], [1, '#6b727c']], 0.38, 0.32, 0.72), '#59606a', 0.35);
    g.oval(...P(u - r * 0.22, v - r * 0.22, H + 9.6), r * 0.2, r * 0.12, '#fff', 'opacity="0.95"');
  };
  if (d.fp) {
    stomp(W * d.fp[0], L * d.fp[1]);
  } else if (d.f === 'arion') {
    // a wide plastic treadle with deep ribs and the name moulded in it
    const pad = rounded(5, L * 0.6, W - 5, L - 3, 5);
    solid(pad, H, H + 7, g.linear([[0, '#3a3d44'], [0.5, '#23262b'], [1, '#14161a']], 0, 0, 0.3, 1), '#0b0c0e');
    for (let i = 0; i < 7; i++) {
      const v = L * (0.64 + i * 0.045);
      if (i === 2 || i === 3) continue;
      g.line([P(12, v, H + 7.3), P(W - 12, v, H + 7.3)], '#000', 2.4, 'opacity="0.7"');
      g.line([P(12, v + 2, H + 7.3), P(W - 12, v + 2, H + 7.3)], '#fff', 0.8, 'opacity="0.2"');
    }
    g.text(...P(W / 2, L * 0.775, H + 7.6), d.word, 14, '#aab1bb', { font: 'block', spacing: 2, max: W - 26, extra: 'stroke="#000" stroke-opacity="0.6" stroke-width="1.4" paint-order="stroke"' });
  } else if (d.f === 'boss' || (d.s === 'boss' && !d.f)) {
    const pad = rounded(4, L * 0.515, W - 4, L - 3, 7);
    solid(pad, H, H + 7, enamel(g, c, 0.8), dim(c, 0.45));
    g.poly(on(pad, H + 7.1), flake(g, 0.8));
    g.line([...on(pad, H + 7.2), on(pad, H + 7.2)[0]], bevel(g), 1.1);
    const grip = rounded(13, L * 0.63, W - 13, L * 0.92, 4);
    g.poly(on(grip, H + 7.4), g.linear([[0, '#2a2c31'], [1, '#101114']], 0, 0, 0, 1), 'stroke="#000" stroke-width="0.8"');
    for (let i = 0; i < 6; i++) {
      const v = L * (0.67 + i * 0.043);
      g.line([P(17, v, H + 7.6), P(W - 17, v, H + 7.6)], '#000', 2);
      g.line([P(17, v + 1.5, H + 7.6), P(W - 17, v + 1.5, H + 7.6)], '#fff', 0.7, 'opacity="0.22"');
    }
  } else if (d.f === 'plate') {
    solid(rounded(9, L * 0.66, W - 9, L * 0.92, 4), H, H + 6, chrome(), '#5a616b');
    g.poly(on(rounded(9, L * 0.66, W - 9, L * 0.92, 4), H + 6.1), brushed(g));
    g.poly(on(rounded(14, L * 0.69, W - 14, L * 0.89, 3), H + 6.2), 'none', 'stroke="#fff" stroke-opacity="0.6" stroke-width="1"');
    g.line([P(W * 0.36, L * 0.79, H + 6.4), P(W * 0.64, L * 0.79, H + 6.4)], '#6b727c', 1.6);
  } else if (d.f === 'twin') {
    stomp(W * 0.22, L * 0.8);
    stomp(W * 0.78, L * 0.8);
  } else if (d.f !== 'none') {
    stomp(W / 2, d.s === 'round' ? L * 0.8 : d.s === 'mini' || d.s === 'mxr' ? L * 0.8 : L * 0.82, d.s === 'mini' ? 8 : 9.5);
  }
}

/** A wah or a pitch pedal: a base with a rocking plate on it. */
function rocker(g, name, d, S, P, on, solid, ink, steel) {
  const { W, L, H } = S;
  const lift = v => H + 6 + (v / L) * 16;
  const plate = rounded(7, L * 0.2, W - 7, L * 0.95, 8);
  g.poly(plate.map(([u, v]) => P(u + 5, v + 4, H)), '#000', 'opacity="0.32"');
  g.poly(hull([...plate.map(([u, v]) => P(u, v, lift(v) - 8)), ...plate.map(([u, v]) => P(u, v, lift(v)))]),
    dim(d.pc || d.c, 0.45), 'stroke="#000" stroke-opacity="0.6"');
  g.poly(plate.map(([u, v]) => P(u, v, lift(v))), g.linear([[0, lit(d.pc || d.c, 0.18)], [1, dim(d.pc || d.c, 0.18)]], 0, 0, 0, 1));
  const pad = rounded(14, L * 0.26, W - 14, L * 0.89, 6);
  g.poly(pad.map(([u, v]) => P(u, v, lift(v) + 0.3)), d.rubber || '#17181b');
  for (let v = L * 0.3; v < L * 0.87; v += 9) {
    g.line([P(18, v, lift(v) + 0.6), P(W - 18, v, lift(v) + 0.6)], '#ffffff', 1.6, 'opacity="0.13"');
  }
  for (const [x, y, size] of d.kp || []) knob(g, P, solid, x * W, y * L, size * W, KNOBS[d.ks || 'silver'], H, steel);
  const [tx, ty] = P(W / 2, L * 0.11);
  g.text(tx, ty, name, 13, ink, { font: 'edo', max: W * ((d.kp || []).length ? 0.66 : 0.82) });
  g.circle(...P(W * 0.86, L * 0.04), 2.6, '#ff3b30', 'stroke="#15161a" stroke-width="0.8"');
}

/** Graphics on a face: `at` turns (0..1, 0..1) of the face into a point of the drawing. */
function decorate(g, list, at, W, ink) {
  for (const [kind, x, y, w = 0.5, h = 0.1, color = ink, more] of list) {
    const p = (a, b) => at(x + a * w / 2, y + b * h / 2);
    const curve = (fn, n = 36) => Array.from({ length: n + 1 }, (_, i) => p(...fn(i / n)));
    const fill = points => g.poly(points, color, more || '');
    const stroke = (points, width = 1.8) => g.line(points, color, width, more || '');
    switch (kind) {
      case 'band': fill([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)]); break;
      case 'cloth': {   // the woven front of a speaker, with its piping
        const corners = [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)];
        fill(corners);
        g.poly(corners, g.pattern(4, 4, `<path d="M0 1h2M2 3h2" stroke="${lit(color, 0.42)}" stroke-width="1.1"/><path d="M1 2v2M3 0v2" stroke="${dim(color, 0.55)}" stroke-width="1.1"/>`));
        g.poly(corners, g.linear([[0, '#000', 0.3], [0.4, '#fff', 0.06], [1, '#000', 0.32]], 0, 0, 0.4, 1));
        g.line([...corners, corners[0]], '#e3e6ea', 1.6);
        break;
      }
      case 'slide': {
        g.poly([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], color, 'stroke="#000" stroke-width="0.8"');
        g.poly([p(-0.9, -0.7), p(0.05, -0.7), p(0.05, 0.7), p(-0.9, 0.7)], '#3b3f47', 'stroke="#000" stroke-width="0.6"');
        for (const k of [-0.65, -0.42, -0.19]) g.line([p(k, -0.55), p(k, 0.55)], '#c9ced6', 0.7);
        break;
      }
      case 'frame': stroke([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), p(-1, -1)], 1.6); break;
      case 'stripes':
        for (let i = -3; i <= 3; i++) stroke([p(i / 4 - 0.18, 1), p(i / 4 + 0.18, -1)], 3);
        break;
      case 'wave': stroke(curve(t => [t * 2 - 1, Math.sin(t * Math.PI * 4)])); break;
      case 'waves':
        for (const lift of [-0.7, 0, 0.7]) stroke(curve(t => [t * 2 - 1, lift + 0.3 * Math.sin(t * Math.PI * 5)]), 1.4);
        break;
      case 'zig': stroke(Array.from({ length: 9 }, (_, i) => p(i / 4 - 1, i % 2 ? -1 : 1))); break;
      case 'square':
        stroke(Array.from({ length: 16 }, (_, i) => p(Math.floor((i + 1) / 2) / 4 - 1, Math.floor(i / 2) % 2 ? -1 : 1)));
        break;
      case 'rings':
        for (const k of [1, 0.66, 0.33]) stroke(curve(t => [k * Math.cos(t * 2 * Math.PI), k * Math.sin(t * 2 * Math.PI)]), 1.4);
        break;
      case 'disc': fill(curve(t => [Math.cos(t * 2 * Math.PI), Math.sin(t * 2 * Math.PI)])); break;
      case 'star':
        fill(Array.from({ length: 10 }, (_, i) => {
          const a = i * Math.PI / 5 - Math.PI / 2, k = i % 2 ? 0.42 : 1;
          return p(k * Math.cos(a), k * Math.sin(a));
        }));
        break;
      case 'twinkle':
        for (const [a, b, k] of [[-0.7, -0.3, 0.3], [0, 0.4, 0.45], [0.65, -0.55, 0.25], [0.8, 0.55, 0.2], [-0.25, -0.7, 0.18]]) {
          fill([p(a, b - k), p(a + k * 0.2, b - k * 0.2), p(a + k, b), p(a + k * 0.2, b + k * 0.2), p(a, b + k), p(a - k * 0.2, b + k * 0.2), p(a - k, b), p(a - k * 0.2, b - k * 0.2)]);
        }
        break;
      case 'bolt': fill([p(0.1, -1), p(-0.55, 0.15), p(-0.05, 0.15), p(-0.2, 1), p(0.55, -0.2), p(0.05, -0.2)]); break;
      case 'tri': fill([p(-1, 1), p(1, 1), p(1, -1)]); break;
      case 'arrows':
        for (const off of [-0.55, 0.15]) fill([p(off - 0.4, 0), p(off + 0.2, -1), p(off + 0.2, -0.35), p(off + 0.55, -0.35), p(off + 0.55, 0.35), p(off + 0.2, 0.35), p(off + 0.2, 1)]);
        break;
      case 'arches':
        for (const c of [-0.66, 0, 0.66]) stroke(curve(t => [c + 0.3 * Math.cos(Math.PI + t * Math.PI), 0.2 + 0.9 * Math.sin(Math.PI + t * Math.PI)], 14).concat([p(c + 0.3, 1)]).reverse().concat([p(c - 0.3, 1)]).reverse(), 1.5);
        break;
      case 'window':
        fill([p(-1, 1), p(-1, -0.2), p(0, -1), p(1, -0.2), p(1, 1)]);
        g.line([p(0, -1), p(0, 1)], '#f5e6b8', 1.4);
        g.line([p(-1, 0), p(1, 0)], '#f5e6b8', 1.4);
        g.line([p(-1, -0.2), p(1, -0.2)], '#f5e6b8', 1);
        break;
      case 'spring': stroke(curve(t => [t * 2 - 1 + 0.07 * Math.sin(t * Math.PI * 18), Math.cos(t * Math.PI * 18)], 90), 1.6); break;
      case 'cloud':
        for (const [a, b, k] of [[-0.55, 0.3, 0.45], [-0.1, -0.1, 0.62], [0.45, 0.15, 0.5], [0.1, 0.4, 0.55]]) {
          fill(curve(t => [a + k * 0.75 * Math.cos(t * 2 * Math.PI), b + k * Math.sin(t * 2 * Math.PI)], 20));
        }
        break;
      case 'drops':
        for (const [a, k] of [[-0.6, 0.55], [0, 0.9], [0.6, 0.65]]) {
          fill(curve(t => [a + 0.22 * k * Math.sin(t * 2 * Math.PI), 0.25 - k * Math.cos(t * Math.PI) * (t > 0.5 ? -1 : 1) * 0.75], 24));
        }
        break;
      case 'reels':
        for (const c of [-0.55, 0.55]) {
          fill(curve(t => [c + 0.4 * Math.cos(t * 2 * Math.PI), Math.sin(t * 2 * Math.PI)]));
          for (let i = 0; i < 3; i++) {
            const a = i * 2.094 + 0.4;
            g.line([p(c, 0), p(c + 0.32 * Math.cos(a), 0.8 * Math.sin(a))], '#15161a', 2.2);
          }
        }
        stroke([p(-0.55, 1), p(0.55, 1)], 1.6);
        break;
      case 'meter':
        g.poly([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], '#f3e7c2', 'stroke="#1c1d20" stroke-width="1.6"');
        g.line(curve(t => [-0.75 + 1.5 * t, 0.2 - 0.6 * Math.sin(t * Math.PI)], 16), '#2b2b2b', 1);
        g.line([p(0, 0.85), p(0.45, -0.55)], '#c0392b', 1.4);
        break;
      case 'digits':
        g.poly([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], '#140505', 'stroke="#555" stroke-width="1"');
        g.text(...p(0, 0.62), more || '888', 9, color, { font: 'mono', spacing: 1.5 });
        break;
      case 'grid':
        for (let i = 0; i < 7; i++) {
          for (let j = 0; j < 3; j++) {
            if ((i * 7 + j * 5) % 3) g.poly([p(i / 3.5 - 1, j / 1.5 - 1), p(i / 3.5 - 0.76, j / 1.5 - 1), p(i / 3.5 - 0.76, j / 1.5 - 0.45), p(i / 3.5 - 1, j / 1.5 - 0.45)], color);
          }
        }
        break;
      case 'handset':
        stroke(curve(t => [-0.85 + 1.7 * t, -0.7 * Math.sin(t * Math.PI)], 20), 4.5);
        for (const c of [-0.85, 0.85]) fill(curve(t => [c + 0.18 * Math.cos(t * 2 * Math.PI), 0.25 + 0.55 * Math.sin(t * 2 * Math.PI)], 16));
        break;
      case 'dots':
        for (let i = 0; i < 5; i++) fill(curve(t => [i / 2.4 - 0.83 + 0.11 * Math.cos(t * 2 * Math.PI), 0.7 * Math.sin(t * 2 * Math.PI) * (0.4 + i * 0.15)], 14));
        break;
      case 'buttons':
        for (let i = 0; i < 4; i++) {
          g.poly([p(i / 2 - 0.95, -1), p(i / 2 - 0.55, -1), p(i / 2 - 0.55, 1), p(i / 2 - 0.95, 1)], i === 1 ? '#f0f2f5' : color, 'stroke="#15161a" stroke-width="1.4"');
          g.text(...p(i / 2 - 0.75, 0.45), String(i + 1), 7, i === 1 ? color : '#fff');
        }
        break;
      case 'staff':
        for (let i = 0; i < 5; i++) stroke([p(-1, i / 2 - 1), p(1, i / 2 - 1)], 0.8);
        for (const [a, b] of [[-0.55, 0.5], [0, -0.1], [0.55, -0.6]]) fill(curve(t => [a + 0.11 * Math.cos(t * 2 * Math.PI), b + 0.32 * Math.sin(t * 2 * Math.PI)], 12));
        break;
      case 'cassette':
        stroke([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), p(-1, -1)], 1.6);
        for (const c of [-0.42, 0.42]) stroke(curve(t => [c + 0.2 * Math.cos(t * 2 * Math.PI), 0.45 * Math.sin(t * 2 * Math.PI)], 18), 1.8);
        stroke([p(-0.22, 0), p(0.22, 0)], 1);
        break;
      case 'smile': stroke(curve(t => [-1 + 2 * t, -1 + 2 * Math.sin(t * Math.PI)], 20), 2.6); break;
      case 'fan':   // the ribbed wedge of a round fuzz
        fill([p(-0.22, -1), p(0.22, -1), p(1, 0.82), p(0.5, 1), p(-0.5, 1), p(-1, 0.82)]);
        for (const k of [-0.6, -0.2, 0.2, 0.6]) g.line([p(k * 0.22, -0.9), p(k, 0.9)], '#4a4d55', 1.2);
        break;
      case 'yinyang': {
        const turn = (cx, cy, r, from, to) => Array.from({ length: 19 }, (_, i) => {
          const a = from + (to - from) * i / 18;
          return p(cx + r * Math.cos(a), cy + r * Math.sin(a));
        });
        const half = Math.PI / 2;
        g.poly(turn(0, 0, 1, 0, 4 * half), '#f4f4f1', 'stroke="#15161a" stroke-width="1.2"');
        fill([...turn(0, 0, 1, -half, half), ...turn(0, 0.5, 0.5, half, 3 * half), ...turn(0, -0.5, 0.5, half, -half)]);
        g.poly(turn(0, -0.5, 0.15, 0, 4 * half), '#f4f4f1');
        g.poly(turn(0, 0.5, 0.15, 0, 4 * half), color);
        break;
      }
      case 'treadle':   // a foot plate beside the controls
        g.poly([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], color, 'stroke="#000" stroke-width="2"');
        for (let i = 0; i < 8; i++) stroke([p(-0.72, -0.75 + i * 0.21), p(0.72, -0.75 + i * 0.21)], 2.2);
        g.poly([p(-0.86, -0.92), p(0.86, -0.92), p(0.86, 0.92), p(-0.86, 0.92)], 'none', 'stroke="#fff" stroke-opacity="0.18"');
        for (let i = 0; i < 8; i++) g.line([p(-0.72, -0.75 + i * 0.21), p(0.72, -0.75 + i * 0.21)], '#4a4d55', 1.6);
        break;
      case 'jacks':
        for (let i = 0; i < 4; i++) {
          const c = -0.9 + i * 0.6;
          fill(curve(t => [c + 0.1 * Math.cos(t * 2 * Math.PI), Math.sin(t * 2 * Math.PI)], 14));
          g.poly(curve(t => [c + 0.04 * Math.cos(t * 2 * Math.PI), 0.4 * Math.sin(t * 2 * Math.PI)], 10), '#050506');
        }
        break;
      case 'rocker':   // a two-way slide switch
        g.poly([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], '#d8dade', 'stroke="#000" stroke-width="1"');
        g.poly([p(-0.86, -0.66), p(-0.05, -0.66), p(-0.05, 0.66), p(-0.86, 0.66)], color);
        break;
    }
  }
}

// ---------- boxes: amps, cabinets, rack and tape units ----------

/** A box seen from the front, a little from above and the right. */
function crate(g, w, h, D, c, texture, rise = 0.46) {
  const [dx, dy] = [D * 0.62, D * rise];
  g.oval(w * 0.56, h + 5, w * 0.58, 8, '#000', 'opacity="0.35"');
  for (const x of [10, w - 24]) g.rect(x, h - 1, 14, 6, '#0b0c0e', 2);
  g.poly([[0, 3], [dx, -dy + 3], [w + dx, -dy + 3], [w, 3]], g.linear([[0, lit(c, 0.2)], [1, lit(c, 0.04)]], 0, 0, 0, 1), 'stroke="#000" stroke-opacity="0.55"');
  g.poly([[w, 3], [w + dx, -dy + 3], [w + dx, h - dy - 3], [w, h - 1]], g.linear([[0, dim(c, 0.28)], [1, dim(c, 0.55)]], 0, 0, 1, 0), 'stroke="#000" stroke-opacity="0.55"');
  g.rect(0, 0, w, h, g.linear([[0, lit(c, 0.13)], [0.3, c], [1, dim(c, 0.2)]], 0, 0, 0.25, 1), 7, 'stroke="#000" stroke-opacity="0.65"');
  skin(g, 0, 0, w, h, c, texture, 7);
}

/** The covering of a box. */
function skin(g, x, y, w, h, c, texture, rx = 0) {
  if (texture === 'tweed') {
    g.rect(x, y, w, h, g.pattern(6, 6, `<path d="M0 6L6 0" stroke="${dim(c, 0.42)}" stroke-width="1.7"/><path d="M-1 1L1 -1M5 7L7 5" stroke="${dim(c, 0.42)}" stroke-width="1.7"/><path d="M0 3L3 0" stroke="${lit(c, 0.3)}" stroke-width="0.7"/>`), rx);
  } else if (texture === 'wood') {
    for (let j = y + 5; j < y + h - 3; j += 7) {
      const phase = g.rnd() * 6;
      g.line(Array.from({ length: 13 }, (_, i) => [x + 3 + i * (w - 6) / 12, j + Math.sin(i / 1.8 + phase) * 2.2]), dim(c, 0.4), 1.2, 'opacity="0.6"');
    }
  } else if (texture === 'snake') {
    g.rect(x, y, w, h, g.pattern(9, 8, `<path d="M0 4q4.5-6 9 0q-4.5 6-9 0z" fill="none" stroke="${lit(c, 0.35)}" stroke-width="0.9"/>`), rx);
  } else if (texture !== 'smooth') {
    // tolex: a fine grain
    g.rect(x, y, w, h, g.pattern(5, 5, '<circle cx="1" cy="1" r="0.8" fill="#fff" opacity="0.11"/><circle cx="3.5" cy="3.4" r="0.9" fill="#000" opacity="0.22"/>'), rx);
  }
}

/** The cloth, weave or metal in front of the speakers. */
function grille(g, x, y, w, h, spec) {
  const [type, c] = spec.split(' ');
  const hi = lit(c, 0.28), lo = dim(c, 0.45);
  g.rect(x, y, w, h, c, 4, 'stroke="#000" stroke-opacity="0.7" stroke-width="1.4"');
  const tile = {
    cloth: [5, 5, `<path d="M0 0L5 5M5 0L0 5" stroke="${hi}" stroke-width="0.7" opacity="0.6"/>`],
    salt: [7, 7, `<circle cx="1.4" cy="1.6" r="0.9" fill="${lit(c, 0.55)}"/><circle cx="5" cy="4.6" r="0.7" fill="${hi}"/><circle cx="3" cy="6" r="0.9" fill="${lo}"/>`],
    checker: [8, 8, `<rect width="4" height="4" fill="${hi}"/><rect x="4" y="4" width="4" height="4" fill="${hi}"/><rect x="4" width="4" height="4" fill="${lo}"/><rect y="4" width="4" height="4" fill="${lo}"/>`],
    basket: [12, 12, `<path d="M1 2h5M1 4h5M7 8h5M7 10h5M8 1v5M10 1v5M2 7v5M4 7v5" stroke="${hi}" stroke-width="1.1"/>`],
    vox: [20, 16, `<path d="M0 8L10 0l10 8l-10 8z" fill="none" stroke="#d6b97c" stroke-width="1.15"/><path d="M4 8l6-4.6l6 4.6l-6 4.6z" fill="${lo}" opacity="0.5"/>`],
    diamond: [18, 14, `<path d="M0 7L9 0l9 7l-9 7z" fill="none" stroke="${lit(c, 0.5)}" stroke-width="1.3"/><path d="M4 7l5-4l5 4l-5 4z" fill="${lo}" opacity="0.6"/>`],
    stripes: [10, 7, `<rect width="7" height="7" fill="${c}"/><rect x="7" width="1.6" height="7" fill="${lit(c, 0.45)}"/><rect x="8.6" width="1.4" height="7" fill="${lo}"/>`],
    wicker: [10, 10, `<path d="M0 0L10 10M10 0L0 10" stroke="${lo}" stroke-width="1.5"/><path d="M5 0v10M0 5h10" stroke="${hi}" stroke-width="1.4"/><circle cx="5" cy="5" r="1.4" fill="${lo}"/>`],
    mesh: [5, 5, `<circle cx="2.5" cy="2.5" r="1.7" fill="${lo}"/><path d="M0 0h5" stroke="${hi}" stroke-width="0.6"/>`],
    grid: [7, 7, `<path d="M0 0h7M0 0v7" stroke="${lit(c, 0.42)}" stroke-width="1.6"/><rect x="2" y="2" width="4" height="4" fill="${lo}"/>`],
    plate: [16, 16, `<g stroke="${lit(c, 0.6)}" stroke-width="2.4" stroke-linecap="round"><path d="M2 2l4 4M14 2l-4 4M2 14l4-4M14 14l-4-4"/></g><g stroke="${lo}" stroke-width="0.8"><path d="M3.4 2l4 4M12.6 14l-4-4"/></g>`],
    slots: [22, 7, `<rect x="1" y="1.4" width="20" height="3" rx="1.5" fill="#050506"/><path d="M1 5.6h20" stroke="${lit(c, 0.45)}" stroke-width="0.8"/>`],
    wheat: [9, 6, `<path d="M0 1.5h9M0 4.5h9" stroke="${lo}" stroke-width="1.2"/><path d="M2 0v3M6.5 3v3" stroke="${hi}" stroke-width="1.4"/>`],
    silver: [8, 4, `<path d="M0 1h8" stroke="${lit(c, 0.5)}" stroke-width="0.9"/><path d="M0 3h8" stroke="${lo}" stroke-width="0.9"/><rect x="2" width="1" height="4" fill="#fff" opacity="0.45"/>`],
  }[type];
  if (tile) g.rect(x, y, w, h, g.pattern(tile[0], tile[1], tile[2]), 4);
  g.rect(x, y, w, h, g.linear([[0, '#000', 0.38], [0.3, '#000', 0], [0.75, '#fff', 0.08], [1, '#000', 0.25]], 0, 0, 0.6, 1), 4);
}

/** Speakers behind the grille, seen faintly. */
function speaker(g, x, y, r, cone = '#2a2d33', see = 0.55) {
  g.add(`<g opacity="${see}">`);
  g.circle(x, y, r, '#000');
  g.circle(x, y, r * 0.92, 'none', `stroke="#8b929c" stroke-width="${n1(r * 0.07)}"`);
  g.circle(x, y, r * 0.8, g.radial([[0, lit(cone, 0.3)], [0.55, cone], [1, '#050506']]));
  g.circle(x, y, r * 0.55, 'none', 'stroke="#000" stroke-width="1"');
  g.circle(x, y, r * 0.24, g.radial([[0, '#c9ced6'], [1, '#41454d']], 0.38, 0.35, 0.65));
  g.add('</g>');
}

/** A knob on a flat panel, seen from the front. */
function dial(g, x, y, r, style) {
  const k = KNOBS[style];
  const turn = (g.rnd() * 240 - 120) * Math.PI / 180;
  g.mark('knob', [...ring(x, y, r * (k.skirt ? 1.25 : 1)),
    ...(k.pointer ? [[x + r * 1.45 * Math.sin(turn), y - r * 1.45 * Math.cos(turn)]] : [])]);
  g.circle(x + 1.2, y + 2.2, r * 1.08, '#000', 'opacity="0.3"');
  g.circle(x + 0.7, y + 1.3, r * 1.02, '#000', 'opacity="0.35"');
  if (k.skirt) {
    g.circle(x, y, r * 1.28, g.radial([[0, lit(k.skirt, 0.25)], [1, dim(k.skirt, 0.3)]], 0.38, 0.32, 0.7), 'stroke="#c9ced6" stroke-width="0.4"');
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * (0.75 + i * 0.1875);
      g.line([[x + r * 1.05 * Math.cos(a), y + r * 1.05 * Math.sin(a)], [x + r * 1.22 * Math.cos(a), y + r * 1.22 * Math.sin(a)]], '#eef0f3', 0.35);
    }
  }
  const body = g.radial([[0, lit(k.cap, 0.5)], [0.55, k.cap], [0.85, k.side], [1, lit(k.side, 0.25)]], 0.36, 0.3, 0.72);
  if (k.pointer) {
    g.circle(x, y, r * 0.8, body);
    g.poly([[0, -1.45], [0.4, -0.3], [0.45, 0.65], [-0.45, 0.65], [-0.4, -0.3]].map(([a, b]) =>
      [x + r * (a * Math.cos(turn) - b * Math.sin(turn)), y + r * (a * Math.sin(turn) + b * Math.cos(turn))]), body, 'stroke="#000" stroke-width="0.6"');
  } else {
    g.circle(x, y - 0.6, r, body, k.rim ? 'stroke="#000" stroke-width="1.3"' : 'stroke="#000" stroke-opacity="0.55" stroke-width="0.5"');
    for (let i = 0; i < 20; i++) {
      const a = i * Math.PI / 10;
      g.line([[x + r * 0.84 * Math.cos(a), y - 0.6 + r * 0.84 * Math.sin(a)], [x + r * 0.98 * Math.cos(a), y - 0.6 + r * 0.98 * Math.sin(a)]], i % 2 ? '#000' : '#fff', 0.35, 'opacity="0.35"');
    }
    if (k.insert) {
      const [metal, part] = k.insert;
      g.circle(x, y - 0.6, r * part, g.radial([[0, lit(metal, 0.35)], [1, dim(metal, 0.2)]], 0.4, 0.35, 0.7), 'stroke="#000" stroke-opacity="0.4" stroke-width="0.4"');
      for (const [mid, paint, o] of [[-2.35, '#fff', 0.6], [0.8, '#fff', 0.4], [-0.75, '#000', 0.25]]) {
        g.poly([[x, y - 0.6], ...[-0.3, 0, 0.3].map(a => [x + r * part * Math.cos(mid + a), y - 0.6 + r * part * Math.sin(mid + a)])], paint, `opacity="${o}"`);
      }
    }
    g.line([[x - r * 0.55, y - r * 0.45 - 0.6], [x - r * 0.18, y - r * 0.7 - 0.6]], '#fff', r * 0.12, 'opacity="0.5"');
  }
  g.line([[x + r * 0.3 * Math.sin(turn), y - 0.6 - r * 0.3 * Math.cos(turn)], [x + r * 0.95 * Math.sin(turn), y - 0.6 - r * 0.95 * Math.cos(turn)]], k.mark, Math.max(0.8, r * 0.16));
}

const metalPaint = g => g.linear([[0, '#f2f4f7'], [0.45, '#b4bac3'], [0.55, '#dfe2e7'], [1, '#70777f']]);

function corners(g, w, h, c) {
  const paint = c === '#222222' ? '#26282c' : metalPaint(g);
  for (const [x, y, sx, sy] of [[0, 0, 1, 1], [w, 0, -1, 1], [0, h, 1, -1], [w, h, -1, -1]]) {
    g.path(`M${x} ${y + sy * 16}V${y + sy * 5}Q${x} ${y} ${x + sx * 5} ${y}H${x + sx * 16}L${x + sx * 13} ${y + sy * 5}Q${x + sx * 5} ${y + sy * 5} ${x + sx * 5} ${y + sy * 13}Z`,
      paint, 'stroke="#000" stroke-opacity="0.55" stroke-width="0.8"');
    g.circle(x + sx * 4.6, y + sy * 4.6, 1.2, '#4b515a');
  }
}

/** The badge with the model's name. `spec` is "shape background letters place". */
function badge(g, spec, name, area, panel) {
  const [shape, bg, ink, place = 'mid'] = spec.split(' ');
  const [x, y, w, h] = place === 'panel' ? panel : area;
  const size = shape === 'script' ? Math.min(19, w * 0.115) : Math.min(11, w * 0.07);
  const long = Math.min(w * (place === 'corner' ? 0.55 : 0.84), name.length * size * 0.6 + 14);
  const cx = place === 'corner' ? x + long / 2 + 6 : x + w / 2;
  const cy = place === 'top' ? y + size * 0.9 + 3 : place === 'corner' ? y + h - size * 0.8 - 3 : place === 'panel' ? y + h / 2 : y + h * 0.44;
  const half = long / 2, tall = size * 0.85;
  if (shape === 'bar') g.rect(cx - half, cy - tall, long, tall * 2, bg, 3, 'stroke="#c9a64c" stroke-width="1.2"');
  else if (shape === 'oval') g.oval(cx, cy, half + 3, tall + 2, bg, 'stroke="#c9a64c" stroke-width="1.2"');
  else if (shape === 'coffin') g.poly([[cx - half - 5, cy - tall], [cx + half + 5, cy - tall], [cx + half - 3, cy + tall], [cx - half + 3, cy + tall]], bg, 'stroke="#c9a64c" stroke-width="1.4"');
  else if (shape === 'tag') g.rect(cx - half, cy - tall, long, tall * 2, bg, 2, 'stroke="#000" stroke-opacity="0.5"');
  else if (shape === 'round') g.oval(cx, cy, half * 0.85, tall * 1.7, bg, 'stroke="#fff" stroke-width="1.2"');
  const free = shape === 'script' || shape === 'italic';
  g.text(cx, cy + size * 0.36, name, size, ink, {
    font: shape === 'script' ? 'edo' : shape === 'italic' ? 'serif' : 'sans', max: long - (free ? 0 : 6),
    extra: (free ? 'stroke="#000" stroke-opacity="0.65" stroke-width="2.4" paint-order="stroke"' : '') + (shape === 'italic' ? ' font-style="italic"' : ''),
  });
}

function plate(g, text, [x, y, w]) {
  g.rect(x + w - 37, y + 3, 34, 11, '#06131a', 2.5, 'stroke="#35e0ff" stroke-width="0.8"');
  g.text(x + w - 20, y + 11, text, 7.5, '#35e0ff', { font: 'mono' });
}
/** A front that is only covering, as on the older British heads: no cloth to see. */
function front(g, x, y, w, h, c, texture) {
  g.rect(x, y, w, h, dim(c, 0.12), 3, 'stroke="#000" stroke-opacity="0.7" stroke-width="1.2"');
  skin(g, x, y, w, h, c, texture, 3);
  g.rect(x, y, w, h, g.linear([[0, '#000', 0.34], [0.25, '#000', 0], [0.55, '#fff', 0.07], [1, '#000', 0.22]], 0, 0, 0.5, 1), 3);
}

/**
 * A maker's lettering: the model's own name, written the way that maker writes theirs, with no
 * logo copied. `l` says the letters, their size, where they sit (0..1 of `area`), and the plate,
 * the flourish or the second line that go with them.
 */
function logo(g, l, area) {
  const [x, y, w, h] = area;
  const size = l.size || 22, font = l.font || 'hand';
  const cx = x + w * (l.at ? l.at[0] : 0.5), cy = y + h * (l.at ? l.at[1] : 0.5);
  const max = l.max || w * 0.86;
  const spacing = l.space || 0;
  const long = Math.min(max, l.text.length * (size * (WIDE[font] || 0.62) + spacing));
  const half = long / 2 + (l.pad === undefined ? 7 : l.pad);
  if (l.plate) {
    const [shape, fill, edge = '#c9ced6'] = l.plate.split(' ');
    const paint = fill === 'metal' ? g.linear([[0, '#f6f7f9'], [0.45, '#b9bfc8'], [0.55, '#e4e7eb'], [1, '#7b828c']])
      : fill === 'gold' ? g.linear([[0, '#fff1c4'], [0.45, '#c9a64c'], [0.55, '#ecd48c'], [1, '#8a6b22']]) : fill;
    const tall = size * 0.62;
    if (shape === 'oval') g.oval(cx, cy, half + 4, tall + 4, paint, `stroke="${edge}" stroke-width="1.6"`);
    else g.rect(cx - half, cy - tall, half * 2, tall * 2, paint, shape === 'round' ? tall : 1.5, `stroke="${edge}" stroke-width="1.4"`);
    if (l.studs) for (const sx of [cx - half + 3, cx + half - 3]) g.circle(sx, cy, 1.1, '#5b626c');
  }
  const slope = l.italic ? ' font-style="italic"' : '';
  const base = cy + size * (font === 'hand' || font === 'brush' || font === 'round' ? 0.28 : 0.35);
  const draw = () => {
    const ink = l.ink || '#f6f4ee';
    const under = dark(ink) ? '#fff' : '#000';
    g.text(cx + 0.9, base + 1.2, l.text, size, under, { font, max, spacing, extra: `opacity="0.55"${slope}` });
    g.text(cx, base, l.text, size, ink, {
      font, max, spacing,
      extra: (l.outline ? `stroke="${l.outline}" stroke-width="${n1(size * 0.14)}" stroke-linejoin="round" paint-order="stroke"` : '') + slope,
    });
    if (l.swoosh) {
      const end = cx + long / 2;
      g.path(`M${n1(end - 1)} ${n1(base - size * 0.08)}C${n1(end + size * 0.5)} ${n1(base + size * 0.12)} ${n1(cx + long * 0.2)} ${n1(base + size * 0.5)} ${n1(cx - long * 0.34)} ${n1(base + size * 0.28)}`,
        'none', `stroke="${ink}" stroke-width="${n1(size * 0.075)}" stroke-linecap="round"`);
    }
    if (l.sub) g.text(cx + long * (l.subAt || 0), base + size * 0.45 + 5, l.sub, l.subSize || 6, l.subInk || ink, { font: 'print', spacing: 1.2 });
  };
  if (l.tilt) g.turn(l.tilt, cx, cy, draw);
  else draw();
}

function amp(g, name, d) {
  const combo = d.t === 'combo';
  const w = d.w || (combo ? 168 : 200), h = d.h || (combo ? 142 : 90);
  const D = d.depth || 40;
  const rise = d.rise || 0.46;
  crate(g, w, h, D, d.c, d.x, rise);
  const [dx, dy] = [D * 0.62, D * rise];
  if (d.up) {
    // the controls on top, as on tweed and British combos
    const [f0, f1] = d.upf || [0.12, 0.82];
    const at = (x, f) => [x + dx * f, 3 - dy * f];
    g.poly([at(16, f0), at(w - 16, f0), at(w - 16, f1), at(16, f1)], d.up, 'stroke="#000" stroke-opacity="0.7"');
    if (!d.groups) g.line([at(18, f1 - 0.04), at(w - 18, f1 - 0.04)], '#fff', 0.8, 'opacity="0.4"');
    const many = d.un || d.n || 4;
    const mid = (f0 + f1) / 2;
    const knobX = i => 26 + i * (w - 62) / Math.max(1, many - 1);
    for (const [from, count] of d.groups || []) {   // the printed frames round each pair of controls
      const [a, b] = [knobX(from) - 8, knobX(from + count - 1) + 8];
      g.poly([at(a, f0 + 0.07), at(b, f0 + 0.07), at(b, f1 - 0.07), at(a, f1 - 0.07)], 'none', 'stroke="#c9a96a" stroke-width="0.8" stroke-opacity="0.9"');
    }
    for (let i = 0; i < many; i++) {
      const [x, y] = at(knobX(i), mid);
      dial(g, x, y, d.upr || 3.8, d.k || 'blk');
    }
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]].slice(0, d.jacks || 0)) {   // the input jacks
      const [x, y] = at(12 + i * 6.5, f0 + (f1 - f0) * (0.3 + j * 0.42));
      g.circle(x, y, 1.9, metalPaint(g), 'stroke="#000" stroke-width="0.4"');
      g.circle(x, y, 0.9, '#08090a');
    }
    if (d.lampTop) {   // the pilot jewel
      const [x, y] = at(w - 14, mid);
      g.circle(x, y, 5, g.radial([[0, d.lampTop, 0.6], [1, d.lampTop, 0]]));
      g.circle(x, y, 2.7, metalPaint(g));
      g.circle(x, y, 1.9, g.radial([[0, '#fff'], [0.4, lit(d.lampTop, 0.2)], [1, dim(d.lampTop, 0.45)]], 0.38, 0.35, 0.65));
    }
  }
  // the carrying handle
  if (d.depth) {   // a low strap lying across the front of the top, with the controls behind it
    const at2 = (x, f) => [x + dx * f, 3 - dy * f];
    const [a, b] = [at2(w * 0.3, 0.2), at2(w * 0.7, 0.2)];
    const lift = 5;
    g.path(`M${n1(a[0])} ${n1(a[1])}Q${n1((a[0] + b[0]) / 2)} ${n1(a[1] - lift * 2)} ${n1(b[0])} ${n1(b[1])}`, 'none', `stroke="#000" stroke-opacity="0.5" stroke-width="7" stroke-linecap="round"`);
    g.path(`M${n1(a[0])} ${n1(a[1])}Q${n1((a[0] + b[0]) / 2)} ${n1(a[1] - lift * 2)} ${n1(b[0])} ${n1(b[1])}`, 'none', `stroke="${d.strap || '#14100c'}" stroke-width="5.4" stroke-linecap="round"`);
    g.path(`M${n1(a[0])} ${n1(a[1] - 1.6)}Q${n1((a[0] + b[0]) / 2)} ${n1(a[1] - lift * 2 - 1.6)} ${n1(b[0])} ${n1(b[1] - 1.6)}`, 'none', 'stroke="#ffffff" stroke-opacity="0.22" stroke-width="1.1" stroke-linecap="round"');
    for (const [x, y] of [a, b]) g.rect(x - 4, y - 2.4, 8, 4.6, metalPaint(g), 1.4);
    g.see((a[0] + b[0]) / 2, a[1] - lift * 2 - 4);
  } else {
    g.path(`M${w * 0.34} -5C${w * 0.38} -17 ${w * 0.66} -17 ${w * 0.7} -5`, 'none', `stroke="${d.strap || '#14100c'}" stroke-width="7" stroke-linecap="round"`);
    g.path(`M${w * 0.36} -7C${w * 0.4} -16 ${w * 0.64} -16 ${w * 0.68} -7`, 'none', 'stroke="#ffffff" stroke-opacity="0.18" stroke-width="1.5"');
    for (const x of [w * 0.32, w * 0.67]) g.rect(x, -8, 10, 5, metalPaint(g), 1.5);
    g.see(w / 2, -20);
  }

  const [at, panelColor, ink] = d.p.split(' ');
  const bare = d.plain && panelColor === 'none';   // all covering, with the grille set into it
  const tall = d.ph || (bare ? 20 : combo ? 25 : 28);
  const y = bare ? 6 : at === 'top' ? 9 : at === 'bottom' ? h - tall - 9 : h * (d.py || 0.44);
  const areas = bare ? [[16, 30, w - 32, h - 42]] : at === 'top' ? [[9, y + tall + 5, w - 18, h - y - tall - 14]]
    : at === 'bottom' ? [[9, 9, w - 18, y - 14]]
      : [[9, 9, w - 18, y - 13], [9, y + tall + 4, w - 18, h - y - tall - 13]];
  for (const [ax, ay, aw, ah] of areas) {
    if (d.cover) front(g, ax, ay, aw, ah, d.c, d.x);
    else grille(g, ax, ay, aw, ah, d.g);
  }
  const main = areas.reduce((a, b) => (b[3] > a[3] ? b : a));
  if (combo && !d.hide) {
    const [ax, ay, aw, ah] = main;
    const many = d.sp || 1;
    const [across, down] = many === 4 ? [2, 2] : [many, 1];
    const r = Math.min(ah / down * 0.42, aw / across * 0.4);
    for (let i = 0; i < many; i++) {
      speaker(g, ax + aw * (i % across + 0.5) / across, ay + ah * (Math.floor(i / across) + 0.5) / down, r, '#2a2d33', d.cover ? 0 : 0.3);
    }
  }
  if (d.extra === 'stripes') {
    for (const [off, color] of [[0, '#c0261f'], [5, '#f2f2f2'], [10, '#c0261f']]) g.rect(main[0], main[1] + main[3] * 0.72 + off, main[2], 3.2, color);
  }
  // a band of another colour across the top of the front, where some makers put their name
  if (d.brow) {
    g.rect(9, 9, w - 18, d.brow[0], d.brow[1], 2, 'stroke="#000" stroke-opacity="0.6"');
    g.line([[9, 9 + d.brow[0] + 1], [w - 9, 9 + d.brow[0] + 1]], d.brow[2] || '#e9e2cf', 2.2);
  }
  const name_ = () => {
    if (d.logo) logo(g, { text: name, ...d.logo }, d.logo.panel ? [9, y, w - 18, tall] : d.logo.area || main);
    else if (d.lg) badge(g, d.lg, name, main, [9, y, w - 18, tall]);
  };

  const words = () => {   // small printed words anywhere on the front
    for (const [u, v, said, size, color, font] of d.tags || []) g.text(u * w, v * h, said, size, color, { font: font || 'print', spacing: 0.6 });
  };

  // the panel with its controls; a plain front has none, or only a band for the badge
  if (d.plain) {
    if (panelColor !== 'none') {
      g.rect(9, y, w - 18, tall, panelColor, 3, 'stroke="#000" stroke-opacity="0.75" stroke-width="1.2"');
      if (!d.noline) g.line([[5, y + tall + 2.5], [w - 5, y + tall + 2.5]], d.pp || '#e9e2cf', 2);
    }
    if (d.pp) g.rect(4.5, 4.5, w - 9, h - 9, 'none', 5, `stroke="${d.pp}" stroke-width="${d.ppw || 2}"`);
    if (d.cr) corners(g, w, h, d.cr);
    name_();
    words();
    if (d.tag) plate(g, d.tag, main);
    return;
  }
  const inset = d.inset || 9;
  const [px, pw] = [inset, w - 2 * inset];
  g.rect(px, y, pw, tall, g.linear([[0, lit(panelColor, 0.34)], [0.3, panelColor], [0.55, lit(panelColor, 0.12)], [1, dim(panelColor, 0.28)]], 0, 0, 0, 1), 2, 'stroke="#000" stroke-opacity="0.75" stroke-width="1.2"');
  g.rect(px, y, pw, tall, brushed(g), 2);
  g.rect(px, y, pw, tall, 'none', 2, `stroke="${bevel(g)}" stroke-width="1"`);

  // what stands at the two ends of the panel: inputs, switches, the lamp and the printed name
  let from = px + 6, to = px + pw - 6;
  const socket = (x, sy, r = 3.4) => {
    g.circle(x, sy, r, metalPaint(g), 'stroke="#000" stroke-opacity="0.5" stroke-width="0.5"');
    g.circle(x, sy, r * 0.5, '#08090a');
  };
  const inputs = d.in === undefined ? 2 : d.in;
  const inRight = d.inAt === 'right';
  if (inputs === 4) {
    const x0 = inRight ? to - 11 : from + 3;
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) socket(x0 + i * 8.5, y + tall * (0.32 + j * 0.38), 3);
    if (d.jumper) {   // a short lead from the top left input to the bottom right one
      const a = [x0, y + tall * 0.32], b = [x0 + 8.5, y + tall * 0.7];
      const bend = [(a[0] + b[0]) / 2 + 3.2, (a[1] + b[1]) / 2 - 3.2];
      const lead = Array.from({ length: 13 }, (_, i) => {
        const t = i / 12, u = 1 - t;
        return [u * u * a[0] + 2 * u * t * bend[0] + t * t * b[0], u * u * a[1] + 2 * u * t * bend[1] + t * t * b[1]];
      });
      g.line(lead.map(([px_, py_]) => [px_ + 0.7, py_ + 1.4]), '#000', 3, 'opacity="0.35"');
      g.line(lead, '#17181a', 2.6);
      g.line(lead.map(([px_, py_]) => [px_ - 0.4, py_ - 0.5]), '#5b6068', 0.7, 'opacity="0.8"');
      for (const [px_, py_] of [a, b]) {   // the plugs, seen end on
        g.circle(px_ + 0.6, py_ + 1.1, 4.1, '#000', 'opacity="0.35"');
        g.circle(px_, py_, 3.9, metalPaint(g), 'stroke="#000" stroke-width="0.7"');
        g.circle(px_, py_, 1.9, '#17181a');
      }
    }
    if (inRight) to -= 20; else from += 20;
  } else if (inputs) {
    for (let i = 0; i < inputs; i++) socket(inRight ? to - 2 - i * 9 : from + 3 + i * 9, y + tall / 2);
    if (inRight) to -= inputs * 9 + 2; else from += inputs * 9 + 2;
  }
  const lamp = d.lamp || '#ff3b30';
  const lampLeft = d.lampAt === 'left' || inRight;
  const lx = lampLeft ? from + 5 : to - 5;
  if (lamp !== 'none') {
    g.circle(lx, y + tall / 2, 8, g.radial([[0, lamp, 0.7], [1, lamp, 0]]));
    g.circle(lx, y + tall / 2, 4, metalPaint(g));
    g.circle(lx, y + tall / 2, 2.8, g.radial([[0, '#fff'], [0.35, lit(lamp, 0.2)], [1, dim(lamp, 0.45)]], 0.38, 0.35, 0.65));
    if (lampLeft) from += 12; else to -= 12;
  }
  for (let i = 0; i < (d.sw || 0); i++) {   // the power and standby toggles
    const sx = lampLeft ? from + 3 + i * 8 : to - 3 - i * 8;
    g.circle(sx, y + tall / 2 + 1, 3, metalPaint(g), 'stroke="#000" stroke-opacity="0.4" stroke-width="0.5"');
    g.line([[sx, y + tall / 2 + 1], [sx + 0.8, y + tall / 2 - 5]], '#e9ecf0', 2.2);
  }
  if (d.sw) { if (lampLeft) from += d.sw * 8 + 2; else to -= d.sw * 8 + 2; }
  if (d.pt) {   // the series name, printed on the panel
    const lines = d.pt.split('|');
    const room = d.ptw || 30;
    const tx = d.ptAt === 'right' ? to - room / 2 : from + room / 2;
    lines.forEach((words, i) => g.text(tx, y + tall / 2 + (i - (lines.length - 1) / 2) * 7 + 2.4, words, lines.length > 1 ? 6.4 : 7.4, ink, { font: d.ptf || 'print', max: room, spacing: 0.4 }));
    if (d.ptAt === 'right') to -= room + 3; else from += room + 3;
  }
  const rows = d.rows || 1;
  const many = d.n || 6;
  const each = Math.ceil(many / rows);
  const step = (to - from) / each;
  const r = Math.min(d.kr || 6.4, step * 0.38, tall / rows * 0.34);
  for (let i = 0; i < many; i++) {
    const x = from + step * (i % each + 0.5);
    const ky = y + tall * (Math.floor(i / each) + 0.5) / rows - (rows > 1 ? 0.5 : 2);
    dial(g, x, ky, r, d.k || 'blk');
    if (d.kl && d.kl[i]) g.text(x, y + tall - 2, d.kl[i], 3.5, ink, { font: 'print', spacing: 0.3, max: step * 0.94 });
    else if (rows === 1) g.line([[x - r * 0.8, y + tall - 3.4], [x + r * 0.8, y + tall - 3.4]], ink, 1, 'opacity="0.7"');
  }

  if (d.pp) g.rect(4.5, 4.5, w - 9, h - 9, 'none', 5, `stroke="${d.pp}" stroke-width="2"`);
  if (d.split) g.line([[5, y - 3.5], [w - 5, y - 3.5]], d.split, 1.8);
  if (d.cr) corners(g, w, h, d.cr);
  name_();
  words();
  if (d.tag) plate(g, d.tag, main);
  if (d.extra === 'vents') for (let i = 0; i < 5; i++) g.line([[w + 6, 14 + i * 7 - i], [w + 18, 5 + i * 7 - i]], '#000', 2.4, 'opacity="0.7"');
}

const CAB_SIZES = {
  '1x6': [106, 112, 1, 1], '1x8': [118, 118, 1, 1], '1x12': [138, 126, 1, 1], '1x15': [148, 146, 1, 1],
  '2x10': [172, 112, 2, 1], '2x12': [204, 126, 2, 1], '4x10': [160, 162, 2, 2], '4x12': [176, 178, 2, 2], '8x10': [138, 236, 2, 4],
};

function cab(g, name, d) {
  const size = (/\dx\d+/.exec(name) || ['1x12'])[0];
  const [w, h, cols, rows] = CAB_SIZES[size] || CAB_SIZES['1x12'];
  crate(g, w, h, 48, d.c, d.x);
  // handles cut into the side
  g.poly([[w + 9, h * 0.34], [w + 22, h * 0.34 - 9], [w + 22, h * 0.34 + 9], [w + 9, h * 0.34 + 18]], '#0a0b0d', 'stroke="#8b929c" stroke-width="1.2"');
  const inset = 11;
  const bh = d.brow ? d.brow[0] + 6 : 0;
  const area = [inset, inset + bh, w - 2 * inset, h - 2 * inset - bh];
  grille(g, ...area, d.g);
  const cw = area[2] / cols, rh = area[3] / rows;
  const r = Math.min(cw, rh) * 0.43;
  for (let j = 0; j < rows && !d.hide; j++) {
    for (let i = 0; i < cols; i++) speaker(g, inset + cw * (i + 0.5), area[1] + rh * (j + 0.5), r, d.cone || '#2a2d33', d.see || 0.52);
  }
  if (d.brow) {
    g.rect(inset, inset, w - 2 * inset, d.brow[0], d.brow[1], 2, 'stroke="#000" stroke-opacity="0.6"');
    g.line([[inset, inset + d.brow[0] + 2], [w - inset, inset + d.brow[0] + 2]], d.brow[2] || '#c9a96a', 1.4);
  }
  if (d.slant) {
    // the top half leans back: a fold across the front
    g.rect(2, h * 0.46, w - 4, 3, '#000', 1, 'opacity="0.6"');
    g.rect(2, h * 0.46 + 3, w - 4, 1.4, '#fff', 1, 'opacity="0.3"');
    g.rect(inset, inset, w - 2 * inset, h * 0.46 - inset, '#fff', 3, 'opacity="0.07"');
  }
  if (d.extra === 'stripes') for (const off of [0, 5]) g.rect(inset, h * 0.8 + off, w - 2 * inset, 2.6, off ? '#f2f2f2' : '#c0261f');
  if (d.pp) g.rect(5.5, 5.5, w - 11, h - 11, 'none', 5, `stroke="${d.pp}" stroke-width="${d.ppw || 2.2}"`);
  if (d.cr) corners(g, w, h, d.cr);
  if (d.logo) logo(g, { text: name.replace(/\s*\dx\d+/, ''), ...d.logo }, [inset, inset, w - 2 * inset, d.brow ? d.brow[0] : 24]);
  else badge(g, d.lg || 'tag #111111 #ffffff top', name.replace(/\s*\dx\d+/, ''), area, area);
  for (const [u, v, said, size, color, font] of d.tags || []) g.text(u * w, v * h, said, size, color, { font: font || 'print', spacing: 0.6 });
  // the size, out of the way of a badge that sits in the corner
  const sx = (d.lg || '').endsWith(' corner') ? w - inset - 21 : w / 2;
  g.rect(sx - 17, h - inset - 10, 34, 9, '#000', 2, 'opacity="0.7"');
  g.text(sx, h - inset - 3, size, 7, '#fff');
  if (d.wheels) for (const x of [14, w - 14]) g.circle(x, h + 7, 5.5, '#141518', 'stroke="#6b727c" stroke-width="1.5"');
}

/** Rack and tape machines: a box whose front is laid out piece by piece. */
function unit(g, name, d) {
  const { w, h } = d;
  crate(g, w, h, 30, d.c, d.x || 'smooth');
  for (const [kind, x, y, a, b, color, more] of d.parts) {
    if (kind === 'face') g.rect(x, y, a, b, g.linear([[0, lit(color, 0.22)], [1, dim(color, 0.15)]], 0, 0, 0, 1), 3, 'stroke="#000" stroke-opacity="0.6"');
    else if (kind === 'knobs') for (let i = 0; i < a; i++) dial(g, x + i * b, y, more || 6, color);
    else if (kind === 'screen') {
      g.rect(x, y, a, b, '#120606', 2, 'stroke="#6b727c"');
      g.text(x + a / 2, y + b * 0.72, more, b * 0.62, color, { font: 'mono', spacing: 2 });
    } else if (kind === 'meter') decorate(g, [['meter', (x + a / 2) / w, (y + b / 2) / h, a / w, b / h]], (u, v) => [u * w, v * h], w, '#222');
    else if (kind === 'keys') for (let i = 0; i < a; i++) g.rect(x + i * (b + 2), y, b, 9, color, 1.5, 'stroke="#000" stroke-opacity="0.6"');
    else if (kind === 'slot') {
      g.rect(x, y, a, b, '#0a0b0d', 3, 'stroke="#8b929c"');
      g.line([[x + 6, y + b / 2], [x + a - 6, y + b / 2]], '#8b929c', 1.4);
      g.rect(x + a * 0.4, y + b / 2 - 7, 9, 14, metalPaint(g), 2);
    } else if (kind === 'eye') {   // a magic-eye level tube
      g.circle(x, y, a * 1.3, '#c9ced6', 'stroke="#000" stroke-opacity="0.6"');
      g.circle(x, y, a, g.radial([[0, '#eafff0'], [0.5, color], [1, dim(color, 0.55)]]));
      g.poly([[x, y], [x - a * 0.45, y - a * 0.9], [x + a * 0.45, y - a * 0.9]], '#0d2417');
      g.circle(x, y, a * 0.34, '#101113');
    } else if (kind === 'tape') g.line([[x, y], [a, b]], '#5a4632', 2.2);
    else if (kind === 'jacks') {
      for (let i = 0; i < a; i++) {
        g.circle(x + i * b, y, 4.6, metalPaint(g), 'stroke="#000" stroke-opacity="0.6"');
        g.circle(x + i * b, y, 2, '#050506');
      }
    } else if (kind === 'reel') {
      g.circle(x, y, a, '#1b1c20', 'stroke="#c9ced6" stroke-width="2"');
      for (let i = 0; i < 3; i++) g.circle(x + a * 0.56 * Math.cos(i * 2.094), y + a * 0.56 * Math.sin(i * 2.094), a * 0.24, color);
      g.circle(x, y, a * 0.16, '#c9ced6');
    } else if (kind === 'label') g.text(x, y, name, a, color, { font: more || 'edo', max: b });
    else if (kind === 'vents') for (let i = 0; i < a; i++) g.line([[x + i * 5, y], [x + i * 5 - 4, y + b]], '#000', 2, 'opacity="0.65"');
    else if (kind === 'lamp') g.circle(x, y, 3, color, 'stroke="#111" stroke-width="0.8"');
    else if (kind === 'ears') {
      for (const ex of [4, w - 4]) for (const ey of [9, h - 9]) g.circle(ex, ey, 2.4, metalPaint(g), 'stroke="#000" stroke-opacity="0.6"');
    }
  }
}

// ---------- instruments, for the acoustic bodies ----------

const BODIES = {
  dreadnought: 'M62 92C86 90 94 106 91 124C89 134 86 138 90 148C102 170 100 210 62 212C24 210 22 170 34 148C38 138 35 134 33 124C30 106 38 90 62 92Z',
  om: 'M62 94C82 92 89 108 85 122C81 134 78 138 84 148C101 168 98 210 62 210C26 210 23 168 40 148C46 138 43 134 39 122C35 108 42 92 62 94Z',
  jumbo: 'M62 90C88 88 98 108 90 126C83 140 82 138 92 150C114 176 104 214 62 214C20 214 10 176 32 150C42 138 41 140 34 126C26 108 36 88 62 90Z',
  cutaway: 'M62 94C72 94 72 98 70 106C68 116 78 120 90 116C90 132 80 136 84 148C102 170 98 210 62 210C26 210 22 170 40 148C46 138 43 134 39 122C35 108 42 92 62 94Z',
  classical: 'M62 98C82 96 90 110 86 124C83 134 82 138 87 148C100 168 96 208 62 208C28 208 24 168 37 148C42 138 41 134 38 124C34 110 42 96 62 98Z',
  mandolin: 'M62 104C74 116 100 140 96 172C92 204 72 212 62 212C52 212 32 204 28 172C24 140 50 116 62 104Z',
  upright: 'M62 78C80 78 86 90 85 102C84 112 74 112 74 122C74 132 90 130 92 142C102 158 100 200 62 206C24 200 22 158 32 142C34 130 50 132 50 122C50 112 40 112 39 102C38 90 44 78 62 78Z',
};

function body(g, name, d) {
  const shape = BODIES[d.shape];
  const bass = d.shape === 'upright';
  const tilt = 38;
  g.turn(tilt, 62, 116, () => {
  for (const [x, y] of bass ? [[62, 2], [20, 176], [104, 176], [62, 230], [34, 96], [90, 96]] : [[62, 2], [16, 172], [110, 172], [62, 218], [30, 104], [96, 104]]) g.see(x, y);
  const wood = g.radial([[0, lit(d.wood, 0.25)], [0.55, d.wood], [1, dim(d.edge || d.wood, 0.45)]], 0.45, 0.55, 0.62);
  g.path(shape, dim(d.wood, 0.55), 'transform="translate(8 5)"');
  g.path(shape, wood, `stroke="${d.bind || '#efe3c6'}" stroke-width="2.4"`);
  for (let x = 38; x < 90; x += 5) g.line([[x, 112], [x + g.rnd() * 3 - 1.5, 196]], dim(d.wood, 0.3), 0.6, 'opacity="0.35"');
  if (d.shape === 'mandolin' || bass) {
    for (const side of [-1, 1]) g.path(`M${62 + side * 17} ${bass ? 140 : 150}c${side * 9} 8 ${side * -7} 20 ${side * 3} 30`, 'none', 'stroke="#140b05" stroke-width="3.4" stroke-linecap="round"');
  } else {
    if (d.guard) g.path('M76 134C96 138 94 170 78 176C70 168 70 144 76 134Z', d.guard);
    if (d.art === 'bird') {
      g.path('M74 160c4-8 12-9 16-3c-6 0-8 3-9 8l-4-3z', '#3fa66a');
      g.circle(82, 148, 3.4, '#f2c318');
      g.circle(79, 170, 2.6, '#e05a47');
    }
    g.circle(62, 130, d.shape === 'classical' ? 14 : 13, '#140b05');
    for (const [r, c] of [[16.5, d.rosette || '#3b2412'], [19, '#efe3c6']]) g.circle(62, 130, r, 'none', `stroke="${c}" stroke-width="1.6"`);
  }
  // bridge, neck, head and strings
  const bridge = bass ? 188 : 174;
  g.rect(bass ? 50 : 45, bridge, bass ? 24 : 34, 6, '#1c1009', 2);
  const nut = bass ? 26 : 30;
  g.path(`M55 ${nut}H69L70 ${bass ? 132 : 112}H54Z`, g.linear([[0, '#3a2413'], [1, '#1c1009']], 0, 0, 1, 0), 'stroke="#000" stroke-opacity="0.5"');
  if (!d.fretless) for (let i = 1; i < 10; i++) g.line([[55, nut + i * (112 - nut) / 10], [69, nut + i * (112 - nut) / 10]], '#c9ced6', 0.9);
  if (bass) {
    g.path('M55 26C52 14 56 6 62 6c9 0 9 12 2 12c-4 0-4-6 0-6', 'none', 'stroke="#3a2413" stroke-width="6" stroke-linecap="round"');
    g.line([[62, 206], [62, 228]], '#8b929c', 3);
  } else {
    g.path(d.shape === 'mandolin' ? 'M54 30C50 12 56 4 66 6C76 8 72 20 68 30Z' : 'M53 30L51 6Q62 1 73 6L71 30Z', d.head || '#2a190c', 'stroke="#efe3c6" stroke-width="0.8"');
    if (d.shape === 'classical') for (const x of [56, 65]) g.rect(x, 9, 3, 17, '#0b0603', 1.5);
    for (let i = 0; i < 3; i++) for (const x of [48.5, 75.5]) g.circle(x, 10 + i * 7, 2.4, '#d9dde3', 'stroke="#4b515a" stroke-width="0.6"');
  }
  const strings = d.strings || 6;
  for (let i = 0; i < strings; i++) {
    const t = strings === 1 ? 0.5 : i / (strings - 1);
    g.line([[57 + t * 10, nut], [(bass ? 54 : 50) + t * (bass ? 16 : 24), bridge + 2]], '#e7e9ee', strings > 6 ? 0.5 : 0.7, 'opacity="0.8"');
  }
  });
  const [lx, ly] = [100, bass ? 200 : 188];
  g.rect(lx - 42, ly - 9, 84, 14, '#0b0c0e', 3, 'opacity="0.78"');
  g.text(lx, ly + 1, name, 9.5, '#fff', { font: 'edo', max: 78 });
}

// ---------- the player's own captures and impulse responses ----------

const OWN = ['#243b6b', '#5b2a6b', '#1f6b55', '#7a4a1c', '#7a1f36', '#456b1f', '#1c6478', '#7a6a12', '#46308a', '#8a3820'];

// What a capture's name says about the amplifier it was taken from, and how
// that family looks. The first that fits wins; no maker's logo is drawn.
// `v` tells captures of the same family apart, by the cloth on the front.
const head = (c, p, grilles, k, more) => v => ({ t: 'head', c, p, g: grilles[v % grilles.length], k, ...more });
const combo = (c, p, grilles, k, more) => v => ({ t: 'combo', c, p, g: grilles[v % grilles.length], k, ...more });
const script = (font, size, ink, more) => ({ font, size, ink, ...more });
const steel = (size, more) => ({ font: 'plate', size, space: 1.5, plate: 'rect metal #6b727c', ink: '#17181c', studs: true, ...more });

// the layouts, one for each family; `v` tells captures of the same family apart
const plexi = v => ({
  t: 'head', c: ['#151515', '#151515', '#151515', '#8b1c1c', '#2f5b3b'][v % 5], p: 'bottom #cba94e #1d1400', g: 'cloth #232323',
  cover: true, k: 'gold', n: 6, kr: 5.8, w: 206, h: 94, ph: 24, inset: 13, in: 4, inAt: 'right', sw: 2, cr: '#222222',
  pp: ['#c9a64c', '#f1ead6', '#b9bec5', '#f1ead6', '#e2c36a'][v % 5], split: ['#c9a64c', '#f1ead6', '#b9bec5', '#f1ead6', '#e2c36a'][v % 5],
  logo: script('hand', 27, '#f6f4ee', { max: 160 }),
});
// the 45s: the plexi layout in dark purple (the 50s stay black)
const purple = v => ({ ...plexi(v), c: ['#2b1739', '#35194a'][v % 2] });
const jcm800 = v => ({
  t: 'head', c: ['#121213', '#18120e', '#10131a', '#141414', '#121213'][v % 5], p: 'bottom #c8a24a #1d1400', g: 'cloth #232323',
  cover: true, k: 'gold', n: 7, w: 214, h: 94, in: 2, inAt: 'right', sw: 2, pt: '800|LEAD SERIES', ptw: 40,
  pp: '#f1ede0', split: '#f1ede0', cr: '#222222', logo: script('hand', 28, '#f7f4ea', { max: 160, at: [0.5, 0.52] }),
});
const jcm900 = v => ({
  t: 'head', c: '#151518', p: 'bottom #17181c #e9d9a8', g: ['mesh #34373c', 'cloth #232323'][v % 2], k: 'gold', n: 9, w: 214, h: 102,
  ph: 30, in: 2, sw: 1, lampAt: 'left', pt: '900|HI GAIN', ptw: 34, ptAt: 'right', pp: '#9aa0a8', cr: '#222222',
  logo: script('hand', 28, '#ffffff', { max: 160 }),
});
const laney = v => ({
  t: 'head', c: ['#585c63', '#4e525a'][v % 2], p: 'bottom #e6e8eb #141518', g: 'cloth #1c1d20', k: 'rim', n: 6, kr: 6.2, w: 212, h: 96,
  ph: 24, in: 4, inAt: 'right', sw: 2, pp: '#eef0f3', cr: '#222222',
  logo: { font: 'slab', size: 15, italic: true, ink: '#ffffff', plate: 'rect #0c0c0e #eef0f3', max: 112, at: [0.33, 0.27] },
});
const blackface = (speakers, p = 'top #0d0d0f #e8e8e8') => v => ({
  t: 'combo', c: '#17171a', p, g: ['silver #9ea4aa', 'silver #858b93', 'silver #9a9484'][v % 3], k: 'davies', n: speakers > 1 ? 8 : 5, kr: 5, sp: speakers,
  w: speakers > 1 ? 212 : 168, h: speakers > 1 ? 142 : 132, in: 2, lampAt: 'right', pp: '#c9cdd2', cr: speakers > 1 ? '#c9cdd2' : undefined,
  logo: script('round', 16, '#f4f6fa', { outline: '#33363d', swoosh: true, tilt: -8, max: speakers > 1 ? 120 : 110, at: [0.36, 0.2] }),
});
const tweed = (speakers, more) => v => ({
  t: 'combo', c: '#c9a35a', p: 'mid none #222222', g: ['cloth #4a2f1c', 'cloth #7b3a2a', 'cloth #5a3b22'][v % 3], k: 'chicken', x: 'tweed', plain: true,
  up: '#d9dce1', n: 3, sp: speakers, strap: '#5a3a1c',
  logo: script('round', 11, '#1a1206', { plate: 'rect metal #6b5a34', studs: true, panel: true }), ...more,
});
const VOX_CLOTH = ['vox #4a1c1f', 'vox #3b2417', 'vox #2b1a17'];
const VOX_BODY = ['#141415', '#c4aa7c', '#6e1d20'];
const voxy = speakers => v => ({
  t: 'combo', c: VOX_BODY[v % 3], p: 'top #0f0f10 #c9a96a', g: VOX_CLOTH[v % 3], plain: true, hide: true, noline: true, depth: 46, rise: 0.7, ppw: 1.1,
  k: 'chicken', up: '#0b0b0c', un: speakers > 1 ? 8 : 6, upr: 5.2, upf: [0.42, 0.95], jacks: 4, lampTop: '#ff3b30',
  groups: speakers > 1 ? [[0, 2], [2, 2], [4, 2], [6, 2]] : [[0, 2], [2, 2], [4, 2]],
  sp: speakers, w: speakers > 1 ? 194 : 168, pp: ['#e9e2cf', '#5a3a20', '#e9e2cf'][v % 3], strap: '#2a1a10',
  brow: [24, v % 3 === 1 ? '#2a1a10' : '#0f0f10', '#c9a96a'],
  logo: script('serif', 9.5, '#d9b45f', { space: 2, area: [9, 9, (speakers > 1 ? 194 : 168) - 18, 24], at: [0.24, 0.52], max: speakers > 1 ? 70 : 62 }),
});

// What a capture's name says about the amplifier it was taken from, and how that family looks.
// The first that fits wins, so makers come before bare model numbers. No maker's logo is drawn:
// the capture's own name is written in lettering of the same kind.
const LOOKS = [
  [/laney|la[ _-]?100 ?bl|supergroup/i, laney],
  [/(?<![a-z])ac[ _.-]?(4|10|15)(?!\d)/i, voxy(1)],
  [/vox|top ?boost|(?<![a-z])ac[ _.-]?30(?!\d)/i, voxy(2)],
  [/(jtm|marsh\w*)[ _-]?45(?!\d)/i, purple],
  [/jtm|plexi|super ?lead|(?<![a-z])slp|(?<!\d)(1959|1987|1962)(?!\d)|blues ?breaker|(?<![a-z])jmp/i, plexi],
  [/(jcm|jvm)[ _-]?900/i, jcm900],
  [/jcm|jvm|(?<![a-z])dsl|(?<!\d)220[34](?!\d)/i, jcm800],
  [/bassman|5f6/i, tweed(4, { w: 182, h: 156, n: 6 })],
  [/tweed|(?<![a-z0-9])5e3|champ(?!ion)/i, tweed(1)],
  [/silver ?face/i, blackface(2, 'top #c3c8cf #111111')],
  [/twin|super ?reverb|vibrolux|showman|bandmaster/i, blackface(2)],
  [/fender|princeton|deluxe ?rev|vibro|black ?face/i, blackface(1)],
  [/recto|rectifier|(dual|triple) ?rec/i, head('#131315', 'bottom #0e0e10 #eeeeee', ['plate #9aa0a8', 'plate #6f757e'], 'silver',
    { n: 14, rows: 2, ph: 36, kr: 4.6, w: 214, h: 106, in: 1, sw: 2, cr: '#c9cdd3', logo: steel(12, { font: 'geo', space: 2, max: 130 }) })],
  [/mesa|boogie|lone ?star|(?<![a-z])mark ?(iic|ii|iii|iv|v)(?![a-z])/i, head('#8b5a2b', 'bottom #151517 #eeeeee', ['wicker #b9935a', 'wicker #c9a46a', 'wicker #a9854e'], 'blk',
    { x: 'wood', n: 9, kr: 4.8, in: 1, sw: 2, logo: script('round', 22, '#1c1208', { outline: '#f2d9a8', swoosh: true, max: 150 }) })],
  [/orange|rockerverb|tiny ?terror|thunderverb|(?<![a-z])or ?(15|50|100|120)(?!\d)/i, head('#ee7326', 'bottom #f5f0e4 #222222', ['wheat #d8c19a', 'wheat #c4ab84'], 'blk',
    { n: 8, sw: 2, pp: '#f5f0e4', strap: '#151517', logo: script('slab', 14, '#151517', { plate: 'round #f7f2e6 #222222', max: 140 }) })],
  [/5150|6505|6534|(?<![a-z])evh|peavey/i, head('#111113', 'top #b9bec5 #111111', ['mesh #2a2a2e', 'mesh #3a3a3e'], 'blk',
    { n: 9, kr: 5.6, w: 210, h: 96, cr: '#222222', logo: script('hand', 17, '#15161a', { plate: 'oval metal #6b727c', max: 130, at: [0.5, 0.42] }) })],
  [/soldano|(?<![a-z])slo[ _-]?(30|100)/i, head('#19191c', 'bottom #c9ccd1 #111111', ['slots #2a2d31', 'slots #3a3e45'], 'blk',
    { n: 9, kr: 5.6, w: 208, in: 1, sw: 2, logo: script('geo', 20, '#f4f6f9', { outline: '#101113', space: 1.5, max: 180 }) })],
  [/friedman|(?<![a-z])be[ _-]?(od|50|100)(?!\d)|dirty ?shirley|brown ?eye/i, head('#e4cf9c', 'bottom #c9a64c #1d1400', ['salt #2f2b26', 'cloth #5a1f1f'], 'blk',
    { n: 7, sw: 2, pp: '#f6ecd0', logo: script('hand', 25, '#f6e3a8', { swoosh: true, max: 165 }) })],
  [/bogner|shiva|ecstasy|uberschall/i, head('#1d1f23', 'top #c9a64c #241a00', ['wheat #a98a5c', 'wheat #8a6c44'], 'blk',
    { n: 8, sw: 2, pp: '#b8a36a', logo: script('round', 20, '#f7f8fb', { outline: '#4b515a', swoosh: true, max: 165 }) })],
  [/(?<![a-z])engl(?![a-z])|savage|powerball|fireball/i, head('#131315', 'bottom #101012 #e5e5e5', ['slots #2e3136', 'slots #3a3e45'], 'silver',
    { n: 11, kr: 5.2, w: 218, h: 100, in: 1, sw: 1, cr: '#d0d4da', logo: script('block', 21, '#e8ecf2', { outline: '#5b626c', space: 2, max: 180 }) })],
  [/diezel|vh4|herbert/i, head('#17181c', 'bottom #c3c8cf #111111', ['grid #24272c', 'mesh #2a2d33'], 'blk',
    { n: 11, kr: 5, w: 216, h: 96, in: 1, cr: '#b9bec5', logo: script('geo', 14, '#15161a', { space: 3, plate: 'rect metal #6b727c', max: 160 }) })],
  [/matchless|chieftain|dc[ _-]?30/i, combo('#111113', 'top #141416 #e9d9a8', ['cloth #43242a', 'cloth #34343a'], 'chicken',
    { n: 6, sp: 2, w: 194, pp: '#e9e2cf', logo: script('geo', 12, '#dffaf2', { space: 1.2, plate: 'rect #0e3f3a #e9d9a8', max: 140 }) })],
  [/bad ?cat|hot ?cat/i, combo('#131317', 'top #cfd3d8 #1a1a1a', ['cloth #32283a'], 'silver',
    { n: 6, pp: '#d8456a', logo: script('brush', 20, '#ffe3ec', { outline: '#c42a59', swoosh: true, tilt: -6, max: 140 }) })],
  [/hiwatt|(?<![a-z])dr[ _-]?103/i, head('#141414', 'bottom #101012 #eeeeee', ['salt #2f3033', 'salt #46443e'], 'silver',
    { n: 10, kr: 5.4, w: 212, pp: '#f2f2f2', split: '#f2f2f2', cr: '#d0d4da', logo: script('geo', 13, '#141414', { space: 2.5, plate: 'rect #f4f4f1 #f4f4f1', max: 160 }) })],
  [/(?<![a-z])jc[ _-]?(40|120)|jazz ?chorus|roland/i, combo('#18191b', 'top #121316 #e9ecf1', ['grid #26282c'], 'silver',
    { n: 9, kr: 4.8, sp: 2, w: 206, cr: '#d0d4da', lamp: '#ff8a1f', logo: script('geo', 11, '#eef1f6', { italic: true, outline: '#15161a', max: 110, at: [0.3, 0.88] }) })],
  [/portaflex|(?<![a-z])b[ _-]?15(?!\d)/i, combo('#1b2440', 'top #d4d8de #111111', ['checker #56688c'], 'blk',
    { n: 4, w: 148, h: 156, pp: '#d4d8de', logo: script('hand', 14, '#f4f6f9', { plate: 'oval #15161a #d4d8de', max: 100, at: [0.5, 0.2] }) })],
  [/ampeg|(?<![a-z])svt/i, head('#1c1e23', 'top #d4d8de #111111', ['silver #7f98b0'], 'blk',
    { n: 9, w: 210, h: 118, sw: 2, cr: '#c9cdd3', lamp: '#ff8a1f', logo: script('hand', 17, '#f4f6f9', { plate: 'rect #15161a #d4d8de', max: 140, at: [0.34, 0.2] }) })],
  [/dumble|two[ _-]?rock|overdrive ?special|(?<![a-z])ods(?![a-z])/i, head('#7a4a24', 'bottom #15161a #eeeeee', ['salt #8a7a5a', 'cloth #b9a27a'], 'blk',
    { x: 'wood', n: 8, logo: script('round', 18, '#f9ecc8', { outline: '#2a1606', swoosh: true, max: 165 }) })],
  [/blackstar|randall|supro|victory|(?<![a-z])prs(?![a-z])|suhr/i, head('#141518', 'bottom #c9ced6 #111111', ['mesh #2a2d33', 'grid #24272c'], 'blk',
    { n: 9, kr: 5.4, w: 208, cr: '#222222', logo: script('geo', 15, '#f4f6f9', { space: 2, outline: '#101113', max: 170 }) })],
  // any other capture that names the British maker, and then the bare model numbers
  [/marsh/i, plexi],
  [/(?<![0-9])900(?![0-9])/, jcm900],
  [/(?<![0-9])800(?![0-9])/, jcm800],
];

// Sound Clones 6 to 10 are the AMP block's: a capture of an amplifier looks like one
function captureAmp(g, name, slot) {
  const short = name.length > 18 ? name.slice(0, 17) + '…' : name;
  const v = slot % 5;
  const look = (LOOKS.find(([says]) => says.test(name)) || [])[1];
  // a name that says nothing about the amplifier gets the editor's own head
  const d = look ? look(v) : head(OWN[slot % OWN.length], 'bottom #15171b #ffd36b',
    ['cloth #2a2d33', 'salt #25282e', 'basket #232323', 'checker #3a3a40', 'grid #1c1e22'], 'silver',
    { n: 5, pp: '#35e0ff', cr: '#222222', logo: { font: 'geo', size: 13, ink: '#35e0ff', plate: 'rect #06131a #35e0ff', max: 150 } })(v);
  amp(g, short, { ...d, tag: `NAM ${slot + 1}` });
}
function capture(g, name, slot) {
  if (slot >= 5) return captureAmp(g, name, slot);
  const c = OWN[slot % OWN.length];
  pedal(g, name.length > 18 ? name.slice(0, 17) + '…' : name, {
    s: 'stomp', c, fin: slot % 2 ? 'sparkle' : 'gloss', k: ['row3', 'two', 'four', 'tri', 'five'][slot % 5], ks: 'silver',
    lc: '#35e0ff', t: [0.62, 11, 'sans'], led: [0.14, 0.46],
    d: [['band', 0.5, 0.5, 0.62, 0.1, '#06131a'], [['wave', 'zig', 'square', 'waves', 'dots'][(slot >> 1) % 5], 0.52, 0.5, 0.5, 0.06, '#35e0ff'],
      ['band', 0.5, 0.685, 0.3, 0.055, '#fdb813']],
  });
  const u = 42, v = 134 * 0.685;
  g.text(u * (0.9 + 0.1 * v / 134) + 42 * (0.1 - 0.1 * v / 134) - 24 * 0.28, v * 0.84 - 24 + 3, `NAM ${slot + 1}`, 7.5, '#17181c');
}

function impulse(g, name, slot) {
  const c = ['#34373d', '#3a3d43', '#2e3137', '#404349', '#33363c'][slot % 5];
  const w = 150, h = 132;
  crate(g, w, h, 40, c, slot % 2 ? 'snake' : 'tolex');
  g.rect(12, 12, w - 24, h - 40, '#07090c', 5, 'stroke="#c9ced6" stroke-width="1.4"');
  const decay = i => Math.exp(-i / (9 + slot * 2.4));
  for (let i = 0; i < 40; i++) {
    const a = decay(i) * (0.35 + 0.65 * g.rnd()) * (h - 56) / 2;
    g.line([[18 + i * 2.9, 12 + (h - 40) / 2 - a], [18 + i * 2.9, 12 + (h - 40) / 2 + a]], '#fdb813', 1.7);
  }
  g.text(w / 2, h - 12, name.length > 20 ? name.slice(0, 19) + '…' : name, 11, '#fff', { max: w - 24 });
  g.text(30, 24, `IR ${slot + 1}`, 9, '#35e0ff', { font: 'mono' });
  corners(g, w, h, '#222222');
}

// ---------- the way in ----------

const DRAWERS = { pedal, amp, cab, unit, body };

/** The drawing of a model. `slot` numbers the player's own files, `labels` names its knobs. */
function art(kind, name, slot = 0, labels) {
  return draw(kind, name, slot, labels).svg();
}

function draw(kind, name, slot, labels) {
  const g = sheet(name);
  if (kind === 'nam') capture(g, name, slot);
  else if (kind === 'ir') impulse(g, name, slot);
  else {
    const [type, spec] = DESIGNS[name] || ['pedal', { s: 'stomp', c: PAINT[kind] || '#5b6b7f', k: 'row3' }];
    DRAWERS[type](g, name, spec, labels);
  }
  return g;
}
art.parts = { sheet, DRAWERS, LOOKS, apart, marks: (kind, name, slot = 0, labels) => draw(kind, name, slot, labels).marks };   // for check_art.js
return { PAINT, art };
})();
