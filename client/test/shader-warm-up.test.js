// The shader warm-up (physics/warm-up.js), checked against the engine on its
// null device with the real scene and post-processing: after it, a whole
// first fight asks the engine for no shader it does not already have, and
// nothing the warm-up draws can be seen or is left behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/scene.js';
import { Physics } from '../src/physics/index.js';
import { WARM_UP_POSITION } from '../src/physics/warm-up.js';
import { QUALITY_PRESETS } from '../src/quality.js';
import { playerPalette } from '../src/palette.js';
import { SHIELD_COOLDOWN, SHIELD_ACTIVE_DURATION } from '../src/game-constants.js';

async function headlessGame(qualityName = 'high') {
  const pc = await import('playcanvas');
  const canvas = {
    width: 640,
    height: 360,
    style: {},
    getBoundingClientRect: () => ({ width: 640, height: 360 }),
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
  const quality = QUALITY_PRESETS[qualityName];
  const scene = new Scene(app, quality);
  scene.applyPostProcessing();
  const physics = new Physics(app);
  physics.quality = quality;
  // Shaders the engine has built so far: it fires this event for every
  // program that was not in its cache.
  let built = 0;
  device.on('shader:generate', () => { built++; });
  const shaderCount = () => built;
  return { pc, app, scene, physics, shaderCount };
}

function player(id, x, extra = {}) {
  return {
    id, x, y: -0.2, z: 0, angle: 0, health: 100,
    cooldown: 0, dashCooldown: 0, shieldCooldown: 0, slashCooldown: 0, ...extra,
  };
}

const FRAME = 1 / 60;

// One game frame the way game.js runs it: effects, shields, projectiles, render.
function frame(app, physics) {
  physics.clock.advance(FRAME);
  physics.updateEffects(FRAME);
  physics.updateAllShields(FRAME);
  physics.updateProjectiles();
  app.render();
}

// Both players are in the room and drawn, so their own shaders exist.
function joinRoom(app, physics) {
  physics.applySnapshot([player(1, -2), player(2, 2)], []);
  frame(app, physics);
  frame(app, physics);
}

// Every effect of a fight, by player 2 so nothing is shared with the warm-up
// by colour: a fireball with its trail and embers, its impact burst, a dash,
// a raised shield, a slash and a death explosion.
function fight(app, physics) {
  const shot = { id: 1, ownerId: 2, spawnTick: 0, startX: 0, y: -0.2, startZ: 1, dirX: 1, dirZ: 0, speed: 13.5, maxReach: 8 };
  const shieldUp = { shieldCooldown: SHIELD_COOLDOWN - SHIELD_ACTIVE_DURATION / 2 };
  physics.clock.sync(0);
  physics.applySnapshot([player(1, -2), player(2, 2, shieldUp)], [shot]);
  for (let i = 0; i < 12; i++) frame(app, physics);
  // The dash: player 2 jumps half a unit between two snapshots.
  physics.applySnapshot([player(1, -2), player(2, 2.5, shieldUp)], [shot]);
  physics.spawnCrescentSlash(2, 2.5, 0, 0);
  frame(app, physics);
  // The fireball is gone (impact burst) and player 1 dies.
  physics.applySnapshot([player(1, -2, { health: 0 }), player(2, 2.5, shieldUp)], []);
  physics.flashPlayer(1);
  physics.createExplosion(-2, -0.2, 0, playerPalette(1).explosion);
  for (let i = 0; i < 6; i++) frame(app, physics);
}

test('without the warm-up a first fight makes the engine build new shaders', async () => {
  const { app, physics, shaderCount } = await headlessGame();
  frame(app, physics);
  joinRoom(app, physics);
  const before = shaderCount();
  fight(app, physics);
  const built = shaderCount() - before;
  // The shield, the fireball core, the slash crescent and the unlit additive
  // material of the aura and the fire particles. The dash ghost and the
  // explosion happen to get the program the boundary walls already use.
  // This is the number recorded in ROADMAP-FPS.md; if the engine or the
  // effects change it, update the roadmap. The next test is the one that
  // matters.
  assert.equal(built, 4);
});

for (const qualityName of Object.keys(QUALITY_PRESETS)) {
  test(`after the warm-up a first fight builds no shader (${qualityName})`, async () => {
    const { app, physics, shaderCount } = await headlessGame(qualityName);
    const finish = physics.warmUpShaders();
    frame(app, physics);
    finish();
    frame(app, physics);
    joinRoom(app, physics);
    const before = shaderCount();
    fight(app, physics);
    assert.equal(shaderCount() - before, 0);
  });
}

test('everything the warm-up draws is in view and behind the floor', async () => {
  const { pc, app, scene, physics } = await headlessGame();
  const existing = new Set(app.root.children);
  physics.warmUpShaders();
  const spawned = app.root.children.filter((e) => !existing.has(e));
  // Fireball, trail puff, dash ghost, 24 explosion particles, slash, shield.
  assert.equal(spawned.length, 29);

  const at = new pc.Vec3(WARM_UP_POSITION.x, WARM_UP_POSITION.y, WARM_UP_POSITION.z);
  for (const entity of spawned) {
    assert.ok(entity.getPosition().distance(at) < 0.5, `${entity.name} is at the warm-up point`);
    assert.equal(entity.enabled, true);
  }

  app.render();
  let drawn = 0;
  for (const entity of spawned) {
    for (const render of entity.findComponents('render')) {
      for (const mi of render.meshInstances) {
        assert.equal(mi.castShadow, false);
        if (mi.visibleThisFrame) drawn++;
      }
    }
  }
  // The fireball is two meshes (core and aura).
  assert.equal(drawn, 30, 'nothing was culled, so every shader was asked for');

  // Hidden: everything exists for one frame, at the start of the app, when
  // the camera is at rest. Checked from there and, with room to spare, from
  // wherever the follow (4 units either way) could take it: the sight line
  // to anything within 2 units of the point crosses the top of the floor
  // (y = -0.475) well inside its 20 x 20 area.
  const floorTop = -0.475;
  const cameras = [scene.cameraNode.getPosition().clone()];
  for (const fx of [-4, 4]) for (const fz of [-4, 4]) cameras.push(new pc.Vec3(fx, 10, 16 + fz));
  for (const cam of cameras) {
    for (const dx of [-2, 0, 2]) for (const dy of [-2, 0, 2]) for (const dz of [-2, 0, 2]) {
      const p = new pc.Vec3(at.x + dx, at.y + dy, at.z + dz);
      const t = (cam.y - floorTop) / (cam.y - p.y);
      assert.ok(t > 0 && t < 1, 'the floor is between the camera and the point');
      const hitX = cam.x + (p.x - cam.x) * t;
      const hitZ = cam.z + (p.z - cam.z) * t;
      assert.ok(Math.abs(hitX) < 9 && Math.abs(hitZ) < 9, `sight line crosses the floor at ${hitX}, ${hitZ}`);
    }
  }
});

test('the warm-up leaves nothing in the scene but pooled pieces', async () => {
  const { app, physics } = await headlessGame();
  app.render();
  const idleLights = app.stats.scene.lights;
  const existing = new Set(app.root.children);

  const finish = physics.warmUpShaders();
  frame(app, physics);
  assert.equal(app.stats.scene.lights, idleLights + 1, 'the fireball light, 4.5 units under the floor');
  finish();
  finish(); // harmless when called twice
  // The timed effects are retired by the update of the very next frame.
  physics.updateEffects(FRAME);
  assert.equal(physics._explosions.length + physics._slashes.length + physics._dashTrails.length + physics._fireTrails.length, 0);
  app.render();

  assert.equal(app.stats.scene.lights, idleLights);
  const left = app.root.children.filter((e) => !existing.has(e));
  assert.deepEqual(left.map((e) => e.name).sort(), ['dashGhost', 'fireTrail', 'proj']);
  for (const entity of left) assert.equal(entity.enabled, false);
  assert.equal(physics._fireballPool.idle, 1);
  assert.equal(physics._fireTrailPool.idle, 1);
  assert.equal(physics._dashGhostPool.idle, 1);
  assert.equal(physics._playerShields.size, 0);

  // The explosion took its material with it; the shared ones stay.
  assert.equal(left.length, 3);

  // Leaving a room frees the pooled pieces like any others.
  physics.cleanupPlayerEntities();
  assert.equal(app.root.children.filter((e) => !existing.has(e)).length, 0);
});

test('leaving the room before the warm-up is finished breaks nothing', async () => {
  const { app, physics } = await headlessGame();
  const existing = new Set(app.root.children);
  const finish = physics.warmUpShaders();
  physics.cleanupPlayerEntities();
  finish();
  frame(app, physics);
  const left = app.root.children.filter((e) => !existing.has(e));
  // Only the fireball rig, parked in the pool that was emptied before it.
  assert.deepEqual(left.map((e) => e.name), ['proj']);
  assert.equal(left[0].enabled, false);
  assert.equal(physics._fireballPool.idle, 1);
});
