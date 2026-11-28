import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleJump, TITLE_JUMP_MS } from '../src/game-title.js';

const rest = (r) => r.scale === 1 && r.y === 0;

test('title jump is at rest before, at and after its window', () => {
  const out = { scale: 9, y: 9 };
  assert.ok(rest(titleJump(0, out)));
  assert.ok(rest(titleJump(-5, out)));
  assert.ok(rest(titleJump(TITLE_JUMP_MS, out)));
  assert.ok(rest(titleJump(TITLE_JUMP_MS + 100, out)));
  assert.ok(rest(titleJump(NaN, out)));
  assert.deepEqual(out, { scale: 9, y: 9 }); // scratch untouched when at rest
});

test('title jump peaks at mid-way: 12% bigger, 6px up', () => {
  const out = { scale: 1, y: 0 };
  const r = titleJump(TITLE_JUMP_MS / 2, out);
  assert.equal(r, out); // reuses the scratch object, no allocation
  assert.ok(Math.abs(r.scale - 1.12) < 1e-9);
  assert.ok(Math.abs(r.y + 6) < 1e-9);
});

test('title jump is symmetric and stays within its peak', () => {
  const a = { ...titleJump(100, { scale: 1, y: 0 }) };
  const b = { ...titleJump(TITLE_JUMP_MS - 100, { scale: 1, y: 0 }) };
  assert.ok(Math.abs(a.scale - b.scale) < 1e-9);
  assert.ok(Math.abs(a.y - b.y) < 1e-9);
  assert.ok(a.scale > 1 && a.scale < 1.12);
  assert.ok(a.y < 0 && a.y > -6);
});
