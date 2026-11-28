import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HURT_BOUNCE_DURATION,
  HURT_BOUNCE_PEAK,
  createHurtBounce,
  stepHurtBounce,
} from '../src/hurt-bounce.js';
import { MAX_EFFECT_DT } from '../src/effect-clock.js';

function run(dt) {
  const b = createHurtBounce();
  let peak = 0;
  let time = 0;
  let frames = 0;
  while (!stepHurtBounce(b, dt)) {
    assert.ok(b.offset >= 0, 'never below the server position');
    peak = Math.max(peak, b.offset);
    time += dt;
    if (++frames > 10000) assert.fail('bounce never landed');
  }
  return { peak, time: time + dt, end: b.offset };
}

test('arc matches the documented hop: peak ~0.53u, lands after ~0.53s', () => {
  assert.ok(Math.abs(HURT_BOUNCE_PEAK - 0.533) < 0.001);
  assert.ok(Math.abs(HURT_BOUNCE_DURATION - 0.533) < 0.001);
});

test('a new bounce starts on the ground', () => {
  assert.deepEqual(createHurtBounce(), { elapsed: 0, offset: 0 });
});

test('peak and length are the same at 30, 60 and 144Hz', () => {
  for (const fps of [30, 60, 144]) {
    const { peak, time, end } = run(1 / fps);
    assert.ok(Math.abs(peak - HURT_BOUNCE_PEAK) < 0.01, `peak at ${fps}Hz: ${peak}`);
    assert.ok(Math.abs(time - HURT_BOUNCE_DURATION) <= 1 / fps + 1e-9, `length at ${fps}Hz: ${time}`);
    assert.equal(end, 0);
  }
});

test('a long hitch advances the hop by one clamped step instead of skipping it', () => {
  const b = createHurtBounce();
  assert.equal(stepHurtBounce(b, 5), false);
  assert.equal(b.elapsed, MAX_EFFECT_DT);
  assert.ok(b.offset > 0 && b.offset < HURT_BOUNCE_PEAK);
});

test('landing resets the offset to exactly zero', () => {
  const b = createHurtBounce();
  b.elapsed = HURT_BOUNCE_DURATION - 0.001;
  assert.equal(stepHurtBounce(b, 0.016), true);
  assert.equal(b.offset, 0);
});
