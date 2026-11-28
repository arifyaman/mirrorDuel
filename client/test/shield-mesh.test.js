// The shield wedge mesh: it must hold every pixel the shield shader can keep,
// point where the cone opens, and sort like the full sphere it replaces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SHIELD_MAX_HALF_CONE,
  SHIELD_RADIUS,
  SHIELD_WEDGE_HALF_ANGLE_DEG,
  SHIELD_LATITUDE_BANDS,
  SHIELD_LONGITUDE_BANDS,
  shieldVisibleHalfAngle,
  buildShieldWedgeGeometry,
} from '../src/shield-mesh.js';
import {
  SHIELD_FS, SHIELD_VS, SHIELD_CELL_JITTER, SHIELD_LINE_JITTER, SHIELD_CONE_EDGE,
} from '../src/shield-shader.js';
import { shieldConeFraction } from '../src/game-constants.js';
import { facingDirX, facingDirZ } from '../src/facing.js';
import { Physics } from '../src/physics/index.js';
import { stripComments, uses } from '../test-helpers/glsl.js';

const DEG = Math.PI / 180;
const SHIELDS_SRC = readFileSync(new URL('../src/physics/shields.js', import.meta.url), 'utf8');

// The cone part of the fragment shader, in JS: opacity factor of a pixel at
// `angle` from the facing, for a cell hash and a hex line strength in 0..1.
function coneAlpha(angle, coneCos, cellId, line) {
  const localCone = coneCos + (cellId - 0.5) * SHIELD_CELL_JITTER - line * SHIELD_LINE_JITTER;
  const t = Math.min(1, Math.max(0, (Math.cos(angle) - (localCone - SHIELD_CONE_EDGE)) / (2 * SHIELD_CONE_EDGE)));
  return t * t * (3 - 2 * t);
}

test('the shader spells out the cone numbers the mesh is derived from', () => {
  const fs = stripComments(SHIELD_FS);
  assert.ok(fs.includes(`const float CELL_JITTER = ${SHIELD_CELL_JITTER};`));
  assert.ok(fs.includes(`const float LINE_JITTER = ${SHIELD_LINE_JITTER};`));
  assert.ok(fs.includes(`const float CONE_EDGE = ${SHIELD_CONE_EDGE};`));
  assert.ok(fs.includes('(cellId - 0.5) * CELL_JITTER'));
  assert.ok(fs.includes('* LINE_JITTER'));
  assert.ok(fs.includes('smoothstep(localCone - CONE_EDGE, localCone + CONE_EDGE, dp)'));
  // GLSL ES needs a decimal point in a float constant.
  for (const value of [SHIELD_CELL_JITTER, SHIELD_LINE_JITTER, SHIELD_CONE_EDGE]) {
    assert.ok(String(value).includes('.'));
  }
});

test('the look of the cone edge is unchanged', () => {
  assert.equal(SHIELD_CELL_JITTER, 0.15);
  assert.equal(SHIELD_LINE_JITTER, 0.06);
  assert.equal(SHIELD_CONE_EDGE, 0.06);
  assert.equal(SHIELD_MAX_HALF_CONE, 50 * DEG);
});

test('nothing is visible past about 63.4 degrees from the facing', () => {
  const limit = shieldVisibleHalfAngle();
  assert.ok(Math.abs(limit / DEG - 63.4) < 0.05, `limit ${limit / DEG}`);
  // Every cone opening the animation can produce, every cell hash and line strength.
  for (let elapsed = 0; elapsed <= 1.0001; elapsed += 0.01) {
    const frac = shieldConeFraction(elapsed);
    assert.ok(frac >= 0 && frac <= 1);
    const coneCos = Math.cos(frac * SHIELD_MAX_HALF_CONE);
    for (const cellId of [0, 0.25, 0.5, 1]) {
      for (const line of [0, 0.5, 1]) {
        for (let angle = limit; angle <= Math.PI; angle += 0.05) {
          assert.equal(coneAlpha(angle, coneCos, cellId, line), 0);
        }
      }
    }
  }
  // The bound is tight: just inside it, the widest case is visible.
  assert.ok(coneAlpha(limit - 0.01, Math.cos(SHIELD_MAX_HALF_CONE), 0, 1) > 0);
});

test('the wedge reaches past everything the shader can show', () => {
  assert.ok(SHIELD_WEDGE_HALF_ANGLE_DEG * DEG > shieldVisibleHalfAngle() + 2 * DEG);
  assert.ok(SHIELD_WEDGE_HALF_ANGLE_DEG < 90);
});

