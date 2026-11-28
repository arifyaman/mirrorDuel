// Shared clock for the client-side particle effects.
//
// The effects were tuned as per-frame steps at 60Hz. `frameStep(dt)` turns the
// real frame time into a number of those reference frames, so drift, drag and
// gravity cover the same distance per second at any refresh rate.
export const REFERENCE_FPS = 60;
export const REFERENCE_STEP = 0.016; // seconds of travel applied per reference frame
export const MAX_EFFECT_DT = 0.05; // a hitch or a background tab must not fling particles away

// Frame time in seconds as the effects see it: never longer than MAX_EFFECT_DT.
export function clampEffectDt(dt) {
  return Math.min(dt, MAX_EFFECT_DT);
}

export function frameStep(dt) {
  return clampEffectDt(dt) * REFERENCE_FPS;
}

// Milliseconds an effect ages for `frames` reference frames. Age advances with
// the same clamped frame time as the motion, so a hitch or a background tab
// cannot fade a particle out before it has travelled.
export function ageStepMs(frames) {
  return (frames / REFERENCE_FPS) * 1000;
}

// Everything a particle update needs from one frame time, worked out in one
// place: `frames` (reference frames, for drag and gravity), `ageStep`
// (milliseconds of ageing) and `step` (seconds of travel). The returned object
// is reused on every call to keep the per-frame updates allocation-free, so
// read it straight away and do not keep a reference to it.
const tick = { frames: 0, ageStep: 0, step: 0 };

export function effectTick(dt) {
  const frames = frameStep(dt);
  tick.frames = frames;
  tick.ageStep = ageStepMs(frames);
  tick.step = REFERENCE_STEP * frames;
  return tick;
}

// Remaining life of a timed effect: 1 when it spawns, 0 at `duration`, linear
// in between. Every particle effect drives its opacity and glow from this, and
// is removed by `effectDone` at the same instant, so nothing is removed while
// still visible. Both take the same units (the effects use milliseconds).
export function lifeLeft(elapsed, duration) {
  if (!(duration > 0) || elapsed >= duration) return 0;
  return elapsed <= 0 ? 1 : 1 - elapsed / duration;
}

export function effectDone(elapsed, duration) {
  return lifeLeft(elapsed, duration) === 0;
}

// Scale factor for a particle that shrinks as it fades but never vanishes:
// 1 while `alpha` (remaining life) is 1, `minFraction` when it reaches 0,
// linear in between. Used by the fire trail puffs and the dash ghosts.
export function shrinkTo(minFraction, alpha) {
  return minFraction + alpha * (1 - minFraction);
}

// Velocity multiplier for `frames` reference frames of drag, where
// `dragPerFrame` is the fraction of velocity kept per 60Hz frame. Compounding
// makes two half frames slow a particle exactly as much as one full frame.
export function dragFactor(dragPerFrame, frames) {
  return Math.pow(dragPerFrame, frames);
}
