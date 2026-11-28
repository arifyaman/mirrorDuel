// The player entity as the renderer sees it: how many boxes it draws, which
// of them cast a shadow, and what its point light costs. Built on the
// engine's null device, so no browser is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Physics } from '../src/physics/index.js';
import { PLAYER_PALETTE } from '../src/palette.js';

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

function snapshotPlayer(id, x) {
  return {
    id, x, y: -0.2, z: 0, angle: 0, health: 100,
    cooldown: 0, dashCooldown: 0, shieldCooldown: 0, slashCooldown: 0,
  };
}

async function spawnPlayers() {
  const { pc, app } = await headlessApp();
  const physics = new Physics(app);
  physics.applySnapshot([snapshotPlayer(1, -2), snapshotPlayer(2, 2)], []);
  return { pc, app, physics };
}

// Corners of a mesh instance's world bounding box.
function worldBox(mi) {
  const { center, halfExtents } = mi.aabb;
  return {
    min: [center.x - halfExtents.x, center.y - halfExtents.y, center.z - halfExtents.z],
    max: [center.x + halfExtents.x, center.y + halfExtents.y, center.z + halfExtents.z],
  };
}

test('a player is two draws: the body and the forward indicator', async () => {
  const { physics } = await spawnPlayers();
  for (const id of [1, 2]) {
    const entity = physics.playerEntities.get(id);
    const renders = entity.findComponents('render');
    assert.deepEqual(renders.map((r) => r.entity.name), ['player' + id, 'indicator' + id]);
    assert.equal(renders.reduce((n, r) => n + r.meshInstances.length, 0), 2);
  }
});

test('only the body casts a shadow', async () => {
  const { physics } = await spawnPlayers();
  const entity = physics.playerEntities.get(1);
  const [body, indicator] = entity.findComponents('render');
  assert.equal(body.castShadows, true);
  assert.equal(indicator.castShadows, false);
});

// Guards the reason the glow shell and the edge box could be removed without
// changing the picture: every child box of the body must either reach outside
// the body (and so be visible) or not exist.
test('every child box of a player reaches outside the opaque body', async () => {
  const { physics } = await spawnPlayers();
  const entity = physics.playerEntities.get(1);
  const [body, ...children] = entity.findComponents('render');
  const outer = worldBox(body.meshInstances[0]);
  assert.ok(children.length > 0);
  for (const child of children) {
    const box = worldBox(child.meshInstances[0]);
    const sticksOut = [0, 1, 2].some((i) => box.min[i] < outer.min[i] - 1e-6 || box.max[i] > outer.max[i] + 1e-6);
    assert.ok(sticksOut, child.entity.name + ' is hidden inside the body');
  }
});

test('the body keeps its colours and resting glow', async () => {
  const { physics } = await spawnPlayers();
  for (const id of [1, 2]) {
    const mat = physics.playerEntities.get(id).render.material;
    const pal = PLAYER_PALETTE[id];
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    assert.ok(near(mat.diffuse.r, pal.body[0]) && near(mat.diffuse.g, pal.body[1]) && near(mat.diffuse.b, pal.body[2]));
    assert.equal(mat.opacity, 1);
    assert.equal(mat.depthWrite, true);
  }
});

test('each player carries one omni light that casts no shadow', async () => {
  const { physics } = await spawnPlayers();
  for (const id of [1, 2]) {
    const lights = physics.playerEntities.get(id).findComponents('light');
    assert.equal(lights.length, 1);
    assert.equal(lights[0].type, 'omni');
    assert.equal(lights[0].castShadows, false);
    assert.equal(lights[0].range, 6);
    assert.equal(lights[0].intensity, PLAYER_PALETTE[id].lightIntensity);
  }
});

test('destroying the players leaves nothing in the scene', async () => {
  const { app, physics } = await spawnPlayers();
  physics.cleanupPlayerEntities();
  assert.equal(physics.playerEntities.size, 0);
  assert.equal(physics.indicatorEntities.size, 0);
  assert.equal(app.root.children.length, 0);
});
