// Which body flash a player shows right now. Pure (no PlayCanvas) so it can be
// unit tested; players.js applies the result to the material only when the
// state changes, instead of rewriting and re-uploading it every snapshot.

export const FLASH_IDLE = 0;
export const FLASH_HIT = 1;
export const FLASH_PERFECT = 2;

export const HIT_FLASH_MS = 250;
export const PERFECT_FLASH_MS = 400;

// `hitStart` / `perfectStart` are performance.now() timestamps, or undefined
// when no flash of that kind was triggered. A perfect block outranks a hit.
export function flashState(now, hitStart, perfectStart) {
  if (perfectStart && (now - perfectStart) < PERFECT_FLASH_MS) return FLASH_PERFECT;
  if (hitStart && (now - hitStart) < HIT_FLASH_MS) return FLASH_HIT;
  return FLASH_IDLE;
}

export const BODY_EMISSIVE_INTENSITY = 1.5;
export const HIT_FLASH_INTENSITY = 5.0;
export const PERFECT_FLASH_INTENSITY = 8.0;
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
