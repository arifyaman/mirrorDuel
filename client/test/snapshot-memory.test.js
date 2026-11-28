import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forgetAbsentPlayers, deadPlayerLeft } from '../src/snapshot-memory.js';

test('entries of players still in the snapshot are kept untouched', () => {
  const record = { 1: 80, 2: 55 };
  forgetAbsentPlayers(record, [{ id: 1 }, { id: 2 }]);
  assert.deepEqual(record, { 1: 80, 2: 55 });
});

test('the entry of a player who left is dropped', () => {
  const record = { 1: 80, 2: 55 };
  forgetAbsentPlayers(record, [{ id: 1 }]);
  assert.deepEqual(record, { 1: 80 });
});

test('an empty snapshot forgets everyone and an empty record is fine', () => {
  const record = { 1: { fire: 1 }, 2: { fire: 0 } };
  forgetAbsentPlayers(record, []);
  assert.deepEqual(record, {});
  forgetAbsentPlayers(record, [{ id: 1 }]);
  assert.deepEqual(record, {});
});

test('a replacement with the same id is seen as new after the gap', () => {
  const record = { 1: 100, 2: 0 };
  forgetAbsentPlayers(record, [{ id: 1 }]);
  assert.equal(record[2], undefined);
});

test('deadPlayerLeft is true only for a dead player who is absent', () => {
  assert.equal(deadPlayerLeft({ 1: 100, 2: 0 }, [{ id: 1 }]), true);
  assert.equal(deadPlayerLeft({ 1: 100, 2: 0 }, [{ id: 1 }, { id: 2 }]), false);
  assert.equal(deadPlayerLeft({ 1: 100, 2: 40 }, [{ id: 1 }]), false);
  assert.equal(deadPlayerLeft({ 1: 0, 2: 40 }, [{ id: 1 }]), false);
  assert.equal(deadPlayerLeft({}, []), false);
});
