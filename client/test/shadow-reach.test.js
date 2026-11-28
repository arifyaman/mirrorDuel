import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CAMERA_REST_Y, CAMERA_REST_Z, FLOOR_Y, ARENA_HALF_SIZE, farFloorDepth, shadowTexelSize,
} from '../src/shadow-reach.js';
import { QUALITY_PRESETS } from '../src/quality.js';

const sceneSource = readFileSync(new URL('../src/scene.js', import.meta.url), 'utf8');

test('the constants match the camera and floor in scene.js', () => {
  assert.ok(sceneSource.includes(`this.cameraOffset = { x: 0, y: ${CAMERA_REST_Y}, z: ${CAMERA_REST_Z} }`));
  assert.ok(sceneSource.includes(`floor.setPosition(0, ${FLOOR_Y}, 0)`));
  assert.ok(sceneSource.includes(`floor.setLocalScale(${ARENA_HALF_SIZE * 2}, 0.05, ${ARENA_HALF_SIZE * 2})`));
  // The camera is aimed once and only moved afterwards, so its forward axis is fixed.
  assert.equal(sceneSource.match(/\.lookAt\(/g).length, 1);
});

test('the far floor edge is about 27.6 units deep from the rest camera', () => {
  const depth = farFloorDepth();
  assert.ok(Math.abs(depth - 27.61) < 0.01, `got ${depth}`);
  // The origin is exactly the rest distance away, the far edge 10 * |forward.z| further,
  // plus the floor being half a unit under the origin.
  const rest = Math.hypot(CAMERA_REST_Y, CAMERA_REST_Z);
  const expected = rest + (ARENA_HALF_SIZE * CAMERA_REST_Z - FLOOR_Y * CAMERA_REST_Y) / rest;
  assert.ok(Math.abs(depth - expected) < 1e-9);
});

test('the depth grows as the camera backs away or rises', () => {
  assert.ok(farFloorDepth(CAMERA_REST_Y, CAMERA_REST_Z + 4) > farFloorDepth());
  assert.ok(farFloorDepth(CAMERA_REST_Y + 1, CAMERA_REST_Z) > farFloorDepth());
  assert.ok(farFloorDepth(CAMERA_REST_Y, CAMERA_REST_Z - 4) < farFloorDepth());
});

test('every preset shadows the whole arena from the rest camera', () => {
  for (const preset of Object.values(QUALITY_PRESETS)) {
    assert.ok(preset.shadowDistance >= farFloorDepth(), `${preset.name} cuts shadows off inside the arena`);
    // And while the camera follows the players within 2.8 units of the centre line
    // (it moves 0.4 units per unit the midpoint moves).
    assert.ok(preset.shadowDistance >= farFloorDepth(CAMERA_REST_Y, CAMERA_REST_Z + 2.8));
  }
});

test('texel size scales with the distance and inversely with the resolution', () => {
  const base = shadowTexelSize(30, 1024);
  assert.ok(Math.abs(shadowTexelSize(30, 2048) - base / 2) < 1e-12);
  assert.ok(Math.abs(shadowTexelSize(30, 512) - base * 2) < 1e-12);
  assert.ok(shadowTexelSize(40, 1024) > base);
  // A wider window spreads the frustum, so the texels get bigger.
  assert.ok(shadowTexelSize(30, 1024, 21 / 9) > base);
});

test('the default preset keeps a player shadow at least 8 texels wide at 16:9', () => {
  const { shadowDistance, shadowResolution } = QUALITY_PRESETS.high;
  const texel = shadowTexelSize(shadowDistance, shadowResolution);
  assert.ok(Math.abs(texel - 0.0576) < 0.0005, `got ${texel}`);
  assert.ok(0.5 / texel >= 8);
});
