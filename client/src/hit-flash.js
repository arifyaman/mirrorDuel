// Screen tint strength for a hit on the local player (cosmetic only, see
// UI.showHitIndicator). Like the camera shake it follows the damage the snapshot
// shows: a fireball flashes at full strength, a slash flurry (up to two hits a
// second) tints lightly instead of strobing the screen.
// Health lost in one hit that gives the full tint (a fireball's worth).
export const FLASH_FULL_DAMAGE = 20;
// Weakest tint a hit gives, however little damage it did, so it is never missed.
export const FLASH_MIN_STRENGTH = 0.45;

// `damage` is the health drop seen between two snapshots. Returns 0..1, used as
// the starting opacity of the flash overlay. A lethal hit always flashes fully.
export function hitFlashStrength(damage, died) {
  if (died) return 1;
  const d = damage > 0 ? Math.min(damage / FLASH_FULL_DAMAGE, 1) : 0;
  return FLASH_MIN_STRENGTH + (1 - FLASH_MIN_STRENGTH) * d;
}
