// The default look, pinned on the engine's null device with the real scene:
// the sun, the ambient light, the camera, the post-processing and what casts
// a shadow on the default preset. The FPS pass (ROADMAP-FPS.md) is allowed to
// change exactly one of these numbers, the shadow map size (2048 -> 1024);
// anything else that moves here is a change of the look and has to be meant.
// The values are the ones in the tree when this test was written (iteration
// 21 of the pass), read from the code; they were not compared with the
// commit before the pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHeadlessGame, idleFrame } from '../test-helpers/headless-game.js';
import { DEFAULT_QUALITY } from '../src/quality.js';

async function defaultGame() {
  const game = await createHeadlessGame(DEFAULT_QUALITY);
  for (let i = 0; i < 3; i++) idleFrame(game);
  return game;
}

function rgb(color) {
  return [color.r, color.g, color.b].map((v) => Math.round(v * 1000) / 1000);
}

function liveRenders(app) {
  return app.root.findComponents('render').filter((c) => c.enabled && c.entity.enabled);
}

test('the sun is the light the game shipped with, with a 1024 shadow map', async () => {
  const { app, pc } = await defaultGame();
  const sun = app.root.findByName('sun').light;
  assert.equal(sun.type, 'directional');
  assert.deepEqual(rgb(sun.color), [0.9, 0.9, 1]);
  assert.equal(sun.intensity, 0.8);
  assert.equal(sun.castShadows, true);
  assert.equal(sun.shadowType, pc.SHADOW_PCF3_32F);
  assert.equal(sun.shadowResolution, 1024);
  assert.equal(sun.shadowDistance, 30);
  assert.equal(sun.shadowBias, 0.05);
  assert.equal(sun.normalOffsetBias, 0.05);
  assert.equal(sun.numCascades, 1);
  const angles = sun.entity.getEulerAngles();
  assert.ok(Math.abs(angles.x - 55) < 1e-4 && Math.abs(angles.y - 30) < 1e-4 && Math.abs(angles.z) < 1e-4);
});

test('ambient light, background and camera are unchanged', async () => {
  const { app, scene } = await defaultGame();
  assert.deepEqual(rgb(app.scene.ambientLight), [0.15, 0.16, 0.2]);
  const camera = scene.cameraComponent;
  assert.deepEqual(rgb(camera.clearColor), [0.03, 0.03, 0.04]);
  assert.equal(camera.fov, 45);
  assert.deepEqual(scene.cameraOffset, { x: 0, y: 10, z: 16 });
});

test('post-processing: ACES, TAA with jitter 1, bloom 0.1 at full size, nothing else', async () => {
  const { scene, pc } = await defaultGame();
  const frame = scene.cameraFrame;
  assert.equal(frame.rendering.toneMapping, pc.TONEMAP_ACES);
  assert.equal(frame.rendering.renderTargetScale, 1);
  assert.equal(frame.rendering.samples, 1);
  assert.equal(frame.rendering.sharpness, 0);
  assert.equal(frame.taa.enabled, true);
  assert.equal(frame.taa.jitter, 1);
  assert.equal(frame.bloom.intensity, 0.1);
  assert.equal(frame.bloom.blurLevel, 16);
  assert.equal(frame.grading.enabled, false);
  assert.equal(frame.ssao.type, pc.SSAOTYPE_NONE);
  assert.equal(frame.vignette.intensity, 0);
  assert.equal(frame.fringing.intensity, 0);
  assert.equal(frame.dof.enabled, false);
});

test('the default preset renders at the display size, capped at pixel ratio 1', async () => {
  const { quality } = await defaultGame();
  assert.equal(quality.maxPixelRatio, 1);
});

test('the floor, the obstacles and both player bodies cast the sun shadow, nothing else does', async () => {
  const { app } = await defaultGame();
  const casters = liveRenders(app).filter((c) => c.castShadows).map((c) => c.entity.name).sort();
  assert.deepEqual(casters, ['floor', 'obstacles', 'player1', 'player2']);
});

test('everything in the idle scene receives the sun shadow', async () => {
  const { app } = await defaultGame();
  const renders = liveRenders(app);
  assert.equal(renders.length, 12);
  for (const c of renders) assert.equal(c.receiveShadows, true, c.entity.name);
});

test('the idle scene is 8 opaque meshes and the 4 see-through walls', async () => {
  const { app, pc } = await defaultGame();
  const blended = liveRenders(app)
    .filter((c) => c.meshInstances[0].material.blendType !== pc.BLEND_NONE)
    .map((c) => c.entity.name).sort();
  assert.deepEqual(blended, ['wall0', 'wall1', 'wall2', 'wall3']);
});

test('the static scene keeps its colours', async () => {
  const { app, scene } = await defaultGame();
  const material = (name) => app.root.findByName(name).render.meshInstances[0].material;
  assert.deepEqual(rgb(material('floor').diffuse), [0.12, 0.12, 0.18]);
  assert.deepEqual(rgb(material('grid').diffuse), [0, 0.8, 0.3]);
  assert.deepEqual(rgb(material('grid').emissive), [0, 0.5, 0.2]);
  assert.equal(material('grid').emissiveIntensity, 0.5);
  assert.deepEqual(rgb(material('gridMinor').diffuse), [0, 0.35, 0.15]);
  assert.deepEqual(rgb(material('gridMinor').emissive), [0, 0.2, 0.1]);
  assert.equal(material('gridMinor').emissiveIntensity, 0.3);
  assert.deepEqual(rgb(material('wall0').diffuse), [0.4, 0.4, 0.4]);
  assert.deepEqual(rgb(material('wall0').emissive), [0.3, 0, 0]);
  assert.equal(material('wall0').opacity, 0.25);
  assert.deepEqual(rgb(scene.obstacleMaterial.diffuse), [0.35, 0.35, 0.38]);
});

test('one omni light per player, range 6, linear falloff, no shadow', async () => {
  const { app, pc } = await defaultGame();
  const omnis = app.root.findComponents('light').filter((l) => l.type === 'omni' && l.enabled && l.entity.enabled);
  assert.deepEqual(omnis.map((l) => l.entity.name).sort(), ['pointLight1', 'pointLight2']);
  for (const light of omnis) {
    assert.equal(light.range, 6);
    assert.equal(light.castShadows, false);
    assert.equal(light.falloffMode, pc.LIGHTFALLOFF_LINEAR);
  }
});
