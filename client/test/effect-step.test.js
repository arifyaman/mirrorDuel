import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stepEffects, clearEffects } from '../src/effect-step.js';

const tick = { frames: 1, ageStep: 10, step: 0.016 };

test('stepEffects ages every item and updates the live ones with their remaining life', () => {
  const list = [
    { name: 'a', elapsed: 0, duration: 100 },
    { name: 'b', elapsed: 40, duration: 100 },
  ];
  const seen = [];
  stepEffects(list, null, tick, () => assert.fail('nothing is done yet'), (item, life, t, extra) => {
    seen.push([item.name, life, t, extra]);
  }, 'drag');
  assert.equal(list[0].elapsed, 10);
  assert.equal(list[1].elapsed, 50);
  seen.sort((x, y) => x[0].localeCompare(y[0]));
  assert.deepEqual(seen, [['a', 0.9, tick, 'drag'], ['b', 0.5, tick, 'drag']]);
});

test('stepEffects retires a finished item exactly once, removes it and does not update it', () => {
  const physics = { tag: 'physics' };
  const list = [
    { name: 'done', elapsed: 95, duration: 100 },
    { name: 'live', elapsed: 0, duration: 100 },
    { name: 'exact', elapsed: 90, duration: 100 },
  ];
  const retired = [];
  const updated = [];
  stepEffects(list, physics, tick, (item, p) => {
    assert.equal(p, physics);
    retired.push(item.name);
  }, (item) => updated.push(item.name));
  assert.deepEqual(retired.sort(), ['done', 'exact']);
  assert.deepEqual(updated, ['live']);
  assert.deepEqual(list.map((i) => i.name), ['live']);
});

test('stepEffects visits every item even when several are removed in one pass', () => {
  const list = [];
  for (let i = 0; i < 9; i++) list.push({ id: i, elapsed: 0, duration: i % 2 ? 5 : 100 });
  const visited = new Set();
  stepEffects(list, null, tick, (item) => visited.add(item.id), (item) => visited.add(item.id));
  assert.equal(visited.size, 9);
  assert.deepEqual(list.map((i) => i.id).sort(), [0, 2, 4, 6, 8]);
});

test('stepEffects on an empty list does nothing', () => {
  stepEffects([], null, tick, () => assert.fail('retire'), () => assert.fail('update'));
});

test('the five particle effects in physics/effects.js all run through stepEffects', () => {
  const src = readFileSync(new URL('../src/physics/effects.js', import.meta.url), 'utf8');
  for (const list of ['_explosions', '_dashTrails', '_fireTrails', '_fireSparks', '_fireImpacts']) {
    assert.match(src, new RegExp(`stepEffects\\(physics\\.${list},`), `${list} is not stepped by stepEffects`);
  }
  // Only the slash crescent keeps a hand-written loop (its clock is in seconds).
  assert.equal(src.match(/swapRemove\(/g).length, 1);
});

test('clearEffects destroys every item once, in order, and empties the same array', () => {
  const list = [{ name: 'a' }, { name: 'b' }, { name: 'c' }];
  const same = list;
  const destroyed = [];
  clearEffects(list, (item) => destroyed.push(item.name));
  assert.deepEqual(destroyed, ['a', 'b', 'c']);
  assert.equal(same.length, 0);
});

test('clearEffects on an empty list destroys nothing', () => {
  const list = [];
  clearEffects(list, () => assert.fail('nothing to destroy'));
  assert.equal(list.length, 0);
});

// Every list effect is cleared through clearEffects, so no hand-written
// "destroy each, set length 0" loop can come back and miss a step.
test('physics/effects.js has no hand-written list clear', () => {
  const src = readFileSync(new URL('../src/physics/effects.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\.length = 0/);
  const lists = ['_explosions', '_dashTrails', '_slashes', '_fireTrails', '_fireSparks', '_fireImpacts'];
  for (const name of lists) {
    assert.match(src, new RegExp(`clearEffects\\(physics\\.${name}, destroy\\w+\\)`), name);
  }
});
