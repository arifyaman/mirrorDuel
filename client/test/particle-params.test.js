// The pooled particles share one material per kind and carry their look in
// mesh instance parameters (src/particle-params.js). These tests pin that the
// parameters are exactly what a material of its own would have uploaded, and
// that effects.js no longer updates a material per particle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PARAM_DIFFUSE,
  PARAM_EMISSIVE,
  PARAM_EMISSIVE_INTENSITY,
  PARAM_OPACITY,
  colorUniform,
  setParticleColors,
  setParticleFade,
} from '../src/particle-params.js';
import { PLAYER_PALETTE } from '../src/palette.js';

const EFFECTS_SRC = readFileSync(new URL('../src/physics/effects.js', import.meta.url), 'utf8');

async function headlessApp() {
  const pc = await import('playcanvas');
  const canvas = {
    width: 16,
    height: 16,
    style: {},
    getBoundingClientRect: () => ({ width: 16, height: 16 }),
    addEventListener() {},
    removeEventListener() {},
  };
  const device = new pc.NullGraphicsDevice(canvas);
  const app = new pc.AppBase(canvas);
  const options = new pc.AppOptions();
  options.graphicsDevice = device;
  options.componentSystems = [pc.RenderComponentSystem];
  options.resourceHandlers = [];
  app.init(options);
  return { pc, app, device };
}

// What a material of its own uploads for the four values, the way the
// particles were drawn before: set the properties, update, read the uniforms.
function ownMaterialUniforms(pc, app, device, diffuse, emissive, opacity, emissiveIntensity) {
  const mat = new pc.StandardMaterial();
  mat.diffuse = new pc.Color(diffuse[0], diffuse[1], diffuse[2]);
  mat.emissive = new pc.Color(emissive[0], emissive[1], emissive[2]);
  mat.opacity = opacity;
  mat.emissiveIntensity = emissiveIntensity;
  mat.update();
  mat.updateUniforms(device, app.scene);
  const data = (name) => mat.parameters[name].data;
  return {
    diffuse: Array.from(data(PARAM_DIFFUSE)),
    emissive: Array.from(data(PARAM_EMISSIVE)),
    opacity: data(PARAM_OPACITY),
    emissiveIntensity: data(PARAM_EMISSIVE_INTENSITY),
  };
}

test('the parameter names are the uniforms the standard material uploads', async () => {
  const { pc, app, device } = await headlessApp();
  const mat = new pc.StandardMaterial();
  mat.update();
  mat.updateUniforms(device, app.scene);
  for (const name of [PARAM_DIFFUSE, PARAM_EMISSIVE, PARAM_EMISSIVE_INTENSITY, PARAM_OPACITY]) {
    assert.ok(mat.parameters[name], `${name} is not a standard material uniform`);
  }
});

test('colorUniform is bit for bit the colour a material of its own uploads', async () => {
  const { pc, app, device } = await headlessApp();
  const colors = [];
  for (const pal of [PLAYER_PALETTE[1], PLAYER_PALETTE[2]]) {
    colors.push(pal.body, pal.glow, pal.fireTrailCore, pal.fireTrailEdge, ...pal.fireSparks);
  }
  assert.ok(colors.length >= 10);
  for (const rgb of colors) {
    const own = ownMaterialUniforms(pc, app, device, rgb, rgb, 0.5, 2);
    const ours = colorUniform(rgb);
    assert.ok(ours instanceof Float32Array);
    assert.deepEqual(Array.from(ours), own.diffuse);
    assert.deepEqual(Array.from(ours), own.emissive);
  }
});

test('colorUniform returns a fresh array per call', () => {
  const a = colorUniform([1, 0.5, 0]);
  const b = colorUniform([0, 0.5, 1]);
  assert.notEqual(a, b);
  assert.equal(a[0], 1);
  assert.equal(b[0], 0);
});

