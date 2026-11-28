// The sphere every small fire and explosion particle is drawn with.
//
// The engine's 'sphere' primitive has 16 x 16 bands (512 triangles), which is
// far more than a particle needs: the largest one (an explosion particle, 0.2
// units) is about 14 pixels wide on a 1080p canvas, a trail puff under 10 and
// an ember under 5. This one has 8 x 10 bands (160 triangles). Fewer bands
// make the outline a slightly smaller polygon, so the radius is raised by
// 1.6% to keep the area the sphere covers on screen (and with it the light an
// additive particle adds) the same as the primitive's; the test measures that
// from the camera's rest direction.
//
// The fireball core and aura keep the engine primitive: their shader works
// per vertex and relies on the fine tessellation (see fireball-shader.js).
import { Mesh, SphereGeometry } from 'playcanvas';

export const PARTICLE_SPHERE_LATITUDE_BANDS = 8;
export const PARTICLE_SPHERE_LONGITUDE_BANDS = 10;
export const PARTICLE_SPHERE_RADIUS = 0.5082;

export function particleSphereGeometry() {
  return new SphereGeometry({
    radius: PARTICLE_SPHERE_RADIUS,
    latitudeBands: PARTICLE_SPHERE_LATITUDE_BANDS,
    longitudeBands: PARTICLE_SPHERE_LONGITUDE_BANDS,
  });
}

// Builds the mesh. The caller shares it between all particles and keeps a
// reference of its own (see getParticleSphereMesh() in physics/effects.js).
// Only positions and normals are uploaded: the particle materials have no
// textures, so the primitive's two UV sets would be dead weight.
export function createParticleSphereMesh(device) {
  const geometry = particleSphereGeometry();
  const mesh = new Mesh(device);
  mesh.setPositions(geometry.positions);
  mesh.setNormals(geometry.normals);
  mesh.setIndices(geometry.indices);
  mesh.update();
  return mesh;
}
