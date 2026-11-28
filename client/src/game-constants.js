// Display-only mirrors of the server's balance numbers (server/internal/config/config.go).
// The server stays authoritative: the client only uses these to scale HUD rings and
// cooldown bars and to time the shield visual. test/game-constants.test.js checks them
// against the server defaults, so a server change cannot silently desync the HUD.
export const MAX_HEALTH = 100;

// Seconds.
export const FIRE_COOLDOWN = 3;
export const DASH_COOLDOWN = 7;
export const SHIELD_COOLDOWN = 7;
export const SLASH_COOLDOWN = 0.5;
export const SHIELD_ACTIVE_DURATION = 1;

// HUD ring maxima, in HUD slot order: fire, dash, shield.
export const HUD_COOLDOWN_MAX = [FIRE_COOLDOWN, DASH_COOLDOWN, SHIELD_COOLDOWN];

// Shield visual open/close animation lengths (cosmetic, inside the active duration).
export const SHIELD_OPEN_DURATION = 0.3;
export const SHIELD_CLOSE_DURATION = 0.3;
// Time a fully open cone takes to snap shut when the shield is cut short (death, or
// the opponent raising their own shield: the mirror halving ends it on the server).
export const SHIELD_COLLAPSE_DURATION = 0.1;

// Seconds since the shield was raised, derived from the remaining cooldown the
// snapshot carries (the cooldown starts counting down at activation).
export function shieldElapsed(shieldCooldown) {
  return SHIELD_COOLDOWN - (shieldCooldown || 0);
}

// True while the shield is up, i.e. during the first SHIELD_ACTIVE_DURATION seconds
// of its cooldown.
export function isShieldActive(shieldCooldown) {
  return shieldCooldown > 0 && shieldElapsed(shieldCooldown) < SHIELD_ACTIVE_DURATION;
}

// Share of the active second that is still left (1 at activation, 0 once the shield
// is down or was cut short). Drives the HUD "shield is up" ring.
export function shieldActiveRemaining(shieldCooldown) {
  if (!isShieldActive(shieldCooldown)) return 0;
  return 1 - Math.max(0, shieldElapsed(shieldCooldown)) / SHIELD_ACTIVE_DURATION;
}

// How far the shield cone is open (0..1) at `elapsed` seconds after activation:
// ease-out quad while opening, fully open, then a linear close.
export function shieldConeFraction(elapsed) {
  if (elapsed < SHIELD_OPEN_DURATION) {
    const t = Math.max(0, elapsed / SHIELD_OPEN_DURATION);
    return t * (2 - t);
  }
  const closeStart = SHIELD_ACTIVE_DURATION - SHIELD_CLOSE_DURATION;
  if (elapsed > closeStart) {
    return 1 - Math.min((elapsed - closeStart) / SHIELD_CLOSE_DURATION, 1);
  }
  return 1;
}

// Cone fraction to draw this frame. While the shield is up it follows the timed
// open/hold/close curve; once it is down the cone shrinks from wherever it was at a
// fixed rate, so a shield that is cut short collapses quickly instead of vanishing
// in one frame. A shield that closed on its own is already near 0 and ends at once.
export function nextShieldConeFraction(prevFrac, active, elapsed, dt) {
  if (active) return shieldConeFraction(elapsed);
  return Math.max(0, prevFrac - dt / SHIELD_COLLAPSE_DURATION);
}
