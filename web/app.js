// The editor's screens. Everything shown comes from the pedal, through the core's events.
'use strict';

const $ = (s, root = document) => root.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'html') node.innerHTML = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== false && value !== undefined) node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...kids.filter(k => k !== false && k !== undefined && k !== null));
  return node;
};

const BLOCKS = ['FX1', 'FX2', 'AMP', 'NR', 'CAB', 'EQ', 'FX3', 'DLY', 'RVB'];
const PATCHES = 99;
const USER = 1;
const SCENE_TITLES = ['BASE', 'SCENE 2', 'SCENE 3', 'SCENE 4'];
const SCENE_NAMES = ['CLEAN', 'DRIVE', 'DIST', 'BGMFF', 'FUZZ', '8FUZZ', 'SOLO', '8CTVE', 'CHRUS', 'PHASR', 'FLNGR', 'TREML', 'DELAY', 'RVERB'];
const SCENE_COLOURS = [['Cyan', '#00c8e0'], ['Yellow', '#fcb712'], ['Red', '#e53935'], ['Purple', '#ae6af5'], ['Green', '#2ecc54'], ['Blue', '#3480ff'], ['White', '#eceef2']];
const LED_COLOURS = [['Red', '#ff3d33'], ['Green', '#35e05a'], ['Blue', '#2f6bff'], ['Yellow', '#ffd633'], ['Cyan', '#12d8f5'], ['Purple', '#a95cf5'], ['White', '#f2f4f7']];
const LED_LEVELS = ['Pulse 1', 'Pulse 2', 'Static', 'Blink'];
const THEME_COLOURS = ['#8a6a14', '#8f2f2f', '#1f4fa8', '#5b3a8f', '#1f7f8f', '#2f6b45', '#b3601f', '#fdb813'];
const EQ_BANDS = ['Low freq', 'Low gain', 'Mid freq', 'Mid Q', 'Mid gain', 'High freq', 'High gain', 'Volume'];
// the order of the options in the pedal's answer
const OPT = { jack: 0, sceneSwitch: 1, sceneTap: 2, fs2Hold: 3, activeLed: 4, tapLed: 5, fs1: 6, fs2: 7, idle: 8, globalTap: 9, fs3: 10, fs4: 11 };
const PHOTO = window.PHOTOS || {};
// the site serves the page from one address and its files from another
const BASE = new URL('.', document.currentScript.src).href;

const S = {
  linked: false, connecting: false, problem: '', hsm: null,
  catalog: null,
  preset: null, bank: USER, patch: 0, shownBank: USER,
  names: [Array(PATCHES).fill(null), Array(PATCHES).fill(null)], factoryAsked: false,
  user: { ir: [], nam: [] },
  scenes: null, settings: null,
  block: 2, dirty: false, progress: null, loaded: null, holding: false, showPhoto: false, unsynced: {},
  clip: null,   // the copied preset: its place and name (the core holds the preset itself)
  backupTo: null, exportTo: null,   // where the file being read from the pedal is to be written
};

const session = new Session(events => events.forEach(receive));
const send = line => session.command(line);
const patchLabel = (bank, patch) => `${bank === USER ? 'P' : 'F'}${String(Math.floor(patch / 3) + 1).padStart(2, '0')}-${patch % 3 + 1}`;

// ---------- drawing, held back while a control is being dragged ----------

const pending = new Set();
function draw(...views) {
  views.forEach(v => pending.add(v));
  if (!S.holding) flush();
}
function flush() {
  const views = [...pending];
  pending.clear();
  views.forEach(v => VIEWS[v]());
}
function hold(node) {
  node.addEventListener('pointerdown', () => { S.holding = true; });
  return node;
}
for (const end of ['pointerup', 'pointercancel']) {
  window.addEventListener(end, () => { if (S.holding) { S.holding = false; setTimeout(flush, 60); } });
}

// ---------- what the pedal says ----------

function forget() {
  Object.assign(S, {
    linked: false, connecting: false, hsm: null, preset: null, scenes: null, settings: null,
    names: [Array(PATCHES).fill(null), Array(PATCHES).fill(null)], factoryAsked: false,
    user: { ir: [], nam: [] }, dirty: false, progress: null, shownBank: USER, backupTo: null, exportTo: null,
  });
}

const EVERYTHING = ['frame', 'list', 'presets', 'hsm', 'backup', 'files'];

function receive(e) {
  switch (e.type) {
    case 'connected':
      S.linked = true; S.connecting = false; S.problem = ''; S.hsm = e.hsm;
      return draw(...EVERYTHING);
    case 'disconnected':
      forget();
      S.problem = e.why;
      return draw(...EVERYTHING);
    case 'current': {
      const moved = !S.preset || S.bank !== e.bank || S.patch !== e.patch;
      if (moved) { S.dirty = false; S.shownBank = e.bank; }
      Object.assign(S, { preset: e.preset, bank: e.bank, patch: e.patch });
      return draw('presets', ...(moved ? ['list'] : []));
    }
    case 'name':
      S.names[e.bank][e.patch] = e.name;
      return listName(e.bank, e.patch);
    case 'userNames':
      S.user = e;
      return draw('presets', 'files');
    case 'scenes':
      S.scenes = e;
      return draw('scenes');
    case 'hsm':
      S.settings = e;
      return draw('hsm');
    case 'saved':
      S.dirty = false;
      toast(`Saved to ${patchLabel(USER, e.patch)}`);
      return draw('head');
    case 'progress':
      S.progress = e;
      return draw('backup', 'files');
    case 'backup': {
      S.progress = null;
      const target = S.backupTo;
      S.backupTo = null;
      keepBackup(e, target);
      return draw('backup');
    }
    case 'copied':
      S.clip = { label: e.label, name: e.name };
      return toast(`Copied ${e.label} ${e.name}. Right-click a user preset to paste it.`);
    case 'exported': {
      const target = S.exportTo || { name: exportName(e.label, e.name) };
      S.exportTo = null;
      return keepFile(target, e.text, `${e.label} ${e.name}`);
    }
    case 'done':
      S.progress = null;
      toast(e.message, !e.ok);
      return draw('backup', 'files');
  }
}

async function connect() {
  if (S.connecting) return;
  forget();
  S.connecting = true; S.problem = '';
  draw(...EVERYTHING);
  try {
    await session.connect();
  } catch (error) {
    S.connecting = false;
    S.problem = error.message;
    draw('frame', 'presets');
  }
}

const PROBLEMS = {
  unsupported: 'This browser cannot talk to USB MIDI. Use Chrome, Edge, Firefox or Opera, or download the app.',
  denied: 'MIDI was not allowed. Allow it in the address bar (or in the site settings) and try again.',
  notfound: 'No Ampero Mini found. Plug it in with a USB cable, close other editors, and try again.',
};

// ---------- the model list and names ----------

const modelAt = (block, code) => (S.catalog && S.catalog[block].find(m => m.code === code))
  || { code, name: `#${code}`, params: [] };

/** Which of the player's own files a model stands for, as the core does it. */
function userSlot(block, model) {
  const clone = /^Sound Clone (\d+)$/.exec(model.name);
  if (clone) return ['nam', Number(clone[1]) - 1];
  if (BLOCKS[block] === 'CAB' && model.code >= 144 && model.code < 154) return ['ir', model.code - 144];
  return null;
}

/** Everything the screens need about one model. */
function describe(block, model) {
  const slot = userSlot(block, model);
  const file = slot && S.user[slot[0]][slot[1]];
  const name = slot ? file || `Empty slot ${slot[1] + 1}` : model.name;
  // the knobs of a drawing carry the names of this model's own controls
  const labels = model.params.filter(p => p.type === 'range').map(p => p.name);
  return { name, labels, slot: slot ? slot[1] : 0, empty: Boolean(slot) && !file, ...gearOf(BLOCKS[block], name, slot && slot[0]) };
}

const picture = info => el('span', { html: art(info.kind, info.name, info.slot, info.labels), style: 'display:contents' });

const paint = kind => PAINT[kind] || ({ cab: '#7a5a3a', nam: '#8a6a14', ir: '#8a6a14' })[kind] || '#5b6b7f';

function useCatalog(bytes, keep) {
  const catalog = Core.catalog(bytes);
  if (!catalog) return false;
  S.catalog = catalog;
  if (keep) {
    try { localStorage.setItem('hsm-catalog', new TextDecoder().decode(bytes)); } catch { /* private window */ }
  }
  draw('presets');
  return true;
}

async function findCatalog() {
  if (DESKTOP) {
    const installed = await window.__TAURI__.core.invoke('read_catalog').catch(() => null);
    if (installed && useCatalog(Uint8Array.from(installed))) return;
  }
  if (SIMULATED) {
    const answer = await fetch('/algorithm_50.xml');
    if (answer.ok && useCatalog(new Uint8Array(await answer.arrayBuffer()))) return;
  }
  const kept = localStorage.getItem('hsm-catalog');
  if (kept) useCatalog(new TextEncoder().encode(kept));
}

async function dropped(file) {
  if (!file) return;
  if (/\.xml$/i.test(file.name)) {
    if (useCatalog(new Uint8Array(await file.arrayBuffer()), true)) toast('Effect list loaded');
    else toast('This file has no Ampero Mini effect list', true);
  } else if (/\.hsmbackup$/i.test(file.name)) {
    openBackup(file);
  } else if (!droppedFile(file)) {
    toast(FILES_ENABLED ? 'Drop a .wav (an IR), a .nam, a .hsmbackup or algorithm_50.xml' : 'Drop a .hsmbackup or algorithm_50.xml', true);
  }
}

