// Where and how the slash crescent is placed. Purely visual: the server does
// the hit test, the client only draws the arc in front of the attacker.
export const SLASH_FORWARD_OFFSET = 0.3; // units in front of the attacker
export const SLASH_HEIGHT = -0.25; // just below the player box centre (y = -0.2)
export const SLASH_RADIUS = 1; // outer radius of the crescent mesh, before scaling
export const SLASH_ARC_DEG = 220; // arc covered by the crescent mesh
export const SLASH_SCALE_X = 0.45;
export const SLASH_SCALE_Z = 0.35;

// The server angle is 0 when facing +Z and grows toward +X.
export function slashSpawnX(x, angle) {
  return x + Math.sin(angle) * SLASH_FORWARD_OFFSET;
}

export function slashSpawnZ(z, angle) {
  return z + Math.cos(angle) * SLASH_FORWARD_OFFSET;
}

// Entity yaw in degrees for a server facing angle in radians.
export function slashYawDeg(angle) {
  return (angle + Math.PI) * (180 / Math.PI);
}
