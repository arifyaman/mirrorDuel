import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectTick, REFERENCE_STEP, frameStep, ageStepMs, shrinkTo, dragFactor, lifeLeft, effectDone, MAX_EFFECT_DT, REFERENCE_FPS } from '../src/effect-clock.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('one 60Hz frame is one reference frame', () => {
  near(frameStep(1 / 60), 1);
  near(frameStep(1 / 120), 0.5);
});

test('a hitch is clamped to the maximum effect step', () => {
  near(frameStep(2), MAX_EFFECT_DT * REFERENCE_FPS);
  near(frameStep(MAX_EFFECT_DT), MAX_EFFECT_DT * REFERENCE_FPS);
});

test('age advances by the real frame time for normal frames', () => {
  near(ageStepMs(frameStep(1 / 60)), 1000 / 60);
  near(ageStepMs(frameStep(1 / 144)), 1000 / 144);
});

test('a long hitch ages an effect by at most the clamped step', () => {
  near(ageStepMs(frameStep(5)), MAX_EFFECT_DT * 1000);
});

test('many small frames age an effect by their total time', () => {
  let age = 0;
  for (let i = 0; i < 120; i++) age += ageStepMs(frameStep(1 / 120));
  near(age, 1000);
});

test('clampEffectDt passes normal frames through and caps long ones', async () => {
  const { clampEffectDt, MAX_EFFECT_DT } = await import('../src/effect-clock.js');
  assert.equal(clampEffectDt(1 / 60), 1 / 60);
  assert.equal(clampEffectDt(2), MAX_EFFECT_DT);
});

test('shrinkTo is full size at spawn and the minimum fraction at the end', () => {
  near(shrinkTo(0.3, 1), 1);
  near(shrinkTo(0.3, 0), 0.3);
  near(shrinkTo(0.3, 0.5), 0.65);
});

test('shrinkTo with no minimum is the plain fade and with a minimum of 1 never shrinks', () => {
  near(shrinkTo(0, 0.25), 0.25);
  near(shrinkTo(1, 0.25), 1);
});

test('dragFactor keeps the per-frame fraction for one reference frame and everything for none', () => {
  near(dragFactor(0.95, 1), 0.95);
  near(dragFactor(0.95, 0), 1);
});

test('two half frames of drag equal one full frame', () => {
  near(dragFactor(0.95, 0.5) * dragFactor(0.95, 0.5), dragFactor(0.95, 1));
});

test('a second of drag is the same at 60Hz and 144Hz', () => {
  let at60 = 1;
  for (let i = 0; i < 60; i++) at60 *= dragFactor(0.95, frameStep(1 / 60));
  let at144 = 1;
  for (let i = 0; i < 144; i++) at144 *= dragFactor(0.95, frameStep(1 / 144));
  near(at60, at144);
});

test('an effect starts at full life and fades linearly', () => {
  near(lifeLeft(0, 600), 1);
  near(lifeLeft(150, 600), 0.75);
  near(lifeLeft(300, 600), 0.5);
  near(lifeLeft(-5, 600), 1);
});

test('an effect is removed exactly when its life reaches zero, never while visible', () => {
  for (const duration of [220, 320, 420, 600, 1200]) {
    assert.equal(lifeLeft(duration, duration), 0);
    assert.equal(effectDone(duration, duration), true);
    assert.equal(effectDone(duration + 50, duration), true);
    // Stepping at 60Hz: every frame before removal is still alive, and the
    // last drawn frame is at most one frame of fade away from zero.
    let elapsed = 0;
    let last = 1;
    while (!effectDone(elapsed, duration)) {
      last = lifeLeft(elapsed, duration);
      assert.ok(last > 0 && last <= 1);
      elapsed += ageStepMs(frameStep(1 / 60));
    }
    assert.ok(last <= ageStepMs(1) / duration + 1e-9, `popped out at ${last}`);
  }
});

test('a broken duration ends the effect instead of producing NaN', () => {
  for (const duration of [0, -1, NaN]) {
    assert.equal(lifeLeft(10, duration), 0);
    assert.equal(effectDone(0, duration), true);
  }
});

test('effectTick matches the separate clock helpers', () => {
  for (const dt of [0, 1 / 240, 1 / 60, 1 / 30, 0.2]) {
    const frames = frameStep(dt);
    const t = effectTick(dt);
    assert.equal(t.frames, frames);
    assert.equal(t.ageStep, ageStepMs(frames));
    assert.equal(t.step, REFERENCE_STEP * frames);
  }
});

test('effectTick clamps a hitch and reuses one object', () => {
  const long = effectTick(5);
  assert.equal(long.frames, MAX_EFFECT_DT * REFERENCE_FPS);
  assert.equal(long.ageStep, MAX_EFFECT_DT * 1000);
  const next = effectTick(1 / 60);
  assert.equal(next, long);
  assert.ok(Math.abs(next.frames - 1) < 1e-12);
});
