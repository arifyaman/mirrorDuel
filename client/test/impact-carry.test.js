import test from 'node:test';
import assert from 'node:assert/strict';
import { impactCarry, FIRE_IMPACT_CARRY_SPEED } from '../src/impact-carry.js';

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('impactCarry points along the travel direction at the carry speed', () => {
  let c = impactCarry(1, 0);
  assert.ok(near(c.x, FIRE_IMPACT_CARRY_SPEED) && near(c.z, 0));
  c = impactCarry(0, -1);
  assert.ok(near(c.x, 0) && near(c.z, -FIRE_IMPACT_CARRY_SPEED));
});

test('impactCarry normalises the direction', () => {
  const c = impactCarry(3, 4);
  assert.ok(near(Math.hypot(c.x, c.z), FIRE_IMPACT_CARRY_SPEED));
  assert.ok(near(c.x, FIRE_IMPACT_CARRY_SPEED * 0.6) && near(c.z, FIRE_IMPACT_CARRY_SPEED * 0.8));
});

test('impactCarry gives no carry for a missing or broken direction', () => {
  for (const [x, z] of [[0, 0], [undefined, undefined], [NaN, 1], [Infinity, 0], [1, -Infinity]]) {
    const c = impactCarry(x, z);
    assert.equal(c.x, 0);
    assert.equal(c.z, 0);
  }
});

test('the carry is a lean, not a jet', () => {
  // Burst particles fly at 1.0 to 3.2. Below half the top speed, the fast
  // particles still travel backwards and the burst keeps reading as round.
  assert.ok(FIRE_IMPACT_CARRY_SPEED > 0 && FIRE_IMPACT_CARRY_SPEED < 3.2 / 2);
});

test('impactCarry reuses one scratch object', () => {
  assert.equal(impactCarry(1, 0), impactCarry(0, 1));
});
