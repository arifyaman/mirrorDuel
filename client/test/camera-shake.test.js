import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hitShakeStrength, SHAKE_DEATH, SHAKE_DEALT_FACTOR, SHAKE_MIN_TAKEN, SHAKE_FULL_DAMAGE,
} from '../src/camera-shake.js';

const SLASH_DAMAGE = 4.2;
const FIREBALL_DAMAGE = 20;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('a fireball on the local player shakes at full strength 1', () => {
  assert.equal(SHAKE_FULL_DAMAGE, FIREBALL_DAMAGE);
  near(hitShakeStrength(FIREBALL_DAMAGE, true, false), 1);
});

test('a slash shakes clearly less than a fireball but more than the minimum', () => {
  const slash = hitShakeStrength(SLASH_DAMAGE, true, false);
  assert.ok(slash > SHAKE_MIN_TAKEN);
  assert.ok(slash < 0.6);
  near(slash, SHAKE_MIN_TAKEN + (1 - SHAKE_MIN_TAKEN) * (SLASH_DAMAGE / FIREBALL_DAMAGE));
});

test('strength grows with damage and is capped at 1 for non-lethal hits', () => {
  let last = 0;
  for (const d of [0.5, 2, 4.2, 10, 20]) {
    const s = hitShakeStrength(d, true, false);
    assert.ok(s > last);
    last = s;
  }
  near(hitShakeStrength(24.2, true, false), 1);
  near(hitShakeStrength(1000, true, false), 1);
});

test('hits dealt to the opponent shake less than hits taken', () => {
  for (const d of [SLASH_DAMAGE, FIREBALL_DAMAGE]) {
    near(hitShakeStrength(d, false, false), hitShakeStrength(d, true, false) * SHAKE_DEALT_FACTOR);
  }
  near(hitShakeStrength(FIREBALL_DAMAGE, false, false), 0.4);
});

test('a death always gives the death strength, whoever died', () => {
  assert.equal(hitShakeStrength(4.2, true, true), SHAKE_DEATH);
  assert.equal(hitShakeStrength(20, false, true), SHAKE_DEATH);
});

test('bad damage values fall back to the minimum instead of NaN', () => {
  near(hitShakeStrength(0, true, false), SHAKE_MIN_TAKEN);
  near(hitShakeStrength(-3, true, false), SHAKE_MIN_TAKEN);
  near(hitShakeStrength(NaN, true, false), SHAKE_MIN_TAKEN);
});
