import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameStep, ageStepMs, shrinkTo, dragFactor, MAX_EFFECT_DT, REFERENCE_FPS } from '../src/effect-clock.js';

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
