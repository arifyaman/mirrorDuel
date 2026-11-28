import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SLASH_FORWARD_OFFSET,
  SLASH_HEIGHT,
  SLASH_RADIUS,
  SLASH_ARC_DEG,
  SLASH_SCALE_X,
  SLASH_SCALE_Z,
  slashSpawnX,
  slashSpawnZ,
  slashYawDeg,
} from '../src/slash-placement.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('slash placement values are unchanged', () => {
  near(SLASH_FORWARD_OFFSET, 0.3);
  near(SLASH_HEIGHT, -0.25);
  near(SLASH_RADIUS, 1);
  near(SLASH_ARC_DEG, 220);
  near(SLASH_SCALE_X, 0.45);
  near(SLASH_SCALE_Z, 0.35);
});

test('the crescent spawns in front of the attacker', () => {
  // Facing +Z.
  near(slashSpawnX(2, 0), 2);
  near(slashSpawnZ(-1, 0), -0.7);
  // Facing +X (player 1 at spawn).
  near(slashSpawnX(2, Math.PI / 2), 2.3);
  near(slashSpawnZ(-1, Math.PI / 2), -1);
  // Facing -X (player 2 at spawn).
  near(slashSpawnX(2, -Math.PI / 2), 1.7);
  near(slashSpawnZ(-1, -Math.PI / 2), -1);
});

test('the spawn point is always the forward offset away', () => {
  for (let a = -Math.PI; a <= Math.PI; a += 0.37) {
    const dx = slashSpawnX(5, a) - 5;
    const dz = slashSpawnZ(-3, a) + 3;
    near(Math.hypot(dx, dz), SLASH_FORWARD_OFFSET);
  }
});

test('yaw is the facing angle turned half a circle, in degrees', () => {
  near(slashYawDeg(0), 180);
  near(slashYawDeg(Math.PI / 2), 270);
  near(slashYawDeg(-Math.PI / 2), 90);
});
