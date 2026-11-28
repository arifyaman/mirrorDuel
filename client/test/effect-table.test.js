import test from 'node:test';
import assert from 'node:assert/strict';
import { defineEffects, updateEffectTable, clearEffectTable } from '../src/effect-table.js';

const noop = () => {};

test('defineEffects rejects an entry without update or clear', () => {
  assert.throws(() => defineEffects([{ name: 'a', update: noop }]), /no clear/);
  assert.throws(() => defineEffects([{ name: 'a', clear: noop }]), /no update/);
});

test('defineEffects rejects a missing or duplicate name', () => {
  assert.throws(() => defineEffects([{ update: noop, clear: noop }]), /name/);
  assert.throws(
    () => defineEffects([
      { name: 'a', update: noop, clear: noop },
      { name: 'a', update: noop, clear: noop },
    ]),
    /duplicate/,
  );
});

test('defineEffects returns a frozen copy in the given order', () => {
  const entries = [
    { name: 'a', update: noop, clear: noop },
    { name: 'b', update: noop, clear: noop },
  ];
  const table = defineEffects(entries);
  assert.notEqual(table, entries);
  assert.ok(Object.isFrozen(table));
  assert.deepEqual(table.map((e) => e.name), ['a', 'b']);
});

test('update and clear reach every entry once, in table order', () => {
  const calls = [];
  const entry = (name) => ({
    name,
    update: (physics, tick, dt) => calls.push(['update', name, physics, tick, dt]),
    clear: (physics) => calls.push(['clear', name, physics]),
  });
  const table = defineEffects([entry('a'), entry('b'), entry('c')]);
  const physics = {};
  const tick = { frames: 1, ageStep: 16, step: 0.016 };

  updateEffectTable(table, physics, tick, 0.016);
  assert.deepEqual(calls, [
    ['update', 'a', physics, tick, 0.016],
    ['update', 'b', physics, tick, 0.016],
    ['update', 'c', physics, tick, 0.016],
  ]);

  calls.length = 0;
  clearEffectTable(table, physics);
  assert.deepEqual(calls, [
    ['clear', 'a', physics],
    ['clear', 'b', physics],
    ['clear', 'c', physics],
  ]);
});
