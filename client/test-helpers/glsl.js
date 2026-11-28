// Small text checks shared by the shader tests (fireball core, slash crescent, shield).
// They read GLSL and JS source as plain strings, so no engine or GPU is needed.
// Lives outside test/ so the Node test runner does not pick it up as a test file.

import assert from 'node:assert/strict';

const QUALIFIERS = ['uniform', 'varying', 'attribute'];

// Names declared with the given qualifier ("uniform", "varying", "attribute").
export function declared(src, qualifier) {
  const re = new RegExp(`^\\s*${qualifier}\\s+\\w+\\s+(\\w+)\\s*;`, 'gm');
  return [...src.matchAll(re)].map((m) => m[1]);
}

// How often a name is used as a whole word, declaration included.
export function uses(src, name) {
  return [...src.matchAll(new RegExp(`\\b${name}\\b`, 'g'))].length;
}

// The source without its line comments, for counting calls that comments also mention.
export function stripComments(src) {
  return src.replace(/\/\/.*$/gm, '');
}

// The game's own uniforms of both stages, sorted. Engine uniforms are named
// "matrix_..." and are skipped; the game's all start with "u".
export function customUniforms(vs, fs) {
  const names = [...declared(vs, 'uniform'), ...declared(fs, 'uniform')]
    .filter((name) => name.startsWith('u'));
  return [...new Set(names)].sort();
}

// Every parameter name a JS source writes with `.setParameter('name', ...)`, in order.
export function writtenParameters(jsSrc) {
  return [...jsSrc.matchAll(/\.setParameter\('(\w+)'/g)].map((m) => m[1]);
}

// The listed uniforms are exactly the ones the two stages declare, with no duplicate.
export function assertUniformList(vs, fs, list) {
  assert.equal(new Set(list).size, list.length, 'the uniform list has a duplicate');
  assert.deepEqual(customUniforms(vs, fs), [...list].sort());
}

// The JS source writes no parameter name outside the list. Only valid for a file
// whose every `setParameter` call targets this one shader.
export function assertOnlyWrites(jsSrc, list) {
  const written = writtenParameters(jsSrc);
  assert.ok(written.length > 0, 'no setParameter call found');
  for (const name of written) {
    assert.ok(list.includes(name), `${name} is set but the shader does not declare it`);
  }
}

// The vertex stage hands over exactly the varyings the fragment stage reads.
export function assertSameVaryings(vs, fs) {
  const out = declared(vs, 'varying');
  assert.ok(out.length > 0);
  assert.deepEqual(out, declared(fs, 'varying'));
}

// No uniform, varying or attribute is declared and then never used.
export function assertNothingUnused(...stages) {
  for (const src of stages) {
    for (const qualifier of QUALIFIERS) {
      for (const name of declared(src, qualifier)) {
        assert.ok(uses(src, name) >= 2, `${qualifier} ${name} is declared but never used`);
      }
    }
  }
}
