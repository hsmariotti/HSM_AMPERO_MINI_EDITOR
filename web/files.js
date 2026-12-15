// The Files tab: the pedal's ten cabinet IR slots and ten Sound Clone slots, a WAV file turned
// into an IR, and a NAM file looked at. Written after app.js has set up its helpers (el, S,
// send, draw, ask, toast); everything here runs only after the page is up.
'use strict';

// Uploading IRs and NAM captures is switched off for now: the tab only says where to do it. Turn
// this on (and rebuild) to bring the rest of this file back to life.
const FILES_ENABLED = false;

const SLOTS = 10;
const CLONE_GROUPS = ['FX 1 / FX 2', 'AMP'];

const F = {
  ir: null,           // an IR ready to send: { name, samples, info, source }
  slot: null,         // the slot chosen for it (0 to 9), null for the first empty one
  note: '',           // what to say under the IR that is ready
  nam: null,          // a NAM file that was read: { name, source, facts }
  namSlot: null,      // the Sound Clone slot chosen for it
};

const slotName = (kind, i) => (S.user[kind][i] || '').trim();
const firstEmpty = kind => {
  for (let i = 0; i < SLOTS; i++) if (!slotName(kind, i)) return i;
  return 0;
};
const FILE_KINDS = { ir: { word: 'IR', plural: 'IRs', place: 'cabinet IR' }, nam: { word: 'Sound Clone', plural: 'Sound Clones', place: 'Sound Clone' } };

// ---------- a WAV becoming an IR ----------

function describeConversion(info) {
  const kHz = `${(info.rate / 1000).toFixed(info.rate % 1000 ? 1 : 0)} kHz`;
  const was = `${info.channels > 1 ? 'Stereo' : 'Mono'}, ${kHz}, ${info.float ? 'float' : `${info.bits}-bit`}, ${Math.round(info.seconds * 1000)} ms.`;
  const did = [];
  if (info.mixed) did.push('mixed to mono');
  if (info.resampled) did.push('resampled to 44.1 kHz');
  if (info.cut) did.push('cut to the 23 ms the pedal keeps');
  did.push(`${info.gain >= 0 ? 'raised' : 'lowered'} by ${Math.abs(info.gain).toFixed(1)} dB to the level of the pedal's own cabinets`);
  const text = did.join(', ');
  return `${was} ${text[0].toUpperCase()}${text.slice(1)}.`;
}

function loadWav(bytes, fileName, source) {
  try {
    const made = IR.convert(bytes, fileName);
    F.ir = { name: made.name, samples: made.samples, info: made.info, source };
    F.slot = null;
    F.note = describeConversion(made.info);
    return true;
  } catch (why) {
    toast(why.message, true);
    return false;
  }
}

async function chooseWav(file) {
  if (!file) return;
  if (!/\.wav$/i.test(file.name)) return toast('An IR is a .wav file.', true);
  if (file.size > 60e6) return toast('This WAV is too big for an IR.', true);
  if (loadWav(new Uint8Array(await file.arrayBuffer()), file.name, file.name)) {
    tab('files');
    draw('files');
  }
}

/** Anything dropped on the page that is for this tab. */
function droppedFile(file) {
  if (!FILES_ENABLED) {
    if (!/\.(wav|nam|clo|tone)$/i.test(file.name)) return false;
    toast('Uploading IRs and NAM captures is not available in this editor yet. Use the official Ampero Editor.', true);
    return true;
  }
  if (/\.wav$/i.test(file.name)) { chooseWav(file); return true; }
  if (/\.nam$/i.test(file.name)) { chooseNam(file); return true; }
  if (/\.(clo|tone)$/i.test(file.name)) {
    toast('.clo and .tone files come from the official Ampero Editor. This editor cannot read them.', true);
    return true;
  }
  return false;
}