// ---------- preset list and head ----------

let listItems = [];
let starred = null;   // the list row that carries the "*" now: [bank, patch]
const rowText = (bank, patch) =>
  `${S.names[bank][patch] ?? '…'}${starred && starred[0] === bank && starred[1] === patch ? ' *' : ''}`;
function listName(bank, patch) {
  if (bank === S.shownBank && listItems[patch]) listItems[patch].textContent = rowText(bank, patch);
}

/** A "*" after the name of the preset being changed, in the list and at the top, until it is saved. */
function showStar() {
  const before = starred;
  starred = S.dirty && S.preset ? [S.bank, S.patch] : null;
  if (before) listName(before[0], before[1]);
  if (starred) listName(starred[0], starred[1]);
  $('#star').hidden = !starred;
  fitName();
}

/** The name field is as wide as the name, so that the star follows its last letter. */
function fitName() {
  $('#mirror').textContent = $('#name').value || ' ';
  $('#name').style.width = `${$('#mirror').offsetWidth + 6}px`;
}

function drawList() {
  const filter = $('#search').value.toLowerCase();
  document.querySelectorAll('.banks button').forEach(b => b.classList.toggle('on', Number(b.dataset.bank) === S.shownBank));
  listItems = [];
  const rows = S.linked ? Array.from({ length: PATCHES }, (_, patch) => {
    const label = patchLabel(S.shownBank, patch), text = S.names[S.shownBank][patch];
    if (filter && !`${label} ${text || ''}`.toLowerCase().includes(filter)) return null;
    const name = el('span', {}, rowText(S.shownBank, patch));
    listItems[patch] = name;
    const bank = S.shownBank;
    return el('li', {}, el('button', {
      class: S.preset && S.bank === bank && S.patch === patch ? 'on' : '',
      onclick: () => choosePreset(bank, patch),
      oncontextmenu: e => {
        e.preventDefault();
        // opened from the keyboard, the menu has no pointer to follow
        const at = e.currentTarget.getBoundingClientRect();
        presetMenu(bank, patch, e.clientX || at.left + 40, e.clientY || at.bottom);
      },
    }, el('b', {}, label), name));
  }) : [];
  $('#list').replaceChildren(...rows.filter(Boolean));
  const on = $('#list button.on');
  if (on) on.scrollIntoView({ block: 'nearest' });
}

// ---------- what can be done with a preset in the list ----------

function closeMenu() {
  const menu = $('#menu');
  if (menu) menu.remove();
}

function presetMenu(bank, patch, x, y) {
  closeMenu();
  const label = patchLabel(bank, patch), name = S.names[bank][patch];
  const factory = bank !== USER, busy = Boolean(S.progress);
  const item = (text, act, off, why) => el('button', {
    role: 'menuitem', disabled: off || busy, title: off && why,
    onclick: () => { closeMenu(); act(); },
  }, text);
  const locked = 'Factory presets cannot be changed';
  const menu = el('div', { id: 'menu', role: 'menu', 'aria-label': `${label} ${name || ''}` },
    el('b', {}, `${label} ${name || ''}`),
    item('Import…', () => importPreset(patch), factory, locked),
    item('Export', () => exportPreset(bank, patch, label, name)),
    item('Rename…', () => renamePreset(patch), factory, locked),
    item('Copy', () => send(`copy ${bank} ${patch}`)),
    item(S.clip ? `Paste “${S.clip.name}”` : 'Paste', () => pastePreset(patch), factory || !S.clip, factory ? locked : 'Copy a preset first'));
  document.body.append(menu);
  const box = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(4, Math.min(x, innerWidth - box.width - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, innerHeight - box.height - 4))}px`;
  const first = menu.querySelector('button:not(:disabled)');
  if (first) first.focus();
}

document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu')) closeMenu(); }, true);
window.addEventListener('blur', closeMenu);
window.addEventListener('resize', closeMenu);
document.addEventListener('keydown', e => {
  const menu = $('#menu');
  if (!menu) return;
  if (e.key === 'Escape') return closeMenu();
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const items = [...menu.querySelectorAll('button:not(:disabled)')];
  items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
});

/** What writing over a preset costs, said before it is done. */
function losses() {
  // HSM STUDIO 1.0 cannot be told apart from the official firmware over USB, so this warns both
  return (S.hsm && S.hsm.scenes ? '' : ' If the pedal runs HSM STUDIO 1.0, the scenes of that preset are erased: only 1.1 or later can carry scenes.')
    + (S.dirty ? ' Changes you did not save will be lost.' : '');
}

async function pastePreset(patch) {
  const label = patchLabel(USER, patch);
  if (!await ask(`Paste over ${label}?`,
    `${label} ${S.names[USER][patch] || ''} is replaced by ${S.clip.label} ${S.clip.name}. The pedal saves a copy under the new number, as it does when you save.`
    + (S.dirty ? ' Changes you did not save will be lost.' : ''), 'Paste')) return;
  S.dirty = false;
  send(`paste ${patch}`);
}

function importPreset(patch) {
  const input = el('input', {
    type: 'file', accept: '.hsmbackup', hidden: true,
    onchange: async e => {
      const file = e.target.files[0];
      input.remove();
      if (!file) return;
      const text = await file.text();
      const info = Core.backupInfo(text);
      if (info.error) return toast(info.error, true);
      if (!info.presets.length) return toast('This file has no presets', true);
      // a file with several presets: say which one
      const pick = info.presets.length > 1 && el('select', { 'aria-label': 'Preset in the file' },
        ...info.presets.map(p => el('option', { value: p.patch }, `${patchLabel(USER, p.patch)} ${p.name}`)));
      if (pick && info.presets.some(p => p.patch === patch)) pick.value = patch;
      const label = patchLabel(USER, patch);
      const from = pick ? '' : `${info.presets[0].name} from ${file.name}`;
      if (!await ask(`Import into ${label}?`,
        `${label} ${S.names[USER][patch] || ''} is replaced by ${from || `the preset chosen from ${file.name}`}.${losses()}`, 'Import', pick || undefined)) return;
      S.dirty = false;
      send(`put ${pick ? pick.value : info.presets[0].patch} ${patch}\n${text}`);
    },
  });
  document.body.append(input);
  input.click();
}

async function renamePreset(patch) {
  const label = patchLabel(USER, patch), current = S.bank === USER && S.patch === patch;
  const input = el('input', { type: 'text', maxlength: '16', value: S.names[USER][patch] || '', 'aria-label': 'New name', spellcheck: 'false' });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#ask .gold').click(); } });
  const answer = ask(`Rename ${label}`, !S.dirty ? 'The pedal saves the new name right away.'
    : current ? 'Renaming saves this preset, with the changes you made to it.' : 'Changes you did not save will be lost.', 'Rename', input);
  input.select();
  if (!await answer) return;
  const name = input.value.replace(/[^ -~]/g, '').slice(0, 16).trim();
  if (!name || name === S.names[USER][patch]) return;
  S.dirty = false;
  send(`rename ${patch} ${name}`);
}

async function choosePreset(bank, patch) {
  if (S.dirty && !await ask('Leave this preset?', 'The changes you did not save will be lost.', 'Leave')) return;
  S.dirty = false;
  send(`select ${bank} ${patch}`);
}

function touch() {
  S.dirty = true;
  draw('head');
}

function drawHead() {
  const p = S.preset;
  if (!p) return;
  $('#patch').textContent = patchLabel(S.bank, S.patch);
  if (document.activeElement !== $('#name')) $('#name').value = p.name;
  showStar();
  $('#dirty').textContent = S.dirty ? 'not saved' : 'saved';
  $('#dirty').className = S.dirty ? 'on' : '';
  // not while one of the two knobs is in use
  if (!S.holding && !$('#bpm').contains(document.activeElement) && !$('#volume').contains(document.activeElement)) {
    $('#bpm').replaceChildren(el('label', {}, 'BPM'), knob({ name: '', min: 40, max: 250, smin: 40, smax: 250 }, p.bpm,
      value => { p.bpm = value; send(`tempo ${value}`); touch(); }, true));
    $('#volume').replaceChildren(el('label', {}, 'VOLUME'), knob({ name: '', min: 0, max: 99, smin: 0, smax: 99 }, p.volume,
      value => { p.volume = value; send(`volume ${value}`); touch(); }, true));
  }
}

function save(patch) {
  if (patch === undefined) {
    if (S.bank !== USER) return saveAs();
    patch = S.patch;
  }
  send(`save ${patch}`);
}

/** Asks for a user slot to save into. */
async function saveAs() {
  const select = el('select', {}, ...Array.from({ length: PATCHES }, (_, i) =>
    el('option', { value: i }, `${patchLabel(USER, i)}  ${S.names[USER][i] ?? ''}`)));
  select.value = S.bank === USER ? S.patch : 0;
  if (await ask('Save to which preset?', 'What is in that slot now is replaced.', 'Save here', select)) save(Number(select.value));
}

// ---------- scenes ----------

// Only HSM STUDIO 1.1 sends scenes and its settings over USB. Without it the tools still show,
// switched off, with what is missing: 1.0 cannot be told apart from the official firmware.
const upgradeNotice = what => el('div', { class: 'notice card' },
  el('p', {}, el('b', {}, `${what} need HSM STUDIO 1.1 on the pedal. `),
    'Yours did not answer the new commands: it runs 1.0 or the official firmware, which keep them to themselves.'),
  el('button', { class: 'gold', onclick: explainUpgrade }, 'How to turn them on'));

async function explainUpgrade() {
  const steps = el('ol', {},
    el('li', {}, 'Back up your presets (Backup tab) and set the Global EQ to Off.'),
    el('li', {}, 'Install HSM STUDIO 1.1 the same way you installed 1.0: its file is HSM_AMPERO_MINI_v1.1.bin, a test build that has only been checked in the simulator.'),
    el('li', {}, 'Connect again. The About screen of the pedal then reads HSM STUDIO v1.1.'));
  if (await ask('Scenes and EXP / FS settings',
    'The pedal has to run HSM STUDIO 1.1. It is 1.0 plus the commands this editor uses.', 'Go to Backup', steps)) tab('backup');
}

function drawScenes() {
  const able = Boolean(S.hsm && S.hsm.scenes);
  const locked = S.linked && !able;
  const s = able ? S.scenes : null;
  $('#scenes').hidden = $('#scene-tools').hidden = $('#scenebar').hidden = !S.preset || !(s || locked);
  if (locked) {
    $('#scenes').replaceChildren(...SCENE_TITLES.map(title =>
      el('button', { class: 'scene none', disabled: true },
        el('i', { class: 'switch' }), el('span', {}, el('b', {}, title), el('small', {}, 'needs 1.1')))));
    $('#scene-tools').replaceChildren(upgradeNotice('Scenes'));
  }
  if (!s) return;
  const there = n => Boolean(s.present >> n & 1);
  const title = n => SCENE_NAMES[s.names[n] - 1] || SCENE_TITLES[n];
  $('#scenes').replaceChildren(...SCENE_TITLES.map((plain, n) => {
    const colour = there(n) ? SCENE_COLOURS[s.colours[n] ? s.colours[n] - 1 : n][1] : '#596170';
    return el('button', {
      class: `scene${s.current === n ? ' on' : ''}${there(n) ? '' : ' none'}`, style: `--led:${colour}`,
      title: there(n) ? 'Go to this scene' : 'Create it as a copy of the scene in use',
      onclick: () => {
        if (s.current === n) return;
        if (!there(n)) touch();
        send(`scene go ${n}`);
      },
    }, el('i', { class: 'switch' }), el('span', {}, el('b', {}, title(n)), el('small', {}, there(n) ? plain : 'press to create')));
  }));

  const now = s.current;
  const change = line => { send(line); touch(); };
  const pick = (label, items, at, verb) => {
    const select = el('select', { onchange: e => change(`scene ${verb} ${now} ${e.target.value}`) },
      ...items.map((item, i) => el('option', { value: i }, item)));
    select.value = at;
    return el('label', {}, label, select);
  };
  $('#scene-tools').replaceChildren(...[
    el('b', {}, `Editing ${SCENE_TITLES[now]}`),
    pick('Name', ['No name', ...SCENE_NAMES], s.names[now], 'name'),
    pick('Colour', ['Its own', ...SCENE_COLOURS.map(c => c[0])], s.colours[now], 'colour'),
    s.record && el('label', {}, 'Copy to', el('select', { onchange: e => change(`scene copy ${now} ${e.target.value}`) },
      el('option', { value: '' }, 'choose…'),
      ...SCENE_TITLES.map((t, n) => n !== now && el('option', { value: n }, t)))),
    now > 0 && el('button', { class: 'link', onclick: () => change(`scene remove ${now}`) }, 'Remove this scene'),
  ].filter(Boolean));
}

// ---------- the chain ----------

const chainOrder = () => S.preset.chain || [0, 1, 2, 3, 4, 5, 6, 7, 8];

/** Puts block `from` where block `to` is. */
function move(from, to) {
  const order = [...chainOrder()];
  const at = order.indexOf(to);
  order.splice(order.indexOf(from), 1);
  order.splice(at, 0, from);
  S.preset.chain = order;
  S.block = from;
  send(`chain ${S.bank} ${S.patch} ${order.join(' ')}`);
  touch();
  draw('chain', 'editor');
}

function drawChain() {
  if (!S.preset || !S.catalog) return;
  const focused = document.activeElement && document.activeElement.dataset.block;
  $('#chain').replaceChildren(...chainOrder().map(b => {
    const slot = S.preset.blocks[b];
    const info = describe(b, modelAt(b, slot.model));
    return el('div', {
      class: `stomp${slot.on ? '' : ' off'}${b === S.block ? ' sel' : ''}`, draggable: 'true', tabindex: '0', 'data-block': b,
      style: `--paint:${paint(info.kind)}`, title: `${BLOCKS[b]} · ${info.name}`,
      onclick: () => { S.block = b; draw('chain', 'editor'); },
      onkeydown: e => {
        const order = chainOrder(), to = order.indexOf(b) + ({ ArrowLeft: -1, ArrowRight: 1 }[e.key] || NaN);
        if (to >= 0 && to < order.length) { e.preventDefault(); move(b, order[to]); }
        else if (e.key === 'Enter') { S.block = b; draw('chain', 'editor'); }
      },
      ondragstart: e => e.dataTransfer.setData('text/plain', `block ${b}`),
      ondragover: e => e.preventDefault(),
      ondrop: e => {
        const [kind, from] = e.dataTransfer.getData('text/plain').split(' ');
        if (kind !== 'block') return;
        e.preventDefault();
        e.stopPropagation();
        if (Number(from) !== b) move(Number(from), b);
      },
    },
    el('span', { class: 'tag' }, BLOCKS[b]),
    el('div', { class: 'thumb' }, picture(info)),
    el('span', { class: 'model' }, info.name),
    el('i', { class: 'led' }),
    el('button', {
      class: 'foot', title: slot.on ? 'Switch off' : 'Switch on', 'aria-label': `${BLOCKS[b]} ${slot.on ? 'off' : 'on'}`,
      onclick: e => {
        e.stopPropagation();
        slot.on = !slot.on;
        send(`power ${b} ${slot.on ? 1 : 0}`);
        touch();
        draw('chain');
      },
    }));
  }));
  if (focused) $(`#chain [data-block="${focused}"]`).focus();
}

