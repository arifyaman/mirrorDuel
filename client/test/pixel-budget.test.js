// The render pixel budget of the presets below the default (pixel-budget.js):
// the maths, the canvas size the engine really makes of it, and the wiring in
// game.js and scene.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PIXEL_BUDGET, budgetPixelRatio } from '../src/pixel-budget.js';
import { QUALITY_PRESETS, DEFAULT_QUALITY } from '../src/quality.js';
import { createHeadlessGame, idleFrame } from '../test-helpers/headless-game.js';

// Window sizes in CSS pixels, small to large, wide and tall.
const WINDOWS = [
  [640, 360], [1280, 720], [1366, 768], [1920, 1080], [1080, 1920], [2560, 1080],
  [2560, 1440], [3440, 1440], [3840, 2160], [5120, 1440], [5120, 2880], [7680, 4320],
];

// Canvas size the engine gives a window: GraphicsDevice.resizeCanvas().
function canvasSize(ratioCap, width, height, devicePixelRatio = 1) {
  const ratio = Math.min(ratioCap, devicePixelRatio);
  return [Math.floor(width * ratio), Math.floor(height * ratio)];
}

test('every preset has a budget, and a lower preset never a larger one', () => {
  assert.deepEqual(Object.keys(PIXEL_BUDGET).sort(), Object.keys(QUALITY_PRESETS).sort());
  assert.ok(Object.isFrozen(PIXEL_BUDGET));
  assert.ok(PIXEL_BUDGET.low > 0);
  assert.ok(PIXEL_BUDGET.low <= PIXEL_BUDGET.medium);
  assert.ok(PIXEL_BUDGET.medium <= PIXEL_BUDGET.high);
});

test('the default preset has no budget and keeps its ratio in every window', () => {
  assert.equal(PIXEL_BUDGET[DEFAULT_QUALITY], Infinity);
  const preset = QUALITY_PRESETS[DEFAULT_QUALITY];
  for (const [w, h] of WINDOWS) {
    assert.equal(budgetPixelRatio(preset.maxPixelRatio, PIXEL_BUDGET[DEFAULT_QUALITY], w, h), preset.maxPixelRatio);
  }
});

test('windows up to 2560x1440 render what they did before on every preset', () => {
  for (const preset of Object.values(QUALITY_PRESETS)) {
    for (const [w, h] of WINDOWS) {
      if (w * h > 2560 * 1440) continue;
      assert.equal(
        budgetPixelRatio(preset.maxPixelRatio, PIXEL_BUDGET[preset.name], w, h),
        preset.maxPixelRatio,
        `${preset.name} ${w}x${h}`
      );
    }
  }
});

test('a 3840x2160 window: low renders a 1080p picture, medium a 1440p one', () => {
  const { low, medium } = QUALITY_PRESETS;
  const lowRatio = budgetPixelRatio(low.maxPixelRatio, PIXEL_BUDGET.low, 3840, 2160);
  assert.equal(lowRatio, 0.5);
  assert.deepEqual(canvasSize(lowRatio, 3840, 2160), [1920, 1080]);
  // Without the budget it was 2880x1620, 2.25 times the pixels.
  assert.deepEqual(canvasSize(low.maxPixelRatio, 3840, 2160), [2880, 1620]);

  const mediumRatio = budgetPixelRatio(medium.maxPixelRatio, PIXEL_BUDGET.medium, 3840, 2160);
  assert.ok(Math.abs(mediumRatio - 2 / 3) < 1e-12);
  const [w, h] = canvasSize(mediumRatio, 3840, 2160);
  assert.ok(w >= 2559 && w <= 2560 && h >= 1439 && h <= 1440, `${w}x${h}`);
});

test('the canvas never goes over the budget and uses nearly all of it', () => {
  for (const preset of Object.values(QUALITY_PRESETS)) {
    const budget = PIXEL_BUDGET[preset.name];
    for (const [w, h] of WINDOWS) {
      const ratio = budgetPixelRatio(preset.maxPixelRatio, budget, w, h);
      assert.ok(ratio > 0 && ratio <= preset.maxPixelRatio);
      for (const dpr of [0.5, 1, 1.25, 2, 3]) {
        const [cw, ch] = canvasSize(ratio, w, h, dpr);
        assert.ok(cw * ch <= budget, `${preset.name} ${w}x${h} @${dpr}: ${cw}x${ch}`);
        // Where the budget is what limits the size, less than 1% of it is lost
        // to the rounding down of the two sides.
        if (ratio < preset.maxPixelRatio && ratio <= dpr) {
          assert.ok(cw * ch > budget * 0.99, `${preset.name} ${w}x${h} @${dpr}: ${cw}x${ch}`);
        }
        // The picture keeps the shape of the window.
        assert.ok(Math.abs(cw / ch - w / h) < 0.01 * (w / h));
      }
    }
  }
});

