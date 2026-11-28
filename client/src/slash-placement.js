// Where and how the slash crescent is placed. Purely visual: the server does
// the hit test, the client only draws the arc in front of the attacker.
export const SLASH_FORWARD_OFFSET = 0.3; // units in front of the attacker
export const SLASH_HEIGHT = -0.25; // just below the player box centre (y = -0.2)
export const SLASH_RADIUS = 1; // outer radius of the crescent mesh, before scaling
export const SLASH_ARC_DEG = 220; // arc covered by the crescent mesh
export const SLASH_THICKNESS = 0.55; // widest radial width of the crescent, at mid arc
export const SLASH_SEGMENTS = 40; // quads along the arc
export const SLASH_TAPER_POWER = 1.3; // how sharply the tips narrow to a point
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

// Flat crescent in the XZ plane, centred on -Z: a fixed outer radius and an
// inner edge that meets it at both tips. Vertices come in outer/inner pairs
// along the arc. u runs along the arc (0..1), v is 1 on the outer edge and
// 0 on the inner edge.
export function buildCrescentGeometry() {
  const arcAngle = SLASH_ARC_DEG * (Math.PI / 180);
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= SLASH_SEGMENTS; i++) {
    const t = i / SLASH_SEGMENTS;
    const theta = (t - 0.5) * arcAngle;
    const taper = Math.pow(Math.sin(t * Math.PI), SLASH_TAPER_POWER);
    const rInner = SLASH_RADIUS - SLASH_THICKNESS * taper;
    const sinT = Math.sin(theta), cosT = Math.cos(theta);

    positions.push(sinT * SLASH_RADIUS, 0, -cosT * SLASH_RADIUS);
    uvs.push(t, 1);
    positions.push(sinT * rInner, 0, -cosT * rInner);
    uvs.push(t, 0);
  }

  for (let i = 0; i < SLASH_SEGMENTS; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  return { positions, uvs, indices };
}
