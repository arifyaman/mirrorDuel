import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SKILL_COLORS, HUD_SKILL_COLORS } from '../src/skill-colors.js';

test('every skill has a distinct 6-digit hex colour', () => {
  const names = Object.keys(SKILL_COLORS);
  assert.deepEqual(names, ['fire', 'dash', 'shield', 'slash']);
  for (const n of names) assert.match(SKILL_COLORS[n], /^#[0-9a-f]{6}$/, n);
  assert.equal(new Set(Object.values(SKILL_COLORS)).size, names.length);
});

test('the HUD order is fire, dash, shield and reuses the shared colours', () => {
  assert.deepEqual([...HUD_SKILL_COLORS], [SKILL_COLORS.fire, SKILL_COLORS.dash, SKILL_COLORS.shield]);
});

test('the tables cannot be mutated by callers', () => {
  assert.ok(Object.isFrozen(SKILL_COLORS));
  assert.ok(Object.isFrozen(HUD_SKILL_COLORS));
});
