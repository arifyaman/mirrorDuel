import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SKILLS, HUD_SKILLS } from '../src/skills.js';

test('every skill has a name, a key and a distinct 6-digit hex colour', () => {
  const ids = Object.keys(SKILLS);
  assert.deepEqual(ids, ['fire', 'dash', 'shield', 'slash']);
  for (const id of ids) {
    const s = SKILLS[id];
    assert.match(s.color, /^#[0-9a-f]{6}$/, id);
    assert.ok(s.name.length > 0, id);
    assert.ok(s.key.length > 0, id);
  }
  for (const field of ['name', 'key', 'color']) {
    assert.equal(new Set(ids.map(id => SKILLS[id][field])).size, ids.length, field);
  }
});

test('names, keys and colours match the documented controls', () => {
  assert.deepEqual(ids(SKILLS, 'name'), ['Fire', 'Dash', 'Shield', 'Slash']);
  assert.deepEqual(ids(SKILLS, 'key'), ['R', 'Space', 'F', 'Click']);
  assert.deepEqual(ids(SKILLS, 'color'), ['#ff4444', '#ffaa00', '#4488ff', '#44ffee']);
});

test('the HUD order is fire, dash, shield and reuses the shared descriptors', () => {
  assert.deepEqual([...HUD_SKILLS], [SKILLS.fire, SKILLS.dash, SKILLS.shield]);
});

test('the tables cannot be mutated by callers', () => {
  assert.ok(Object.isFrozen(SKILLS));
  assert.ok(Object.isFrozen(HUD_SKILLS));
  for (const s of Object.values(SKILLS)) assert.ok(Object.isFrozen(s));
});

function ids(table, field) {
  return Object.values(table).map(s => s[field]);
}
