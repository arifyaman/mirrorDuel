import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SHIELD_VS, SHIELD_FS, SHIELD_UNIFORMS, SHIELD_ANIMATED_UNIFORMS, SHIELD_COLOR_UNIFORMS,
} from '../src/shield-shader.js';
import {
  uses, stripComments, assertUniformList, assertOnlyWrites, assertSameVaryings, assertNothingUnused,
} from '../test-helpers/glsl.js';

const shields = readFileSync(new URL('../src/physics/shields.js', import.meta.url), 'utf8');
const updateBody = shields.slice(shields.indexOf('export function updateAllShields'));

test('the custom uniforms of both stages are exactly the listed shield uniforms', () => {
  assertUniformList(SHIELD_VS, SHIELD_FS, SHIELD_UNIFORMS);
  assert.equal(SHIELD_UNIFORMS.length, SHIELD_ANIMATED_UNIFORMS.length + SHIELD_COLOR_UNIFORMS.length);
});

test('shields.js gives every shield uniform a value at creation', () => {
  const createBody = shields.slice(0, shields.indexOf('export function updateAllShields'));
  for (const name of SHIELD_UNIFORMS) {
    assert.ok(createBody.includes(`mat.setParameter('${name}'`), `${name} has no initial value`);
  }
  // The shield is the only shader material in shields.js, so no parameter may be
  // written there under a name the shader does not declare.
  assertOnlyWrites(shields, SHIELD_UNIFORMS);
});

test('shields.js rewrites every animated uniform in the per-frame update', () => {
  for (const name of SHIELD_ANIMATED_UNIFORMS) {
    assert.ok(updateBody.includes(`mat.setParameter('${name}'`), `${name} is never updated`);
  }
  for (const name of SHIELD_COLOR_UNIFORMS) {
    assert.ok(!updateBody.includes(`'${name}'`), `${name} should be written once, not per frame`);
  }
});

test('both stages declare the same varyings', () => {
  assertSameVaryings(SHIELD_VS, SHIELD_FS);
});

test('nothing is declared and then left unused', () => {
  assertNothingUnused(SHIELD_VS, SHIELD_FS);
});

test('the fragment stage discards nearly transparent pixels before writing colour', () => {
  const code = stripComments(SHIELD_FS);
  assert.ok(code.indexOf('discard') > 0);
  assert.ok(code.indexOf('discard') < code.indexOf('gl_FragColor'));
});

test('the time-only terms are computed per vertex, not per pixel', () => {
  const vs = stripComments(SHIELD_VS);
  const fs = stripComments(SHIELD_FS);
  assert.equal(uses(fs, 'uTime'), 0);
  assert.ok(uses(vs, 'uTime') >= 2);
  // The only sin left in the fragment stage is the per-cell hash.
  assert.equal(uses(fs, 'sin'), 1);
  assert.ok(fs.includes('vAnim.xy') && fs.includes('vAnim.z'));
});
