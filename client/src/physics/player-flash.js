// Which body flash a player shows right now. Pure (no PlayCanvas) so it can be
// unit tested; players.js applies the result to the material only when the
// state changes, instead of rewriting and re-uploading it every snapshot.

export const FLASH_IDLE = 0;
export const FLASH_HIT = 1;
export const FLASH_PERFECT = 2;
// The tail of a hit flash: two dimmer steps, so the body settles back to its
// idle glow instead of cutting from full flash to idle in one frame. They are
// separate states (not a continuous fade) so the material is still only
// re-uploaded when the state changes: four times per hit, not every snapshot.
export const FLASH_HIT_FADE_1 = 3;
export const FLASH_HIT_FADE_2 = 4;

export const HIT_FLASH_MS = 250;
// Where the two fade steps start inside the 250ms (the total length is unchanged).
export const HIT_FLASH_FADE_1_MS = 130;
export const HIT_FLASH_FADE_2_MS = 190;
export const PERFECT_FLASH_MS = 400;

// `hitStart` / `perfectStart` are performance.now() timestamps, or undefined
// when no flash of that kind was triggered. A perfect block outranks a hit.
export function flashState(now, hitStart, perfectStart) {
  if (perfectStart && (now - perfectStart) < PERFECT_FLASH_MS) return FLASH_PERFECT;
  if (hitStart) {
    const age = now - hitStart;
    if (age < HIT_FLASH_FADE_1_MS) return FLASH_HIT;
    if (age < HIT_FLASH_FADE_2_MS) return FLASH_HIT_FADE_1;
    if (age < HIT_FLASH_MS) return FLASH_HIT_FADE_2;
  }
  return FLASH_IDLE;
}

export const BODY_EMISSIVE_INTENSITY = 1.5;
export const HIT_FLASH_INTENSITY = 5.0;
// Fade steps as a share of the way from idle glow up to the full hit flash.
export const HIT_FLASH_FADE_1_LEVEL = 0.6;
export const HIT_FLASH_FADE_2_LEVEL = 0.25;
export const PERFECT_FLASH_INTENSITY = 8.0;

function hitFade(level) {
  return BODY_EMISSIVE_INTENSITY + (HIT_FLASH_INTENSITY - BODY_EMISSIVE_INTENSITY) * level;
}
export const PERFECT_FLASH_EMISSIVE = [0.2, 1.0, 0.8];

// The emissive colour for a flash state. Every state names its colour, so a
// hit flash that follows a perfect block flash goes back to the player's own
// colour instead of inheriting the teal left on the material.
export function flashEmissive(state, bodyColor) {
  return state === FLASH_PERFECT ? PERFECT_FLASH_EMISSIVE : bodyColor;
}

export function flashIntensity(state) {
  if (state === FLASH_PERFECT) return PERFECT_FLASH_INTENSITY;
  if (state === FLASH_HIT) return HIT_FLASH_INTENSITY;
  if (state === FLASH_HIT_FADE_1) return hitFade(HIT_FLASH_FADE_1_LEVEL);
  if (state === FLASH_HIT_FADE_2) return hitFade(HIT_FLASH_FADE_2_LEVEL);
  return BODY_EMISSIVE_INTENSITY;
}

// True when `id` is one of the players in the snapshot. Snapshots hold at most
// two players, so a linear scan beats building a Set per snapshot.
export function hasPlayer(players, id) {
  for (let i = 0; i < players.length; i++) {
    if (players[i].id === id) return true;
  }
  return false;
}
