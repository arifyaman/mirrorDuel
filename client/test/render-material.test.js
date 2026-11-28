import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../src', import.meta.url));

function sourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (name.endsWith('.js')) out.push(path);
  }
  return out;
}

// A primitive render component built without a material gets the engine's
// default material first. Passing `material` to addComponent avoids that swap.
test('no source file swaps a render material after the component is added', () => {
  const offenders = [];
  for (const path of sourceFiles(SRC)) {
    const lines = readFileSync(path, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/(\.render|Render|\brender)\.material\s*=[^=]/.test(line)) {
        offenders.push(`${path.slice(SRC.length + 1)}:${i + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(offenders, []);
});

test('every primitive render component is created with its material', () => {
  const offenders = [];
  for (const path of sourceFiles(SRC)) {
    const lines = readFileSync(path, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/addComponent\('render',\s*\{\s*type:/.test(line) && !/\bmaterial\b/.test(line)) {
        offenders.push(`${path.slice(SRC.length + 1)}:${i + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(offenders, []);
});
