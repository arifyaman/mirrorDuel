import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hitFlashStrength, FLASH_FULL_DAMAGE, FLASH_MIN_STRENGTH } from '../src/hit-flash.js';

const SLASH_DAMAGE = 4.2;
const FIREBALL_DAMAGE = 20;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('a fireball flashes at full strength', () => {
  assert.equal(FLASH_FULL_DAMAGE, FIREBALL_DAMAGE);
  near(hitFlashStrength(FIREBALL_DAMAGE, false), 1);
});

test('a slash tints clearly lighter than a fireball but stays visible', () => {
  const slash = hitFlashStrength(SLASH_DAMAGE, false);
  near(slash, FLASH_MIN_STRENGTH + (1 - FLASH_MIN_STRENGTH) * (SLASH_DAMAGE / FIREBALL_DAMAGE));
  assert.ok(slash > FLASH_MIN_STRENGTH);
  assert.ok(slash < 0.65);
});

test('strength grows with damage and never exceeds 1', () => {
  let last = 0;
  for (const d of [0.5, 2, 4.2, 10, 20]) {
    const s = hitFlashStrength(d, false);
    assert.ok(s > last);
    last = s;
  }
  near(hitFlashStrength(24.2, false), 1);
});

test('a lethal hit always flashes fully, however small', () => {
  assert.equal(hitFlashStrength(0.1, true), 1);
});

test('zero, negative or missing damage gives the minimum, not NaN', () => {
  near(hitFlashStrength(0, false), FLASH_MIN_STRENGTH);
  near(hitFlashStrength(-5, false), FLASH_MIN_STRENGTH);
  near(hitFlashStrength(undefined, false), FLASH_MIN_STRENGTH);
  near(hitFlashStrength(NaN, false), FLASH_MIN_STRENGTH);
});
