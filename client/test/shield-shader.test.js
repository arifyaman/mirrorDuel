import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SHIELD_VS, SHIELD_FS, SHIELD_UNIFORMS, SHIELD_ANIMATED_UNIFORMS, SHIELD_COLOR_UNIFORMS,
} from '../src/shield-shader.js';

// Names declared with the given qualifier ("uniform", "varying", "attribute").
function declared(src, qualifier) {
  const re = new RegExp(`^\\s*${qualifier}\\s+\\w+\\s+(\\w+)\\s*;`, 'gm');
  return [...src.matchAll(re)].map((m) => m[1]);
}

// How often a name is used as a whole word, declaration included.
function uses(src, name) {
  return [...src.matchAll(new RegExp(`\\b${name}\\b`, 'g'))].length;
}

const shields = readFileSync(new URL('../src/physics/shields.js', import.meta.url), 'utf8');
const updateBody = shields.slice(shields.indexOf('export function updateAllShields'));

test('the custom uniforms of both stages are exactly the listed shield uniforms', () => {
  const custom = new Set(
    [...declared(SHIELD_VS, 'uniform'), ...declared(SHIELD_FS, 'uniform')]
      .filter((name) => name.startsWith('u'))
  );
  assert.deepEqual([...custom].sort(), [...SHIELD_UNIFORMS].sort());
  assert.equal(SHIELD_UNIFORMS.length, SHIELD_ANIMATED_UNIFORMS.length + SHIELD_COLOR_UNIFORMS.length);
  assert.equal(new Set(SHIELD_UNIFORMS).size, SHIELD_UNIFORMS.length);
});

test('shields.js gives every shield uniform a value at creation', () => {
  const createBody = shields.slice(0, shields.indexOf('export function updateAllShields'));
  for (const name of SHIELD_UNIFORMS) {
    assert.ok(createBody.includes(`mat.setParameter('${name}'`), `${name} has no initial value`);
  }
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
  const vs = declared(SHIELD_VS, 'varying');
  assert.ok(vs.length > 0);
  assert.deepEqual(vs, declared(SHIELD_FS, 'varying'));
});

test('nothing is declared and then left unused', () => {
  for (const src of [SHIELD_VS, SHIELD_FS]) {
    for (const qualifier of ['uniform', 'varying', 'attribute']) {
      for (const name of declared(src, qualifier)) {
        assert.ok(uses(src, name) >= 2, `${qualifier} ${name} is declared but never used`);
      }
    }
  }
});

test('the fragment stage discards nearly transparent pixels before writing colour', () => {
  const code = SHIELD_FS.replace(/\/\/.*$/gm, '');
  assert.ok(code.indexOf('discard') > 0);
  assert.ok(code.indexOf('discard') < code.indexOf('gl_FragColor'));
});

test('the time-only terms are computed per vertex, not per pixel', () => {
  const vs = SHIELD_VS.replace(/\/\/.*$/gm, '');
  const fs = SHIELD_FS.replace(/\/\/.*$/gm, '');
  assert.equal(uses(fs, 'uTime'), 0);
  assert.ok(uses(vs, 'uTime') >= 2);
  // The only sin left in the fragment stage is the per-cell hash.
  assert.equal(uses(fs, 'sin'), 1);
  assert.ok(fs.includes('vAnim.xy') && fs.includes('vAnim.z'));
});
