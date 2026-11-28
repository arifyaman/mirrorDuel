// Slash crescents are reused from slash to slash instead of being built and
// destroyed (physics/slash-rigs.js). Checked against the engine on its null
// device: what a parked crescent leaves in the frame, and that a reused one
// looks exactly like a freshly built one for its new owner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Physics } from '../src/physics/index.js';
import { MAX_IDLE_SLASHES } from '../src/physics/slash-rigs.js';
import { playerPalette } from '../src/palette.js';
import { SLASH_DURATION, slashSweep, slashAlpha } from '../src/slash-timing.js';
import { SLASH_HEIGHT, SLASH_SCALE_X, SLASH_SCALE_Z, slashSpawnX, slashSpawnZ } from '../src/slash-placement.js';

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
  return { pc, app, camera: camera.camera };
}

const FRAME = 1 / 60;
const crescents = (app) => app.root.children.filter((e) => e.name === 'slash');
const close = (a, b) => Math.abs(a - b) < 1e-5;

// Runs the effects until every live slash has ended.
function finishSlashes(physics) {
  for (let t = 0; t <= SLASH_DURATION + FRAME; t += FRAME) physics.updateEffects(FRAME);
  assert.equal(physics._slashes.length, 0);
}

// Everything a slash shows: pose, the two colours and the three animated uniforms.
function look(entity) {
  const mi = entity.render.meshInstances[0];
  const p = entity.getPosition();
  const s = entity.getLocalScale();
  const e = entity.getEulerAngles();
  return {
    position: [p.x, p.y, p.z],
    scale: [s.x, s.y, s.z],
    forward: [entity.forward.x, entity.forward.y, entity.forward.z],
    euler: [e.x, e.y, e.z],
    core: [...mi.getParameter('uColorCore').data],
    edge: [...mi.getParameter('uColorEdge').data],
    time: mi.getParameter('uTime').data,
    sweep: mi.getParameter('uSweep').data,
    alpha: mi.getParameter('uAlpha').data,
  };
}

function assertSameLook(a, b) {
  for (const key of ['position', 'scale', 'forward', 'core', 'edge']) {
    assert.equal(a[key].length, b[key].length, key);
    a[key].forEach((v, i) => assert.ok(close(v, b[key][i]), `${key}[${i}]: ${v} vs ${b[key][i]}`));
  }
  for (const key of ['time', 'sweep', 'alpha']) assert.equal(a[key], b[key], key);
}

test('a slash that ends is parked disabled and the next slash reuses it', async () => {
  const { app } = await headlessApp();
  const physics = new Physics(app);
  physics.spawnCrescentSlash(1, 0, 0, 0);
  assert.equal(crescents(app).length, 1);
  const first = physics._slashes[0].entity;
  assert.equal(first.enabled, true);

  finishSlashes(physics);
  assert.equal(first.enabled, false);
  assert.equal(crescents(app).length, 1, 'parked, not destroyed');
  assert.equal(physics._slashPool.idle, 1);

  physics.spawnCrescentSlash(2, 3, -1, 1.2);
  assert.equal(physics._slashes[0].entity, first, 'the parked crescent is used again');
  assert.equal(first.enabled, true);
  assert.equal(crescents(app).length, 1, 'nothing new was built');
  assert.equal(physics._slashPool.idle, 0);
});

test('a parked crescent is not drawn', async () => {
  const { app, camera } = await headlessApp();
  const physics = new Physics(app);
  physics.spawnCrescentSlash(1, 0, 0, 0);
  const meshInstance = physics._slashes[0].meshInstance;
  const visible = () => {
    app.render();
    return app.scene.layers.layerList.some((layer) => {
      const list = layer.getCulledInstances(camera.camera);
      return list.opaque.includes(meshInstance) || list.transparent.includes(meshInstance);
    });
  };
  assert.equal(visible(), true, 'a live slash is in the frame');
  finishSlashes(physics);
  assert.equal(visible(), false, 'a parked one is not');
});

