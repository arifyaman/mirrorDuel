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

// `baseY` is the server height the hop sits on. It is unknown until the first
// snapshot after the hit, and the hop is not drawn before then.
export function createHurtBounce() {
  return { elapsed: 0, offset: 0, baseY: null };
}

// Records the server height from a snapshot and returns the height to draw.
export function hurtBounceOnSnapshot(bounce, serverY) {
  bounce.baseY = serverY;
  return serverY + bounce.offset;
}

// Height to draw between snapshots, or null while the server height is unknown.
// After landing the offset is 0, so this is the server height again.
export function hurtBounceY(bounce) {
  return bounce.baseY === null ? null : bounce.baseY + bounce.offset;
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