test('the wedge is part of the same sphere as the engine primitive', async () => {
  const { SphereGeometry } = await import('playcanvas');
  const geometry = buildShieldWedgeGeometry();
  const count = geometry.positions.length / 3;
  assert.equal(count, (SHIELD_LATITUDE_BANDS + 1) * (SHIELD_LONGITUDE_BANDS + 1));
  assert.equal(geometry.normals.length, geometry.positions.length);

  let maxAzimuth = 0;
  const ys = new Set();
  for (let i = 0; i < count; i++) {
    const [x, y, z] = geometry.positions.slice(i * 3, i * 3 + 3);
    const [nx, ny, nz] = geometry.normals.slice(i * 3, i * 3 + 3);
    assert.ok(Math.abs(Math.hypot(x, y, z) - SHIELD_RADIUS) < 1e-12);
    assert.ok(Math.abs(nx * SHIELD_RADIUS - x) < 1e-12 && Math.abs(ny * SHIELD_RADIUS - y) < 1e-12 && Math.abs(nz * SHIELD_RADIUS - z) < 1e-12);
    // Angle from -Z on the XZ plane (undefined at the poles).
    if (Math.hypot(x, z) > 1e-9) maxAzimuth = Math.max(maxAzimuth, Math.abs(Math.atan2(x, -z)));
    ys.add(y.toFixed(9));
  }
  assert.ok(Math.abs(maxAzimuth / DEG - SHIELD_WEDGE_HALF_ANGLE_DEG) < 1e-9);

  // Same radius and the same rings of latitude as `type: 'sphere'`.
  const primitive = new SphereGeometry({ radius: 0.5 });
  const primitiveYs = new Set();
  for (let i = 1; i < primitive.positions.length; i += 3) primitiveYs.add(primitive.positions[i].toFixed(9));
  assert.deepEqual([...ys].sort(), [...primitiveYs].sort());
  // Longitude step no coarser than the primitive's (360 / 16 degrees).
  assert.ok(2 * SHIELD_WEDGE_HALF_ANGLE_DEG / SHIELD_LONGITUDE_BANDS <= 360 / 16);
});

test('the wedge has 240 triangles with area, all wound outwards; the primitive has 512', () => {
  const { positions, indices } = buildShieldWedgeGeometry();
  assert.equal(indices.length / 3, 2 * SHIELD_LATITUDE_BANDS * SHIELD_LONGITUDE_BANDS - 2 * SHIELD_LONGITUDE_BANDS);
  assert.equal(indices.length / 3, 240);
  const v = (i) => positions.slice(i * 3, i * 3 + 3);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [v(indices[t]), v(indices[t + 1]), v(indices[t + 2])];
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    assert.ok(Math.hypot(...n) > 1e-6, `triangle ${t / 3} has no area`);
    const centre = [a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]];
    assert.ok(n[0] * centre[0] + n[1] * centre[1] + n[2] * centre[2] > 0, `triangle ${t / 3} faces inwards`);
  }
});

test('the wedge is about 37% of the sphere surface', () => {
  const share = 2 * SHIELD_WEDGE_HALF_ANGLE_DEG / 360;
  assert.ok(share > 0.36 && share < 0.37);
});

test('the pattern follows the world normal, so turning the mesh does not turn it', () => {
  const fs = stripComments(SHIELD_FS);
  const vs = stripComments(SHIELD_VS);
  assert.equal(uses(fs, 'vNormalObj'), 0);
  assert.equal(uses(vs, 'vNormalObj'), 0);
  assert.ok(fs.includes('vec2 hexUV = N.xz * HEX_SCALE + vAnim.xy;'));
  assert.ok(fs.includes('vec3 N = normalize(vNormalW);'));
  assert.ok(vs.includes('vNormalW = normalize(matrix_normal * aNormal);'));
  // The cone test reads world-space offsets and a world-space facing.
  assert.ok(vs.includes('vOffsetXZ = posW.xz - matrix_model[3].xz;'));
});

async function headlessApp() {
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
  options.componentSystems = [pc.RenderComponentSystem, pc.LightComponentSystem];
  options.resourceHandlers = [];
  app.init(options);
  return { pc, app };
}

