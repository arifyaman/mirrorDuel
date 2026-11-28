// Forward carry for the fireball impact burst.
//
// A fireball that bursts keeps a little of its momentum: every burst particle
// gets the same small extra velocity along the fireball's travel direction, so
// the sparks spray past the point of impact instead of spreading evenly.
// Purely cosmetic and client-side; the direction comes from the snapshot.

// Extra speed along the travel direction, in the same units as the burst's
// own random speed (1.0 to 3.2). Kept well below it so the burst still reads
// as round, only leaning forward.
export const FIRE_IMPACT_CARRY_SPEED = 1.2;

// Scratch result, overwritten by every call: read x/z before calling again.
const carry = { x: 0, z: 0 };

// Returns the shared scratch vector holding the carry velocity on the ground
// plane for a fireball travelling along (dirX, dirZ). The direction is
// normalised here, and a missing, zero or non-finite one gives no carry.
export function impactCarry(dirX, dirZ) {
  const len = Math.hypot(dirX, dirZ);
  if (len > 0 && Number.isFinite(len)) {
    const k = FIRE_IMPACT_CARRY_SPEED / len;
    carry.x = dirX * k;
    carry.z = dirZ * k;
  } else {
    carry.x = 0;
    carry.z = 0;
  }
  return carry;
}
