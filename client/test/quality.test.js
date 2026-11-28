import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_QUALITY, QUALITY_PRESETS, SHADOW_TYPES, qualityName, qualitySettings, presetDescription,
} from '../src/quality.js';

const sceneSource = readFileSync(new URL('../src/scene.js', import.meta.url), 'utf8');

test('the default preset is high', () => {
  assert.equal(DEFAULT_QUALITY, 'high');
  assert.equal(qualityName(''), 'high');
  assert.equal(qualityName(undefined), 'high');
  assert.equal(qualityName(null), 'high');
  assert.equal(qualityName('?perf=1'), 'high');
});

test('the URL picks the preset', () => {
  assert.equal(qualityName('?quality=low'), 'low');
  assert.equal(qualityName('?quality=medium'), 'medium');
  assert.equal(qualityName('?quality=high'), 'high');
  assert.equal(qualityName('?perf=1&quality=low'), 'low');
  assert.equal(qualityName('quality=medium'), 'medium');
});

test('the preset name is case and space insensitive', () => {
  assert.equal(qualityName('?quality=LOW'), 'low');
  assert.equal(qualityName('?quality=Medium'), 'medium');
  assert.equal(qualityName('?quality=%20low%20'), 'low');
});

test('an unknown or empty preset falls back to the default', () => {
  assert.equal(qualityName('?quality='), 'high');
  assert.equal(qualityName('?quality'), 'high');
  assert.equal(qualityName('?quality=ultra'), 'high');
  assert.equal(qualityName('?quality=0'), 'high');
  // Names inherited from Object.prototype are not presets.
  assert.equal(qualityName('?quality=constructor'), 'high');
  assert.equal(qualityName('?quality=__proto__'), 'high');
  assert.equal(qualityName('?quality=toString'), 'high');
});

test('qualitySettings returns the named preset', () => {
  assert.equal(qualitySettings('?quality=low'), QUALITY_PRESETS.low);
  assert.equal(qualitySettings('?quality=medium'), QUALITY_PRESETS.medium);
  assert.equal(qualitySettings(''), QUALITY_PRESETS.high);
  assert.equal(qualitySettings('?quality=nope'), QUALITY_PRESETS.high);
});

test('there are exactly three presets and each knows its name', () => {
  assert.deepEqual(Object.keys(QUALITY_PRESETS).sort(), ['high', 'low', 'medium']);
  for (const [name, preset] of Object.entries(QUALITY_PRESETS)) {
    assert.equal(preset.name, name);
  }
});

test('every preset sets every field with a sane value', () => {
  const fields = [
    'bloom', 'maxPixelRatio', 'name', 'projectileLights', 'shadowDistance',
    'shadowResolution', 'shadowType', 'taa',
  ];
  for (const preset of Object.values(QUALITY_PRESETS)) {
    assert.deepEqual(Object.keys(preset).sort(), fields);
    assert.equal(typeof preset.taa, 'boolean');
    assert.equal(typeof preset.bloom, 'boolean');
    assert.equal(typeof preset.projectileLights, 'boolean');
    assert.ok(preset.maxPixelRatio >= 0.5 && preset.maxPixelRatio <= 2);
    assert.ok(SHADOW_TYPES.includes(preset.shadowType));
    // Shadow maps are power-of-two textures.
    assert.ok(preset.shadowResolution >= 256 && preset.shadowResolution <= 4096);
    assert.equal(Math.log2(preset.shadowResolution) % 1, 0);
    assert.ok(preset.shadowDistance > 0);
  }
});

test('the presets cannot be changed at run time', () => {
  assert.ok(Object.isFrozen(QUALITY_PRESETS));
  for (const preset of Object.values(QUALITY_PRESETS)) assert.ok(Object.isFrozen(preset));
});

test('a lower preset never costs more than a higher one', () => {
  const { low, medium, high } = QUALITY_PRESETS;
  const pairs = [[low, medium], [medium, high]];
  const filterCost = (p) => SHADOW_TYPES.indexOf(p.shadowType);
  for (const [a, b] of pairs) {
    assert.ok(a.maxPixelRatio <= b.maxPixelRatio);
    assert.ok(a.shadowResolution <= b.shadowResolution);
    assert.ok(a.shadowDistance <= b.shadowDistance);
    assert.ok(filterCost(a) <= filterCost(b));
    assert.ok(Number(a.taa) <= Number(b.taa));
    assert.ok(Number(a.bloom) <= Number(b.bloom));
    assert.ok(Number(a.projectileLights) <= Number(b.projectileLights));
  }
  // And low is really cheaper than high in every dimension it can be.
  assert.ok(low.maxPixelRatio < high.maxPixelRatio);
  assert.ok(low.shadowResolution < high.shadowResolution);
  assert.ok(!low.taa && !low.bloom && !low.projectileLights);
});

test('scene.js maps every shadow type name to an engine constant', async () => {
  const pc = await import('playcanvas');
  for (const type of SHADOW_TYPES) {
    const m = new RegExp(`${type}: (SHADOW_PCF\\d_32F)`).exec(sceneSource);
    assert.ok(m, `scene.js has no mapping for ${type}`);
    assert.equal(typeof pc[m[1]], 'number');
    assert.equal(m[1], `SHADOW_${type.toUpperCase()}_32F`);
  }
  // The engine's own default filter is the one the high preset asks for.
  assert.equal(pc.SHADOW_PCF3_32F, 0);
  assert.equal(QUALITY_PRESETS.high.shadowType, 'pcf3');
});

test('the scene reads its shadow and post-processing settings from the preset', () => {
  for (const field of ['shadowResolution', 'shadowDistance', 'shadowType', 'taa', 'bloom']) {
    assert.ok(sceneSource.includes(`quality.${field}`), `scene.js does not use quality.${field}`);
  }
  // No hard-coded shadow map size left behind.
  assert.ok(!/shadowResolution:\s*\d/.test(sceneSource));
});

test('the description line summarizes the preset without inventing numbers', () => {
  assert.equal(
    presetDescription('low'),
    '0.75x render - no TAA - no bloom - 512px shadows'
  );
  const high = presetDescription('high');
  assert.match(high, /TAA/);
  assert.match(high, /bloom/);
  assert.match(high, /1024px shadows/);
  assert.match(high, /fireball lights/);
  // Unknown and missing names summarize the default.
  assert.equal(presetDescription('ultra'), presetDescription(DEFAULT_QUALITY));
  assert.equal(presetDescription(undefined), presetDescription(DEFAULT_QUALITY));
});
