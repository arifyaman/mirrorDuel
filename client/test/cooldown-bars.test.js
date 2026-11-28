import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COOLDOWN_BARS, COOLDOWN_BAR_WIDTH, cooldownBarFill, cooldownBarOffsetX, hexToRgb,
} from '../src/cooldown-bars.js';
import { SKILLS } from '../src/skills.js';

test('hexToRgb converts a 6-digit hex colour to 0..1 channels', () => {
  assert.deepEqual([...hexToRgb('#ff0080')], [1, 0, 128 / 255]);
  assert.deepEqual([...hexToRgb('#000000')], [0, 0, 0]);
});

test('there is one bar per skill, in its accent colour, on its snapshot field', () => {
  assert.deepEqual(COOLDOWN_BARS.map(b => b.field), ['shieldCooldown', 'cooldown', 'dashCooldown', 'slashCooldown']);
  assert.deepEqual(COOLDOWN_BARS.map(b => b.max), [7, 3, 7, 0.5]);
  const skills = [SKILLS.shield, SKILLS.fire, SKILLS.dash, SKILLS.slash];
  COOLDOWN_BARS.forEach((b, i) => assert.deepEqual([...b.color], [...hexToRgb(skills[i].color)], b.name));
  assert.equal(new Set(COOLDOWN_BARS.map(b => b.name)).size, COOLDOWN_BARS.length);
});

test('bars are stacked at distinct heights without overlapping', () => {
  const heights = COOLDOWN_BARS.map(b => b.height);
  for (let i = 1; i < heights.length; i++) assert.ok(heights[i] - heights[i - 1] >= 0.04 - 1e-9);
});

test('fill is hidden when ready and grows from 0 to 1 while recharging', () => {
  assert.equal(cooldownBarFill(0, 3), -1);
  assert.equal(cooldownBarFill(-0.1, 3), -1);
  assert.equal(cooldownBarFill(undefined, 3), -1);
  assert.equal(cooldownBarFill(NaN, 3), -1);
  assert.equal(cooldownBarFill(3, 3), 0);
  assert.equal(cooldownBarFill(1.5, 3), 0.5);
  assert.equal(cooldownBarFill(9, 3), 0);
  assert.ok(Math.abs(cooldownBarFill(0.125, 0.5) - 0.75) < 1e-12);
});

test('the bar stays anchored at its left edge while it grows', () => {
  for (const fill of [0, 0.25, 0.5, 1]) {
    const left = cooldownBarOffsetX(fill) - fill * COOLDOWN_BAR_WIDTH / 2;
    assert.ok(Math.abs(left + COOLDOWN_BAR_WIDTH / 2) < 1e-12);
  }
  assert.equal(cooldownBarOffsetX(1), 0);
});
