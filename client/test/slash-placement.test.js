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
  SLASH_THICKNESS,
  SLASH_SEGMENTS,
  SLASH_TAPER_POWER,
  buildCrescentGeometry,
} from '../src/slash-placement.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('slash placement values are unchanged', () => {
  near(SLASH_FORWARD_OFFSET, 0.3);
  near(SLASH_HEIGHT, -0.25);
  near(SLASH_RADIUS, 1);
  near(SLASH_ARC_DEG, 220);
  near(SLASH_SCALE_X, 0.45);
  near(SLASH_SCALE_Z, 0.35);
  near(SLASH_THICKNESS, 0.55);
  near(SLASH_SEGMENTS, 40);
  near(SLASH_TAPER_POWER, 1.3);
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

test('the crescent mesh has one outer/inner vertex pair per arc step', () => {
  const { positions, uvs, indices } = buildCrescentGeometry();
  const verts = (SLASH_SEGMENTS + 1) * 2;
  assert.equal(positions.length, verts * 3);
  assert.equal(uvs.length, verts * 2);
  assert.equal(indices.length, SLASH_SEGMENTS * 6);
  for (const i of indices) assert.ok(i >= 0 && i < verts);
});

test('the crescent is flat, keeps its outer radius and closes at both tips', () => {
  const { positions, uvs } = buildCrescentGeometry();
  const radius = (v) => Math.hypot(positions[v * 3], positions[v * 3 + 2]);
  for (let i = 0; i <= SLASH_SEGMENTS; i++) {
    const outer = i * 2, inner = outer + 1;
    near(positions[outer * 3 + 1], 0);
    near(positions[inner * 3 + 1], 0);
    near(radius(outer), SLASH_RADIUS);
    assert.ok(radius(inner) <= SLASH_RADIUS + 1e-9);
    near(uvs[outer * 2], i / SLASH_SEGMENTS);
    near(uvs[outer * 2 + 1], 1);
    near(uvs[inner * 2 + 1], 0);
  }
  // Tips: inner edge meets the outer edge. Middle: full thickness, facing -Z.
  near(radius(1), SLASH_RADIUS);
  near(radius(SLASH_SEGMENTS * 2 + 1), SLASH_RADIUS);
  const mid = SLASH_SEGMENTS; // outer vertex of the middle step
  near(positions[mid * 3], 0);
  near(positions[mid * 3 + 2], -SLASH_RADIUS);
  near(radius(mid + 1), SLASH_RADIUS - SLASH_THICKNESS);
});

test('the crescent spans the full arc, symmetric left to right', () => {
  const { positions } = buildCrescentGeometry();
  const half = (SLASH_ARC_DEG / 2) * (Math.PI / 180);
  const last = SLASH_SEGMENTS * 2;
  near(positions[0], -Math.sin(half) * SLASH_RADIUS);
  near(positions[2], -Math.cos(half) * SLASH_RADIUS);
  near(positions[last * 3], -positions[0]);
  near(positions[last * 3 + 2], positions[2]);
});

test('a broken angle places the crescent as if facing +Z, never at NaN', () => {
  for (const bad of [NaN, Infinity, undefined]) {
    near(slashSpawnX(2, bad), 2);
    near(slashSpawnZ(-1, bad), -1 + SLASH_FORWARD_OFFSET);
  }
});
