import test from 'node:test';
import assert from 'node:assert/strict';
import { randomDirection, randomSpread } from '../src/random-dir.js';

function seq(values) {
  let i = 0;
  return () => values[i++ % values.length];
}

test('randomDirection returns a unit vector', () => {
  for (let i = 0; i < 200; i++) {
    const d = randomDirection();
    assert.ok(Math.abs(Math.hypot(d.x, d.y, d.z) - 1) < 1e-9);
  }
});

test('randomDirection maps (theta, phi) the way the effects always did', () => {
  // theta = 0, phi = PI/2 -> +X
  let d = randomDirection(seq([0, 0.5]));
  assert.ok(Math.abs(d.x - 1) < 1e-9 && Math.abs(d.y) < 1e-9 && Math.abs(d.z) < 1e-9);
  // theta = PI/2, phi = PI/2 -> +Y
  d = randomDirection(seq([0.25, 0.5]));
  assert.ok(Math.abs(d.x) < 1e-9 && Math.abs(d.y - 1) < 1e-9 && Math.abs(d.z) < 1e-9);
  // phi = 0 -> +Z whatever theta is
  d = randomDirection(seq([0.7, 0]));
  assert.ok(Math.abs(d.x) < 1e-9 && Math.abs(d.y) < 1e-9 && Math.abs(d.z - 1) < 1e-9);
});

test('randomDirection reuses one scratch object and draws two random numbers', () => {
  let calls = 0;
  const rand = () => { calls++; return 0.3; };
  const a = randomDirection(rand);
  const b = randomDirection(rand);
  assert.equal(a, b);
  assert.equal(calls, 4);
});

test('randomSpread is centred on zero and spans the full spread width', () => {
  assert.equal(randomSpread(0.2, () => 0), -0.1);
  assert.equal(randomSpread(0.2, () => 0.5), 0);
  assert.ok(Math.abs(randomSpread(0.2, () => 1) - 0.1) < 1e-12);
  assert.equal(randomSpread(0, () => 0.9), 0);
});

test('randomSpread draws one random number and stays inside the range', () => {
  let calls = 0;
  randomSpread(1, () => { calls++; return 0.3; });
  assert.equal(calls, 1);
  for (let i = 0; i < 200; i++) {
    const v = randomSpread(0.15);
    assert.ok(v >= -0.075 && v < 0.075);
  }
});
