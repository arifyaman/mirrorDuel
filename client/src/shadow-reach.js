// How far the sun's shadows have to reach. Pure maths (no engine), so the
// shadowDistance in quality.js can be checked against the camera in a test.
//
// The engine cuts directional shadows off where the view depth (distance
// along the camera's forward axis, not the straight-line distance) exceeds the
// light's shadowDistance, and it fits the shadow map around the camera frustum
// from the near plane out to that distance. So a larger shadowDistance spreads
// the same texels over more ground, and a smaller one drops the shadows at
// the far side of the arena.
//
// The camera only ever translates: scene.js aims it once from its rest offset
// at the origin and never turns it again, so its forward axis is fixed.

export const CAMERA_REST_Y = 10;
export const CAMERA_REST_Z = 16;
export const FLOOR_Y = -0.5;
export const ARENA_HALF_SIZE = 10;

const REST_LENGTH = Math.hypot(CAMERA_REST_Y, CAMERA_REST_Z);
// Forward axis of the camera, pointing from the rest offset to the origin (x is 0).
const FORWARD_Y = -CAMERA_REST_Y / REST_LENGTH;
const FORWARD_Z = -CAMERA_REST_Z / REST_LENGTH;

// View depth of the far edge of the arena floor (z = -ARENA_HALF_SIZE) for a
// camera at height cameraY and depth cameraZ. It is the deepest point of the
// arena, and it does not depend on x because the forward axis has no x part.
export function farFloorDepth(cameraY = CAMERA_REST_Y, cameraZ = CAMERA_REST_Z) {
  return (FLOOR_Y - cameraY) * FORWARD_Y + (-ARENA_HALF_SIZE - cameraZ) * FORWARD_Z;
}

// World size of one shadow map texel. The engine's shadow camera is an
// orthographic box around the sphere through the frustum corners, centred on
// their average, for the frustum slice from nearClip to shadowDistance.
export function shadowTexelSize(shadowDistance, shadowResolution, aspectRatio = 16 / 9, fovDegrees = 45, nearClip = 0.1) {
  const t = Math.tan((fovDegrees * Math.PI) / 360);
  const spread = t * Math.hypot(1, aspectRatio); // corner offset per unit of depth
  const centre = (nearClip + shadowDistance) / 2;
  const radius = Math.max(
    Math.hypot(shadowDistance - centre, shadowDistance * spread),
    Math.hypot(centre - nearClip, nearClip * spread)
  );
  return (2 * radius) / shadowResolution;
}
