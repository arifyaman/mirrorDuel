import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SLASH_DURATION,
  SLASH_SWEEP_DURATION,
  SLASH_HOLD_DURATION,
  SLASH_FADE_DURATION,
  SLASH_FADE_START,
  slashExpired,
  slashSweep,
  slashAlpha,
} from '../src/slash-timing.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('slash timings are unchanged', () => {
  near(SLASH_DURATION, 0.6);
  near(SLASH_SWEEP_DURATION, 0.18);
  near(SLASH_HOLD_DURATION, 0.1);
  near(SLASH_FADE_DURATION, 0.32);
  near(SLASH_FADE_START, 0.28);
});

test('sweep opens linearly then stays open', () => {
  assert.equal(slashSweep(0), 0);
  assert.equal(slashSweep(-1), 0);
  near(slashSweep(SLASH_SWEEP_DURATION / 2), 0.5);
  assert.equal(slashSweep(SLASH_SWEEP_DURATION), 1);
  assert.equal(slashSweep(SLASH_DURATION), 1);
});

test('alpha is full through sweep and hold, then fades linearly', () => {
  assert.equal(slashAlpha(0), 1);
  assert.equal(slashAlpha(SLASH_SWEEP_DURATION), 1);
  assert.equal(slashAlpha(SLASH_FADE_START), 1);
  near(slashAlpha(SLASH_FADE_START + SLASH_FADE_DURATION / 2), 0.5);
  assert.equal(slashAlpha(SLASH_FADE_START + SLASH_FADE_DURATION + 1), 0);
});

test('sweep and alpha stay in 0..1 and never go back up', () => {
  let prevSweep = 0;
  let prevAlpha = 1;
  for (let t = 0; t <= SLASH_DURATION + 0.2; t += 1 / 144) {
    const s = slashSweep(t);
    const a = slashAlpha(t);
    assert.ok(s >= 0 && s <= 1 && a >= 0 && a <= 1);
    assert.ok(s >= prevSweep && a <= prevAlpha);
    prevSweep = s;
    prevAlpha = a;
  }
});

test('slash expires exactly at its duration', () => {
  assert.equal(slashExpired(SLASH_DURATION - 1e-6), false);
  assert.equal(slashExpired(SLASH_DURATION), true);
});

// The fade must end where the crescent is removed: an earlier removal pops,
// a later one leaves an invisible crescent being drawn.
test('crescent reaches zero opacity exactly when it is removed', () => {
  near(SLASH_FADE_START + SLASH_FADE_DURATION, SLASH_DURATION);
  near(slashAlpha(SLASH_DURATION), 0);
  // One 144Hz frame before removal it is still (barely) visible.
  const last = slashAlpha(SLASH_DURATION - 1 / 144);
  assert.ok(last > 0 && last < 0.03);
});

// spawnCrescentSlash sets the uniforms from age 0 through the same functions
// the per-frame update uses, so these are the values a new slash starts with.
test('a new slash starts closed, fully opaque and not expired', () => {
  assert.equal(slashSweep(0), 0);
  assert.equal(slashAlpha(0), 1);
  assert.equal(slashExpired(0), false);
});
