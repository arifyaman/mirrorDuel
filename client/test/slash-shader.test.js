import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CRESCENT_VS, CRESCENT_FS, SLASH_UNIFORMS, SLASH_ANIMATED_UNIFORMS, SLASH_COLOR_UNIFORMS,
} from '../src/slash-shader.js';

// Names declared with the given qualifier ("uniform", "varying", "attribute").
function declared(src, qualifier) {
  const re = new RegExp(`^\\s*${qualifier}\\s+\\w+\\s+(\\w+)\\s*;`, 'gm');
  return [...src.matchAll(re)].map((m) => m[1]);
}

// How often a name is used as a whole word, declaration included.
function uses(src, name) {
  return [...src.matchAll(new RegExp(`\\b${name}\\b`, 'g'))].length;
}

test('the custom uniforms of both stages are exactly the listed slash uniforms', () => {
  const custom = new Set(
    [...declared(CRESCENT_VS, 'uniform'), ...declared(CRESCENT_FS, 'uniform')]
      .filter((name) => name.startsWith('u'))
  );
  assert.deepEqual([...custom].sort(), [...SLASH_UNIFORMS].sort());
  assert.equal(SLASH_UNIFORMS.length, SLASH_ANIMATED_UNIFORMS.length + SLASH_COLOR_UNIFORMS.length);
  assert.equal(new Set(SLASH_UNIFORMS).size, SLASH_UNIFORMS.length);
});

test('effects.js writes every slash uniform on the mesh instance', () => {
  const effects = readFileSync(new URL('../src/physics/effects.js', import.meta.url), 'utf8');
  for (const name of SLASH_UNIFORMS) {
    assert.ok(effects.includes(`meshInstance.setParameter('${name}'`), `${name} is never set`);
  }
});

test('both stages declare the same varyings', () => {
  const vs = declared(CRESCENT_VS, 'varying');
  assert.ok(vs.length > 0);
  assert.deepEqual(vs, declared(CRESCENT_FS, 'varying'));
});

test('nothing is declared and then left unused', () => {
  for (const src of [CRESCENT_VS, CRESCENT_FS]) {
    for (const qualifier of ['uniform', 'varying', 'attribute']) {
      for (const name of declared(src, qualifier)) {
        assert.ok(uses(src, name) >= 2, `${qualifier} ${name} is declared but never used`);
      }
    }
  }
});

test('the fragment stage has one pow and one sin, the rest are plain multiplies', () => {
  const code = CRESCENT_FS.replace(/\/\/.*$/gm, ''); // comments mention pow() too
  assert.equal(uses(code, 'pow'), 1);
  assert.equal(uses(code, 'sin'), 1);
  assert.equal(uses(code, 'normalize'), 0);
});
