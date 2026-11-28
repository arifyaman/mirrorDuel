import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIREBALL_CORE_VS, FIREBALL_CORE_FS, FIREBALL_CORE_UNIFORMS } from '../src/fireball-shader.js';

// Names declared with the given qualifier ("uniform", "varying", "attribute").
function declared(src, qualifier) {
  const re = new RegExp(`^\\s*${qualifier}\\s+\\w+\\s+(\\w+)\\s*;`, 'gm');
  return [...src.matchAll(re)].map((m) => m[1]);
}

// How often a name is used as a whole word, declaration included.
function uses(src, name) {
  return [...src.matchAll(new RegExp(`\\b${name}\\b`, 'g'))].length;
}

test('the custom uniforms of both stages are exactly the ones set per fireball', () => {
  const custom = new Set(
    [...declared(FIREBALL_CORE_VS, 'uniform'), ...declared(FIREBALL_CORE_FS, 'uniform')]
      .filter((name) => name.startsWith('u'))
  );
  assert.deepEqual([...custom].sort(), [...FIREBALL_CORE_UNIFORMS].sort());
});

test('both stages declare the same varyings', () => {
  const vs = declared(FIREBALL_CORE_VS, 'varying');
  assert.ok(vs.length > 0);
  assert.deepEqual(vs, declared(FIREBALL_CORE_FS, 'varying'));
});

test('nothing is declared and then left unused', () => {
  for (const src of [FIREBALL_CORE_VS, FIREBALL_CORE_FS]) {
    for (const qualifier of ['uniform', 'varying', 'attribute']) {
      for (const name of declared(src, qualifier)) {
        assert.ok(uses(src, name) >= 2, `${qualifier} ${name} is declared but never used`);
      }
    }
  }
});

test('the fragment stage does no per-pixel normalise or trigonometry', () => {
  assert.equal(uses(FIREBALL_CORE_FS, 'normalize'), 0);
  assert.equal(uses(FIREBALL_CORE_FS, 'sin'), 0);
});
