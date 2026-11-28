import { test } from 'node:test';
import assert from 'node:assert/strict';
import { facingYawDeg, facingDirX, facingDirZ } from '../src/facing.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('yaw is the facing angle turned half a circle, in degrees', () => {
  near(facingYawDeg(0), 180);
  near(facingYawDeg(Math.PI / 2), 270);
  near(facingYawDeg(-Math.PI / 2), 90);
  near(facingYawDeg(Math.PI), 360);
});

test('a missing or broken angle gives a yaw of zero', () => {
  for (const bad of [NaN, Infinity, -Infinity, undefined, null, '1.5']) {
    assert.equal(facingYawDeg(bad), 0);
  }
});

test('the facing vector is (sin, cos) of the angle and has unit length', () => {
  near(facingDirX(0), 0);
  near(facingDirZ(0), 1);
  near(facingDirX(Math.PI / 2), 1);
  near(facingDirZ(Math.PI / 2), 0);
  near(facingDirX(-Math.PI / 2), -1);
  for (let a = -Math.PI; a <= Math.PI; a += 0.37) {
    near(Math.hypot(facingDirX(a), facingDirZ(a)), 1);
  }
});

test('a missing or broken angle faces +Z', () => {
  for (const bad of [NaN, Infinity, -Infinity, undefined, null, '1.5']) {
    assert.equal(facingDirX(bad), 0);
    assert.equal(facingDirZ(bad), 1);
  }
});
