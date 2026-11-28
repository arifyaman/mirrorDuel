// The brightness that stands in for the bloom pass on the presets without it
// (bloom-brightness.js), checked against the engine on its null device.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bloomLevels, bloomGain, referenceSizeScale, BLOOM_BLUR_LEVEL } from '../src/bloom-brightness.js';
import { QUALITY_PRESETS } from '../src/quality.js';
import { createHeadlessGame, idleFrame } from '../test-helpers/headless-game.js';

const SIZES = [[1920, 1080], [1280, 720], [3840, 2160], [1366, 768], [800, 1200], [2560, 1080], [640, 360]];

async function settled(qualityName, width, height) {
  const game = await createHeadlessGame(qualityName, width, height);
  for (let i = 0; i < 3; i++) idleFrame(game);
  const camera = game.scene.cameraFrame.renderPassCamera;
  return { game, compose: camera.composePass, bloom: camera.bloomPass };
}

test('bloom levels by render size', () => {
  assert.equal(bloomLevels(1920, 1080), 9);
  assert.equal(bloomLevels(1280, 720), 8);
  assert.equal(bloomLevels(3840, 2160), 10);
  assert.equal(bloomLevels(1080, 1920), 9, 'the shorter side counts');
  assert.equal(bloomLevels(1920, 1080, 4), 4, 'capped by the blur level');
});

test('a size too small for a chain, or no size at all, is one level', () => {
  assert.equal(bloomLevels(2, 2), 1);
  assert.equal(bloomLevels(1, 1), 1);
  assert.equal(bloomLevels(0, 0), 1);
  assert.equal(bloomLevels(NaN, 1080), 1);
  assert.equal(bloomLevels(undefined, undefined), 1);
});

test('the level count is the one the engine builds, for every size tried', async () => {
  for (const [width, height] of SIZES) {
    const { game, bloom } = await settled('high', width, height);
    assert.equal(bloom.blurLevel, BLOOM_BLUR_LEVEL);
    assert.equal(bloom.renderTargets.length, bloomLevels(width, height), `${width}x${height}`);
    game.app.destroy();
  }
});

test('bloom gain of an even area', () => {
  assert.ok(Math.abs(bloomGain(0.1, 1920, 1080) - 1.9) < 1e-12);
  assert.ok(Math.abs(bloomGain(0.1, 1280, 720) - 1.8) < 1e-12);
  assert.equal(bloomGain(0, 1920, 1080), 1);
});

test('scale from a preset render size to the reference size in the same window', () => {
  assert.equal(referenceSizeScale(1, 1, 2), 1);
  assert.equal(referenceSizeScale(0.75, 1, 1), 1 / 0.75);
  assert.equal(referenceSizeScale(0.75, 1, 2), 1 / 0.75);
  // Browser zoomed out so far that neither cap applies: both render the same size.
  assert.equal(referenceSizeScale(0.75, 1, 0.5), 1);
  assert.equal(referenceSizeScale(0.75, 1, 0.9), 0.9 / 0.75);
  assert.equal(referenceSizeScale(0.75, 1, undefined), 1 / 0.75);
  assert.equal(referenceSizeScale(0.75, 1, 0), 1 / 0.75);
});

test('high keeps its bloom and has no grading in the compose pass', async () => {
  const { game, compose, bloom } = await settled('high', 1920, 1080);
  assert.ok(bloom, 'the bloom pass exists');
  assert.equal(compose.gradingEnabled, false);
  assert.equal(compose.bloomIntensity, 0.1);
  assert.equal(game.scene.cameraFrame.grading.enabled, false);
  game.app.destroy();
});

test('medium has no bloom pass and multiplies the scene by the bloom gain instead', async () => {
  const { game, compose, bloom } = await settled('medium', 1920, 1080);
  assert.ok(!bloom, 'no bloom pass');
  assert.equal(compose.gradingEnabled, true);
  assert.ok(Math.abs(compose.gradingBrightness - 1.9) < 1e-12);
  // Nothing else of the grading is touched: with these the engine's grading
  // function is a plain multiply by the brightness.
  assert.equal(compose.gradingContrast, 1);
  assert.equal(compose.gradingSaturation, 1);
  const { r, g, b } = compose.gradingTint;
  assert.deepEqual([r, g, b], [1, 1, 1]);
  game.app.destroy();
});

test('low renders at 0.75 of the size and still gets the gain high has in that window', async () => {
  assert.equal(QUALITY_PRESETS.low.maxPixelRatio, 0.75);
  // A 1920x1080 window: low renders 1440x810, where a bloom chain would have
  // 8 levels, but high shows 9 in the same window.
  const { game, compose } = await settled('low', 1440, 810);
  assert.equal(bloomLevels(1440, 810), 8);
  assert.equal(compose.gradingEnabled, true);
  assert.ok(Math.abs(compose.gradingBrightness - 1.9) < 1e-12);
  game.app.destroy();
});

test('the gain follows the canvas size, and a resize that keeps the level count writes nothing', async () => {
  const { game, compose } = await settled('medium', 1920, 1080);
  const device = game.app.graphicsDevice;
  const frame = game.scene.cameraFrame;
  let updates = 0;
  const update = frame.update.bind(frame);
  frame.update = () => { updates++; update(); };

  device.setResolution(1280, 720);
  idleFrame(game);
  assert.ok(Math.abs(compose.gradingBrightness - 1.8) < 1e-12);
  assert.equal(updates, 1);

  device.setResolution(1300, 730);
  idleFrame(game);
  assert.ok(Math.abs(compose.gradingBrightness - 1.8) < 1e-12);
  assert.equal(updates, 1);
  game.app.destroy();
});

test('high does not listen for resizes', async () => {
  const { game } = await settled('high', 1920, 1080);
  let updates = 0;
  const frame = game.scene.cameraFrame;
  const update = frame.update.bind(frame);
  frame.update = () => { updates++; update(); };
  game.app.graphicsDevice.setResolution(1280, 720);
  idleFrame(game);
  assert.equal(updates, 0);
  assert.equal(frame.grading.enabled, false);
  game.app.destroy();
});
