import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncProjectiles } from '../src/projectile-sync.js';

function harness() {
  const log = [];
  const ctx = { tag: 'ctx' };
  const create = (c, proj) => {
    assert.equal(c, ctx);
    log.push('create ' + proj.id);
    return { from: proj };
  };
  const remove = (c, id, data) => {
    assert.equal(c, ctx);
    log.push('remove ' + id + ' ' + data.from.id);
  };
  const store = new Map();
  return { log, store, sync: (projs) => syncProjectiles(store, projs, ctx, create, remove) };
}

test('a fireball seen for the first time is created and stored', () => {
  const h = harness();
  const p = { id: 7 };
  h.sync([p]);
  assert.deepEqual(h.log, ['create 7']);
  assert.equal(h.store.get(7).from, p);
});

test('a fireball that stays in the snapshot is neither recreated nor removed', () => {
  const h = harness();
  h.sync([{ id: 1 }]);
  const data = h.store.get(1);
  h.sync([{ id: 1 }]);
  h.sync([{ id: 1 }]);
  assert.deepEqual(h.log, ['create 1']);
  assert.equal(h.store.get(1), data);
});

test('a fireball missing from the snapshot is removed once', () => {
  const h = harness();
  h.sync([{ id: 1 }, { id: 2 }]);
  h.sync([{ id: 2 }]);
  h.sync([{ id: 2 }]);
  assert.deepEqual(h.log, ['create 1', 'create 2', 'remove 1 1']);
  assert.deepEqual([...h.store.keys()], [2]);
});

test('two fireballs ending in the same snapshot are both removed', () => {
  const h = harness();
  h.sync([{ id: 1 }, { id: 2 }, { id: 3 }]);
  h.log.length = 0;
  h.sync([{ id: 2 }]);
  assert.deepEqual(h.log, ['remove 1 1', 'remove 3 3']);
  assert.deepEqual([...h.store.keys()], [2]);
});

test('an empty snapshot removes everything', () => {
  const h = harness();
  h.sync([{ id: 1 }, { id: 2 }]);
  h.sync([]);
  assert.equal(h.store.size, 0);
  assert.deepEqual(h.log.slice(2), ['remove 1 1', 'remove 2 2']);
});

test('a reused id spawns again after its removal, and a swap in one snapshot does both', () => {
  const h = harness();
  h.sync([{ id: 5 }]);
  h.sync([{ id: 6 }]);
  h.sync([{ id: 5 }]);
  assert.deepEqual(h.log, ['create 5', 'create 6', 'remove 5 5', 'create 5', 'remove 6 6']);
});

test('the remove callback may delete the entry itself', () => {
  const store = new Map();
  const removed = [];
  const create = (_c, proj) => proj;
  const remove = (_c, id) => { removed.push(id); store.delete(id); };
  syncProjectiles(store, [{ id: 1 }, { id: 2 }, { id: 3 }], null, create, remove);
  syncProjectiles(store, [], null, create, remove);
  assert.deepEqual(removed, [1, 2, 3]);
  assert.equal(store.size, 0);
});

test('no state leaks between two different stores', () => {
  const a = harness();
  const b = harness();
  a.sync([{ id: 1 }]);
  b.sync([{ id: 2 }]);
  a.sync([{ id: 1 }]);
  assert.deepEqual(a.log, ['create 1']);
  assert.deepEqual(b.log, ['create 2']);
});
