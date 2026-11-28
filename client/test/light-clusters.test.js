// The clustered lighting settings, checked against the engine itself on its
// null device: how much cluster data a frame clears and uploads, and that no
// light of a worst-case fight is left out of a cell.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MAX_LIGHTS_PER_CELL, clusterTextureBytes, applyLightClusterSettings,
} from '../src/light-clusters.js';
import { Physics } from '../src/physics/index.js';

const ENGINE_DEFAULT_LIGHTS_PER_CELL = 255;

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

function snapshotPlayer(id, x) {
  return {
    id, x, y: -0.2, z: 0, angle: 0, health: 100,
    cooldown: 0, dashCooldown: 0, shieldCooldown: 0, slashCooldown: 0,
  };
}

function addOmni(pc, app, x, z, range) {
  const light = new pc.Entity('omni');
  light.addComponent('light', { type: 'omni', range });
  light.setPosition(x, 0, z);
  app.root.addChild(light);
}

// The cluster data of the frame just rendered.
function renderedClusters(app) {
  app.render();
  const allocated = app.renderer.worldClustersAllocator._allocated;
  assert.equal(allocated.length, 1, 'one set of light clusters per frame');
  return allocated[0];
}

test('the engine default is what the settings replace', async () => {
  const { app } = await headlessApp();
  const lighting = app.scene.lighting;
  assert.equal(lighting.maxLightsPerCell, ENGINE_DEFAULT_LIGHTS_PER_CELL);
  assert.equal(lighting.shadowsEnabled, true);
  assert.equal(lighting.cookiesEnabled, false);
  assert.equal(lighting.areaLightsEnabled, false);
});

test('the settings shrink the per-frame cluster upload and drop the unused shadow atlas code', async () => {
  const { app } = await headlessApp();
  new Physics(app).applySnapshot([snapshotPlayer(1, -2), snapshotPlayer(2, 2)], []);
  const lighting = app.scene.lighting;

  const before = renderedClusters(app);
  assert.equal(before.clusters.length, clusterTextureBytes(lighting.cells, ENGINE_DEFAULT_LIGHTS_PER_CELL));
  assert.equal(before.clusters.length, 76500);

  applyLightClusterSettings(lighting);
  assert.equal(lighting.shadowsEnabled, false);
  const after = renderedClusters(app);
  assert.equal(after.clusters.length, clusterTextureBytes(lighting.cells, MAX_LIGHTS_PER_CELL));
  assert.equal(after.clusters.length, 4800);
  const texture = after.clusterTexture;
  assert.ok(texture.width * texture.height >= after.clusters.length);
  assert.ok(texture.width * texture.height < 76500 / 10);
  // Both player lights are still clustered (slot 0 is the engine's "no light").
  assert.equal(after._usedLights.length, 3);
});

test('no player light casts a shadow, so the clustered shadow code has nothing to draw', async () => {
  const { app } = await headlessApp();
  new Physics(app).applySnapshot([snapshotPlayer(1, -2), snapshotPlayer(2, 2)], []);
  const lights = app.root.findComponents('light');
  assert.equal(lights.length, 2);
  for (const light of lights) assert.equal(light.castShadows, false);
});

test('twelve fireballs on one spot next to both players still fit in every cell', async () => {
  const { pc, app } = await headlessApp();
  applyLightClusterSettings(app.scene.lighting);
  // Both players and twelve fireball lights (range 1.2) at the same place:
  // every one of the 14 lights overlaps the same cells. The engine only
  // clusters lights for a layer that has something to draw, hence the box.
  const box = new pc.Entity('box');
  box.addComponent('render', { type: 'box' });
  app.root.addChild(box);
  addOmni(pc, app, 0, 0, 6);
  addOmni(pc, app, 0.5, 0, 6);
  for (let i = 0; i < 12; i++) addOmni(pc, app, 0.2, 0.1, 1.2);
  const clusters = renderedClusters(app);
  assert.equal(clusters._usedLights.length, 15);
  let fullest = 0;
  for (const count of clusters.counts) fullest = Math.max(fullest, count);
  assert.equal(fullest, 14, 'all 14 lights are kept in the cell they share');
  assert.ok(fullest <= MAX_LIGHTS_PER_CELL);
});

test('the fireball light does not cast a shadow either', () => {
  const source = readFileSync(new URL('../src/physics/projectiles.js', import.meta.url), 'utf8');
  const start = source.indexOf("addComponent('light'");
  assert.ok(start > 0);
  const block = source.slice(start, source.indexOf('});', start));
  assert.ok(!/castShadows:\s*true/.test(block));
});

test('scene.js applies the settings', () => {
  const source = readFileSync(new URL('../src/scene.js', import.meta.url), 'utf8');
  assert.ok(source.includes('applyLightClusterSettings(this.app.scene.lighting)'));
});

// The fragment shader the engine generates for a lit box under the sun and one
// omni light, as text (the null device does not compile it).
async function forwardFragmentShader(applySettings) {
  const { pc, app } = await headlessApp();
  if (applySettings) applyLightClusterSettings(app.scene.lighting);
  const box = new pc.Entity('box');
  box.addComponent('render', { type: 'box' });
  app.root.addChild(box);
  const sun = new pc.Entity('sun');
  sun.addComponent('light', { type: 'directional', castShadows: true });
  app.root.addChild(sun);
  addOmni(pc, app, 0, 0, 6);
  app.render();
  const shaders = [...box.render.meshInstances[0]._shaderCache.values()]
    .filter(Boolean)
    .map((instance) => instance.shader);
  const forward = shaders.find((shader) => shader && shader.name.includes('forward'));
  assert.ok(forward, 'the box has a forward pass shader');
  return forward.definition.fshader;
}

function samplerCount(source) {
  return (source.match(/uniform[^;]*sampler[^;]*;/g) || []).length;
}

test('lit shaders lose the omni shadow atlas but keep the sun shadow', async () => {
  const before = await forwardFragmentShader(false);
  const after = await forwardFragmentShader(true);
  assert.ok(before.includes('shadowAtlasTexture'));
  assert.ok(!after.includes('shadowAtlasTexture'));
  assert.equal(samplerCount(before) - samplerCount(after), 1);
  assert.ok(after.length < before.length);
  // The directional shadow lookup is untouched.
  const sunShadow = /getShadow\w*\(/g;
  assert.ok(after.match(sunShadow).length > 0);
  assert.ok(after.includes('addClusteredLights'));
});
