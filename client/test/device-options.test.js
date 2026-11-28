// The WebGL context options of the game canvas, checked against the engine on
// its null device: with the real scene and post-processing of every quality
// preset, nothing that needs a depth buffer is ever drawn into the canvas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GRAPHICS_DEVICE_OPTIONS, canvasBytesPerPixel } from '../src/device-options.js';
import { QUALITY_PRESETS } from '../src/quality.js';
import { Scene } from '../src/scene.js';
import { Physics } from '../src/physics/index.js';

const ENGINE_DEFAULT_OPTIONS = { alpha: true, depth: true, stencil: true };

async function headlessGame(qualityName, deviceOptions) {
  const pc = await import('playcanvas');
  const canvas = {
    width: 640,
    height: 360,
    style: {},
    getBoundingClientRect: () => ({ width: 640, height: 360 }),
    addEventListener() {},
    removeEventListener() {},
  };
  const device = new pc.NullGraphicsDevice(canvas, deviceOptions);
  const app = new pc.AppBase(canvas);
  const options = new pc.AppOptions();
  options.graphicsDevice = device;
  options.componentSystems = [pc.RenderComponentSystem, pc.LightComponentSystem, pc.CameraComponentSystem];
  options.resourceHandlers = [];
  app.init(options);

  const quality = QUALITY_PRESETS[qualityName];
  const scene = new Scene(app, quality);
  scene.applyPostProcessing();
  // A representative fight: a map, both players and a fireball in flight.
  const grid = new Array(400).fill(false);
  grid[0] = grid[1] = grid[210] = true;
  scene.createObstacles(grid, 20, 20);
  const physics = new Physics(app);
  physics.quality = quality;
  physics.applySnapshot(
    [snapshotPlayer(1, -2), snapshotPlayer(2, 2)],
    [{ id: 1, spawnTick: 0, startX: 0, y: 0, startZ: 0, dirX: 1, dirZ: 0, speed: 13.5, maxReach: 8, ownerId: 1 }]
  );
  app.render();
  app.render();
  return { pc, app, device };
}

function snapshotPlayer(id, x) {
  return {
    id, x, y: -0.2, z: 0, angle: 0, health: 100,
    cooldown: 0, dashCooldown: 0, shieldCooldown: 0, slashCooldown: 0,
  };
}

// Render passes of the last frame that write to the canvas (no target of
// their own). Passes that draw nothing themselves have no render target field.
function canvasPasses(app, device) {
  return app.frameGraph.renderPasses.filter(
    (pass) => pass.renderTarget === null || pass.renderTarget === device.backBuffer
  );
}

// Mesh instances a forward pass would draw: everything in its layers.
function meshCount(pass) {
  let count = 0;
  for (const action of pass.renderActions || pass.layerActions || []) {
    count += action.layer.meshInstances.length;
  }
  return count;
}

test('the canvas is opaque and has no depth or stencil buffer', () => {
  assert.deepEqual({ ...GRAPHICS_DEVICE_OPTIONS }, { antialias: false, alpha: false, depth: false, stencil: false });
  // The engine assigns initOptions.xrCompatible into this object, so it
  // must stay extensible: frozen broke the page in WebXR browsers.
  assert.ok(Object.isExtensible(GRAPHICS_DEVICE_OPTIONS));
});

test('the canvas costs half the memory per pixel of the engine default', () => {
  assert.equal(canvasBytesPerPixel(ENGINE_DEFAULT_OPTIONS), 8);
  assert.equal(canvasBytesPerPixel(GRAPHICS_DEVICE_OPTIONS), 4);
  assert.equal(canvasBytesPerPixel({ depth: false, stencil: true }), 8);
});

test('the engine default the options replace asks for alpha, depth and stencil', async () => {
  const { device } = await headlessGame('high', { antialias: false });
  for (const key of Object.keys(ENGINE_DEFAULT_OPTIONS)) {
    assert.equal(device.initOptions[key], ENGINE_DEFAULT_OPTIONS[key], key);
  }
  assert.equal(device.backBuffer.depth, true);
});

test('the engine takes the options: its canvas target has no depth or stencil', async () => {
  const { device } = await headlessGame('high', GRAPHICS_DEVICE_OPTIONS);
  assert.equal(device.initOptions.alpha, false);
  assert.equal(device.backBuffer.depth, false);
  assert.equal(device.backBuffer.stencil, false);
});

for (const qualityName of Object.keys(QUALITY_PRESETS)) {
  test(`${qualityName}: only the compose quad reaches the canvas, the scene is drawn into targets with depth`, async () => {
    const { app, device } = await headlessGame(qualityName, GRAPHICS_DEVICE_OPTIONS);
    const toCanvas = canvasPasses(app, device);
    const names = toCanvas.map((pass) => pass.constructor.name);
    // The compose quad, then the engine's pass for the layers after the scene
    // (the UI layer), which this game puts nothing into.
    assert.deepEqual(names, ['RenderPassCompose', 'RenderPassForward']);
    assert.equal(meshCount(toCanvas[1]), 0, 'nothing is drawn into the canvas with a depth test');

    // The scene itself: one forward pass, into a target that has depth.
    const scenePasses = app.frameGraph.renderPasses.filter(
      (pass) => pass.constructor.name === 'RenderPassForward' && !toCanvas.includes(pass)
    );
    assert.equal(scenePasses.length, 1);
    const target = scenePasses[0].renderTarget;
    assert.ok(target.depth || target.depthBuffer, 'the scene target has a depth buffer');
    assert.ok(meshCount(scenePasses[0]) >= 10, 'the scene meshes are in that pass');
  });
}

test('game.js creates the device with these options', () => {
  const source = readFileSync(new URL('../src/game.js', import.meta.url), 'utf8');
  assert.ok(source.includes('graphicsDeviceOptions: GRAPHICS_DEVICE_OPTIONS'));
});

test('the page behind the canvas is black, so an opaque canvas shows the same picture', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /body\s*\{[^}]*background:\s*#000/);
});
