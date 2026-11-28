import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexToRgb, mixRgb, gradientRgb } from '../src/color.js';

test('hexToRgb converts a 6-digit hex colour to 0..1 channels', () => {
  assert.deepEqual([...hexToRgb('#ff0080')], [1, 0, 128 / 255]);
  assert.deepEqual([...hexToRgb('#000000')], [0, 0, 0]);
  assert.deepEqual([...hexToRgb('#FFFFFF')], [1, 1, 1]);
});

test('hexToRgb returns a frozen triple so shared colours cannot be mutated', () => {
  assert.ok(Object.isFrozen(hexToRgb('#123456')));
});

test('mixRgb blends linearly and returns a frozen triple', () => {
  const a = [1, 0.5, 0];
  const b = [0, 0.5, 1];
  assert.deepEqual([...mixRgb(a, b, 0)], a);
  assert.deepEqual([...mixRgb(a, b, 1)], b);
  assert.deepEqual([...mixRgb(a, b, 0.25)], [0.75, 0.5, 0.25]);
  assert.ok(Object.isFrozen(mixRgb(a, b, 0.5)));
  assert.deepEqual(a, [1, 0.5, 0]);
});

test('gradientRgb returns evenly spaced tones that include both ends', () => {
  const tones = gradientRgb([0, 0, 0], [1, 0.5, 0], 5);
  assert.equal(tones.length, 5);
  assert.deepEqual([...tones[0]], [0, 0, 0]);
  assert.deepEqual([...tones[4]], [1, 0.5, 0]);
  assert.deepEqual([...tones[2]], [0.5, 0.25, 0]);
  assert.ok(Object.isFrozen(tones));
});
