// The mesh the shield is drawn with: only the part of the sphere its shader
// can ever show.
//
// The shield shader (shield-shader.js) keeps a pixel only if its direction
// from the shield centre, on the XZ plane, is within the cone around the
// player's facing; everything else is discarded. On a full sphere that is
// most of the surface: both the front and the back face are rasterised (the
// material is double sided) and the hex pattern is worked out for every one
// of those pixels before the cone test throws it away.
//
// The widest the visible part can get follows from the shader's own numbers
// (see shieldVisibleHalfAngle below): about 63.4 degrees to either side of
// the facing. So the mesh is a wedge of the sphere, pole to pole, reaching
// SHIELD_WEDGE_HALF_ANGLE_DEG to either side of -Z (the direction the
// player model faces too), and the shield entity is turned with the player.
// The shader reads world-space directions only, so the picture is the same.
//
// Pure maths (no engine) apart from createShieldMesh at the bottom.
import { Mesh, BoundingBox, Vec3 } from 'playcanvas';
import { SHIELD_CELL_JITTER, SHIELD_LINE_JITTER, SHIELD_CONE_EDGE } from './shield-shader.js';

const DEG_TO_RAD = Math.PI / 180;

// Half angle of the fully open shield cone (the server blocks within a 100 degree cone).
export const SHIELD_MAX_HALF_CONE = 50 * DEG_TO_RAD;

export const SHIELD_RADIUS = 0.5; // the engine sphere primitive's, scaled by the entity
export const SHIELD_WEDGE_HALF_ANGLE_DEG = 66;
// Same latitude step as the engine primitive (16 bands). The longitude step
// is 16.5 degrees, finer than the primitive's 22.5, so the outline is a
// little closer to a true circle than before, not further from it.
export const SHIELD_LATITUDE_BANDS = 16;
export const SHIELD_LONGITUDE_BANDS = 8;

// Largest angle (radians) between the facing and a pixel the shader keeps.
// In the fragment shader a pixel is fully transparent, and discarded, when
//   dp <= uConeCos + cellJitter - lineJitter - SHIELD_CONE_EDGE
// with dp the cosine of that angle, cellJitter at least -SHIELD_CELL_JITTER / 2,
// lineJitter at most SHIELD_LINE_JITTER and uConeCos at least cos(max half cone).
export function shieldVisibleHalfAngle(maxHalfCone = SHIELD_MAX_HALF_CONE) {
  const minCos = Math.cos(maxHalfCone) - SHIELD_CELL_JITTER / 2 - SHIELD_LINE_JITTER - SHIELD_CONE_EDGE;
  return Math.acos(Math.max(-1, minCos));
}

// Returns { positions, normals, indices } as flat arrays. The wedge is centred
// on -Z, so an entity yaw of facingYawDeg(angle) points it along the facing.
export function buildShieldWedgeGeometry() {
  const positions = [];
  const normals = [];
  const indices = [];
  const half = SHIELD_WEDGE_HALF_ANGLE_DEG * DEG_TO_RAD;

  for (let lat = 0; lat <= SHIELD_LATITUDE_BANDS; lat++) {
    const theta = lat * Math.PI / SHIELD_LATITUDE_BANDS;
    const sinTheta = Math.sin(theta);
    const cosTheta = Math.cos(theta);
    for (let lon = 0; lon <= SHIELD_LONGITUDE_BANDS; lon++) {
      const a = -half + lon * 2 * half / SHIELD_LONGITUDE_BANDS;
      const x = Math.sin(a) * sinTheta;
      const y = cosTheta;
      const z = -Math.cos(a) * sinTheta;
      positions.push(x * SHIELD_RADIUS, y * SHIELD_RADIUS, z * SHIELD_RADIUS);
      normals.push(x, y, z);
    }
  }

  const row = SHIELD_LONGITUDE_BANDS + 1;
  for (let lat = 0; lat < SHIELD_LATITUDE_BANDS; lat++) {
    for (let lon = 0; lon < SHIELD_LONGITUDE_BANDS; lon++) {
      const first = lat * row + lon;
      const second = first + row;
      // At a pole one of the two triangles of the quad has no area.
      if (lat > 0) indices.push(first + 1, second, first);
      if (lat < SHIELD_LATITUDE_BANDS - 1) indices.push(first + 1, second + 1, second);
    }
  }

  return { positions, normals, indices };
}

// Builds the mesh; physics/shields.js shares it between both shields.
// The bounding box is set to that of the whole sphere: blended draws are
// sorted by the centre of their box, and with the wedge's own (off-centre)
// box the shield would sort against slashes, particles and health bars from
// a different point than the full sphere did.
export function createShieldMesh(device) {
  const geometry = buildShieldWedgeGeometry();
  const mesh = new Mesh(device);
  mesh.setPositions(geometry.positions);
  mesh.setNormals(geometry.normals);
  mesh.setIndices(geometry.indices);
  mesh.update();
  mesh.aabb = new BoundingBox(new Vec3(0, 0, 0), new Vec3(SHIELD_RADIUS, SHIELD_RADIUS, SHIELD_RADIUS));
  return mesh;
}