// ---------- controls ----------

// with its Sync on, a rate or a delay time is a note of the tap tempo: see notes.js for how the pedal keeps it
const NOTES = Notes.NAMES;
const QUARTER = Notes.QUARTER;

const spanOf = p => p.max - p.min || 1;
/** What a value is called on the pedal: the number it shows, or the name of a note. */
function shownOf(param, value) {
  const step = (param.smax - param.smin) / spanOf(param);
  const shown = param.smin + (value - param.min) * step;
  return param.labels ? param.labels[Math.min(param.max, value)] : Math.abs(step % 1) > 0.001 ? shown.toFixed(1) : String(Math.round(shown));
}

/** Two clicks on a number: type the value as it is shown (a note of the tap tempo has no number to type). */
function typing(node, param, change, repaint) {
  const step = (param.smax - param.smin) / spanOf(param);
  const typeIn = () => {
    const label = node.querySelector('b');
    if (param.labels || !label || node.querySelector('input')) return;
    const box = el('input', { type: 'text', inputmode: 'decimal', value: label.textContent, spellcheck: 'false', 'aria-label': `${param.name || 'value'}: type a value` });
    let done = false;
    const finish = accept => {
      if (done) return;
      done = true;
      const typed = Number(box.value.trim().replace(',', '.'));
      if (accept && box.value.trim() && Number.isFinite(typed)) change(param.min + (typed - param.smin) / (step || 1));
      box.replaceWith(label);
      repaint();
      node.focus();
    };
    box.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    box.addEventListener('blur', () => finish(true));
    for (const own of ['pointerdown', 'dblclick', 'wheel']) box.addEventListener(own, e => e.stopPropagation());
    label.replaceWith(box);
    box.focus();
    box.select();
  };
  node.addEventListener('dblclick', e => {
    // the pointer is held by the control, so the click does not name the number: look at where it is
    const label = node.querySelector('b');
    if (!label) return;
    const r = label.getBoundingClientRect();
    if (e.clientX >= r.left - 10 && e.clientX <= r.right + 10 && e.clientY >= r.top - 3 && e.clientY <= r.bottom + 3) typeIn();
  });
}

/** The wheel and the arrow keys, for a control that has a value from `param.min` to `param.max`. */
function nudging(node, param, now, change) {
  node.addEventListener('wheel', e => {
    e.preventDefault();
    change(now() - Math.sign(e.deltaY) * Math.max(1, Math.round(spanOf(param) / 100)));
  }, { passive: false });
  node.addEventListener('keydown', e => {
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (by) { e.preventDefault(); change(now() + by); }
  });
}