function plot(samples) {
  const w = 480, h = 70, mid = h / 2;
  const points = [];
  for (let x = 0; x < w; x++) {
    const from = Math.floor(x * samples.length / w), to = Math.max(from + 1, Math.floor((x + 1) * samples.length / w));
    let lo = 0, hi = 0;
    for (let i = from; i < to; i++) { lo = Math.min(lo, samples[i]); hi = Math.max(hi, samples[i]); }
    points.push(`${x},${(mid - hi / IR.FULL * (mid - 3)).toFixed(1)} ${x},${(mid - lo / IR.FULL * (mid - 3)).toFixed(1)}`);
  }
  return el('span', {
    class: 'plot', role: 'img', 'aria-label': 'The shape of the IR',
    html: `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><line x1="0" x2="${w}" y1="${mid}" y2="${mid}" class="axis"/><polyline points="${points.join(' ')}" fill="none"/></svg>`,
  });
}

// ---------- the slots ----------

async function nameDialog(title, text, current, yes) {
  const input = el('input', { type: 'text', maxlength: 16, value: current, 'aria-label': 'Name' });
  setTimeout(() => { input.focus(); input.select(); }, 30);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#ask .gold').click(); } });
  if (!await ask(title, text, yes, input)) return null;
  const name = input.value.replace(/[^ -~]/g, '').trim().slice(0, 16);
  return name || null;
}

async function renameSlot(kind, i) {
  const name = await nameDialog(`Rename ${FILE_KINDS[kind].word} ${i + 1}`, 'The pedal shows the first 16 characters.', slotName(kind, i), 'Rename');
  if (name && name !== slotName(kind, i)) send(`filename ${kind} ${i} ${name}`);
}

async function emptySlot(kind, i) {
  const what = kind === 'ir'
    ? 'The pedal cannot send an IR back, so keep the original WAV if you want it again.'
    : 'The pedal cannot send a Sound Clone back, so keep the original capture if you want it again.';
  if (await ask(`Empty ${FILE_KINDS[kind].word} ${i + 1}?`, `"${slotName(kind, i)}" is removed from the pedal. ${what} Presets that use it will play without it.`, 'Empty it')) {
    send(`filedel ${kind} ${i}`);
  }
}

function slotRows(kind, busy) {
  const rows = [];
  for (let i = 0; i < SLOTS; i++) {
    if (kind === 'nam' && (i === 0 || i === 5)) rows.push(el('h3', {}, CLONE_GROUPS[i / 5], el('small', {}, i ? 'slots 6 to 10' : 'slots 1 to 5')));
    const name = slotName(kind, i);
    rows.push(el('div', { class: `slot${name ? '' : ' empty'}` },
      el('b', {}, String(i + 1)),
      el('span', { class: 'slot-name' }, name || (S.linked ? 'empty' : '–')),
      el('button', { class: 'link', disabled: !name || busy, onclick: () => renameSlot(kind, i) }, 'Rename'),
      el('button', { class: 'link', disabled: !name || busy, onclick: () => emptySlot(kind, i) }, 'Empty')));
  }
  return el('div', { class: 'slots' }, ...rows);
}

// ---------- sending the IR ----------

async function sendIr() {
  const ir = F.ir;
  const slot = F.slot === null ? firstEmpty('ir') : F.slot;
  const name = $('#ir-name').value.replace(/[^ -~]/g, '').trim().slice(0, 16) || 'IR';
  const old = slotName('ir', slot);
  const lines = [`"${name}" goes into IR slot ${slot + 1}.`];
  if (old) lines.push(`"${old}" there is replaced, and the pedal cannot send it back.`);
  if (!SIMULATED) lines.push('This has been tried on a simulated pedal only. If something looks wrong, switch the pedal off and on.');
  if (!await ask('Send the IR?', lines.join(' '), 'Send it')) return;
  S.progress = { what: 'Sending the IR', done: 0, total: 295 };
  send(`fileput ir ${slot} ${name}\n${IR.toHex(ir.samples)}`);
  draw('files', 'backup');
}

