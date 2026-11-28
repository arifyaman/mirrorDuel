import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameStep, ageStepMs, shrinkTo, MAX_EFFECT_DT, REFERENCE_FPS } from '../src/effect-clock.js';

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
