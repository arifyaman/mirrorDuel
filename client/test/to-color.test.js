import test from 'node:test';
import assert from 'node:assert/strict';
import { Color } from 'playcanvas';
import { toColor } from '../src/physics/to-color.js';
import { PLAYER_PALETTE } from '../src/palette.js';

test('toColor turns an [r, g, b] triple into an opaque engine Color', () => {
  const c = toColor([0.25, 0.5, 0.75]);
  assert.ok(c instanceof Color);
  assert.deepEqual([c.r, c.g, c.b, c.a], [0.25, 0.5, 0.75, 1]);
});

test('toColor returns a fresh Color each call and leaves the triple alone', () => {
  const rgb = PLAYER_PALETTE[1].body;
  const a = toColor(rgb);
  const b = toColor(rgb);
  assert.notEqual(a, b);
  a.r = 0;
  assert.equal(b.r, rgb[0]);
});

test('toColor works as an Array.map callback (index and array arguments are ignored)', () => {
  const colors = PLAYER_PALETTE[2].fireSparks.map(toColor);
  assert.equal(colors.length, PLAYER_PALETTE[2].fireSparks.length);
  colors.forEach((c, i) => {
    assert.deepEqual([c.r, c.g, c.b, c.a], [...PLAYER_PALETTE[2].fireSparks[i], 1]);
  });
});
