import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexToRgb } from '../src/color.js';

test('hexToRgb converts a 6-digit hex colour to 0..1 channels', () => {
  assert.deepEqual([...hexToRgb('#ff0080')], [1, 0, 128 / 255]);
  assert.deepEqual([...hexToRgb('#000000')], [0, 0, 0]);
  assert.deepEqual([...hexToRgb('#FFFFFF')], [1, 1, 1]);
});

test('hexToRgb returns a frozen triple so shared colours cannot be mutated', () => {
  assert.ok(Object.isFrozen(hexToRgb('#123456')));
});
