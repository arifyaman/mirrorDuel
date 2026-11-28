import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HURT_BOUNCE_DURATION,
  HURT_BOUNCE_PEAK,
  HURT_BOUNCE_MAX_HEIGHT,
  HURT_BOUNCE_MIN_RISE,
  createHurtBounce,
  restartHurtBounce,
  stepHurtBounce,
  hurtBounceOnSnapshot,
  hurtBounceY,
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
  const b = createHurtBounce();
  assert.equal(b.elapsed, 0);
  assert.equal(b.offset, 0);
  assert.equal(b.baseY, null);
  assert.equal(b.duration, HURT_BOUNCE_DURATION);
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

test('the hop is not drawn before a snapshot gives the server height', () => {
  const b = createHurtBounce();
  stepHurtBounce(b, 1 / 60);
  assert.equal(hurtBounceY(b), null);
});

test('the hop rides on the latest server height between snapshots', () => {
  const b = createHurtBounce();
  assert.equal(hurtBounceOnSnapshot(b, -0.2), -0.2);
  stepHurtBounce(b, 0.1);
  assert.ok(Math.abs(hurtBounceY(b) - (-0.2 + b.offset)) < 1e-12);
  assert.ok(hurtBounceY(b) > -0.2);
  assert.ok(Math.abs(hurtBounceOnSnapshot(b, -0.1) - (-0.1 + b.offset)) < 1e-12);
  assert.ok(Math.abs(hurtBounceY(b) - (-0.1 + b.offset)) < 1e-12);
});

test('a landed hop draws exactly the server height, with no snapshot needed', () => {
  const b = createHurtBounce();
  hurtBounceOnSnapshot(b, -0.2);
  while (!stepHurtBounce(b, 1 / 60));
  assert.equal(hurtBounceY(b), -0.2);
});

// Steps a bounce to landing and returns the highest offset and the largest
// frame-to-frame height change seen on the way.
function land(b, dt) {
  let peak = b.offset;
  let prev = b.offset;
  let jump = 0;
  let frames = 0;
  for (;;) {
    const done = stepHurtBounce(b, dt);
    jump = Math.max(jump, Math.abs(b.offset - prev));
    prev = b.offset;
    peak = Math.max(peak, b.offset);
    if (done) return { peak, jump };
    if (++frames > 10000) assert.fail('bounce never landed');
  }
}

test('a second hit in the air keeps the height and the server height', () => {
  const b = createHurtBounce();
  hurtBounceOnSnapshot(b, -0.2);
  for (let i = 0; i < 5; i++) stepHurtBounce(b, 1 / 60);
  const height = b.offset;
  assert.ok(height > 0.2 && height + HURT_BOUNCE_MIN_RISE < HURT_BOUNCE_PEAK);
  assert.equal(restartHurtBounce(b), b);
  assert.equal(b.elapsed, 0);
  assert.equal(b.offset, height);
  assert.equal(hurtBounceY(b), -0.2 + height);
  const { peak, jump } = land(b, 1 / 144);
  assert.ok(Math.abs(peak - HURT_BOUNCE_PEAK) < 0.01, `tops out at the normal peak: ${peak}`);
  assert.ok(jump < 0.05, `no snap on the way down: ${jump}`);
  assert.equal(b.offset, 0);
});

test('a second hit near the top still gives a small visible rise', () => {
  const b = createHurtBounce();
  while (b.elapsed < HURT_BOUNCE_DURATION / 2) stepHurtBounce(b, 1 / 240);
  const height = b.offset;
  restartHurtBounce(b);
  const { peak } = land(b, 1 / 240);
  assert.ok(Math.abs(peak - (height + HURT_BOUNCE_MIN_RISE)) < 0.01, `peak ${peak}`);
});

test('a run of fast hits never lifts the player above the ceiling', () => {
  const b = createHurtBounce();
  let peak = 0;
  for (let hit = 0; hit < 200; hit++) {
    for (let i = 0; i < 3; i++) {
      stepHurtBounce(b, 1 / 60);
      peak = Math.max(peak, b.offset);
    }
    restartHurtBounce(b);
  }
  assert.ok(peak <= HURT_BOUNCE_MAX_HEIGHT + 1e-9, `peak ${peak}`);
  assert.ok(land(b, 1 / 60).peak <= HURT_BOUNCE_MAX_HEIGHT + 1e-9);
  assert.equal(b.offset, 0);
});

test('a hit on a hop that has just landed behaves like a fresh hop', () => {
  const b = createHurtBounce();
  while (!stepHurtBounce(b, 1 / 60));
  restartHurtBounce(b);
  assert.equal(b.duration, HURT_BOUNCE_DURATION);
  assert.ok(Math.abs(land(b, 1 / 144).peak - HURT_BOUNCE_PEAK) < 0.01);
});
