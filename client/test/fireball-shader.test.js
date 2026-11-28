import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FIREBALL_CORE_VS, FIREBALL_CORE_FS, FIREBALL_CORE_UNIFORMS } from '../src/fireball-shader.js';
import {
  uses, assertUniformList, assertOnlyWrites, assertSameVaryings, assertNothingUnused,
} from '../test-helpers/glsl.js';

test('the custom uniforms of both stages are exactly the ones set per fireball', () => {
  assertUniformList(FIREBALL_CORE_VS, FIREBALL_CORE_FS, FIREBALL_CORE_UNIFORMS);
});

test('projectiles.js writes every fireball core uniform on the mesh instance', () => {
  const src = readFileSync(new URL('../src/physics/projectiles.js', import.meta.url), 'utf8');
  for (const name of FIREBALL_CORE_UNIFORMS) {
    assert.ok(src.includes(`core.setParameter('${name}'`), `${name} is never set`);
  }
  // The material is shared by every fireball, so nothing may be written on it
  // or on a mesh instance under a name the shader does not declare.
  assertOnlyWrites(src, FIREBALL_CORE_UNIFORMS);
});

test('both stages declare the same varyings', () => {
  assertSameVaryings(FIREBALL_CORE_VS, FIREBALL_CORE_FS);
});

test('nothing is declared and then left unused', () => {
  assertNothingUnused(FIREBALL_CORE_VS, FIREBALL_CORE_FS);
});

test('the fragment stage does no per-pixel normalise or trigonometry', () => {
  assert.equal(uses(FIREBALL_CORE_FS, 'normalize'), 0);
  assert.equal(uses(FIREBALL_CORE_FS, 'sin'), 0);
});