function drawIrMaker(busy) {
  const input = el('input', { type: 'file', accept: '.wav,audio/wav', hidden: true, onchange: e => { chooseWav(e.target.files[0]); e.target.value = ''; } });
  const ir = F.ir;
  const slot = F.slot === null ? firstEmpty('ir') : F.slot;
  const pick = el('select', { 'aria-label': 'Slot', onchange: e => { F.slot = Number(e.target.value); } },
    ...Array.from({ length: SLOTS }, (_, i) => el('option', { value: i, selected: i === slot }, `${i + 1}  ${slotName('ir', i) || '(empty)'}`)));
  const nameBox = el('input', { id: 'ir-name', type: 'text', maxlength: 16, value: ir ? ir.name : '', 'aria-label': 'Name' });
  return panel('Add an IR',
    el('p', {}, 'Choose a .wav file, or drop it anywhere on the page. It is made to fit the pedal: 44.1 kHz, 1024 samples, mono.'),
    el('div', { class: 'buttons' },
      el('button', { class: 'ghost', disabled: busy, onclick: () => input.click() }, ir ? 'Choose another WAV' : 'Choose a WAV'), input),
    ir && el('div', { class: 'ir-ready' },
      el('b', {}, ir.source),
      plot(ir.samples),
      el('p', { class: 'fine' }, F.note),
      row('Name', nameBox),
      row('Slot', pick),
      el('button', { class: 'gold', disabled: !S.linked || busy, onclick: sendIr }, 'Send to the pedal'),
      !S.linked && el('p', { class: 'fine' }, 'Connect the pedal to send it.')));
}

// ---------- a NAM capture ----------

const NAM_WHY = 'Sending is not possible yet. The pedal does not run a .nam as it is: a Sound Clone slot holds a small model of Hotone\'s own, made by the converter inside the official Ampero Editor (Load Sound Clone). This editor does not have that step, so for now use the official editor for this file.';

/** What a .nam file says about itself. It is JSON; an error says what is wrong with it. */
function readNam(text, fileName) {
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('This is not a NAM file: it is not readable text.'); }
  if (!json || typeof json !== 'object' || typeof json.architecture !== 'string') {
    throw new Error('This is not a NAM file: it has no architecture.');
  }
  // a "slimmable" capture holds several sizes of the same model, each with its own weights
  const subs = json.config && Array.isArray(json.config.submodels) ? json.config.submodels : null;
  const sizes = subs ? subs.map(s => (s && s.model && Array.isArray(s.model.weights) ? s.model.weights.length : 0)) : null;
  if (!sizes && !Array.isArray(json.weights)) throw new Error('This is not a NAM file: it has no weights.');
  const meta = json.metadata && typeof json.metadata === 'object' ? json.metadata : {};
  const word = key => (typeof meta[key] === 'string' ? meta[key].trim() : '');
  const gear = [word('gear_make'), word('gear_model')].filter((s, i, all) => s && all.indexOf(s) === i).join(' ');
  return {
    name: IR.cleanName(word('name') || gear || fileName, 'NAM', false),
    architecture: json.architecture,
    version: typeof json.version === 'string' ? json.version : '',
    rate: Number(json.sample_rate) || 48000,
    weights: sizes ? sizes.reduce((a, b) => a + b, 0) : json.weights.length,
    sizes,
    size: text.length,
    type: word('gear_type'),
    gear: [word('gear_type'), gear].filter(Boolean).join(' · '),
    by: word('modeled_by'),
  };
}

async function chooseNam(file) {
  if (!file) return;
  if (!/\.nam$/i.test(file.name)) return toast('A NAM capture is a .nam file.', true);
  if (file.size > 40e6) return toast('This file is too big for a NAM capture.', true);
  try {
    F.nam = { source: file.name, facts: readNam(await file.text(), file.name.replace(/\.nam$/i, '')) };
    F.namSlot = null;
    tab('files');
    draw('files');
  } catch (why) {
    toast(why.message, true);
  }
}