function shieldedPlayer(id, x, angle) {
  // 0.5s into the active second: the cone is fully open.
  return {
    id, x, y: -0.2, z: 1, angle, health: 100,
    cooldown: 0, dashCooldown: 0, shieldCooldown: 6.5, slashCooldown: 0,
  };
}

test('both shields draw one shared wedge, turned to the facing of their player', async () => {
  const { pc, app } = await headlessApp();
  const physics = new Physics(app);
  const world = new pc.Vec3();

  // Infinity stands for a broken angle: both the mesh and the cone face +Z then.
  for (const angle of [0, 0.7, Math.PI / 2, -2.5, Math.PI, Infinity]) {
    physics.applySnapshot([shieldedPlayer(1, -2, angle), shieldedPlayer(2, 2, -angle)], []);
    physics.updateAllShields(1 / 60);

    for (const [id, sign] of [[1, 1], [2, -1]]) {
      const sd = physics._playerShields.get(id);
      assert.equal(sd.entity.enabled, true);
      const instances = sd.entity.render.meshInstances;
      assert.equal(instances.length, 1);
      assert.equal(instances[0].mesh, physics._shieldMesh);
      assert.equal(instances[0].material, sd.mat);
      assert.equal(instances[0].castShadow, false);

      // The middle of the wedge is the mesh's -Z axis.
      sd.entity.getWorldTransform().transformVector(new pc.Vec3(0, 0, -1), world);
      const len = world.length();
      assert.ok(Math.abs(len - 1.4) < 1e-5, 'the shield keeps its 1.4 scale');
      assert.ok(Math.abs(world.x / len - facingDirX(sign * angle)) < 1e-5);
      assert.ok(Math.abs(world.z / len - facingDirZ(sign * angle)) < 1e-5);
      assert.ok(Math.abs(world.y) < 1e-6);
      // The same direction the shader's cone opens in.
      assert.ok(Math.abs(sd.facing[0] - world.x / len) < 1e-5);
      assert.ok(Math.abs(sd.facing[1] - world.z / len) < 1e-5);

      // Blended draws sort by this centre: it must stay on the player.
      const centre = instances[0].aabb.center;
      assert.ok(Math.abs(centre.x - sign * -2) < 1e-5);
      assert.ok(Math.abs(centre.y - -0.2) < 1e-5);
      assert.ok(Math.abs(centre.z - 1) < 1e-5);
      // And the box holds the whole 0.7 radius sphere, for culling.
      const half = instances[0].aabb.halfExtents;
      assert.ok(half.x >= 0.7 - 1e-5 && half.y >= 0.7 - 1e-5 && half.z >= 0.7 - 1e-5);
    }
  }
});

test('the wedge mesh holds positions and normals only, and outlives a shield', async () => {
  const { pc, app } = await headlessApp();
  const physics = new Physics(app);
  physics.applySnapshot([shieldedPlayer(1, -2, 0), shieldedPlayer(2, 2, 0)], []);
  const mesh = physics._shieldMesh;
  assert.equal(mesh.primitive[0].type, pc.PRIMITIVE_TRIANGLES);
  assert.equal(mesh.primitive[0].indexed, true);
  assert.equal(mesh.primitive[0].count, 240 * 3);
  assert.equal(mesh.vertexBuffer.numVertices, 153);
  assert.deepEqual(mesh.vertexBuffer.format.elements.map((e) => e.name), [pc.SEMANTIC_POSITION, pc.SEMANTIC_NORMAL]);

  // Player 2 leaves: its shield goes, the shared mesh stays for player 1.
  physics.applySnapshot([shieldedPlayer(1, -2, 0)], []);
  assert.equal(physics._playerShields.has(2), false);
  assert.ok(mesh.vertexBuffer, 'the shared mesh was freed with one shield');
  // Leaving the room destroys the last shield too; the mesh is kept for the next room.
  physics.cleanupPlayerEntities();
  assert.equal(physics._playerShields.size, 0);
  assert.ok(mesh.vertexBuffer);
  physics.applySnapshot([shieldedPlayer(1, -2, 0)], []);
  assert.equal(physics._playerShields.get(1).entity.render.meshInstances[0].mesh, mesh);
});

test('shields.js no longer draws the full sphere primitive', () => {
  assert.doesNotMatch(SHIELDS_SRC, /type: 'sphere'/);
  assert.match(SHIELDS_SRC, /setEulerAngles\(0, facingYawDeg\(angle\), 0\)/);
});
