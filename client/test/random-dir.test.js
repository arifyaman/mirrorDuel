import test from 'node:test';
import assert from 'node:assert/strict';
import { randomDirection, randomPick, randomRange, randomSpread } from '../src/random-dir.js';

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

test('randomPick maps the random number onto equal slices of the list', () => {
  const list = ['a', 'b', 'c', 'd'];
  assert.equal(randomPick(list, () => 0), 'a');
  assert.equal(randomPick(list, () => 0.24), 'a');
  assert.equal(randomPick(list, () => 0.25), 'b');
  assert.equal(randomPick(list, () => 0.74), 'c');
  assert.equal(randomPick(list, () => 0.999), 'd');
});

test('randomPick draws one random number and never leaves the list', () => {
  let calls = 0;
  assert.equal(randomPick(['only'], () => { calls++; return 0.7; }), 'only');
  assert.equal(calls, 1);
  // A generator that returns exactly 1 still gives the last element.
  assert.equal(randomPick([1, 2, 3], () => 1), 3);
  const list = [10, 20, 30];
  for (let i = 0; i < 200; i++) assert.ok(list.includes(randomPick(list)));
});

test('randomRange starts at min and spans range, not up to range', () => {
  assert.equal(randomRange(220, 160, () => 0), 220);
  assert.equal(randomRange(220, 160, () => 0.5), 300);
  assert.equal(randomRange(1.5, 3, () => 0.25), 2.25);
  assert.equal(randomRange(5, 0, () => 0.9), 5);
});

test('randomRange draws one random number and stays inside [min, min + range)', () => {
  let calls = 0;
  randomRange(1, 2, () => { calls++; return 0.3; });
  assert.equal(calls, 1);
  for (let i = 0; i < 200; i++) {
    const v = randomRange(0.09, 0.05);
    assert.ok(v >= 0.09 && v < 0.14);
  }
});
