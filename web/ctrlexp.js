// What the CTRL/EXP window needs to know about how the pedal keeps its settings. No screen drawing here, so that it
// can be checked on its own (check_ctrlexp.js).
'use strict';

const CtrlExp = (() => {
  const BLOCKS = ['FX1', 'FX2', 'AMP', 'NR', 'CAB', 'EQ', 'FX3', 'DLY', 'RVB'];
  // the expression pedal's lowest-to-highest curve, in the order the pedal numbers them
  const CURVES = ['Line', 'Exp', 'Log'];
  const KNOB_TEMPO = 1, KNOB_VOLUME = 2;

  // The two kinds of module number the pedal uses: an expression target counts the blocks from 1 (0 is off);
  // a quick access knob counts them from 3 (1 is the tempo, 2 the volume).
  const expModule = block => block + 1;
  const expBlock = module => (module >= 1 && module <= 9 ? module - 1 : -1);
  const knobModule = block => block + 3;
  const knobBlock = module => (module >= 3 && module <= 11 ? module - 3 : -1);

  // CTRL 1 to 3 are bits 0 to 2 of what each block keeps
  const has = (mask, ctrl) => Boolean(mask >> ctrl & 1);
  const set = (mask, ctrl, on) => (on ? mask | 1 << ctrl : mask & ~(1 << ctrl)) & 7;

  /** The parameters a knob or a pedal can move: the ones that turn (a switch has nothing between). */
  const movable = model => (model ? model.params.filter(p => p.type === 'range') : []);

  /** What an expression target or a knob moves, in words: "FX3 Rate", "VOLUME", "OFF". */
  function say(kind, aim, catalog) {
    if (kind === 'knob') {
      if (aim.module === KNOB_TEMPO) return 'TEMPO';
      if (aim.module === KNOB_VOLUME) return 'VOLUME';
    }
    const block = kind === 'knob' ? knobBlock(aim.module) : expBlock(aim.module);
    if (block < 0) return 'OFF';
    const model = catalog && catalog[block].find(m => m.code === aim.effect);
    const param = model && model.params.find(p => p.i === aim.param);
    return `${BLOCKS[block]} ${param ? param.name : `parameter ${aim.param + 1}`}`;
  }

  return { BLOCKS, CURVES, KNOB_TEMPO, KNOB_VOLUME, expModule, expBlock, knobModule, knobBlock, has, set, movable, say };
})();

if (typeof module !== 'undefined') module.exports = CtrlExp;
