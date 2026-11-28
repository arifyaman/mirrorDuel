import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameLabelTransform } from '../src/name-label.js';

test('the label is moved to the screen point and anchored at its bottom centre', () => {
  assert.equal(nameLabelTransform(120, 80), 'translate3d(120px, 80px, 0) translate(-50%, -100%)');
});

test('the position is rounded to whole pixels', () => {
  assert.equal(nameLabelTransform(120.6, 79.4), nameLabelTransform(121, 79));
});

test('sub-pixel movement gives the same string, so the write can be skipped', () => {
  assert.equal(nameLabelTransform(300.1, 200.2), nameLabelTransform(300.4, 199.8));
});

test('a real move of a pixel gives a different string', () => {
  assert.notEqual(nameLabelTransform(300, 200), nameLabelTransform(301, 200));
});
