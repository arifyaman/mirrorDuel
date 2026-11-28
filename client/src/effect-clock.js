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
