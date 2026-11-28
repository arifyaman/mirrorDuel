// Source guard: every `this.field` used by the long-lived client classes is
// created in that class's constructor, and every field a class creates is read
// somewhere in src/ or index.html. A field that first appears in a method reads
// `undefined` until that method has run, and a field that is only ever written
// is dead state.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const SRC = new URL('../src/', import.meta.url);
const FILES = [
  'game.js', 'ui.js', 'scene.js', 'input.js',
  'network/webtransport.js', 'game-title.js', 'audio.js', 'help-modal.js',
  'nickname-modal.js',
];
// Fields that are written once and never read on purpose: they only keep an
// object that lives for the page (and wires itself up) reachable from the game.
const HELD_ONLY = new Set(['audioButton']);

function sourceFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) out.push(...sourceFiles(url));
    else if (entry.name.endsWith('.js')) out.push(readFileSync(url, 'utf8'));
  }
  return out;
}
const ALL_SRC = sourceFiles(SRC).join('\n') + readFileSync(new URL('../index.html', import.meta.url), 'utf8');

// Body of the first constructor in `src`, found by matching braces.
function constructorBody(src) {
  const head = src.match(/\n {2}constructor\([^)]*\) \{/);
  if (!head) return null;
  let i = head.index + head[0].length;
  for (let depth = 1; depth > 0; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') depth--;
  }
  return src.slice(head.index + head[0].length, i - 1);
}

function analyse(file) {
  const src = readFileSync(new URL(file, SRC), 'utf8');
  const ctor = constructorBody(src);
  const created = new Set([...(ctor || '').matchAll(/\bthis\.(\w+) = /g)].map((m) => m[1]));
  const methods = new Set([...src.matchAll(/\n {2}(?:async )?(\w+)\([^)]*\) \{/g)].map((m) => m[1]));
  const used = new Set([...src.matchAll(/\bthis\.(\w+)/g)].map((m) => m[1]));
  return { ctor, created, methods, used };
}

for (const file of FILES) {
  const { ctor, created, methods, used } = analyse(file);

  test(`${file}: the constructor is found and creates fields`, () => {
    assert.ok(ctor, 'constructor not found');
    assert.ok(created.size >= 5, `only ${created.size} fields found`);
  });

  test(`${file}: every field in use is created in the constructor`, () => {
    assert.deepEqual([...used].filter((f) => !created.has(f) && !methods.has(f)), []);
  });

  test(`${file}: every field the constructor creates is read somewhere`, () => {
    const writeOnly = [...created].filter((f) => !HELD_ONLY.has(f)).filter((f) => {
      const uses = ALL_SRC.match(new RegExp(`\\.${f}\\b`, 'g')) || [];
      const writes = ALL_SRC.match(new RegExp(`\\.${f} = `, 'g')) || [];
      return uses.length === writes.length;
    });
    assert.deepEqual(writeOnly, []);
  });
}
