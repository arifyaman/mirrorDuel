import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const EFFECTS_SRC = read('../src/physics/effects.js');
const INDEX_SRC = read('../src/physics/index.js');

// The pool fields are named once in the POOL_KEYS table and built lazily
// through `particlePool(physics, POOL_KEYS.xxx, build, max)`.
const keyTable = EFFECTS_SRC.match(/const POOL_KEYS = Object\.freeze\(\{([^}]*)\}\);/);
const poolKeys = new Map(
  [...(keyTable ? keyTable[1] : '').matchAll(/(\w+): '(_\w+Pool)'/g)].map((m) => [m[1], m[2]]),
);
const pools = [...poolKeys.values()];
const built = [...EFFECTS_SRC.matchAll(/particlePool\(physics, POOL_KEYS\.(\w+),/g)].map((m) => m[1]);

test('effects.js builds the pools this test expects', () => {
  assert.deepEqual([...pools].sort(), ['_dashGhostPool', '_fireSparkPool', '_fireTrailPool']);
});

// One place builds pools, so every pooled entity is parented the same way.
test('createPool is only called by the shared particlePool helper', () => {
  assert.equal((EFFECTS_SRC.match(/createPool\(/g) || []).length, 1);
});

// A pool built under a key that is not in the table would never be drained,
// and a table entry nobody builds is dead.
test('every pool is built exactly once, through a POOL_KEYS entry', () => {
  assert.deepEqual([...built].sort(), [...poolKeys.keys()].sort());
  // No pool field name is spelled out anywhere but the table.
  for (const name of pools) {
    assert.equal(EFFECTS_SRC.split(`'${name}'`).length - 1, 1, `${name} is repeated as a string`);
  }
});

// A pool that is never drained keeps its idle entities and materials alive
// after the room is left. The drain walks the whole table, once, after the
// live effects are cleared.
test('every effect pool is drained when effects are cleared', () => {
  assert.match(
    EFFECTS_SRC,
    /function drainEffectPools\(physics\) \{\n {2}for \(const key of Object\.values\(POOL_KEYS\)\) \{\n {4}if \(physics\[key\]\) physics\[key\]\.drain\(destroyParticle\);/,
  );
  assert.match(
    EFFECTS_SRC,
    /export function clearAllEffects\(physics\) \{\n {2}clearEffectTable\(EFFECTS, physics\);\n {2}drainEffectPools\(physics\);\n\}/,
  );
  assert.equal((EFFECTS_SRC.match(/\.drain\(/g) || []).length, 1);
});

test('every effect pool is declared in the Physics constructor', () => {
  for (const name of pools) {
    assert.ok(INDEX_SRC.includes(`this.${name} = null`), `${name} is not declared in physics/index.js`);
  }
});

// A pooled entity is parked disabled, so whoever takes it out must enable it,
// and the one shared retire function must disable it before parking it.
test('pooled entities are disabled on retire and enabled on acquire', () => {
  const retires = EFFECTS_SRC.match(/function retire\w+\(/g) || [];
  assert.deepEqual(retires, ['function retireParticle(']);
  assert.match(EFFECTS_SRC, /function retireParticle\(pool, entity\) \{\n {2}entity\.enabled = false;/);
  // Nothing hands an entity back to a pool except retireParticle.
  assert.equal((EFFECTS_SRC.match(/\.release\(/g) || []).length, 1);
  const acquires = EFFECTS_SRC.match(/Pool\(physics\)\.acquire\(\)/g) || [];
  const enables = EFFECTS_SRC.match(/\.enabled = true;/g) || [];
  assert.equal(acquires.length, pools.length);
  assert.equal(enables.length, acquires.length);
});
