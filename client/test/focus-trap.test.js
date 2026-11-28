import { test } from 'node:test';
import assert from 'node:assert/strict';
import { focusTrapTarget } from '../src/focus-trap.js';

const a = { name: 'a' };
const b = { name: 'b' };
const c = { name: 'c' };

test('Tab from the last control wraps to the first', () => {
  assert.equal(focusTrapTarget([a, b, c], c, false), a);
});

test('Shift+Tab from the first control wraps to the last', () => {
  assert.equal(focusTrapTarget([a, b, c], a, true), c);
});

test('Tab between controls inside the dialog is left to the browser', () => {
  assert.equal(focusTrapTarget([a, b, c], a, false), null);
  assert.equal(focusTrapTarget([a, b, c], b, false), null);
  assert.equal(focusTrapTarget([a, b, c], b, true), null);
  assert.equal(focusTrapTarget([a, b, c], c, true), null);
});

test('Tab from outside the dialog enters at the first control, Shift+Tab at the last', () => {
  assert.equal(focusTrapTarget([a, b], null, false), a);
  assert.equal(focusTrapTarget([a, b], { name: 'page' }, true), b);
});

test('a dialog with one control keeps focus on it in both directions', () => {
  assert.equal(focusTrapTarget([a], a, false), a);
  assert.equal(focusTrapTarget([a], a, true), a);
});

test('a dialog with no controls redirects nothing', () => {
  assert.equal(focusTrapTarget([], null, false), null);
});
