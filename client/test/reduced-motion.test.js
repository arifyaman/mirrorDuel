import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  reducedMotionList, prefersReducedMotion, REDUCED_MOTION_QUERY,
} from '../src/reduced-motion.js';

test('no window or no matchMedia gives no list', () => {
  assert.equal(reducedMotionList(null), null);
  assert.equal(reducedMotionList({}), null);
});

test('the list is asked for the reduce query', () => {
  let asked = null;
  const list = { matches: true };
  const win = { matchMedia: (q) => { asked = q; return list; } };
  assert.equal(reducedMotionList(win), list);
  assert.equal(asked, REDUCED_MOTION_QUERY);
  assert.equal(asked, '(prefers-reduced-motion: reduce)');
});

test('outside a browser motion is not reduced', () => {
  assert.equal(prefersReducedMotion(), false);
});
