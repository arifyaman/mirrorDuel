import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { QUALITY_PRESETS, DEFAULT_QUALITY } from '../src/quality.js';
import { PIXEL_BUDGET } from '../src/pixel-budget.js';
import { MAX_LIGHTS_PER_CELL } from '../src/light-clusters.js';

// AGENTS.md is what the next person or agent reads before touching the client.
// Its "Rendering Performance & Quality Presets" section states numbers that
// live in the code; this keeps the two from drifting apart.
const AGENTS = readFileSync(fileURLToPath(new URL('../../AGENTS.md', import.meta.url)), 'utf8');
const HEADING = '### Rendering Performance & Quality Presets';

function section() {
  const start = AGENTS.indexOf(HEADING);
  assert.notEqual(start, -1, 'the section is missing from AGENTS.md');
  const end = AGENTS.indexOf('\n### ', start + HEADING.length);
  return AGENTS.slice(start, end === -1 ? undefined : end);
}

// The preset table as { low: [cells...], ... }, keyed by its first column.
function presetRows() {
  const rows = {};
  for (const line of section().split('\n')) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    if (Object.hasOwn(QUALITY_PRESETS, cells[0])) rows[cells[0]] = cells;
  }
  return rows;
}

const onOff = (flag) => (flag ? 'on' : 'off');

function budgetText(pixels) {
  if (pixels === Infinity) return 'none';
  for (const [w, h] of [[1920, 1080], [2560, 1440], [3840, 2160]]) {
    if (w * h === pixels) return `${w}x${h}`;
  }
  return String(pixels);
}

test('the preset table in AGENTS.md lists every preset with the values of quality.js', () => {
  const rows = presetRows();
  assert.deepEqual(Object.keys(rows).sort(), Object.keys(QUALITY_PRESETS).sort());
  for (const [name, preset] of Object.entries(QUALITY_PRESETS)) {
    assert.deepEqual(rows[name], [
      name,
      String(preset.maxPixelRatio),
      budgetText(PIXEL_BUDGET[name]),
      onOff(preset.taa),
      onOff(preset.bloom),
      String(preset.shadowResolution),
      String(preset.shadowDistance),
      preset.shadowType,
      onOff(preset.projectileLights),
    ], `row of ${name}`);
  }
});

test('the table has one column per preset setting plus the pixel budget', () => {
  // A setting added to quality.js has to get a column (and a line above).
  const settings = Object.keys(QUALITY_PRESETS[DEFAULT_QUALITY]).filter((key) => key !== 'name');
  assert.equal(presetRows()[DEFAULT_QUALITY].length, 1 + settings.length + 1);
});

test('AGENTS.md names the default preset and the light slot count of the code', () => {
  const text = section();
  assert.ok(text.includes(`default \`${DEFAULT_QUALITY}\``));
  assert.ok(text.includes(`${MAX_LIGHTS_PER_CELL} light slots per cell`));
});

test('the idle draw calls in AGENTS.md are the ones the frame budget test pins', () => {
  const budget = readFileSync(new URL('./frame-budget.test.js', import.meta.url), 'utf8');
  const pinned = /IDLE_TOTAL = \{ low: (\d+), medium: (\d+), high: (\d+) \}/.exec(budget);
  assert.ok(pinned, 'frame-budget.test.js no longer declares IDLE_TOTAL this way');
  assert.ok(section().includes(`${pinned[1]} / ${pinned[2]} / ${pinned[3]} draw calls on low / medium / high`));
});

test('every client file the section points to exists', () => {
  const names = new Set(section().match(/`[\w/-]+\.js`/g).map((name) => name.slice(1, -1)));
  assert.ok(names.size >= 8, `only ${names.size} files named`);
  for (const name of names) {
    const found = ['../src/', '../test/', '../../'].some((dir) => existsSync(new URL(dir + name, import.meta.url)));
    assert.ok(found, `${name} is not under client/src, client/test or the repo root`);
  }
  assert.ok(existsSync(new URL('../../ROADMAP-FPS.md', import.meta.url)));
});

test('the section uses plain dashes only', () => {
  assert.equal(section().includes('\u2014'), false);
});
