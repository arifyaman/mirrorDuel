// The server facing angle is in radians, 0 when facing +Z and growing
// toward +X. Models are built facing -Z, so the entity yaw is the facing
// angle turned half a circle.
const RAD_TO_DEG = 180 / Math.PI;

// Entity yaw in degrees for a server facing angle. A missing or broken
// angle gives 0 so a bad value never reaches the entity transform.
export function facingYawDeg(angle) {
  return Number.isFinite(angle) ? (angle + Math.PI) * RAD_TO_DEG : 0;
}
