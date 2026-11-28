import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CRESCENT_VS, CRESCENT_FS, SLASH_UNIFORMS, SLASH_ANIMATED_UNIFORMS, SLASH_COLOR_UNIFORMS,
} from '../src/slash-shader.js';
import {
  uses, stripComments, assertUniformList, assertOnlyWrites, assertSameVaryings, assertNothingUnused,
} from '../test-helpers/glsl.js';

test('the custom uniforms of both stages are exactly the listed slash uniforms', () => {
  assertUniformList(CRESCENT_VS, CRESCENT_FS, SLASH_UNIFORMS);
  assert.equal(SLASH_UNIFORMS.length, SLASH_ANIMATED_UNIFORMS.length + SLASH_COLOR_UNIFORMS.length);
});

test('effects.js writes every slash uniform on the mesh instance', () => {
  const effects = readFileSync(new URL('../src/physics/effects.js', import.meta.url), 'utf8');
  for (const name of SLASH_UNIFORMS) {
    assert.ok(effects.includes(`meshInstance.setParameter('${name}'`), `${name} is never set`);
  }
  // The crescent is the only shader material in effects.js and its material is
  // shared by every slash, so no other parameter name may be written there.
  assertOnlyWrites(effects, SLASH_UNIFORMS);
});

test('both stages declare the same varyings', () => {
  assertSameVaryings(CRESCENT_VS, CRESCENT_FS);
});

test('nothing is declared and then left unused', () => {
  assertNothingUnused(CRESCENT_VS, CRESCENT_FS);
});

test('the fragment stage has one pow and one sin, the rest are plain multiplies', () => {
  const code = stripComments(CRESCENT_FS); // comments mention pow() too
  assert.equal(uses(code, 'pow'), 1);
  assert.equal(uses(code, 'sin'), 1);
  assert.equal(uses(code, 'normalize'), 0);
});
