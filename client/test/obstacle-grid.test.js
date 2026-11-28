import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sameObstacleMap } from '../src/obstacle-grid.js';

const grid = () => [true, false, false, true, false, false];

test('two maps with the same cells and size are equal', () => {
  assert.equal(sameObstacleMap(grid(), 3, 2, grid(), 3, 2), true);
});

test('one different cell makes the maps differ', () => {
  const other = grid();
  other[5] = true;
  assert.equal(sameObstacleMap(grid(), 3, 2, other, 3, 2), false);
});

test('the same cells in a different shape are a different map', () => {
  assert.equal(sameObstacleMap(grid(), 3, 2, grid(), 2, 3), false);
});

test('cells are compared by truthiness', () => {
  assert.equal(sameObstacleMap([1, 0, 0, 1], 2, 2, [true, false, false, true], 2, 2), true);
});

test('every way of saying "no map" is the same empty arena', () => {
  assert.equal(sameObstacleMap(null, 0, 0, null, 0, 0), true);
  assert.equal(sameObstacleMap(null, 0, 0, undefined, 20, 20), true);
  assert.equal(sameObstacleMap(null, 0, 0, grid(), 0, 2), true);
});

test('an empty arena differs from a real map, even an all-clear one is kept apart from a blocked one', () => {
  assert.equal(sameObstacleMap(null, 0, 0, grid(), 3, 2), false);
  assert.equal(sameObstacleMap(grid(), 3, 2, null, 0, 0), false);
  assert.equal(sameObstacleMap([false, false], 2, 1, [false, true], 2, 1), false);
});

test('the scene skips the cube rebuild when the map did not change', () => {
  const src = readFileSync(new URL('../src/scene.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('createObstacles(grid, width, height) {'));
  const guard = body.indexOf('sameObstacleMap(');
  const destroy = body.indexOf('.destroy()');
  assert.ok(guard > 0, 'createObstacles compares the incoming map to the last one');
  assert.ok(guard < destroy, 'the comparison comes before any cube is destroyed');
});
