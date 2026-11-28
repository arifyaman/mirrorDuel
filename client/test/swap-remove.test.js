import { test } from 'node:test';
import assert from 'node:assert/strict';
import { swapRemove } from '../src/swap-remove.js';

test('removing the last element just shortens the list', () => {
  const list = ['a', 'b', 'c'];
  swapRemove(list, 2);
  assert.deepEqual(list, ['a', 'b']);
});

test('removing an earlier element moves the last one into its slot', () => {
  const list = ['a', 'b', 'c', 'd'];
  swapRemove(list, 1);
  assert.deepEqual(list, ['a', 'd', 'c']);
});

test('removing the only element empties the list', () => {
  const list = ['a'];
  swapRemove(list, 0);
  assert.deepEqual(list, []);
});

test('a backward loop visits every element exactly once while removing', () => {
  for (let mask = 0; mask < 64; mask++) {
    const list = [0, 1, 2, 3, 4, 5];
    const visited = [];
    for (let i = list.length - 1; i >= 0; i--) {
      const value = list[i];
      visited.push(value);
      if (mask & (1 << value)) swapRemove(list, i);
    }
    assert.deepEqual(visited.sort(), [0, 1, 2, 3, 4, 5], `mask ${mask}`);
    const expected = [0, 1, 2, 3, 4, 5].filter((v) => !(mask & (1 << v)));
    assert.deepEqual(list.sort(), expected, `mask ${mask}`);
  }
});
