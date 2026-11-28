import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../src/pool.js';

function countingPool(max) {
  let built = 0;
  const pool = createPool(() => ({ id: ++built }), max);
  return { pool, built: () => built };
}

test('an empty pool builds a new object on every acquire', () => {
  const { pool, built } = countingPool(4);
  assert.notEqual(pool.acquire(), pool.acquire());
  assert.equal(built(), 2);
});

test('a released object is handed out again instead of building a new one', () => {
  const { pool, built } = countingPool(4);
  const a = pool.acquire();
  assert.equal(pool.release(a), true);
  assert.equal(pool.idle, 1);
  assert.equal(pool.acquire(), a);
  assert.equal(pool.idle, 0);
  assert.equal(built(), 1);
});

test('a full pool refuses a release so the caller can dispose of the object', () => {
  const { pool } = countingPool(2);
  const items = [pool.acquire(), pool.acquire(), pool.acquire()];
  assert.equal(pool.release(items[0]), true);
  assert.equal(pool.release(items[1]), true);
  assert.equal(pool.release(items[2]), false);
  assert.equal(pool.idle, 2);
});

test('a pool with max 0 never keeps anything', () => {
  const { pool, built } = countingPool(0);
  assert.equal(pool.release(pool.acquire()), false);
  pool.acquire();
  assert.equal(built(), 2);
});

test('drain disposes of every idle object once and empties the pool', () => {
  const { pool, built } = countingPool(4);
  const a = pool.acquire();
  const b = pool.acquire();
  pool.release(a);
  pool.release(b);
  const disposed = [];
  pool.drain((item) => disposed.push(item));
  assert.deepEqual(disposed.sort((x, y) => x.id - y.id), [a, b]);
  assert.equal(pool.idle, 0);
  pool.drain(() => assert.fail('nothing left to dispose'));
  pool.acquire();
  assert.equal(built(), 3);
});
