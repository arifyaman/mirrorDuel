// Camera shake strength for a hit (cosmetic only, see Scene.addCameraShake).
// The strength follows the damage the snapshot shows, so a slash nudges the
// camera and a fireball punches it, instead of every hit shaking the same.
export const SHAKE_DEATH = 2;
// Hits on the opponent shake less than hits on the local player.
export const SHAKE_DEALT_FACTOR = 0.4;
// Smallest shake a hit on the local player gives, however little damage it did.
export const SHAKE_MIN_TAKEN = 0.35;
// Health lost in one hit that gives the full strength of 1 (a fireball's worth).
export const SHAKE_FULL_DAMAGE = 20;

// `damage` is the health drop seen between two snapshots.
export function hitShakeStrength(damage, isMe, died) {
  if (died) return SHAKE_DEATH;
  const d = damage > 0 ? Math.min(damage / SHAKE_FULL_DAMAGE, 1) : 0;
  const taken = SHAKE_MIN_TAKEN + (1 - SHAKE_MIN_TAKEN) * d;
  return isMe ? taken : taken * SHAKE_DEALT_FACTOR;
}
