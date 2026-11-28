import { test } from 'node:test';
import assert from 'node:assert/strict';
import { facingYawDeg } from '../src/facing.js';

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
