// Slash crescent timing: the arc sweeps open, holds, then fades.
// Every slash uses the same timings, so they are constants, not per-slash state.
export const SLASH_DURATION = 0.6; // seconds the crescent stays on screen
export const SLASH_SWEEP_DURATION = SLASH_DURATION * 0.3; // reveal from one tip to the other
export const SLASH_HOLD_DURATION = 0.1; // fully revealed at full strength
export const SLASH_FADE_START = SLASH_SWEEP_DURATION + SLASH_HOLD_DURATION;
// The fade takes all the time that is left, so the crescent reaches zero
// opacity exactly when it is removed instead of popping out while still visible.
export const SLASH_FADE_DURATION = SLASH_DURATION - SLASH_FADE_START;

export function slashExpired(elapsed) {
  return elapsed >= SLASH_DURATION;
}

// Fraction of the arc revealed, 0..1.
export function slashSweep(elapsed) {
  if (elapsed <= 0) return 0;
  return elapsed < SLASH_SWEEP_DURATION ? elapsed / SLASH_SWEEP_DURATION : 1;
}

// Opacity, 1 until the fade starts, then linear toward 0.
export function slashAlpha(elapsed) {
  if (elapsed <= SLASH_FADE_START) return 1;
  return 1 - Math.min((elapsed - SLASH_FADE_START) / SLASH_FADE_DURATION, 1);
}
