// The cabinet simulation's screen: the microphone's type on the left, the speaker with the microphone to drag in
// the middle, and the knobs on the right. The numbers (where a point in a drawing is, in values of the pedal, and
// back) live here apart from the drawing so that they can be checked on their own (check_cabsim.js).
'use strict';

const CabSim = (() => {

// ---------- where the microphone is ----------
// The pedal keeps three values from 0 to 100: X and Y say how far from the middle of the speaker, sideways and up or
// down (0 and 0 is on its axis), and Z how far from the cone. A speaker looks the same to the left and to the right,
// so the drawing lets the microphone go to either side: the values are the distance, the side is only remembered here.
const MID = 100;       // the middle of the speaker, in the drawing's own units
const REACH = 70;      // how far 100 is: the edge of the cone
const SIDE = { baffle: 32, gap: 4, travel: 52 };   // the side view: where the cabinet's front is, and how far Z goes
const SCALE = 0.46;    // the microphone drawn in the side view, against its 120 x 140 drawing
const HEAD = 8;        // where the head of that drawing starts (its y), so that the head is what sits at the point

const clamp = v => Math.min(100, Math.max(0, Math.round(v)));

const fromFront = (px, py) => ({
  x: clamp(Math.abs(px - MID) / REACH * 100), y: clamp(Math.abs(py - MID) / REACH * 100), sx: px >= MID ? 1 : -1, sy: py >= MID ? 1 : -1,
});
const toFront = (x, y, sx, sy) => [MID + sx * x / 100 * REACH, MID + sy * y / 100 * REACH];
const toSide = (y, z, sy) => [SIDE.baffle + SIDE.gap + z / 100 * SIDE.travel, MID + sy * y / 100 * REACH];
const fromSide = (px, py) => ({
  z: clamp((px - SIDE.baffle - SIDE.gap) / SIDE.travel * 100), y: clamp(Math.abs(py - MID) / REACH * 100), sy: py >= MID ? 1 : -1,
});

// which side each was last put to; kept between redraws so that the microphone does not jump
const signs = { sx: 1, sy: -1 };

// ---------- the drawings of the speaker ----------

const FRONT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" class="cab-front" role="img" aria-label="The front of the speaker: drag the microphone">
<defs>
<linearGradient id="cab-baffle" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2d3038"/><stop offset="1" stop-color="#14161a"/></linearGradient>
<pattern id="cab-tolex" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="#000" fill-opacity=".35"/><circle cx="3" cy="3" r=".6" fill="#fff" fill-opacity=".05"/></pattern>
<radialGradient id="cab-frame" cx=".5" cy=".5" r=".5"><stop offset=".9" stop-color="#3a3e46"/><stop offset="1" stop-color="#1b1d22"/></radialGradient>
<radialGradient id="cab-surround" cx=".5" cy=".5" r=".5"><stop offset=".86" stop-color="#17181b"/><stop offset=".93" stop-color="#3b3d43"/><stop offset="1" stop-color="#0e0f11"/></radialGradient>
<radialGradient id="cab-cone" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#3b3e46"/><stop offset=".45" stop-color="#2a2d33"/><stop offset=".9" stop-color="#1a1c20"/><stop offset="1" stop-color="#0f1013"/></radialGradient>
<radialGradient id="cab-cap" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="#6a6f78"/><stop offset=".5" stop-color="#30333a"/><stop offset="1" stop-color="#0f1013"/></radialGradient>
</defs>
<rect x="2" y="2" width="196" height="196" rx="12" fill="url(#cab-baffle)" stroke="#05060a" stroke-width="2"/>
<rect x="2" y="2" width="196" height="196" rx="12" fill="url(#cab-tolex)"/>
<circle cx="100" cy="100" r="90" fill="#07080a"/>
<circle cx="100" cy="100" r="88" fill="url(#cab-frame)" stroke="#050608"/>
${Array.from({ length: 8 }, (_, i) => `<circle cx="${100 + 83 * Math.cos(i * Math.PI / 4 + Math.PI / 8)}" cy="${100 + 83 * Math.sin(i * Math.PI / 4 + Math.PI / 8)}" r="2.4" fill="#7b818b" stroke="#111"/>`).join('')}
<circle cx="100" cy="100" r="79" fill="url(#cab-surround)"/>
<circle cx="100" cy="100" r="70" fill="url(#cab-cone)"/>
<g fill="none" stroke="#fff" stroke-opacity=".07">${[58, 46, 34, 26].map(r => `<circle cx="100" cy="100" r="${r}"/>`).join('')}</g>
<circle cx="100" cy="100" r="19" fill="url(#cab-cap)" stroke="#07080a"/>
<path d="M89 94Q100 84 112 92" stroke="#fff" stroke-opacity=".25" stroke-width="2" fill="none" stroke-linecap="round"/>
<g fill="none" stroke="#fff" stroke-opacity=".28" stroke-dasharray="2 4"><path d="M100 24V176M24 100H176"/><circle cx="100" cy="100" r="35"/></g>
<path class="guide" d="M100 100" fill="none" stroke="#fdb813" stroke-width="1.6" stroke-dasharray="4 3" stroke-linecap="round"/>
<g class="puck"></g>
</svg>`;

const SIDE_VIEW = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 200" class="cab-side" role="img" aria-label="The speaker from the side: drag the microphone nearer or farther">
<defs>
<linearGradient id="cab-wood" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#14161a"/><stop offset=".5" stop-color="#2d3038"/><stop offset="1" stop-color="#1a1c21"/></linearGradient>
<linearGradient id="cab-cone-side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#15161a"/><stop offset="1" stop-color="#3b3e46"/></linearGradient>
</defs>
<path d="M2 66H22V134H2Z" fill="#1d1f24" stroke="#050608"/>
<path d="M22 30L10 88Q8 100 10 112L22 170Z" fill="url(#cab-cone-side)" stroke="#050608"/>
<path d="M10 90Q19 100 10 110Z" fill="#555a63" stroke="#050608"/>
<rect x="22" y="6" width="10" height="188" rx="2" fill="url(#cab-wood)" stroke="#05060a"/>
<path d="M32 100H148" stroke="#fff" stroke-opacity=".28" stroke-dasharray="2 4"/>
<path d="M32 30H38M32 170H38" stroke="#fff" stroke-opacity=".3"/>
<path class="rule" d="M32 100" fill="none" stroke="#fdb813" stroke-width="1.6" stroke-dasharray="4 3" stroke-linecap="round"/>
<g class="mic"></g>
</svg>`;

// ---------- the screen ----------

/**
 * The screen of a cabinet simulation: `model` is the catalog's, `value(param)` what the preset holds and
 * `put(param, value)` sends a change. Gives nothing if the model is not a cabinet with microphone controls.
 */
function build({ el, knob, slide, hold, model, value, put }) {
  const find = name => model.params.find(p => p.name === name);
  const mic = find('Mic Type'), px = find('Position X'), py = find('Position Y'), pz = find('Position Z');
  const low = find('Low Cut'), high = find('Hi Cut'), volume = find('Volume');
  if (![mic, px, py, pz, low, high, volume].every(Boolean) || mic.type !== 'choice') return null;

  const params = { x: px, y: py, z: pz };
  const spot = { x: value(px), y: value(py), z: value(pz) };
  let micAt = value(mic);
  const dials = {};

  // the left: the type, and the microphone itself
  const picture = el('div', { class: 'cab-micpic' });
  const basis = el('div', { class: 'cab-basis' });
  const select = el('select', { 'aria-label': 'Mic type', onchange: e => { micAt = Number(e.target.value); put(mic, micAt); paintMic(); e.target.blur(); } },
    ...mic.choices.map((c, i) => el('option', { value: i }, c)));
  select.value = micAt;

  // the middle: two views of the same speaker
  const frontBox = el('div', { class: 'cab-view', html: FRONT });
  const sideBox = el('div', { class: 'cab-view', html: SIDE_VIEW });
  const front = frontBox.firstElementChild, side = sideBox.firstElementChild;
  const puck = front.querySelector('.puck'), guide = front.querySelector('.guide');
  const micSide = side.querySelector('.mic'), rule = side.querySelector('.rule');

  const name = () => mic.choices[micAt] || '';
  const paintMic = () => {
    const n = name(), k = Mics.key(n);
    picture.innerHTML = Mics.svg(n);
    basis.replaceChildren(el('b', {}, Mics.KINDS[k] || ''), ` · ${Mics.BASIS[k] || n}`);
    const face = Mics.face(n);
    puck.innerHTML = `<circle r="${face.r + 4}" fill="rgba(253,184,19,.1)" stroke="#fdb813" stroke-width="1.2" stroke-dasharray="3 3"/>${face.svg}`;
    micSide.innerHTML = Mics.group(n);
    const off = k === 'off';
    puck.style.opacity = micSide.style.opacity = off ? '.5' : '1';
    paint();
  };
  const paint = () => {
    const [fx, fy] = toFront(spot.x, spot.y, signs.sx, signs.sy);
    puck.setAttribute('transform', `translate(${fx} ${fy})`);
    guide.setAttribute('d', `M${MID} ${MID}H${fx}V${fy}`);
    const [tx, ty] = toSide(spot.y, spot.z, signs.sy);
    micSide.setAttribute('transform', `translate(${tx} ${ty}) rotate(-90) scale(${SCALE}) translate(-60 ${-HEAD})`);
    rule.setAttribute('d', `M${SIDE.baffle} ${ty}H${tx}`);
  };

  // a drag in a drawing moves the knobs, and a knob moves the drawing
  const apply = next => {
    for (const k of ['x', 'y', 'z']) {
      if (next[k] === undefined || next[k] === spot[k]) continue;
      spot[k] = next[k];
      put(params[k], next[k]);
      dials[k].move(next[k]);
    }
    paint();
  };
  const point = (svg, e) => {
    const m = svg.getScreenCTM();
    if (!m) return [0, 0];
    const p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(m.inverse());
    return [q.x, q.y];
  };
  // grabbing the microphone keeps the hold where it was taken; anywhere else, the microphone comes to the pointer
  const drag = (svg, where, to) => hold(svg).addEventListener('pointerdown', e => {
    svg.setPointerCapture(e.pointerId);
    const [qx, qy] = point(svg, e), [cx, cy] = where();
    const grab = Math.hypot(qx - cx, qy - cy) < 18 ? [cx - qx, cy - qy] : [0, 0];
    const move = ev => { const [a, b] = point(svg, ev); to(a + grab[0], b + grab[1]); };
    move(e);
    svg.onpointermove = move;
    svg.onpointerup = svg.onpointercancel = () => { svg.onpointermove = null; };
  });
  drag(front, () => toFront(spot.x, spot.y, signs.sx, signs.sy), (a, b) => {
    const r = fromFront(a, b);
    signs.sx = r.sx; signs.sy = r.sy;
    apply({ x: r.x, y: r.y });
  });
  drag(side, () => toSide(spot.y, spot.z, signs.sy), (a, b) => {
    const r = fromSide(a, b);
    signs.sy = r.sy;
    apply({ z: r.z, y: r.y });
  });

  // the right: the three positions as sliders, each laid along the way it moves the microphone (X across, Y up and down,
  // Z along the depth, drawn on the slant), then the knobs: the order they are read in is X, Y, Z, Low Cut, Hi Cut, Volume
  const slid = (k, p, angle, length) => slide(p, spot[k], v => { spot[k] = v; paint(); put(p, v); }, { angle, length });
  dials.x = slid('x', px, 0, 64); dials.y = slid('y', py, 90, 62); dials.z = slid('z', pz, 45, 54);
  const cut = p => knob(p, value(p), v => put(p, v), true);
  const knobs = el('div', { class: 'cab-controls' },
    el('div', { class: 'cab-sliders' }, dials.x, dials.y, dials.z),
    el('div', { class: 'cab-knobs' }, cut(low), cut(high), cut(volume)));

  paintMic();
  return el('div', { class: 'cabsim' },
    el('section', { class: 'cab-col' }, el('h4', {}, 'Mic type'), select, picture, basis),
    el('section', { class: 'cab-col' }, el('h4', {}, 'Mic position · drag it'),
      el('div', { class: 'cab-views' },
        el('figure', {}, frontBox, el('figcaption', {}, 'Front · X / Y')),
        el('figure', {}, sideBox, el('figcaption', {}, 'Side · Z / Y')))),
    el('section', { class: 'cab-col' }, knobs));
}

return { MID, REACH, SIDE, SCALE, HEAD, fromFront, toFront, fromSide, toSide, signs, build };

})();

if (typeof module !== 'undefined') module.exports = CabSim;