test('a particle on the shared material carries the uniforms of a material of its own', async () => {
  const { pc, app, device } = await headlessApp();
  const shared = new pc.StandardMaterial();
  shared.update();
  shared.updateUniforms(device, app.scene);
  shared.dirty = false; // the renderer clears the flag once the uniforms are up to date
  const before = { ...shared.parameters };

  const pal = PLAYER_PALETTE[2];
  const looks = [
    { diffuse: pal.body, emissive: pal.glow, opacity: 0.35, intensity: 1.5 },
    { diffuse: pal.fireSparks[0], emissive: pal.fireSparks[0], opacity: 1, intensity: 3 },
    { diffuse: pal.fireTrailCore, emissive: pal.fireTrailCore, opacity: 0.55 * 0.25, intensity: 2.5 * 0.25 },
  ];
  for (const look of looks) {
    const entity = new pc.Entity('particle', app);
    entity.addComponent('render', { type: 'box', material: shared, castShadows: false });
    const mi = entity.render.meshInstances[0];
    setParticleColors(mi, colorUniform(look.diffuse), colorUniform(look.emissive));
    setParticleFade(mi, look.opacity, look.intensity);

    const own = ownMaterialUniforms(pc, app, device, look.diffuse, look.emissive, look.opacity, look.intensity);
    assert.deepEqual(Array.from(mi.parameters[PARAM_DIFFUSE].data), own.diffuse);
    assert.deepEqual(Array.from(mi.parameters[PARAM_EMISSIVE].data), own.emissive);
    assert.equal(mi.parameters[PARAM_OPACITY].data, own.opacity);
    assert.equal(mi.parameters[PARAM_EMISSIVE_INTENSITY].data, own.emissiveIntensity);
    // Exactly the four overrides, applied in every pass.
    assert.deepEqual(Object.keys(mi.parameters).sort(), [PARAM_DIFFUSE, PARAM_EMISSIVE, PARAM_EMISSIVE_INTENSITY, PARAM_OPACITY].sort());
    for (const name of Object.keys(mi.parameters)) assert.equal(mi.parameters[name].passFlags, 0xffffffff);
    entity.destroy();
  }
  // The shared material itself is never written to.
  assert.equal(shared.dirty, false);
  assert.deepEqual(Object.keys(shared.parameters), Object.keys(before));
});

test('a fade step keeps the parameter records and allocates no new ones', async () => {
  const { pc, app } = await headlessApp();
  const entity = new pc.Entity('particle', app);
  entity.addComponent('render', { type: 'box', material: new pc.StandardMaterial(), castShadows: false });
  const mi = entity.render.meshInstances[0];
  setParticleFade(mi, 1, 3);
  const opacity = mi.parameters[PARAM_OPACITY];
  const intensity = mi.parameters[PARAM_EMISSIVE_INTENSITY];
  setParticleFade(mi, 0.5, 1.5);
  assert.equal(mi.parameters[PARAM_OPACITY], opacity);
  assert.equal(mi.parameters[PARAM_EMISSIVE_INTENSITY], intensity);
  assert.equal(opacity.data, 0.5);
  assert.equal(intensity.data, 1.5);
});

// Retiring or draining particles destroys entities only, never the material.
test('destroying a particle entity leaves the shared material alive', async () => {
  const { pc, app } = await headlessApp();
  const shared = new pc.StandardMaterial();
  const a = new pc.Entity('a', app);
  const b = new pc.Entity('b', app);
  a.addComponent('render', { type: 'box', material: shared, castShadows: false });
  b.addComponent('render', { type: 'box', material: shared, castShadows: false });
  a.destroy();
  assert.equal(b.render.meshInstances[0].material, shared);
  assert.equal(b.render.material, shared);
});

test('effects.js updates no material per pooled particle', () => {
  // The only material still animated is the one each death explosion owns.
  const updates = EFFECTS_SRC.match(/^.*\.update\(\);$/gm) || [];
  const animated = updates.filter((line) => !/^ {4}mat\.update\(\);$|^ {2}material\.update\(\);$|^ {2}mat\.update\(\);$/.test(line));
  assert.deepEqual(animated.map((l) => l.trim()), ['exp.material.update();']);
  // Pooled particles never reach for their material again after they are built.
  assert.equal((EFFECTS_SRC.match(/\.render\.material/g) || []).length, 1, 'only the addParticleSphere comment mentions render.material');
  assert.doesNotMatch(EFFECTS_SRC, /mat\.destroy\(\)/);
});

test('each kind of pooled particle has one material, built in one place', () => {
  assert.equal((EFFECTS_SRC.match(/new StandardMaterial\(\)/g) || []).length, 3, 'explosion, fire particles, dash ghosts');
  assert.match(EFFECTS_SRC, /function getFireParticleMaterial\(physics\) \{\n {2}if \(!physics\._fireParticleMaterial\) \{/);
  assert.match(EFFECTS_SRC, /function getDashGhostMaterial\(physics\) \{\n {2}if \(!physics\._dashGhostMaterial\) \{/);
  assert.equal((EFFECTS_SRC.match(/getFireParticleMaterial\(physics\)\)/g) || []).length, 2, 'trail puffs and sparks');
  assert.equal((EFFECTS_SRC.match(/getDashGhostMaterial\(physics\)/g) || []).length, 2, 'the definition and the ghost builder');
});

// A shared material keeps an overridden uniform for its following draws, so a
// particle that skipped one of the four would be drawn with its neighbour's.
test('every spawn sets both the colours and the fade of the particle', () => {
  const spawns = EFFECTS_SRC.match(/Pool\(physics\)\.acquire\(\);\n {2}const meshInstance = \w+\.render\.meshInstances\[0\];\n {2}setParticleColors\(meshInstance, [^\n]+\);\n {2}setParticleFade\(meshInstance, [^\n]+\);/g) || [];
  assert.equal(spawns.length, 3, 'trail puff, spark, dash ghost');
  assert.equal((EFFECTS_SRC.match(/Pool\(physics\)\.acquire\(\)/g) || []).length, 3);
});