// the printed scale of an amplifier: a tick and a number for every step from 0 to 10
const AMP_SCALE = (() => {
  let s = '';
  for (let i = 0; i <= 10; i++) {
    const a = -2.36 + 4.72 * i / 10, sin = Math.sin(a), cos = Math.cos(a);
    s += `<path d="M${(50 + 32 * sin).toFixed(1)} ${(50 - 32 * cos).toFixed(1)}L${(50 + 37 * sin).toFixed(1)} ${(50 - 37 * cos).toFixed(1)}" class="tick"/>` +
      `<text x="${(50 + 43.5 * sin).toFixed(1)}" y="${(50 - 43.5 * cos + 0.5).toFixed(1)}">${i}</text>`;
  }
  return s;
})();

/** A rotary control: drag up and down, or use the wheel or the arrow keys. `look` 'amp' prints the 0 to 10 scale around it. */
function knob(param, value, set, small, look) {
  const node = el('div', { class: `knob${small ? ' small' : ''}${look === 'amp' ? ' printed' : ''}`, tabindex: '0', role: 'slider', 'aria-label': param.name || 'value' });
  const span = spanOf(param);
  const paintKnob = () => {
    const t = Math.min(1, Math.max(0, (value - param.min) / span));
    const at = a => [50 + 40 * Math.sin(a), 50 - 40 * Math.cos(a)].map(n => n.toFixed(2)).join(' ');
    const from = -2.36, to = from + 4.72 * t;
    const text = shownOf(param, value);
    node.setAttribute('aria-valuenow', param.labels ? String(value) : text);
    node.setAttribute('aria-valuetext', text);
    const ring = look === 'amp' ? AMP_SCALE :
      `<path d="M${at(from)}A40 40 0 1 1 ${at(2.36)}" class="groove"/>` +
      (t > 0.002 ? `<path d="M${at(from)}A40 40 0 ${to - from > Math.PI ? 1 : 0} 1 ${at(to)}" class="lit"/>` : '');
    node.replaceChildren(el('div', { class: 'dial', style: `--r:${to}rad`, html: `<svg viewBox="0 0 100 100" aria-hidden="true">${ring}</svg><i class="cap"></i><i class="ptr"></i>` }),
      el('b', param.labels ? { style: 'cursor:inherit' } : { title: 'Double-click to type a value' }, text), param.name ? el('span', {}, param.name) : '');
  };
  const change = next => {
    next = Math.round(Math.min(param.max, Math.max(param.min, next)));
    if (next !== value) { value = next; paintKnob(); set(value); }
  };
  typing(node, param, change, paintKnob);
  hold(node).addEventListener('pointerdown', e => {
    const start = value, y = e.clientY;
    node.setPointerCapture(e.pointerId);
    node.onpointermove = m => change(start + (y - m.clientY) * span / (m.shiftKey ? 800 : 160));
    node.onpointerup = node.onpointercancel = () => { node.onpointermove = null; };
  });
  nudging(node, param, () => value, change);
  paintKnob();
  node.move = next => { if (next !== value) { value = next; paintKnob(); } };
  return node;
}

/**
 * A slider laid along any way: `angle` is 0 for across (to the right is more), 90 for up and down (up is more) and
 * 45 for a slant from bottom left to top right. `bare` leaves out the number and the name.
 */
function slide(param, value, set, o = {}) {
  const angle = o.angle ?? 90, length = o.length ?? 96;
  const rad = angle * Math.PI / 180, dx = Math.cos(rad), dy = -Math.sin(rad);
  const span = spanOf(param);
  // a value that cuts and boosts fills from the middle, any other from its start
  const middle = param.smin < 0 && param.smax > 0 ? -param.smin / (param.smax - param.smin) : 0;
  const rail = el('div', { class: 'rail', style: `width:${Math.round(Math.abs(dx) * length + 36)}px;height:${Math.round(Math.abs(dy) * length + 36)}px;--len:${length}px;--turn:${-angle}deg;--tilt:${90 - angle}deg` },
    el('i', { class: 'scale' }), middle > 0 && el('i', { class: 'zero', style: `--mid:${middle * 100}%` }),
    el('i', { class: 'groove' }, el('i', { class: 'fill' })), el('i', { class: 'handle' }, el('i')));
  const fill = rail.querySelector('.fill'), handle = rail.querySelector('.handle');
  const text = o.bare ? null : el('b', { title: 'Double-click to type a value' });
  const node = el('div', { class: `slide${o.bare ? ' bare' : ''}`, tabindex: '0', role: 'slider', 'aria-label': `${param.name} slider`,
    'aria-orientation': angle === 0 ? 'horizontal' : 'vertical', 'aria-valuemin': String(param.smin), 'aria-valuemax': String(param.smax) },
    rail, text, !o.bare && el('span', {}, param.name));
  const paint = () => {
    const at = Math.min(1, Math.max(0, (value - param.min) / span));
    handle.style.left = `calc(50% + ${((at - 0.5) * length * dx).toFixed(2)}px)`;
    handle.style.top = `calc(50% + ${((at - 0.5) * length * dy).toFixed(2)}px)`;
    fill.style.left = `${Math.min(at, middle) * 100}%`;
    fill.style.width = `${Math.abs(at - middle) * 100}%`;
    const shown = shownOf(param, value);
    node.setAttribute('aria-valuenow', shown);
    if (text) text.textContent = shown;
  };
  const change = next => {
    next = Math.round(Math.min(param.max, Math.max(param.min, next)));
    if (next === value) return;
    value = next;
    paint();
    set(next);
  };
  const toPointer = e => {
    const r = rail.getBoundingClientRect();
    const along = ((e.clientX - (r.left + r.width / 2)) * dx + (e.clientY - (r.top + r.height / 2)) * dy) / length;
    change(param.min + (0.5 + along) * span);
  };
  hold(rail).addEventListener('pointerdown', e => {
    node.focus();
    rail.setPointerCapture(e.pointerId);
    toPointer(e);
    rail.onpointermove = toPointer;
    rail.onpointerup = rail.onpointercancel = () => { rail.onpointermove = null; };
  });
  if (text) typing(node, param, change, paint);
  nudging(node, param, () => value, change);
  paint();
  node.move = next => { if (next !== value) { value = next; paint(); } };
  return node;
}

/** A control of an equaliser: a slider, as on the real thing, with its knob under it. Either moves both. */
function band(param, value, set) {
  const dial = knob(param, value, next => { value = next; track.move(next); set(next); }, true);
  const track = slide(param, value, next => { value = next; dial.move(next); set(next); }, { angle: 90, length: 96, bare: true });
  return el('div', { class: 'band' }, track, dial);
}

// ---------- what the controls of each kind of block look like ----------

