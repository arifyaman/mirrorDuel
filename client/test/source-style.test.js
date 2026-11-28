import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Source-level style rules for everything under client/src. They are checked on
// the text so a new file is covered without having to be listed here.
const SRC = fileURLToPath(new URL('../src/', import.meta.url));

function sourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (name.endsWith('.js')) out.push(path);
  }
  return out;
}

const files = sourceFiles(SRC).map((path) => ({
  name: relative(SRC, path),
  lines: readFileSync(path, 'utf8').split('\n'),
}));

// Every "file:line" where `test(line, nextLines)` is true.
function offenders(test) {
  const found = [];
  for (const { name, lines } of files) {
    lines.forEach((line, i) => {
      if (test(line, lines, i)) found.push(`${name}:${i + 1}`);
    });
  }
  return found;
}

test('the style check sees the source files', () => {
  assert.ok(files.length >= 20, `only ${files.length} files found under src/`);
});

test('no em dash in the client source (project rule: use a plain dash)', () => {
  assert.deepEqual(offenders((line) => line.includes('\u2014')), []);
});

test('a catch that names its error uses it', () => {
  const unused = offenders((line, lines, i) => {
    const m = /catch\s*\(\s*(\w+)\s*\)\s*\{(.*)$/.exec(line);
    if (!m) return false;
    // Scan the rest of this line and the catch body up to its closing brace.
    let depth = 1;
    let body = '';
    let text = m[2];
    for (let j = i; depth > 0 && j < lines.length; text = lines[++j] ?? '') {
      for (const ch of text) {
        if (ch === '{') depth++;
        else if (ch === '}' && --depth === 0) break;
        body += ch;
      }
      body += '\n';
    }
    return !new RegExp(`\\b${m[1]}\\b`).test(body);
  });
  assert.deepEqual(unused, [], 'use the optional catch binding: `catch {`');
});