const bytesWord = n => (n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`);

function drawNamMaker(busy) {
  const input = el('input', { type: 'file', accept: '.nam', hidden: true, onchange: e => { chooseNam(e.target.files[0]); e.target.value = ''; } });
  const nam = F.nam;
  let slot = F.namSlot;
  if (slot === null) {
    // a pedal goes where the effects are, anything else (or a file that does not say) where the amps are
    const pedal = nam && /pedal|outboard/i.test(nam.facts.type);
    slot = (pedal ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : [5, 6, 7, 8, 9, 0, 1, 2, 3, 4]).find(i => !slotName('nam', i)) ?? (pedal ? 0 : 5);
  }
  const option = i => el('option', { value: i, selected: i === slot }, `${i + 1}  ${slotName('nam', i) || '(empty)'}`);
  const pick = el('select', { 'aria-label': 'Slot', onchange: e => { F.namSlot = Number(e.target.value); } },
    el('optgroup', { label: 'FX 1 / FX 2' }, ...[0, 1, 2, 3, 4].map(option)),
    el('optgroup', { label: 'AMP' }, ...[5, 6, 7, 8, 9].map(option)));
  const f = nam && nam.facts;
  return panel('Add a NAM capture',
    el('p', {}, 'Choose a .nam file, or drop it anywhere on the page. It is read here first, so you see what is in it.'),
    el('div', { class: 'buttons' },
      el('button', { class: 'ghost', disabled: busy, onclick: () => input.click() }, nam ? 'Choose another NAM' : 'Choose a NAM'), input),
    nam && el('div', { class: 'ir-ready' },
      el('b', {}, nam.source),
      el('p', { class: 'fine' }, `${f.architecture}${f.version ? ` ${f.version}` : ''} · ${(f.rate / 1000).toFixed(f.rate % 1000 ? 1 : 0)} kHz · ${f.sizes ? `${f.sizes.length} sizes (${f.sizes.map(n => n.toLocaleString('en-US')).join(' and ')} weights)` : `${f.weights.toLocaleString('en-US')} weights`} · ${bytesWord(f.size)}`),
      (f.gear || f.by) && el('p', { class: 'fine' }, [f.gear, f.by && `by ${f.by}`].filter(Boolean).join(' · ')),
      row('Name', el('input', { id: 'nam-name', type: 'text', maxlength: 16, value: f.name, 'aria-label': 'Name' })),
      row('Slot', pick),
      el('button', { class: 'gold', disabled: true, title: NAM_WHY }, 'Send to the pedal'),
      el('p', { class: 'fine' }, NAM_WHY)));
}

// ---------- the tab ----------

function drawFiles() {
  const view = $('main[data-view=files]');
  if (!FILES_ENABLED) {
    view.replaceChildren(el('section', { class: 'card panel wide' },
      el('h2', {}, 'IRs and NAM captures'),
      el('p', {}, 'Uploading your own cabinet IRs (.wav) and NAM captures to the pedal is not available in this editor yet.'),
      el('p', {}, 'For now, use the official Ampero Editor from Hotone: ', el('b', {}, 'Load IR'), ' for cabinet IRs and ', el('b', {}, 'Load Sound Clone'),
        ' for NAM captures. Uploading from this editor will be available in a future update.'),
      el('p', { class: 'fine' }, 'The official Ampero Editor keeps working as before. Close it before you open this one, and the other way round: only one of them can talk to the pedal at a time.')));
    return;
  }
  const busy = Boolean(S.progress);
  const bar = busy && el('div', { class: 'progress card panel wide' },
    el('b', {}, `${S.progress.what}: ${S.progress.done} of ${S.progress.total}`),
    el('progress', { max: S.progress.total, value: S.progress.done }),
    el('button', { class: 'ghost', onclick: () => send('cancel') }, 'Cancel'));
  view.replaceChildren(...[
    bar,
    panel('Cabinet IRs',
      el('p', {}, 'Your own impulse responses, ten slots. A CAB block loads them as user cabinets.'),
      slotRows('ir', busy)),
    drawIrMaker(busy),
    panel('Sound Clones',
      el('p', {}, 'NAM captures, as the pedal keeps them: ten slots, 1 to 5 for FX 1 and FX 2, 6 to 10 for AMP.'),
      slotRows('nam', busy)),
    drawNamMaker(busy),
  ].filter(Boolean));
}
