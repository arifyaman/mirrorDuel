// Hurt bounce: a visual-only vertical hop when a player loses health.
//
// The height follows the closed-form ballistic arc, so the hop has the same
// peak and length at any refresh rate. It ages with the clamped effect frame
// time, so a hitch or a background tab pauses the hop instead of skipping it.
import { clampEffectDt } from './effect-clock.js';

export const HURT_BOUNCE_VELOCITY = 4.0; // initial upward speed, units/sec
export const HURT_BOUNCE_GRAVITY = 15.0; // units/sec^2

// Seconds from take-off to landing, and the top of the arc in units.
export const HURT_BOUNCE_DURATION = (2 * HURT_BOUNCE_VELOCITY) / HURT_BOUNCE_GRAVITY;
export const HURT_BOUNCE_PEAK = (HURT_BOUNCE_VELOCITY * HURT_BOUNCE_VELOCITY) / (2 * HURT_BOUNCE_GRAVITY);

export function createHurtBounce() {
  return { elapsed: 0, offset: 0 };
}

// Advances a bounce by one frame. Returns true once it has landed.
export function stepHurtBounce(bounce, dt) {
  bounce.elapsed += clampEffectDt(dt);
  if (bounce.elapsed >= HURT_BOUNCE_DURATION) {
    bounce.offset = 0;
    return true;
  }
  const t = bounce.elapsed;
  bounce.offset = HURT_BOUNCE_VELOCITY * t - 0.5 * HURT_BOUNCE_GRAVITY * t * t;
  return false;
}
