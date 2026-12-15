// Our own drawings of the microphones a cabinet simulation can use, one for every choice of "Mic Type", with
// no brand marks. Each is 120 wide and 140 high, the head on top, drawn as vector shapes with a little light.
// Mics.svg(name) gives the whole microphone, Mics.face(name) its front as the speaker sees it.
'use strict';

const Mics = (() => {

// what the pedal lists, and the microphone each of them stands for
const BASIS = {
  off: 'No microphone', dyn57: 'Shure SM57', dyn58: 'Shure SM58', dyn421: 'Sennheiser MD421', dyn16: 'Electro-Voice RE16',
  dyn112: 'AKG D112', dyn609: 'Sennheiser e609', conu67: 'Neumann U67', con87a: 'Shure Beta 87A', conu87: 'Neumann U87',
  rib121: 'Royer R-121',
};
const KINDS = {
  off: 'None', dyn57: 'Dynamic', dyn58: 'Dynamic', dyn421: 'Dynamic', dyn16: 'Dynamic', dyn112: 'Dynamic', dyn609: 'Dynamic',
  conu67: 'Condenser', con87a: 'Condenser', conu87: 'Condenser', rib121: 'Ribbon',
};
const key = name => String(name).toLowerCase().replace(/[^a-z0-9]/g, '');

// ---------- small tools ----------

const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => {
  const to = rgb(b);
  return '#' + rgb(a).map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('');
};
const lit = (c, t) => mix(c, '#ffffff', t);
const dim = (c, t) => mix(c, '#000000', t);

let serial = 0;

/** One drawing under construction: its paints are named for it alone, so that many can share a page. */
function sheet() {
  const tag = `mic${++serial}`;
  let count = 0;
  const defs = [], parts = [];
  const next = () => `${tag}-${++count}`;
  const g = {
    /** Light across a round part, as on a cylinder. */
    tube(c, k = 1) {
      const id = next();
      defs.push(`<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0">` +
        [[0, dim(c, .6)], [.14, dim(c, .18)], [.34, lit(c, .42 * k)], [.5, lit(c, .14 * k)], [.78, dim(c, .32)], [1, dim(c, .72)]]
          .map(([o, col]) => `<stop offset="${o}" stop-color="${col}"/>`).join('') + '</linearGradient>');
      return `url(#${id})`;
    },
    /** Light on a sphere or a dome. */
    dome(c, k = 1) {
      const id = next();
      defs.push(`<radialGradient id="${id}" cx=".36" cy=".3" r=".78">` +
        [[0, lit(c, .6 * k)], [.3, lit(c, .2 * k)], [.62, c], [1, dim(c, .62)]]
          .map(([o, col]) => `<stop offset="${o}" stop-color="${col}"/>`).join('') + '</radialGradient>');
      return `url(#${id})`;
    },
    /** A woven grille: lines that cross, as a pattern to paint over a shape. */
    weave(c, size = 3, angle = 45, alpha = 0.5, cross = true) {
      const id = next();
      defs.push(`<pattern id="${id}" width="${size}" height="${size}" patternUnits="userSpaceOnUse" patternTransform="rotate(${angle})">` +
        `<path d="M0 .5H${size}${cross ? `M.5 0V${size}` : ''}" stroke="${c}" stroke-opacity="${alpha}" stroke-width=".7" fill="none"/></pattern>`);
      return `url(#${id})`;
    },
    add(s) { parts.push(s); return g; },
    /** A part in metal: light on it, an edge, and a grille over it when there is one. */
    metal(d, c, o = {}) {
      const paint = o.round ? g.dome(c, o.k) : g.tube(c, o.k);
      g.add(`<path d="${d}" fill="${paint}" stroke="${dim(c, .72)}" stroke-width=".8" stroke-linejoin="round"/>`);
      if (o.grille) g.add(`<path d="${d}" fill="${g.weave(o.ink || dim(c, .78), o.size || 2.6, o.angle ?? 45, o.alpha ?? 0.6, o.cross)}"/>`);
      return g;
    },
    rect(x, y, w, h, c, r = 2, k = 1) { return g.metal(`M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`, c, { k }); },
    svg(label) {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140" role="img" aria-label="${label}"><defs>${defs.join('')}</defs>${parts.join('')}</svg>`;
    },
    defs: () => defs.join(''),
    parts: () => parts.join(''),
  };
  return g;
}

/** The cable end every microphone has at the bottom. */
function connector(g, top, w = 22) {
  const x = 60 - w / 2;
  g.rect(x, top, w, 134 - top, '#2b2e34', 3, 0.7);
  g.rect(x - 2, top, w + 4, 6, '#a3aab4', 2.5);
  g.add(`<path d="M${x + 3} ${top + 11}H${x + w - 3}M${x + 3} ${top + 16}H${x + w - 3}" stroke="rgba(255,255,255,.14)" stroke-width="1"/>`);
}

// ---------- the drawings ----------

const DESIGNS = {
  // nothing on the speaker: a mic drawn in dashes, struck out
  off(g) {
    g.add('<g fill="none" stroke="#6d7684" stroke-width="2" stroke-dasharray="4 4" stroke-linecap="round">' +
      '<circle cx="60" cy="34" r="22"/><path d="M44 56L50 118H70L76 56"/><path d="M50 118V132H70V118"/></g>');
    g.add('<g fill="none" stroke="#c9534a" stroke-width="5" stroke-linecap="round" opacity=".9"><circle cx="60" cy="72" r="50"/><path d="M26 108L94 36"/></g>');
  },

  // a small gunmetal body, a short stepped grille
  dyn57(g) {
    connector(g, 118, 22);
    g.metal('M44 60H76L70 120H50Z', '#68707b');
    g.add('<path d="M45.5 78H74.5M47.5 100H72.5" stroke="rgba(0,0,0,.45)" stroke-width="1.2"/>');
    g.rect(39, 52, 42, 9, '#aab1bb', 3);
    g.metal('M41 52V40Q41 36 45 36H75Q79 36 79 40V52Z', '#4a5059', { grille: true, size: 2.4 });
    g.metal('M46 36V29Q46 22 53 22H67Q74 22 74 29V36Z', '#555c66', { grille: true, size: 2.4 });
    g.add('<path d="M48 25Q60 20 72 25" stroke="rgba(255,255,255,.35)" stroke-width="1.4" fill="none" stroke-linecap="round"/>');
  },

  // a silver ball on a dark handle
  dyn58(g) {
    connector(g, 118, 22);
    g.metal('M45 66H75L70 120H50Z', '#2f343b', { k: 1.3 });
    g.add('<path d="M47 82H73" stroke="rgba(255,255,255,.12)" stroke-width="1.2"/>');
    g.rect(39, 58, 42, 9, '#6e7681', 4);
    g.add(`<circle cx="60" cy="34" r="26" fill="${g.dome('#c6ccd4')}" stroke="#5a616b" stroke-width=".8"/>`);
    g.add(`<circle cx="60" cy="34" r="26" fill="${g.weave('#4d545e', 2.6, 45, 0.55)}"/>`);
    g.add('<path d="M44 24Q52 14 66 13" stroke="rgba(255,255,255,.55)" stroke-width="2" fill="none" stroke-linecap="round"/>');
    g.add('<path d="M36 40H84" stroke="rgba(0,0,0,.25)" stroke-width="1"/>');
  },

  // a wide flared black head, a slotted grille, a ring to turn on the body
  dyn421(g) {
    connector(g, 120, 24);
    g.metal('M46 66H74L72 122H48Z', '#1e2025', { k: 1.4 });
    g.rect(41, 82, 38, 11, '#b3bac4', 2);
    g.add(Array.from({ length: 8 }, (_, i) => `<path d="M${46 + i * 4} 83V92" stroke="rgba(0,0,0,.35)" stroke-width="1"/>`).join(''));
    g.metal('M26 44H94L80 70H40Z', '#17181c', { k: 1.5 });
    g.metal('M28 44Q28 12 60 12Q92 12 92 44Z', '#a9b0ba', { round: true, grille: true, size: 2.6, angle: 0 });
    g.add('<path d="M36 40Q36 20 60 17" stroke="rgba(255,255,255,.4)" stroke-width="1.6" fill="none" stroke-linecap="round"/>');
    g.add(Array.from({ length: 4 }, (_, i) => `<path d="M${33 + i * 3} ${40 - i * 4}H${87 - i * 3}" stroke="rgba(0,0,0,.28)" stroke-width="1"/>`).join(''));
  },

  // a long steel head with fine bands, a long black body with ports
  dyn16(g) {
    connector(g, 120, 22);
    g.metal('M45 64H75V120H45Z', '#202228', { k: 1.4 });
    g.add(Array.from({ length: 3 }, (_, i) => `<rect x="53" y="${74 + i * 14}" width="14" height="5" rx="2.5" fill="#050608" stroke="rgba(255,255,255,.2)" stroke-width=".6"/>`).join(''));
    g.rect(41, 56, 38, 9, '#2c2f36', 3);
    g.metal('M38 60V24Q38 8 60 8Q82 8 82 24V60Z', '#b9bdc4', { grille: true, size: 2.2, angle: 0, cross: false, alpha: 0.7 });
    g.add('<path d="M44 20V54" stroke="rgba(255,255,255,.45)" stroke-width="2" stroke-linecap="round"/>');
    g.add('<path d="M38 32H82M38 44H82" stroke="rgba(0,0,0,.35)" stroke-width="1.4"/>');
  },

  // an egg of chrome mesh on a black neck
  dyn112(g) {
    connector(g, 120, 24);
    g.metal('M47 90H73L71 122H49Z', '#202228', { k: 1.4 });
    g.rect(43, 84, 34, 8, '#2a2d33', 3);
    g.metal('M60 8C92 8 96 44 90 62C86 76 72 84 60 84C48 84 34 76 30 62C24 44 28 8 60 8Z', '#b3bac3', { round: true, grille: true, size: 2.6 });
    g.add('<path d="M40 30Q42 16 56 13" stroke="rgba(255,255,255,.5)" stroke-width="2" fill="none" stroke-linecap="round"/>');
    g.add('<path d="M31 62Q60 74 89 62" stroke="rgba(0,0,0,.4)" stroke-width="1.6" fill="none"/>');
  },

  // a flat face and a slim body, its cable leaving at a right angle
  dyn609(g) {
    g.metal('M50 62H70L67 104H53Z', '#24262c', { k: 1.4 });
    g.rect(52, 100, 16, 12, '#a3aab4', 2.5);
    g.metal('M52 110H70Q82 110 82 122V130H72V124Q72 120 68 120H52Z', '#24262c', { k: 1.2 });
    g.rect(70, 128, 16, 6, '#a3aab4', 2);
    g.add('<rect x="28" y="28" width="64" height="30" rx="7" fill="#17181c" stroke="#050608" stroke-width=".8"/>');
    g.add(`<path d="M28 38Q60 30 92 38V34Q92 20 60 20Q28 20 28 34Z" fill="${g.dome('#cfd4db')}" stroke="#5c636d" stroke-width=".8"/>`);
    g.add(`<path d="M28 38Q60 30 92 38V34Q92 20 60 20Q28 20 28 34Z" fill="${g.weave('#4d545e', 2.2, 45, 0.6)}"/>`);
    g.add('<ellipse cx="60" cy="27" rx="25" ry="6" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="1.2"/>');
    g.add('<path d="M32 48H88" stroke="rgba(255,255,255,.14)" stroke-width="1.2"/>');
  },

  // a tall domed basket of vertical ribs on a satin body, brass at the joint
  conu67(g) {
    connector(g, 120, 22);
    g.metal('M42 74H78V120H42Z', '#7b8878', { k: 1.2 });
    g.add('<path d="M50 80V114" stroke="rgba(255,255,255,.18)" stroke-width="2"/>');
    g.rect(37, 66, 46, 10, '#b59a5e', 3);
    g.metal('M38 68V34Q38 8 60 8Q82 8 82 34V68Z', '#b99f67', { grille: true, size: 2.8, angle: 0, cross: false, alpha: 0.75 });
    g.add('<path d="M46 22V62" stroke="rgba(255,255,255,.5)" stroke-width="2.4" stroke-linecap="round"/>');
    g.add('<path d="M38 40Q60 48 82 40" stroke="rgba(0,0,0,.3)" stroke-width="1.2" fill="none"/>');
  },

  // a dark pill of a head on a black tapered body with a silver band
  con87a(g) {
    connector(g, 118, 22);
    g.metal('M43 62H77L71 120H49Z', '#1d1f24', { k: 1.5 });
    g.add('<path d="M44 92H76" stroke="#9aa1ab" stroke-width="2.4"/>');
    g.add('<path d="M49 74V108" stroke="rgba(255,255,255,.1)" stroke-width="1.6"/>');
    g.rect(41, 56, 38, 8, '#b4bbc5', 3);
    g.metal('M40 58V32Q40 6 60 6Q80 6 80 32V58Z', '#586069', { round: true, grille: true, size: 2.3 });
    g.add('<path d="M47 22Q49 12 58 10" stroke="rgba(255,255,255,.45)" stroke-width="1.8" fill="none" stroke-linecap="round"/>');
  },

  // a stout nickel basket with a belt, a body with a black switch strip
  conu87(g) {
    connector(g, 120, 22);
    g.metal('M40 66H80V120H40Z', '#a7acb4', { k: 1.2 });
    g.rect(52, 74, 16, 28, '#121316', 3, 0.8);
    g.add('<path d="M56 78V98" stroke="rgba(255,255,255,.22)" stroke-width="1.4"/>');
    g.metal('M32 62V30Q32 10 60 10Q88 10 88 30V62Z', '#c4c9d0', { grille: true, size: 2, alpha: 0.7 });
    g.rect(30, 38, 60, 7, '#8d939c', 2);
    g.add('<path d="M42 22Q44 16 54 14" stroke="rgba(255,255,255,.55)" stroke-width="2" fill="none" stroke-linecap="round"/>');
    g.rect(30, 58, 60, 9, '#c9ced5', 3);
  },

  // a black drum with a slot of ribbon grille, on a silver yoke
  rib121(g) {
    connector(g, 120, 18);
    g.metal('M52 98H68L66 122H54Z', '#202228', { k: 1.3 });
    g.rect(32, 40, 5, 50, '#aeb5bf', 2);
    g.rect(83, 40, 5, 50, '#aeb5bf', 2);
    g.add('<path d="M35 90Q60 108 85 90" stroke="#aeb5bf" stroke-width="4" fill="none" stroke-linecap="round"/>');
    g.metal('M40 98V32Q40 10 60 10Q80 10 80 32V98Z', '#2c2f36', { k: 1.7 });
    g.add('<rect x="53" y="22" width="14" height="62" rx="7" fill="#07080a" stroke="#777f8a" stroke-width="1.2"/>');
    g.add(`<rect x="55" y="25" width="10" height="56" rx="5" fill="${g.weave('#aeb5bf', 2, 0, 0.9)}"/>`);
    g.add('<circle cx="34.5" cy="50" r="1.8" fill="#6a717b"/><circle cx="85.5" cy="50" r="1.8" fill="#6a717b"/>');
  },
};

/** The whole microphone, as SVG text. */
function svg(name) {
  const k = key(name);
  const g = sheet();
  (DESIGNS[k] || DESIGNS.dyn58)(g);
  return g.svg(`${BASIS[k] || name} microphone`);
}

/** The same drawing without its frame, to put inside another SVG (120 x 140 units, the head on top). */
function group(name) {
  const k = key(name);
  const g = sheet();
  (DESIGNS[k] || DESIGNS.dyn58)(g);
  return `<defs>${g.defs()}</defs>${g.parts()}`;
}

// ---------- the front, as the speaker sees it ----------

// how wide the front is in the speaker drawing (radius), and what it is made of
const FACES = {
  off: { r: 9, c: '#6d7684' }, dyn57: { r: 9, c: '#59606a' }, dyn58: { r: 12, c: '#c6ccd4' }, dyn421: { r: 13, c: '#a9b0ba', slots: true },
  dyn16: { r: 11, c: '#b9bdc4' }, dyn112: { r: 13, c: '#b3bac3' }, dyn609: { r: 12, c: '#cfd4db', flat: true },
  conu67: { r: 11, c: '#b99f67', ribs: true }, con87a: { r: 10, c: '#586069' }, conu87: { r: 13, c: '#c4c9d0', belt: true },
  rib121: { r: 11, c: '#2c2f36', slot: true },
};

/** The front of the microphone, centred on 0,0: `r` says how far it reaches. */
function face(name) {
  const k = key(name);
  const f = FACES[k] || FACES.dyn58;
  const g = sheet();
  const paint = g.dome(f.c);
  let inner = '';
  if (k === 'off') {
    inner = `<circle r="${f.r}" fill="none" stroke="${f.c}" stroke-width="1.6" stroke-dasharray="3 3"/>`;
  } else {
    inner = `<circle r="${f.r}" fill="${paint}" stroke="${dim(f.c, .7)}" stroke-width="1"/>` +
      `<circle r="${f.r}" fill="${g.weave(dim(f.c, .75), 2.2, 45, 0.6)}"/>`;
    if (f.slots) inner += [-5, 0, 5].map(y => `<path d="M${-f.r + 2} ${y}H${f.r - 2}" stroke="rgba(0,0,0,.4)" stroke-width="1"/>`).join('');
    if (f.ribs) inner += [-6, -2, 2, 6].map(x => `<path d="M${x} ${-f.r + 2}V${f.r - 2}" stroke="rgba(0,0,0,.35)" stroke-width="1"/>`).join('');
    if (f.belt) inner += `<circle r="${f.r * 0.55}" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1"/>`;
    if (f.flat) inner += `<circle r="${f.r * 0.72}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1"/>`;
    if (f.slot) inner += `<rect x="-3" y="${-f.r + 3}" width="6" height="${2 * f.r - 6}" rx="3" fill="#07080a" stroke="#8a929d" stroke-width="1"/>`;
    inner += `<circle cx="${-f.r * 0.35}" cy="${-f.r * 0.4}" r="${f.r * 0.22}" fill="rgba(255,255,255,.35)"/>`;
  }
  return { r: f.r, svg: `<defs>${g.defs()}</defs>${inner}` };
}

return { BASIS, KINDS, key, svg, group, face, designs: () => Object.keys(DESIGNS) };

})();

if (typeof module !== 'undefined') module.exports = Mics;
