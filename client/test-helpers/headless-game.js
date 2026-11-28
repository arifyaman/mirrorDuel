// The real scene, post-processing and effects on the engine's null device,
// with every draw call counted by the render pass it belongs to.
// Used by the frame budget test and by scripts/frame-bench.js.
// Lives outside test/ so the Node test runner does not pick it up as a test file.
//
// The null device runs the whole engine frame (culling, sorting, light
// clustering, shadow, pre-pass, forward and post-processing passes) and stops
// only at the GPU calls, so the draw counts are the ones a browser makes, and
// the time measured around a frame is the engine and game JavaScript alone.

import { Scene } from '../src/scene.js';
import { Physics } from '../src/physics/index.js';
import { QUALITY_PRESETS } from '../src/quality.js';
import { TICK_DT } from '../src/sim-clock.js';
import { fakeDocument, fakeElement } from './fake-dom.js';

export const FRAME_DT = 1 / 60;

// The shipped map has 12 blocking tiles; this is a 12 tile stand-in (the
// obstacles are one draw call per pass whatever the layout).
function obstacleGrid() {
  const grid = new Array(400).fill(false);
  for (let col = 4; col < 16; col++) grid[5 * 20 + col] = true;
  return grid;
}

export async function createHeadlessGame(qualityName = 'high', width = 1920, height = 1080) {
  const pc = await import('playcanvas');
  const canvas = {
    width,
    height,
    style: {},
    getBoundingClientRect: () => ({ width, height }),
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
  scene.createObstacles(obstacleGrid(), 20, 20);
  scene.applyPostProcessing();
  const physics = new Physics(app);
  physics.quality = quality;

  // Draw calls of the frame being rendered, by render pass name.
  let passName = 'none';
  let draws = {};
  const startRenderPass = device.startRenderPass.bind(device);
  device.startRenderPass = (pass) => {
    passName = pass.name;
    return startRenderPass(pass);
  };
  const draw = device.draw.bind(device);
  device.draw = (...args) => {
    draws[passName] = (draws[passName] || 0) + 1;
    draw(...args);
    // The WebGL device drops its bound vertex buffers after every draw; the
    // null device's draw() does nothing, so the list would grow by one entry
    // per draw call for as long as the app runs.
    device.clearVertexBuffer();
  };

  const game = {
    pc, app, scene, physics, quality,
    tick: 0,
    // One game frame the way game.js runs it: a snapshot, then the per-frame
    // updates, then the render. Returns the draw calls by pass name.
    frame(players, projectiles) {
      game.tick++;
      physics.clock.sync(game.tick);
      physics.clock.advance(FRAME_DT);
      physics.applySnapshot(players, projectiles);
      if (game.ui) game.ui.update(players, HUD_COOLDOWNS, HUD_COOLDOWN_MAX, 1, HUD_NAMES);
      physics.updateEffects(FRAME_DT);
      scene.updateCamera(FRAME_DT);
      physics.updateAllShields(FRAME_DT);
      physics.updateProjectiles();
      draws = {};
      app.render();
      app.fire('frameend');
      return draws;
    },
    // Enabled lights in the scene (the sun, the players and the fireballs).
    lights() {
      return app.root.findComponents('light').filter((light) => light.enabled && light.entity.enabled).length;
    },
  };
  return game;
}

// What game.js hands to ui.update() besides the players. The HUD rings are
// DOM only, so their values do not matter to the frame.
const HUD_COOLDOWNS = [0, 0, 0];
const HUD_COOLDOWN_MAX = [3, 7, 7];
const HUD_NAMES = [undefined, 'one', 'two'];

// Adds the real UI of ui.js to a headless game, with player 1 as the local
// player: the health bars of both players and the four cooldown bars of the
// local one are world-space boxes, so they are part of the rendered frame.
// The HUD, the labels and the overlays go to a fake DOM. The engine hooks
// page events when a document exists, so the document is installed only now,
// after the app has been built.
export async function addHeadlessUi(game) {
  const doc = fakeDocument();
  doc.createElementNS = (_ns, tag) => fakeElement(tag);
  const createElement = doc.createElement;
  doc.createElement = (tag) => Object.assign(createElement(tag), { remove() {} });
  globalThis.document = doc;
  const { UI } = await import('../src/ui.js');
  game.ui = new UI(game.app, 2 * Math.PI * 32, game.scene.cameraComponent);
  return game.ui;
}

export function snapshotPlayer(id, x, z = 0, extra = {}) {
  return {
    id, x, y: -0.2, z, angle: 0, health: 100,
    cooldown: 0, dashCooldown: 0, shieldCooldown: 0, slashCooldown: 0, ...extra,
  };
}

export function totalDraws(draws) {
  let total = 0;
  for (const name in draws) total += draws[name];
  return total;
}

// Both players standing at their spawn points, nothing else going on.
export function idleFrame(game) {
  return game.frame([snapshotPlayer(1, -2), snapshotPlayer(2, 2)], []);
}

// Seconds a fireball flies: its reach over its speed, in whole frames.
const SHOT_SPEED = 13.5;
const SHOT_REACH = 8;
const SHOT_FRAMES = Math.floor(SHOT_REACH / SHOT_SPEED / TICK_DT);
const DASH_FRAMES = 20;
const DASH_STEP = 0.3; // world units per snapshot, above the dash ghost threshold

// A fight far busier than the cooldowns allow, as an upper bound: each player
// always has a fireball in the air (a new one the frame the last one ends)
// and player 2 dashes back and forth without a pause.
export function fightFrame(game, i) {
  const leg = i % (2 * DASH_FRAMES);
  const dashX = leg < DASH_FRAMES ? leg * DASH_STEP : (2 * DASH_FRAMES - leg) * DASH_STEP;
  const players = [snapshotPlayer(1, -2), snapshotPlayer(2, 2 + dashX, 3)];
  const shot = (ownerId, offset, startX, dirX) => {
    const age = (i + offset) % SHOT_FRAMES;
    return {
      id: ownerId + 2 * (Math.floor((i + offset) / SHOT_FRAMES) % 100),
      ownerId,
      spawnTick: (game.tick + 1 - age) & 0xffff,
      startX, y: -0.2, startZ: ownerId, dirX, dirZ: 0,
      speed: SHOT_SPEED, maxReach: SHOT_REACH,
    };
  };
  return game.frame(players, [shot(1, 0, -4, 1), shot(2, SHOT_FRAMES >> 1, 4, -1)]);
}