test('a missing window size or budget leaves the preset ratio alone', () => {
  assert.equal(budgetPixelRatio(0.75, 1000, 0, 0), 0.75);
  assert.equal(budgetPixelRatio(0.75, 1000, NaN, 600), 0.75);
  assert.equal(budgetPixelRatio(0.75, 1000, undefined, undefined), 0.75);
  assert.equal(budgetPixelRatio(0.75, undefined, 800, 600), 0.75);
  assert.equal(budgetPixelRatio(0.75, 0, 800, 600), 0.75);
  assert.equal(budgetPixelRatio(0.75, -5, 800, 600), 0.75);
});

test('the engine sizes the canvas within the budget from that ratio', async () => {
  const pc = await import('playcanvas');
  for (const name of ['low', 'medium']) {
    const preset = QUALITY_PRESETS[name];
    for (const [w, h] of WINDOWS) {
      const canvas = {
        width: 4, height: 4, style: {},
        getBoundingClientRect: () => ({ width: w, height: h }),
        addEventListener() {}, removeEventListener() {},
      };
      const device = new pc.NullGraphicsDevice(canvas);
      device.maxPixelRatio = budgetPixelRatio(preset.maxPixelRatio, PIXEL_BUDGET[name], w, h);
      device.resizeCanvas(w, h);
      assert.deepEqual([canvas.width, canvas.height], canvasSize(device.maxPixelRatio, w, h));
      assert.ok(canvas.width * canvas.height <= PIXEL_BUDGET[name], `${name} ${w}x${h}`);
    }
  }
});

test('game.js applies the budget before the canvas is sized and before every resize', () => {
  const src = readFileSync(new URL('../src/game.js', import.meta.url), 'utf8');
  const first = src.indexOf('this._applyPixelBudget();');
  const sized = src.indexOf('setCanvasResolution(');
  assert.ok(first > 0 && sized > first, 'budget not applied before the canvas is sized');
  const listener = src.indexOf("window.addEventListener('resize'");
  const again = src.indexOf('this._applyPixelBudget();', listener);
  const resized = src.indexOf('this.app.resizeCanvas()', listener);
  assert.ok(listener > 0 && again > listener && resized > again, 'resize does not apply the budget first');
  assert.match(src, /PIXEL_BUDGET\[this\.quality\.name\]/);
});

// A 3840x2160 window on `low`: the budget makes the canvas 1920x1080 at a
// ratio of 0.5. The default preset shows 10 bloom levels in that window, so
// the stand-in brightness has to be 2.0, not the 1.9 of a 2560x1440 window
// that the preset's own ratio of 0.75 would stand for.
test('the bloom stand-in brightness follows the budgeted ratio', async () => {
  const game = await createHeadlessGame('low', 1920, 1080);
  idleFrame(game);
  const compose = game.scene.cameraFrame.renderPassCamera.composePass;
  assert.equal(game.scene.pixelRatioCap, QUALITY_PRESETS.low.maxPixelRatio);
  assert.ok(Math.abs(compose.gradingBrightness - 1.9) < 1e-12);

  game.scene.pixelRatioCap = budgetPixelRatio(QUALITY_PRESETS.low.maxPixelRatio, PIXEL_BUDGET.low, 3840, 2160);
  game.scene.refreshBloomlessBrightness();
  idleFrame(game);
  assert.ok(Math.abs(compose.gradingBrightness - 2.0) < 1e-12);
  game.app.destroy();
});

test('refreshing the stand-in brightness does nothing on the default preset', async () => {
  const game = await createHeadlessGame('high', 1920, 1080);
  idleFrame(game);
  const frame = game.scene.cameraFrame;
  let updates = 0;
  const update = frame.update.bind(frame);
  frame.update = () => { updates++; update(); };
  game.scene.refreshBloomlessBrightness();
  assert.equal(updates, 0);
  assert.equal(frame.grading.enabled, false);
  game.app.destroy();
});