test('a reused crescent looks exactly like a freshly built one', async () => {
  // A crescent that was player 1's, mid-fade, somewhere else...
  const reusedApp = await headlessApp();
  const reused = new Physics(reusedApp.app);
  reused.spawnCrescentSlash(1, -4, 2, -2.5);
  for (let i = 0; i < 20; i++) reused.updateEffects(FRAME);
  assert.ok(reused._slashes[0].meshInstance.getParameter('uAlpha').data < 1, 'the first slash is fading');
  finishSlashes(reused);
  reused.spawnCrescentSlash(2, 3, -1, 1.2);
  assert.equal(reused._slashPool.idle, 0, 'the second slash took the parked crescent');

  // ...against one built new for the same slash.
  const freshApp = await headlessApp();
  const fresh = new Physics(freshApp.app);
  fresh.spawnCrescentSlash(2, 3, -1, 1.2);

  const a = look(reused._slashes[0].entity);
  const b = look(fresh._slashes[0].entity);
  assertSameLook(a, b);

  // And both are what the slash asks for.
  const palette = playerPalette(2);
  assert.ok(close(a.position[0], slashSpawnX(3, 1.2)));
  assert.equal(a.position[1], SLASH_HEIGHT);
  assert.ok(close(a.position[2], slashSpawnZ(-1, 1.2)));
  assert.deepEqual(a.scale, [SLASH_SCALE_X, 1, SLASH_SCALE_Z]);
  a.core.forEach((v, i) => assert.ok(close(v, palette.slashCore[i])));
  a.edge.forEach((v, i) => assert.ok(close(v, palette.slashEdge[i])));
  assert.equal(a.time, 0);
  assert.equal(a.sweep, slashSweep(0));
  assert.equal(a.alpha, slashAlpha(0));

  // The reused one then animates like any other.
  reused.updateEffects(FRAME);
  fresh.updateEffects(FRAME);
  assertSameLook(look(reused._slashes[0].entity), look(fresh._slashes[0].entity));
});

test('slashes on screen together never share a crescent', async () => {
  const { app } = await headlessApp();
  const physics = new Physics(app);
  physics.spawnCrescentSlash(1, 0, 0, 0);
  finishSlashes(physics);
  physics.spawnCrescentSlash(1, 0, 0, 0);
  physics.spawnCrescentSlash(2, 1, 0, 3);
  physics.spawnCrescentSlash(1, 0, 0, 0.5);
  const entities = physics._slashes.map((s) => s.entity);
  assert.equal(new Set(entities).size, 3);
  assert.equal(new Set(physics._slashes.map((s) => s.meshInstance)).size, 3);
  for (const entity of entities) assert.equal(entity.enabled, true);
});

test('a long fight keeps building nothing once the pool is warm', async () => {
  const { app } = await headlessApp();
  const physics = new Physics(app);
  // Both players slash every 0.25 seconds (the mirrored cooldown) for 10 seconds.
  let peak = 0;
  for (let frame = 0; frame < 600; frame++) {
    if (frame % 15 === 0) {
      physics.spawnCrescentSlash(1, -1, 0, 0);
      physics.spawnCrescentSlash(2, 1, 0, 3);
    }
    physics.updateEffects(FRAME);
    peak = Math.max(peak, crescents(app).length);
  }
  assert.ok(peak <= MAX_IDLE_SLASHES, `${peak} crescents existed at once, the pool holds ${MAX_IDLE_SLASHES}`);
  assert.equal(crescents(app).length, peak, 'every crescent ever built is still in use or parked');
});

test('more finished slashes than the pool holds are freed, not kept', async () => {
  const { app } = await headlessApp();
  const physics = new Physics(app);
  for (let i = 0; i < MAX_IDLE_SLASHES + 3; i++) physics.spawnCrescentSlash(1, i, 0, 0);
  assert.equal(crescents(app).length, MAX_IDLE_SLASHES + 3);
  finishSlashes(physics);
  assert.equal(physics._slashPool.idle, MAX_IDLE_SLASHES);
  assert.equal(crescents(app).length, MAX_IDLE_SLASHES);
});

test('leaving the room leaves no crescent behind, live or parked', async () => {
  const { app } = await headlessApp();
  const physics = new Physics(app);
  physics.spawnCrescentSlash(1, 0, 0, 0);
  finishSlashes(physics);
  physics.spawnCrescentSlash(1, 0, 0, 0);
  physics.spawnCrescentSlash(2, 1, 0, 3);
  assert.equal(crescents(app).length, 2);

  physics.cleanupPlayerEntities();
  assert.equal(crescents(app).length, 0);
  assert.equal(physics._slashes.length, 0);
  assert.equal(physics._slashPool.idle, 0);

  // The shared mesh survives, so the next room's first slash still draws.
  physics.spawnCrescentSlash(1, 0, 0, 0);
  const mesh = physics._slashes[0].meshInstance.mesh;
  assert.equal(mesh, physics._crescentMesh);
  assert.ok(mesh.vertexBuffer, 'the crescent mesh still has its buffers');
});
