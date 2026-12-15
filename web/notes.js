'use strict';
// With its Sync on, a rate or a delay time is a note of the tap tempo. The pedal keeps it as one of eleven
// steps: the note's place in the list times a step, 10 for a rate (0 to 100) and 398 for a time (0 to 3980).
// A value in between is rounded down to the step below. (Measured on the pedal's own code: 48 rates and 16
// times, every one the same; `device/examples/rate_probe.rs --grid` prints them.) The number of the note
// alone is not what the pedal stores: 1/4 is 40 for a rate and 1592 for a time, and 4 would end up as 1/1.
const Notes = (() => {
  const NAMES = ['1/1', '1/2', '1/2D', '1/2T', '1/4', '1/4D', '1/4T', '1/8', '1/8D', '1/8T', '1/16'];
  const QUARTER = NAMES.indexOf('1/4');
  const RATE_STEP = 10, TIME_STEP = 398;

  /** The step of a value, known by the top of its range: a rate goes to 100, a time to 2000 or 4000 ms. */
  const step = max => (max > 100 ? TIME_STEP : RATE_STEP);
  /** Which note a stored value is. */
  const noteOf = (value, max) => Math.min(NAMES.length - 1, Math.max(0, Math.floor(value / step(max))));
  /** What the pedal stores for a note. */
  const valueOf = (note, max) => Math.min(NAMES.length - 1, Math.max(0, Math.round(note))) * step(max);

  return { NAMES, QUARTER, step, noteOf, valueOf };
})();

if (typeof module !== 'undefined') module.exports = Notes;