const hexOf = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const hexMix = (a, b, t) => '#' + hexOf(a).map((v, i) => Math.round(v + (hexOf(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
const lit = (c, t) => hexMix(c, '#ffffff', t);
const dim = (c, t) => hexMix(c, '#000000', t);
const brightness = c => { const [r, g, b] = hexOf(c); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
// the caps of a pedal's knobs by the name its drawing gives them: skirt, top, pointer
const CAPS = {
  blk: ['#17181c', '#3b3e46', '#f4f4f4'], boss: ['#15161a', '#2d3036', '#f2f2f2'], mxr: ['#0e0f11', '#2a2c31', '#f4f4f4'],
  white: ['#c9ccd2', '#f3f4f6', '#17181c'], cream: ['#cdbf95', '#f0e6c4', '#2a2418'], silver: ['#868d96', '#dde0e5', '#16181c'],
  davies: ['#14120f', '#2c2822', '#f2e3b8'], red: ['#8a1c1c', '#d24848', '#ffffff'], gold: ['#7d5c16', '#ecc86c', '#15110a'],
  chicken: ['#c4b78f', '#efe6cd', '#1a1610'], fender: ['#17140f', '#2d2822', '#eeeeee'],
};

/** The paint of a pedal's face and of its knobs, from the drawing of the model. */
function pedalLook(name) {
  const d = typeof DESIGNS !== 'undefined' && DESIGNS[name];
  const spec = d && d[0] === 'pedal' ? d[1] : {};
  const base = /^#[0-9a-f]{6}$/i.test(spec.c || '') ? spec.c : '#2b3442';
  const [skirt, top, pointer] = CAPS[spec.ks] || CAPS.blk;
  const dark = brightness(base) < 0.5;
  return [`--p1:${lit(base, 0.14)}`, `--p2:${base}`, `--p3:${dim(base, 0.4)}`, `--ink:${dark ? '#f3f4f6' : '#16181c'}`, `--arc:${dark ? '#fdb813' : '#16181c'}`,
    `--c1:${dim(skirt, 0.35)}`, `--c2:${lit(skirt, 0.16)}`, `--f1:${lit(top, 0.22)}`, `--f2:${dim(top, 0.3)}`, `--pt:${pointer}`].join(';');
}

// the knobs of an amplifier by the name its drawing gives them: skirt, top, pointer
const AMP_CAPS = {
  ...CAPS, gold: ['#0a0a0b', '#dcb556', '#ffffff'], blk: ['#0c0c0e', '#2c2e34', '#f4f4f4'], silver: ['#7d848d', '#d5d9df', '#15161a'],
};
const hex6 = c => /^#[0-9a-f]{6}$/i.test(c || '');

/**
 * The paint of an amplifier's panel and knobs, from the drawing of the model: its control panel's colour and ink, its
 * knobs, its pilot lamp. A capture (a Sound Clone) has no amplifier to copy: a plain dark grey panel and grey knobs.
 */
function ampLook(name, capture) {
  const d = !capture && typeof DESIGNS !== 'undefined' && DESIGNS[name];
  const spec = d && d[0] === 'amp' ? d[1] : null;
  let base = '#3a3e45', ink = '#eceef1', caps = ['#202226', '#9ba1aa', '#ffffff'], lamp = '#e3281b';
  if (spec) {
    const [, colour, printed] = String(spec.p).split(' ');
    base = hex6(colour) ? colour : spec.c;
    // the ink the drawing prints with, if it can be read on the panel
    ink = hex6(printed) && Math.abs(brightness(base) - brightness(printed)) > 0.35 ? printed : brightness(base) < 0.5 ? '#f1f2f4' : '#16181c';
    caps = AMP_CAPS[spec.k] || AMP_CAPS.blk;
    if (hex6(spec.lamp)) lamp = spec.lamp;
  }
  const [skirt, top, pointer] = caps;
  return [`--p1:${lit(base, 0.16)}`, `--p2:${base}`, `--p3:${dim(base, 0.24)}`, `--edge:${dim(base, 0.78)}`, `--ink:${ink}`,
    `--c1:${dim(skirt, 0.35)}`, `--c2:${lit(skirt, 0.16)}`, `--f1:${lit(top, 0.22)}`, `--f2:${dim(top, 0.3)}`, `--pt:${pointer}`,
    `--lamp0:${lit(lamp, 0.6)}`, `--lamp:${lamp}`, `--lamp1:${dim(lamp, 0.6)}`].join(';');
}

/** Cuts a list into rows of at most `per`, the shorter row last. */
const rowsOf = (list, per) => Array.from({ length: Math.ceil(list.length / per) }, (_, i) => list.slice(i * per, (i + 1) * per));

function drawEditor() {
  if (!S.preset || !S.catalog) return;
  const b = S.block, slot = S.preset.blocks[b];
  const model = modelAt(b, slot.model);
  const info = describe(b, model);
  const credit = info.photo && PHOTO[info.photo];
  const photo = credit && S.showPhoto;
  $('#gear').replaceChildren(
    el('div', { class: 'photo' },
      photo ? el('img', { src: BASE + credit.file, alt: info.based || info.name, draggable: 'false' }) : picture(info),
      photo && el('small', {}, el('a', { href: credit.page, target: '_blank', rel: 'noopener' }, `Photo: ${credit.artist} · ${credit.licence}`)),
      credit && el('button', { class: 'real', onclick: () => { S.showPhoto = !S.showPhoto; draw('editor'); } },
        photo ? 'Drawing' : 'Photo of the real one')),
    el('div', { class: 'about' },
      el('span', { class: 'family' }, info.kindName),
      el('h3', {}, info.name),
      (info.based || info.own) && el('p', { class: 'based' }, 'Based on: ', el('b', {}, info.based || 'Hotone\'s own design')),
      el('p', { class: 'text' }, info.text)));
  $('#block-title').textContent = `${BLOCKS[b]} · ${info.name}`;

  // a value that is being moved with the keyboard keeps its control
  if (document.activeElement && document.activeElement.closest('#params')) return;
  const value = p => slot.params[p.i];
  const put = (p, v) => { slot.params[p.i] = v; send(`param ${b} ${model.code} ${p.i} ${v}`); touch(); };
  // a value tied to the tap tempo is not a plain number any more
  const tied = p => p.follows && model.params.some(q => q.name === p.follows && value(q) !== 0);
  // The pedal itself moves what follows a Sync: a quarter note when it goes on, the model's own value when it
  // goes off. Here the same is done and sent, and the plain value is kept to bring back, so that the pedal and
  // this screen agree whatever the firmware does.
  const flip = sync => {
    const on = !value(sync);
    put(sync, on ? 1 : 0);
    for (const p of model.params.filter(q => q.follows === sync.name)) {
      const key = `${S.bank}:${S.patch}:${b}:${model.code}:${p.i}`;
      if (on) { S.unsynced[key] = value(p); put(p, Notes.valueOf(QUARTER, p.max)); }
      else { put(p, key in S.unsynced ? S.unsynced[key] : p.def); delete S.unsynced[key]; }
    }
  };
  const followed = new Set(model.params.map(p => p.follows).filter(Boolean));
  const redraw = () => { document.activeElement.blur(); draw('editor'); };
  const kind = BLOCKS[b];
  const box = $('#params');
  box.style.cssText = '';
  // the way each control is made, by the kind of control it is
  const toggle = p => el('div', { class: 'option' }, el('button', {
    class: `toggle${value(p) ? ' on' : ''}`, 'aria-label': p.name, 'aria-pressed': String(Boolean(value(p))),
    onclick: () => { flip(p); redraw(); },
  }, el('i')), el('span', {}, p.name));
  const choice = p => {
    const select = el('select', { onchange: e => { put(p, Number(e.target.value)); if (followed.has(p.name)) redraw(); } },
      ...p.choices.map((c, i) => el('option', { value: i }, c)));
    select.value = value(p);
    return el('div', { class: 'option' }, select, el('span', {}, p.name));
  };
  const dial = (p, look) => {
    // from a half down to a sixteenth; the whole note below them shows only where a preset has it
    if (tied(p)) {
      const note = Notes.noteOf(value(p), p.max);
      return knob({ name: p.name, min: note ? 1 : 0, max: NOTES.length - 1, smin: 0, smax: NOTES.length - 1, labels: NOTES }, note, v => put(p, Notes.valueOf(v, p.max)), false, look);
    }
    return knob(p, value(p), v => put(p, v), false, look);
  };
  const isKnob = p => tied(p) || p.type === 'range';
  const option = p => (p.type === 'switch' ? toggle(p) : choice(p));

  if (kind === 'EQ') {
    // sliders over knobs, as on a real equaliser
    box.className = model.params.length > 11 ? 'eq dense' : 'eq';
    box.replaceChildren(...model.params.map(p => (p.type === 'range' ? band(p, value(p), v => put(p, v)) : option(p))));
    return;
  }
  if (kind === 'CAB') {
    // a cabinet: the microphone, the speaker with it to drag, and the controls
    const screen = CabSim.build({ el, knob, slide, hold, model, value, put });
    if (screen) { box.className = 'cab'; box.replaceChildren(screen); return; }
  }
  const dials = model.params.filter(isKnob), others = model.params.filter(p => !isKnob(p));
  if (kind === 'AMP') {
    // the panel of an amplifier: a gold plate, a row of black knobs with their names above and the numbers printed round them
    box.className = 'amp';
    const slotOf = userSlot(b, model);
    box.style.cssText = ampLook(info.name, Boolean(slotOf) && slotOf[0] === 'nam');
    box.replaceChildren(el('div', { class: 'plate' }, el('div', { class: 'row' }, ...dials.map(p => dial(p, 'amp'))),
      others.length > 0 && el('div', { class: 'opts' }, ...others.map(option)), el('i', { class: 'lamp' })));
    return;
  }
  // a pedal: the face of the stompbox, in the paint of its drawing, with its knobs in rows of three or four
  box.className = 'pedal';
  box.style.cssText = pedalLook(info.name);
  const rows = rowsOf(dials, dials.length <= 4 ? 4 : Math.ceil(dials.length / 2));
  // fewer knobs, bigger knobs
  const size = rows.length > 1 ? 54 : [0, 80, 80, 72, 66][dials.length] || 66;
  box.replaceChildren(el('div', { class: `face rows${rows.length}`, style: `--d:${size}px` },
    el('div', { class: 'knobs' }, ...rows.map(r => el('div', { class: 'row' }, ...r.map(p => dial(p))))),
    others.length > 0 && el('div', { class: 'opts' }, ...others.map(option))));
}

// ---------- CTRL / EXP: the CTRL switches, the quick access knobs and the expression pedal ----------

const CE_PAGES = [['current', 'Current Settings'], ['quick', 'Quick Access Para'], ['ctrl', 'CTRL Settings'], ['exp', 'EXP Settings']];
const CE_VOLUME = [[0, 'OFF'], [1, 'ON']];

function openCtrlExp() {
  if (!S.preset || !S.catalog) return;
  const box = $('#ce');
  S.cePage = S.cePage || 'current';
  if (!box.open) box.showModal();
  drawCtrlExp();
}

/** A drop-down list: `items` are [value, text]; a value the list does not have is shown as it is. */
function ceSelect(key, items, at, change, disabled, tip) {
  // a list with nothing in it (no block chosen yet) shows an empty box
  const list = !items.length ? [[at, '']] : items.some(([v]) => v === at) ? items : [...items, [at, `(${at})`]];
  const select = el('select', { 'data-key': key, disabled, title: tip || undefined, onchange: e => change(Number(e.target.value)) },
    ...list.map(([value, text]) => el('option', { value }, text)));
  select.value = at;
  return select;
}

const ceRow = (label, control) => el('div', { class: 'ce-row' }, el('span', {}, label), control);

/**
 * Module, effect and parameter of a quick access knob (`kind` 'knob') or of a target of the expression pedal ('exp'):
 * `at` says what it points at now and `put` takes what the person chose. A knob always follows the model loaded in
 * its block, so for a knob the effect is shown and cannot be changed.
 */
function aimRows(kind, n, at, put, off) {
  const knob = kind === 'knob';
  const block = knob ? CtrlExp.knobBlock(at.module) : CtrlExp.expBlock(at.module);
  const modules = knob
    ? [[0, 'None'], [CtrlExp.KNOB_TEMPO, 'Tempo'], [CtrlExp.KNOB_VOLUME, 'Volume'], ...BLOCKS.map((name, b) => [CtrlExp.knobModule(b), name])]
    : [[0, 'None'], ...BLOCKS.map((name, b) => [CtrlExp.expModule(b), name])];
  const models = block >= 0 ? S.catalog[block] : [];
  const model = models.find(m => m.code === at.effect);
  const params = CtrlExp.movable(model);
  // what a block points at when it is first chosen: the model that is loaded in it and its first control
  const fresh = (module, effect) => {
    const loaded = CtrlExp[knob ? 'knobBlock' : 'expBlock'](module);
    if (loaded < 0) return { module, effect: 0, param: 0 };
    const code = effect === undefined ? S.preset.blocks[loaded].model : effect;
    const first = CtrlExp.movable(S.catalog[loaded].find(m => m.code === code))[0];
    return { module, effect: code, param: first ? first.i : 0 };
  };
  const disabled = off || block < 0;
  return [
    ceRow(`Module${knob ? '' : ` ${n + 1}`}`, ceSelect(`${kind}${n}m`, modules, at.module, v => put(fresh(v)), off)),
    ceRow(`Effect${knob ? '' : ` ${n + 1}`}`, ceSelect(`${kind}${n}e`, models.map(m => [m.code, m.name]), at.effect,
      v => put(fresh(at.module, v)), disabled || knob, knob && 'A quick access knob follows the model loaded in its block')),
    ceRow(`Para${knob ? '' : ` ${n + 1}`}`, ceSelect(`${kind}${n}p`, params.map(q => [q.i, q.name]), at.param,
      v => put({ ...at, param: v }), disabled)),
  ];
}

function cePageCurrent(p) {
  const named = (kind, aim) => CtrlExp.say(kind, aim, S.catalog);
  const ctrl = n => CtrlExp.BLOCKS.filter((_, b) => CtrlExp.has(p.ctrl[b], n)).join('  ') || '–';
  const targets = p.exp.filter(e => e.module > 0).map(e => named('exp', e));
  return [el('dl', { class: 'ce-sum' },
    ...[0, 1, 2].flatMap(n => [el('dt', {}, `CTRL ${n + 1} Target`), el('dd', {}, ctrl(n))]),
    ...p.knobs.flatMap((k, n) => [el('dt', {}, `Quick Access ${n + 1}`), el('dd', {}, named('knob', k))]),
    el('dt', {}, 'EXP Target'), el('dd', {}, p.expVolume ? 'VOLUME' : targets.join(';  ') || 'OFF'))];
}

function cePageQuick(p) {
  return [el('div', { class: 'ce-cols three' }, ...p.knobs.map((k, n) => el('section', { class: 'ce-col' },
    el('h3', {}, el('i', { class: 'ce-dial' }), `Para ${n + 1} Target`),
    ...aimRows('knob', n, k, aim => {
      p.knobs[n] = aim;
      send(`knob ${n} ${aim.module} ${aim.effect} ${aim.param}`);
      touch(); drawCtrlExp();
    }))))];
}

function cePageCtrl(p) {
  return [0, 1, 2].map(n => el('section', { class: 'ce-ctrl' },
    el('h3', {}, `CTRL ${n + 1} Target`),
    el('div', { class: 'ce-checks' }, ...CtrlExp.BLOCKS.map((name, b) => el('label', { class: 'ce-check' },
      el('input', {
        type: 'checkbox', checked: CtrlExp.has(p.ctrl[b], n), 'data-key': `ctrl${n}${b}`,
        onchange: e => {
          p.ctrl[b] = CtrlExp.set(p.ctrl[b], n, e.target.checked);
          send(`ctrl ${b} ${p.ctrl[b]}`);
          touch(); drawCtrlExp();
        },
      }), name)))));
}

function cePageExp(p) {
  const off = p.expVolume;
  const range = (t, which, label, value) => ceRow(`${label} ${t + 1}`, el('input', {
    type: 'number', min: 0, max: 100, value, 'data-key': `exp${t}r${which}`, disabled: off || p.exp[t].module === 0,
    onchange: e => {
      const v = Math.min(100, Math.max(0, Math.round(Number(e.target.value)) || 0));
      p.exp[t][['min', 'max', 'curve'][which]] = v;
      send(`exprange ${t} ${which} ${v}`);
      touch(); drawCtrlExp();
    },
  }));
  return [
    el('div', { class: 'ce-cols four' }, ...p.exp.map((e, t) => el('section', { class: 'ce-col' },
      el('h3', {}, `Target ${t + 1}`),
      ...aimRows('exp', t, e, aim => {
        // a target taken up for the first time starts with the whole of the pedal's travel
        const first = e.module === 0 && aim.module !== 0;
        Object.assign(p.exp[t], aim, first && e.max === 0 ? { min: 0, max: 100 } : {});
        send(`exp ${t} ${aim.module} ${aim.effect} ${aim.param}`);
        if (first && e.max === 0) send(`exprange ${t} 1 100`);
        touch(); drawCtrlExp();
      }, off),
      el('h4', {}, 'Expression Range'),
      range(t, 0, 'Min', e.min),
      range(t, 1, 'Max', e.max),
      ceRow(`Curve ${t + 1}`, ceSelect(`exp${t}c`, CtrlExp.CURVES.map((name, i) => [i, name]), e.curve, v => {
        p.exp[t].curve = v;
        send(`exprange ${t} 2 ${v}`);
        touch(); drawCtrlExp();
      }, off || e.module === 0))))),
    el('div', { class: 'ce-volume' },
      ceRow('Volume', ceSelect('expvol', CE_VOLUME, p.expVolume ? 1 : 0, v => {
        p.expVolume = Boolean(v);
        send(`expvolume ${v}`);
        touch(); drawCtrlExp();
      })),
      el('small', {}, 'With Volume on, the pedal moves the preset\'s volume and leaves the targets alone.')),
  ];
}

function drawCtrlExp() {
  const box = $('#ce');
  if (!box.open || !S.preset || !S.catalog || !S.preset.ctrl) return;
  const p = S.preset;
  const key = document.activeElement && box.contains(document.activeElement) && document.activeElement.dataset.key;
  const body = { current: cePageCurrent, quick: cePageQuick, ctrl: cePageCtrl, exp: cePageExp }[S.cePage](p);
  box.replaceChildren(
    el('div', { class: 'ce-head' }, el('h2', {}, 'CTRL/EXP'), el('span', {}, p.name), el('button', { class: 'ghost', onclick: () => box.close() }, 'Close')),
    el('div', { class: 'ce-body' },
      el('nav', { class: 'ce-nav' }, ...CE_PAGES.map(([id, title]) =>
        el('button', { class: id === S.cePage ? 'on' : '', onclick: () => { S.cePage = id; drawCtrlExp(); } }, title))),
      el('div', { class: 'ce-page' }, ...body)));
  if (key) { const again = box.querySelector(`[data-key="${key}"]`); if (again) again.focus(); }
}

function openPicker() {
  const b = S.block, slot = S.preset.blocks[b];
  const show = filter => $('#picker-grid').replaceChildren(...S.catalog[b].map(model => {
    const info = describe(b, model);
    if (info.empty || filter && !`${info.name} ${info.based || ''} ${info.kindName}`.toLowerCase().includes(filter)) return '';
    return el('button', {
      class: `pick${model.code === slot.model ? ' on' : ''}`,
      onclick: () => {
        $('#picker').close();
        if (model.code === slot.model) return;
        slot.model = model.code;
        model.params.forEach(p => { slot.params[p.i] = p.def; });
        send(`model ${b} ${model.code}`);
        touch();
        document.activeElement.blur();
        draw('chain', 'editor');
      },
    }, el('div', { class: 'thumb' }, picture(info)), el('b', {}, info.name), el('small', {}, info.based || info.kindName));
  }));
  $('#picker-title').textContent = BLOCKS[b];
  $('#picker-search').value = '';
  $('#picker-search').oninput = e => show(e.target.value.toLowerCase());
  show('');
  $('#picker').showModal();
}

// ---------- the presets view ----------

/** What stands in the way of the editor, if anything. */
function gate() {
  if (!S.linked) {
    return el('div', { class: 'gate card' },
      el('img', { src: `${BASE}assets/icon-192.png`, alt: '' }),
      el('h2', {}, S.connecting ? 'Looking for your pedal…' : 'Connect your Ampero Mini'),
      el('p', {}, 'Plug it in with a USB cable. The official Ampero Editor must be closed while this one is open.'),
      S.problem && el('p', { class: 'problem' }, PROBLEMS[S.problem] || S.problem),
      !S.connecting && el('button', { class: 'gold', onclick: connect }, 'Connect'));
  }
  if (!S.catalog) {
    const input = el('input', { type: 'file', accept: '.xml', hidden: true, onchange: e => dropped(e.target.files[0]) });
    return el('div', { class: 'gate card' },
      el('h2', {}, 'One file from the official editor'),
      el('p', {}, 'The names and controls of the effects belong to Hotone, so they are not part of this editor. Give it the file that the official Ampero Editor installs; it stays on your computer and is asked for only once.'),
      el('p', { class: 'path' }, el('b', {}, 'macOS: '), '/Library/Application Support/Hotone/Ampero Editor/File/algorithm_50.xml'),
      el('p', { class: 'path' }, el('b', {}, 'Windows: '), 'C:\\ProgramData\\Hotone\\Ampero Editor\\File\\algorithm_50.xml'),
      el('button', { class: 'gold', onclick: () => input.click() }, 'Choose algorithm_50.xml'),
      el('p', { class: 'hint' }, 'or drop it anywhere on this page'), input);
  }
  return S.preset ? null : el('div', { class: 'gate card' }, el('h2', {}, 'Reading the preset…'));
}

function drawPresets() {
  const wall = gate();
  $('#gate').hidden = !wall;
  $('#desk').hidden = Boolean(wall);
  $('#gate').replaceChildren(...(wall ? [wall] : []));
  if (wall) return;
  drawHead(); drawScenes(); drawChain(); drawEditor(); drawCtrlExp();
}

// ---------- HSM Studio ----------

const panel = (title, ...rows) => el('section', { class: 'card panel' }, el('h2', {}, title), ...rows);
const row = (label, control, hint) => el('div', { class: 'row' }, el('span', {}, label, hint && el('small', {}, hint)), control);

function seg(items, at, pick, disabled) {
  return el('div', { class: 'seg' }, ...items.map((item, i) =>
    el('button', { class: i === at ? 'on' : '', disabled, onclick: () => pick(i) }, item)));
}
const dots = (at, pick) => el('div', { class: 'dots' }, ...LED_COLOURS.map(([name, colour], i) =>
  el('button', { class: `dot${i === at ? ' on' : ''}`, style: `--c:${colour}`, title: name, 'aria-label': name, onclick: () => pick(i) })));

function drawHsm() {
  const view = $('main[data-view=hsm]'), h = S.settings;
  const locked = S.linked && !S.hsm;
  if (!S.linked || (!locked && !h)) {
    view.replaceChildren(panel('Global',
      el('p', {}, S.linked ? 'Reading the settings…' : 'Connect your pedal to see these settings.'),
      el('a', { href: 'https://hsmdesign.tech/studio/', target: '_blank', rel: 'noopener', class: 'ghost about-link' }, 'About HSM STUDIO')));
    return;
  }
  // locked: nothing can be read, so nothing shows as chosen
  const get = name => locked ? -1 : h.settings[OPT[name]];
  // show the new value at once; the pedal's answer confirms it
  const set = (name, value) => { h.settings[OPT[name]] = value; send(`set ${OPT[name]} ${value}`); draw('hsm'); };
  const jack = get('jack');
  const panels = [];
  if (locked || S.hsm.settings) {
    const latch = jack === 3 ? 'fs3' : jack === 4 ? 'fs4' : null;
    let latchPick = null;
    if (latch) {
      latchPick = el('select', { onchange: e => set(latch, Number(e.target.value)) },
        ...h.functions.map((f, i) => el('option', { value: i }, f)));
      latchPick.value = get(latch);
    }
    const sceneSwitch = get('sceneSwitch');
    panels.push(
      panel('EXP / FS', ...[
        row('EXP / FS jack', seg(['EXP', 'Single FS', 'Dual FS', 'LATCH = FS3', 'LATCH = FS4'], jack, v => set('jack', v))),
        latchPick && row('LATCH does', latchPick),
        row('SCENE SWITCH', seg(['Off', 'On'], sceneSwitch, v => set('sceneSwitch', v), jack === 0),
          jack === 0 ? 'needs a FS mode' : 'footswitches go straight to scenes'),
        sceneSwitch !== 0 && jack !== 0 && jack !== 2 && row('SCENE TAP', seg(['Scene 3', 'Scene 4'], get('sceneTap'), v => set('sceneTap', v))),
        row('FS2 HOLD', seg(['Tap tempo', 'CTRL 1', 'CTRL 2', 'CTRL 3'], get('fs2Hold'), v => set('fs2Hold', v))),
        row('Tap tempo', seg(['Each preset', 'One for all'], get('globalTap'), v => set('globalTap', v))),
      ].filter(Boolean)),
      panel('EXP / FS · LEDs',
        row('FS1 LED', dots(get('fs1'), v => set('fs1', v))),
        row('FS2 LED', dots(get('fs2'), v => set('fs2', v))),
        row('GLOBAL LED', dots(get('idle'), v => set('idle', v))),
        row('ACTIVE LED', seg(LED_LEVELS, get('activeLed'), v => set('activeLed', v))),
        row('TAP LED', seg(LED_LEVELS, get('tapLed'), v => set('tapLed', v)))));
  }
  if (locked) {
    for (const p of panels) { p.setAttribute('inert', ''); p.classList.add('locked'); }
    view.replaceChildren(upgradeNotice('These settings'), ...panels);
    return;
  }
  if (S.hsm.eq) {
    panels.push(panel('Global EQ',
      row('Equaliser', seg(['Off', 'On'], h.eq.on ? 1 : 0, v => { h.eq.on = Boolean(v); send(`eq -1 ${v}`); draw('hsm'); }),
        'switch off before installing another firmware'),
      el('div', { class: 'faders' }, ...h.eq.bands.map((band, i) => {
        const shown = el('b', {}, Core.eqText(i, band.value));
        const fader = hold(el('input', {
          type: 'range', min: band.min, max: band.max, 'aria-label': EQ_BANDS[i],
          oninput: e => { band.value = Number(e.target.value); shown.textContent = Core.eqText(i, band.value); send(`eq ${i} ${band.value}`); },
        }));
        fader.value = band.value;
        return el('div', {}, shown, fader, EQ_BANDS[i]);
      }))));
  }
  panels.push(panel('Screen theme', el('div', { class: 'screens' }, ...h.themes.map((name, i) =>
    el('button', {
      class: `screen${i === h.theme ? ' on' : ''}`, style: `--c:${THEME_COLOURS[i] || '#596170'}`,
      onclick: () => { h.theme = i; send(`theme ${i}`); draw('hsm'); },
    }, el('i'), name)))));
  view.replaceChildren(...panels);
}

// ---------- backup ----------

function stamp() {
  const d = new Date(), two = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}-${two(d.getMinutes())}`;
}

function keepBackup(e, target) {
  const what = `${e.presets} user presets${e.scenes ? ` (${e.scenes} with scenes)` : ''}`;
  return keepFile(target || { name: `ampero-mini_${stamp()}.hsmbackup` }, e.text, what);
}

function exportName(label, name) {
  return `${label}_${String(name || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'preset'}.hsmbackup`;
}

/** Asks where a file is to go, with the system's own "save as" window, before anything is read from the pedal
 *  (a browser only opens that window while the click that asked for it is fresh). Gives back where to write it,
 *  or null when the user backed out. A browser without that window downloads the file instead. */
async function chooseTarget(name) {
  if (DESKTOP) {
    try {
      const start = await window.__TAURI__.core.invoke('suggest_backup_path', { name });
      const path = await window.__TAURI__.dialog.save({
        title: 'Save the file', defaultPath: start,
        filters: [{ name: 'HSM Ampero Mini backup', extensions: ['hsmbackup'] }],
      });
      return path ? { path } : null;
    } catch (why) {
      toast(`Could not open the save window: ${why}`, true);
      return null;
    }
  }
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: 'HSM Ampero Mini backup', accept: { 'text/plain': ['.hsmbackup'] } }],
      });
      return { handle };
    } catch (why) {
      if (why && why.name === 'AbortError') return null;
      // the browser would not open it here: the download below does the job
    }
  }
  return { name };
}

/** Writes the text where `chooseTarget` said. */
async function keepFile(target, text, what) {
  try {
    if (target.path) {
      const path = await window.__TAURI__.core.invoke('save_backup_to', { path: target.path, text });
      return toast(`${what} saved to ${path}`);
    }
    if (target.handle) {
      const out = await target.handle.createWritable();
      await out.write(text);
      await out.close();
      return toast(`${what} saved as ${target.handle.name}`);
    }
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    el('a', { href: url, download: target.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast(`${what} downloaded as ${target.name}`);
  } catch (why) {
    toast(`Could not save the file: ${(why && why.message) || why}`, true);
  }
}

async function exportPreset(bank, patch, label, name) {
  const target = await chooseTarget(exportName(label, name));
  if (!target) return toast('Export cancelled: nothing was saved');
  S.exportTo = target;
  send(`export ${bank} ${patch}`);
}

async function backUpNow() {
  const target = await chooseTarget(`ampero-mini_${stamp()}.hsmbackup`);
  if (!target) return toast('Backup cancelled: nothing was read or saved');
  S.backupTo = target;
  S.progress = { what: 'Reading presets', done: 0, total: PATCHES };
  send('backup');
  draw('backup');
}

async function openBackup(file) {
  const text = await file.text();
  const info = Core.backupInfo(text);
  if (info.error) return toast(info.error, true);
  S.loaded = { file: file.name, text, presets: info.presets, ticked: new Set(info.presets.map(p => p.patch)) };
  tab('backup');
  draw('backup');
}

async function importTicked() {
  const slots = [...S.loaded.ticked];
  const scenes = S.hsm && S.hsm.scenes
    ? 'Each one gets the scenes it has in the file; presets without scenes there end up without scenes.'
    // 1.0 cannot be told apart from the official firmware over USB, so this warns both
    : 'With HSM STUDIO 1.0, the scenes of those presets are erased: only 1.1 or later can put them back.';
  // the pedal gives every preset it receives over USB the one tempo, when "Tap tempo: One for all" is on
  const tempo = S.settings && S.settings.settings[OPT.globalTap] === 1
    ? ' Tap tempo is set to One for all, so each preset takes that tempo instead of its own.' : '';
  if (!await ask(`Replace ${slots.length} presets?`,
    `The presets with the same numbers on the pedal are replaced by the ones in ${S.loaded.file}. ${scenes}${tempo}`
    + (S.dirty ? ' Changes you did not save will be lost.' : ''), 'Replace them')) return;
  S.dirty = false;
  S.progress = { what: 'Importing presets', done: 0, total: slots.length };
  send(`restore ${slots.join(',')}\n${S.loaded.text}`);
  draw('backup');
}

function drawBackup() {
  const view = $('main[data-view=backup]');
  const busy = Boolean(S.progress);
  const bar = busy && el('div', { class: 'progress card panel wide' },
    el('b', {}, `${S.progress.what}: ${S.progress.done} of ${S.progress.total}`),
    el('progress', { max: S.progress.total, value: S.progress.done }),
    el('button', { class: 'ghost', onclick: () => send('cancel') }, 'Cancel'));
  const input = el('input', { type: 'file', accept: '.hsmbackup', hidden: true, onchange: e => e.target.files[0] && openBackup(e.target.files[0]) });
  const loaded = S.loaded;
  const go = loaded && el('button', { class: 'gold', onclick: importTicked });
  const count = () => {
    if (!go) return;
    go.textContent = `Import ${loaded.ticked.size} presets`;
    go.disabled = !S.linked || busy || !loaded.ticked.size;
  };
  const list = loaded && el('div', { class: 'imports' }, ...loaded.presets.map(p => {
    const box = el('input', {
      type: 'checkbox', checked: loaded.ticked.has(p.patch),
      onchange: e => { if (e.target.checked) loaded.ticked.add(p.patch); else loaded.ticked.delete(p.patch); count(); },
    });
    return el('label', {}, box, el('b', {}, patchLabel(USER, p.patch)), p.name, p.scenes && el('em', {}, 'scenes'));
  }));
  const tick = all => {
    loaded.ticked = new Set(all ? loaded.presets.map(p => p.patch) : []);
    draw('backup');
  };
  count();
  view.replaceChildren(...[
    bar,
    panel('Back up',
      el('p', {}, 'All your 99 user presets in one file that you keep. ' + (S.hsm && S.hsm.scenes
        ? 'Their scenes are included.' : 'Scenes need HSM STUDIO 1.1 or later.')
        + (DESKTOP || window.showSaveFilePicker ? ' You choose where to save it.'
          : ' This browser puts it in its Downloads folder; in its settings you can have it ask where to save each time.')),
      el('button', { class: 'gold', disabled: !S.linked || busy, onclick: backUpNow }, 'Back up now')),
    panel('Import', ...[
      el('p', {}, 'Choose a backup file and tick the presets to put back. Nothing changes before you confirm.'),
      el('button', { class: 'ghost', disabled: busy, onclick: () => input.click() }, loaded ? 'Choose another file' : 'Choose a file'),
      input,
      loaded && el('p', {}, el('b', {}, loaded.file), ' · ',
        el('button', { class: 'link', onclick: () => tick(true) }, 'all'), ' · ',
        el('button', { class: 'link', onclick: () => tick(false) }, 'none')),
      list, go,
    ].filter(Boolean)),
  ].filter(Boolean));
}

// ---------- dialogs and messages ----------

function ask(title, text, yes, extra) {
  const box = $('#ask');
  return new Promise(resolve => {
    const answer = value => { box.onclose = null; box.close(); resolve(value); };
    box.onclose = () => resolve(false);
    box.replaceChildren(el('h2', {}, title), el('p', {}, text), ...(extra ? [extra] : []),
      el('div', { class: 'buttons' },
        el('button', { class: 'ghost', onclick: () => answer(false) }, 'Cancel'),
        el('button', { class: 'gold', onclick: () => answer(true) }, yes)));
    box.showModal();
  });
}

let toastTimer;
function toast(message, bad) {
  const node = $('#toast');
  node.textContent = message;
  node.className = bad ? 'on bad' : 'on';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.className = ''; }, bad ? 9000 : 4500);
}

function showCredits() {
  $('#credits-list').replaceChildren(...Object.values(PHOTO).sort((a, b) => a.title.localeCompare(b.title)).map(p =>
    el('li', {},
      el('a', { href: p.page, target: '_blank', rel: 'noopener' }, p.title), ` by ${p.artist}, `,
      p.licenceUrl ? el('a', { href: p.licenceUrl, target: '_blank', rel: 'noopener' }, p.licence) : p.licence)));
  $('#credits').showModal();
}

// ---------- the frame ----------

function drawFrame() {
  const status = $('#status');
  status.className = `status${S.linked ? ' ok' : ''}`;
  const firmware = S.hsm ? `HSM STUDIO ${S.hsm.major}.${S.hsm.minor}` : 'Ampero Mini';
  status.replaceChildren(el('i'), S.linked ? `${SIMULATED ? 'Simulated · ' : ''}${firmware}` : S.connecting ? 'Connecting…' : 'No pedal');
}

const VIEWS = {
  frame: drawFrame, list: drawList, presets: drawPresets, head: drawHead, scenes: drawScenes,
  chain: drawChain, editor: drawEditor, hsm: drawHsm, backup: drawBackup, files: drawFiles, ce: drawCtrlExp,
};

/** The start page offers the apps that were published next to it. */
async function offerDownloads() {
  const answer = await fetch(`${BASE}downloads/latest.json`, { cache: 'no-cache' }).catch(() => null);
  if (!answer || !answer.ok) return;
  const published = await answer.json();
  const button = (system, name) => {
    const file = published[system];
    return file
      ? el('a', { class: 'ghost', href: `${BASE}downloads/${file.name}`, download: file.name }, name, el('em', {}, file.about))
      : el('button', { class: 'ghost', disabled: true }, name, el('em', {}, 'coming soon'));
  };
  $('#systems').replaceChildren(button('mac', 'macOS'), button('windows', 'Windows'), button('linux', 'Linux'));
  $('#first-start').textContent = published.mac && published.mac.firstStart || '';
}

function go(where) {
  $('#landing').hidden = where !== 'landing';
  $('#app').hidden = where !== 'app';
  if (where === 'app' && !S.linked && !S.connecting) connect();
}

function tab(name) {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('main').forEach(m => { m.hidden = m.dataset.view !== name; });
}

function tap() {
  const now = performance.now();
  tap.times = (tap.times || []).filter(t => now - t < 2500).concat(now);
  if (tap.times.length < 2 || !S.preset) return;
  const bpm = Math.round(60000 * (tap.times.length - 1) / (tap.times.at(-1) - tap.times[0]));
  S.preset.bpm = Math.min(250, Math.max(40, bpm));
  send(`tempo ${S.preset.bpm}`);
  touch();
}

async function start() {
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
  document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => tab(b.dataset.tab)));
  document.querySelectorAll('[data-credits]').forEach(b => b.addEventListener('click', showCredits));
  document.querySelectorAll('.banks button').forEach(b => b.addEventListener('click', () => {
    S.shownBank = Number(b.dataset.bank);
    if (S.shownBank !== USER && S.linked && !S.factoryAsked) { S.factoryAsked = true; send(`names ${S.shownBank}`); }
    draw('list');
  }));
  $('#search').addEventListener('input', () => draw('list'));
  $('#name').addEventListener('change', e => {
    if (!S.preset) return;
    S.preset.name = e.target.value.replace(/[^ -~]/g, '').slice(0, 16);
    send(`name ${S.bank} ${S.patch} ${S.preset.name}`);
    touch();
  });
  $('#name').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  $('#name').addEventListener('input', fitName);
  $('#tap').addEventListener('click', tap);
  $('#ctrlexp').addEventListener('click', openCtrlExp);
  $('#save').addEventListener('click', () => save());
  $('#save-as').addEventListener('click', saveAs);
  $('#change').addEventListener('click', openPicker);
  $('#picker-close').addEventListener('click', () => $('#picker').close());
  $('#credits-close').addEventListener('click', () => $('#credits').close());
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => { e.preventDefault(); dropped(e.dataTransfer.files[0]); });
  window.addEventListener('beforeunload', e => { if (S.dirty) e.preventDefault(); });
  window.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (S.preset) save(); }
  });

  // a window of our own has no browser around it: links open outside
  if (DESKTOP) {
    document.addEventListener('click', e => {
      const link = e.target.closest('a[href^="https://"]');
      if (link) { e.preventDefault(); window.__TAURI__.core.invoke('open_url', { url: link.href }); }
    });
  }

  if (!DESKTOP) offerDownloads();
  await Core.load(`${BASE}core.wasm`);
  await findCatalog();
  draw(...EVERYTHING);

  const query = new URLSearchParams(location.search);
  if (query.get('view') || DESKTOP) {
    go('app');
    tab(query.get('view') || 'presets');
  }
}

start();
