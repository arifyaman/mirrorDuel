// Source guard: every private `physics._field` read or written by the modules
// in src/physics/ is created in the Physics constructor, and every field the
// constructor creates is used. A typo in a field name would otherwise read
// `undefined` (or quietly create a second list) only at runtime.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const DIR = new URL('../src/physics/', import.meta.url);
const INDEX_SRC = readFileSync(new URL('index.js', DIR), 'utf8');

const ctor = INDEX_SRC.match(/constructor\(app\) \{([\s\S]*?)\n {2}\}/);
const declared = new Set([...(ctor ? ctor[1] : '').matchAll(/this\.(_\w+) =/g)].map((m) => m[1]));

// Field name -> files that use it, from `physics._x` in the helper modules,
// `this._x` in the class methods, and `physics[POOL_KEYS.x]` via the key table.
const used = new Map();
function note(field, file) {
  if (!used.has(field)) used.set(field, new Set());
  used.get(field).add(file);
}
for (const file of readdirSync(DIR).filter((f) => f.endsWith('.js'))) {
  const src = readFileSync(new URL(file, DIR), 'utf8');
  for (const m of src.matchAll(/\bphysics\.(_\w+)/g)) note(m[1], file);
  const keyTable = src.match(/const POOL_KEYS = Object\.freeze\(\{([^}]*)\}\);/);
  if (keyTable) for (const m of keyTable[1].matchAll(/'(_\w+)'/g)) note(m[1], file);
}
const methods = INDEX_SRC.slice(ctor.index + ctor[0].length);
for (const m of methods.matchAll(/\bthis\.(_\w+)/g)) note(m[1], 'index.js');

test('the Physics constructor is found and declares private fields', () => {
  assert.ok(ctor, 'constructor(app) not found in physics/index.js');
  assert.ok(declared.size >= 10, `only ${declared.size} fields found`);
  assert.ok(used.size >= 10, `only ${used.size} used fields found`);
});

test('every private physics field in use is created in the constructor', () => {
  const missing = [...used].filter(([field]) => !declared.has(field)).map(([field, files]) => `${field} (${[...files].join(', ')})`);
  assert.deepEqual(missing, []);
});

test('every private field the constructor creates is used', () => {
  assert.deepEqual([...declared].filter((field) => !used.has(field)), []);
});
