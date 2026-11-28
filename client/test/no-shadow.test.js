import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_SHADOW } from '../src/no-shadow.js';

test('NO_SHADOW turns shadow casting off and nothing else', () => {
  assert.deepEqual({ type: 'box', ...NO_SHADOW }, { type: 'box', castShadows: false });
});

test('NO_SHADOW cannot be changed by one caller for all the others', () => {
  assert.ok(Object.isFrozen(NO_SHADOW));
});
