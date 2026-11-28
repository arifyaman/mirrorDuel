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

// A hit that lands during a hop starts a new arc from the current height, so
// the body never snaps to the floor. The new arc tops out where a fresh hop
// would, or a small rise above the current height if that is higher, and never
// above the ceiling, so a run of fast hits cannot lift the player further.
export const HURT_BOUNCE_MIN_RISE = 0.25 * HURT_BOUNCE_PEAK;
export const HURT_BOUNCE_MAX_HEIGHT = 1.25 * HURT_BOUNCE_PEAK;

// Take-off speed and time to landing for an arc that starts at height `start`.
function launch(bounce, start) {
  const apex = Math.min(Math.max(HURT_BOUNCE_PEAK, start + HURT_BOUNCE_MIN_RISE), HURT_BOUNCE_MAX_HEIGHT);
  const velocity = Math.sqrt(2 * HURT_BOUNCE_GRAVITY * Math.max(apex - start, 0));
  bounce.elapsed = 0;
  bounce.start = start;
  bounce.offset = start;
  bounce.velocity = velocity;
  bounce.duration =
    (velocity + Math.sqrt(velocity * velocity + 2 * HURT_BOUNCE_GRAVITY * start)) / HURT_BOUNCE_GRAVITY;
  return bounce;
}

// `baseY` is the server height the hop sits on. It is unknown until the first
// snapshot after the hit, and the hop is not drawn before then.
export function createHurtBounce() {
  return launch({ elapsed: 0, offset: 0, baseY: null, start: 0, velocity: 0, duration: 0 }, 0);
}

// A new hit on a player who is still in the air: keeps the height and the
// known server height, and starts a new arc from there.
export function restartHurtBounce(bounce) {
  return launch(bounce, Math.min(Math.max(bounce.offset, 0), HURT_BOUNCE_MAX_HEIGHT));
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
  if (bounce.elapsed >= bounce.duration) {
    bounce.offset = 0;
    return true;
  }
  const t = bounce.elapsed;
  bounce.offset = Math.max(0, bounce.start + bounce.velocity * t - 0.5 * HURT_BOUNCE_GRAVITY * t * t);
  return false;
}
