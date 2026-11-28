// Fireball rigs (core, aura, light) are reused from shot to shot instead of
// being built and destroyed. Checked against the engine on its null device:
// what a parked rig leaves in the scene, and that a reused rig looks exactly
// like a freshly built one for its new owner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Physics } from '../src/physics/index.js';
import { QUALITY_PRESETS } from '../src/quality.js';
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
  options.componentSystems = [pc.RenderComponentSystem, pc.LightComponentSystem, pc.CameraComponentSystem];
  options.resourceHandlers = [];
  app.init(options);
  const camera = new pc.Entity('camera');
  camera.addComponent('camera');
  camera.setPosition(0, 10, 16);
  camera.lookAt(0, 0, 0);
  app.root.addChild(camera);
  return { pc, app };
}

function shot(id, ownerId, startX = 0) {
  return {
    id, ownerId, spawnTick: 0, startX, y: -0.2, startZ: 1,
    dirX: 1, dirZ: 0, speed: 13.5, maxReach: 8,
  };
}

const rigs = (app) => app.root.children.filter((e) => e.name === 'proj');
const close = (a, b) => Math.abs(a - b) < 1e-6;

// What a rig shows: per-instance core colours, aura material, light colour.
function look(physics, id) {
  const data = physics.projectileEntities.get(id);
  const aura = data.entity.children.find((e) => e.name === 'projAura');
  const light = data.entity.children.find((e) => e.name === 'projLight');
  return {
    entity: data.entity,
    core: data.core.getParameter('uColorCore').data,
    edge: data.core.getParameter('uColorEdge').data,
    time: data.core.getParameter('uTime').data,
    seed: data.core.getParameter('uSeed').data,
    auraMaterial: aura.render.meshInstances[0].material,
    light: light ? light.light : null,
    lightColor: light ? light.light.color.clone() : null,
  };
}

test('a fireball that ends is parked disabled and the next shot reuses it', async () => {
  const { app } = await headlessApp();
  const physics = new Physics(app);
  physics.applySnapshot([], [shot(1, 1)]);
  assert.equal(rigs(app).length, 1);
  const first = look(physics, 1).entity;
  assert.equal(first.enabled, true);

  physics.applySnapshot([], []);
  assert.equal(physics.projectileEntities.size, 0);
  assert.equal(first.enabled, false);
  assert.equal(physics._fireballPool.idle, 1);

  physics.applySnapshot([], [shot(2, 1, 3)]);
  const second = look(physics, 2).entity;
  assert.equal(second, first, 'the parked rig is used again');
  assert.equal(second.enabled, true);
  assert.equal(rigs(app).length, 1, 'nothing new was built');
  assert.equal(physics._fireballPool.idle, 0);
  const pos = second.getPosition();
  assert.ok(close(pos.x, 3) && close(pos.y, -0.2) && close(pos.z, 1), 'placed at the new start');
});

// Mesh instances of a rig that the last rendered frame put in a draw list.
function drawn(rig) {
  let count = 0;
  for (const render of rig.findComponents('render')) {
    for (const mi of render.meshInstances) if (mi.visibleThisFrame) count++;
  }
  return count;
}

test('a parked rig draws nothing and lights nothing', async () => {
  const { app } = await headlessApp();
  const physics = new Physics(app);
  app.render();
  const idleLights = app.stats.scene.lights;

  physics.applySnapshot([], [shot(1, 1)]);
  const rig = rigs(app)[0];
  app.render();
  assert.equal(app.stats.scene.lights, idleLights + 1);
  assert.equal(drawn(rig), 2, 'core and aura');

  physics.applySnapshot([], []);
  assert.equal(rig.enabled, false);
  // Culling only ever sets the flag, so clear it by hand before the next frame.
  for (const render of rig.findComponents('render')) {
    for (const mi of render.meshInstances) mi.visibleThisFrame = false;
  }
  app.render();
  assert.equal(app.stats.scene.lights, idleLights, 'the parked light is out of the scene');
  assert.equal(drawn(rig), 0);

  physics.applySnapshot([], [shot(2, 2)]);
  app.render();
  assert.equal(app.stats.scene.lights, idleLights + 1, 'and back with the next shot');
  assert.equal(drawn(rig), 2);
});

test('a reused rig takes the colours of its new owner and a fresh flicker phase', async () => {
  const { app } = await headlessApp();

  // Reference: a rig built for player 2 that was never anyone else's.
  const fresh = new Physics(app);
  fresh.applySnapshot([], [shot(1, 2)]);
  const want = look(fresh, 1);
  assert.deepEqual(want.core, PLAYER_PALETTE[2].fireCore);
  assert.deepEqual(want.edge, PLAYER_PALETTE[2].fireEdge);

  const physics = new Physics(app);
  physics.applySnapshot([], [shot(1, 1)]);
  const before = look(physics, 1);
  assert.deepEqual(before.core, PLAYER_PALETTE[1].fireCore);
  physics.projectileEntities.get(1).core.setParameter('uTime', 0.4);
  physics.applySnapshot([], []);
  physics.applySnapshot([], [shot(2, 2)]);
  const after = look(physics, 2);

  assert.equal(after.entity, before.entity);
  assert.deepEqual(after.core, want.core);
  assert.deepEqual(after.edge, want.edge);
  assert.equal(after.time, 0, 'the flight time starts over');
  assert.notEqual(after.seed, before.seed);
  assert.equal(after.auraMaterial, want.auraMaterial, "player 2's shared aura material");
  assert.notEqual(after.auraMaterial, before.auraMaterial);
  assert.ok(after.lightColor.equals(want.lightColor));
  assert.ok(!after.lightColor.equals(before.lightColor));
  assert.equal(after.light.intensity, want.light.intensity);
  assert.equal(after.light.range, want.light.range);
  assert.equal(after.light.castShadows, false);
});

test('two fireballs in flight never share a rig', async () => {
  const { app } = await headlessApp();
  const physics = new Physics(app);
  physics.applySnapshot([], [shot(1, 1), shot(2, 2)]);
  assert.notEqual(look(physics, 1).entity, look(physics, 2).entity);
  physics.applySnapshot([], [shot(2, 2)]);
  physics.applySnapshot([], [shot(2, 2), shot(3, 1)]);
  assert.notEqual(look(physics, 3).entity, look(physics, 2).entity);
  assert.equal(rigs(app).length, 2);
});

test('the pool keeps at most four idle rigs and leaving the room frees them all', async () => {
  const { app } = await headlessApp();
  const physics = new Physics(app);
  physics.applySnapshot([], [1, 2, 3, 4, 5, 6].map((id) => shot(id, 1)));
  assert.equal(rigs(app).length, 6);
  physics.applySnapshot([], []);
  assert.equal(physics._fireballPool.idle, 4);
  assert.equal(rigs(app).length, 4, 'the two that did not fit were destroyed');

  physics.applySnapshot([], [shot(7, 2)]);
  physics.cleanupPlayerEntities();
  assert.equal(physics.projectileEntities.size, 0);
  assert.equal(physics._fireballPool.idle, 0);
  assert.equal(rigs(app).length, 0, 'live and parked rigs are gone');
  assert.equal(app.root.findComponents('light').length, 0);
});

test('a preset without projectile lights builds rigs without one', async () => {
  const { app } = await headlessApp();
  const physics = new Physics(app);
  physics.quality = QUALITY_PRESETS.low;
  physics.applySnapshot([], [shot(1, 1)]);
  physics.applySnapshot([], []);
  physics.applySnapshot([], [shot(2, 2)]);
  assert.equal(look(physics, 2).light, null);
  assert.equal(app.root.findComponents('light').length, 0);
});
