import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SphereGeometry } from 'playcanvas';
import {
  PARTICLE_SPHERE_LATITUDE_BANDS,
  PARTICLE_SPHERE_LONGITUDE_BANDS,
  PARTICLE_SPHERE_RADIUS,
  particleSphereGeometry,
  createParticleSphereMesh,
} from '../src/particle-sphere.js';

const EFFECTS_SRC = readFileSync(new URL('../src/physics/effects.js', import.meta.url), 'utf8');

// Area of the convex hull of 2D points (monotone chain + shoelace). A sphere
// mesh is convex, so this is the area it covers in an orthographic view.
function hullArea(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  const hull = half(pts).concat(half(pts.reverse()));
  let area = 0;
  for (let i = 0; i < hull.length; i++) {
    const p = hull[i];
    const q = hull[(i + 1) % hull.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  return area / 2;
}

// Screen-space area of a geometry seen from the camera's rest position
// (0, 10, 16) looking at the origin. The particles are never rotated, so the
// poles always point up.
function silhouetteArea(geometry) {
  const len = Math.hypot(10, 16);
  const fy = 10 / len;
  const fz = 16 / len;
  // right = (1, 0, 0), up = (0, fz, -fy)
  const points = [];
  for (let i = 0; i < geometry.positions.length; i += 3) {
    points.push([geometry.positions[i], geometry.positions[i + 1] * fz - geometry.positions[i + 2] * fy]);
  }
  return hullArea(points);
}

test('the particle sphere has 160 triangles, the engine primitive 512', () => {
  const geometry = particleSphereGeometry();
  assert.equal(geometry.indices.length / 3, 160);
  assert.equal(geometry.indices.length / 3, 2 * PARTICLE_SPHERE_LATITUDE_BANDS * PARTICLE_SPHERE_LONGITUDE_BANDS);
  assert.equal(geometry.positions.length / 3, 99);
  // What `type: 'sphere'` builds (primitive-cache.js: radius 0.5, default bands).
  const primitive = new SphereGeometry({ radius: 0.5 });
  assert.equal(primitive.indices.length / 3, 512);
  assert.equal(primitive.positions.length / 3, 289);
});

test('the particle sphere covers the same screen area as the engine primitive', () => {
  const primitive = silhouetteArea(new SphereGeometry({ radius: 0.5 }));
  const particle = silhouetteArea(particleSphereGeometry());
  assert.ok(Math.abs(particle / primitive - 1) < 0.002, `area ratio ${particle / primitive}`);
  // Without the radius correction it would cover about 3% less.
  const uncorrected = particle * (0.5 / PARTICLE_SPHERE_RADIUS) ** 2;
  assert.ok(uncorrected / primitive < 0.975);
});

test('the outline stays within a twentieth of the radius of a true circle', () => {
  // Largest particle: 0.2 units, about 14 pixels wide at 1080p, so 7 pixels
  // of radius and well under half a pixel of error.
  const geometry = particleSphereGeometry();
  let max = 0;
  let min = Infinity;
  for (let i = 0; i < geometry.positions.length; i += 3) {
    const r = Math.hypot(geometry.positions[i], geometry.positions[i + 1], geometry.positions[i + 2]);
    max = Math.max(max, r);
    min = Math.min(min, r);
  }
  // Every vertex is on the sphere of the corrected radius...
  assert.ok(Math.abs(max - PARTICLE_SPHERE_RADIUS) < 1e-9 && Math.abs(min - PARTICLE_SPHERE_RADIUS) < 1e-9);
  // ...which pokes out 1.6% past the primitive, and the flat faces dip in by
  // at most r * (1 - cos(pi / 10)) at the equator.
  const dip = PARTICLE_SPHERE_RADIUS * Math.cos(Math.PI / PARTICLE_SPHERE_LONGITUDE_BANDS);
  assert.ok(PARTICLE_SPHERE_RADIUS / 0.5 - 1 < 0.05);
  assert.ok(1 - dip / 0.5 < 0.05);
});

test('normals are unit length and point outwards', () => {
  const { positions, normals } = particleSphereGeometry();
  for (let i = 0; i < positions.length; i += 3) {
    assert.ok(Math.abs(Math.hypot(normals[i], normals[i + 1], normals[i + 2]) - 1) < 1e-9);
    const dot = positions[i] * normals[i] + positions[i + 1] * normals[i + 1] + positions[i + 2] * normals[i + 2];
    assert.ok(Math.abs(dot - PARTICLE_SPHERE_RADIUS) < 1e-9);
  }
});

// The engine calls effects.js makes, run against the engine's null device.
test('the shared mesh survives the particles that use it', async () => {
  const { NullGraphicsDevice, MeshInstance, StandardMaterial, GraphNode, PRIMITIVE_TRIANGLES } = await import('playcanvas');
  const canvas = {
    width: 16,
    height: 16,
    getBoundingClientRect: () => ({ width: 16, height: 16 }),
    addEventListener() {},
    removeEventListener() {},
  };
  const device = new NullGraphicsDevice(canvas);
  const mesh = createParticleSphereMesh(device);
  mesh.incRefCount(); // as getParticleSphereMesh() does

  assert.equal(mesh.primitive[0].type, PRIMITIVE_TRIANGLES);
  assert.equal(mesh.primitive[0].indexed, true);
  assert.equal(mesh.primitive[0].count, 480);
  assert.equal(mesh.vertexBuffer.numVertices, 99);
  // Positions and normals only: 6 floats per vertex.
  assert.equal(mesh.vertexBuffer.format.size, 24);
  const half = mesh.aabb.halfExtents;
  assert.ok(Math.abs(half.y - PARTICLE_SPHERE_RADIUS) < 1e-6);
  assert.ok(half.x <= PARTICLE_SPHERE_RADIUS + 1e-6 && half.x > 0.48);

  const material = new StandardMaterial();
  const first = new MeshInstance(mesh, material, new GraphNode());
  const second = new MeshInstance(mesh, material, new GraphNode());
  first.destroy();
  second.destroy();
  assert.ok(mesh.vertexBuffer, 'the shared mesh was freed with its last particle');
  assert.equal(mesh.refCount, 1);
});

test('no effect particle uses the 512-triangle sphere primitive any more', () => {
  assert.doesNotMatch(EFFECTS_SRC, /type: 'sphere'/);
  // The explosion particles, the trail puffs and the sparks.
  assert.equal((EFFECTS_SRC.match(/^ +addParticleSphere\(physics, /gm) || []).length, 3);
  // One mesh for the session: built in one place, with a reference of its own.
  assert.equal((EFFECTS_SRC.match(/createParticleSphereMesh\(/g) || []).length, 1);
  assert.match(EFFECTS_SRC, /createParticleSphereMesh\(physics\.app\.graphicsDevice\);\n[\s\S]{0,200}mesh\.incRefCount\(\);/);
  // The material is passed to the component too, so `render.material` (which
  // the fades and destroyParticle() read) is the particle's material.
  assert.match(EFFECTS_SRC, /addComponent\('render', \{ material, meshInstances: \[meshInstance\], \.\.\.NO_SHADOW \}\)/);
});

// The render component effects.js builds, on a headless engine app: pooled
// particles are parked disabled and re-enabled, and the fades read
// `entity.render.material`.
test('a particle entity built the way effects.js does behaves like a primitive one', async () => {
  const pc = await import('playcanvas');
  const canvas = {
    width: 16,
    height: 16,
    style: {},
    getBoundingClientRect: () => ({ width: 16, height: 16 }),
    addEventListener() {},
    removeEventListener() {},
  };
  const device = new pc.NullGraphicsDevice(canvas);
  const app = new pc.AppBase(canvas);
  const options = new pc.AppOptions();
  options.graphicsDevice = device;
  options.componentSystems = [pc.RenderComponentSystem];
  options.resourceHandlers = [];
  app.init(options);

  const mesh = createParticleSphereMesh(device);
  mesh.incRefCount();
  const material = new pc.StandardMaterial();
  const entity = new pc.Entity('particle', app);
  const meshInstance = new pc.MeshInstance(mesh, material, entity);
  entity.addComponent('render', { material, meshInstances: [meshInstance], castShadows: false });
  app.root.addChild(entity);

  assert.equal(entity.render.material, material);
  assert.equal(entity.render.meshInstances.length, 1);
  assert.equal(meshInstance.material, material);
  assert.equal(meshInstance.castShadow, false);

  const world = app.scene.layers.getLayerById(pc.LAYERID_WORLD);
  assert.ok(world.meshInstances.includes(meshInstance));
  entity.enabled = false;
  assert.ok(!world.meshInstances.includes(meshInstance), 'a parked particle is still drawn');
  entity.enabled = true;
  assert.ok(world.meshInstances.includes(meshInstance));

  entity.destroy();
  assert.ok(!world.meshInstances.includes(meshInstance));
  assert.equal(mesh.refCount, 1);
  assert.ok(mesh.vertexBuffer);
});
