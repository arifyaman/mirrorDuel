import { Entity, MeshInstance, ShaderMaterial, StandardMaterial, BLEND_ADDITIVE, BLEND_NORMAL, CULLFACE_BACK, SEMANTIC_POSITION, SEMANTIC_TEXCOORD0, createMesh } from 'playcanvas';
import { swapRemove } from '../swap-remove.js';
import { createPool } from '../pool.js';
import { PLAYER_PALETTE, playerPalette } from '../palette.js';
import { toColor } from './to-color.js';
import { gradientRgb } from '../color.js';
import { clampEffectDt, effectTick, shrinkTo, dragFactor } from '../effect-clock.js';
import { stepEffects, clearEffects } from '../effect-step.js';
import { stepHurtBounce, hurtBounceY } from '../hurt-bounce.js';
import { SLASH_DURATION, slashExpired, slashSweep, slashAlpha } from '../slash-timing.js';
import { SLASH_HEIGHT, SLASH_SCALE_X, SLASH_SCALE_Z, slashSpawnX, slashSpawnZ, buildCrescentGeometry } from '../slash-placement.js';
import { CRESCENT_VS, CRESCENT_FS } from '../slash-shader.js';
import { facingYawDeg } from '../facing.js';
import { randomDirection, randomPick, randomRange, randomSpread } from '../random-dir.js';
import { impactCarry } from '../impact-carry.js';
import { NO_SHADOW } from '../no-shadow.js';
import { defineEffects, updateEffectTable, clearEffectTable } from '../effect-table.js';
import { createParticleSphereMesh } from '../particle-sphere.js';
import { colorUniform, setParticleColors, setParticleFade } from '../particle-params.js';

// One low-polygon sphere mesh (particle-sphere.js) is shared by every trail
// puff, ember, impact spark and explosion particle. It is built on first use
// and kept for the whole session, like the crescent mesh.
function getParticleSphereMesh(physics) {
  if (!physics._particleSphereMesh) {
    const mesh = createParticleSphereMesh(physics.app.graphicsDevice);
    // Hold a reference of our own, so a destroyed particle's mesh instance
    // dropping its reference never destroys the shared mesh.
    mesh.incRefCount();
    physics._particleSphereMesh = mesh;
  }
  return physics._particleSphereMesh;
}

// Gives `entity` a render component that draws the shared particle sphere
// with `material`. The material is also set on the component itself, so
// `entity.render.material` returns it like it does for a primitive.
function addParticleSphere(physics, entity, material) {
  const meshInstance = new MeshInstance(getParticleSphereMesh(physics), material, entity);
  entity.addComponent('render', { material, meshInstances: [meshInstance], ...NO_SHADOW });
}


// A pooled particle owns nothing but its entity: the mesh and the material
// are shared and kept for the whole session.
function destroyParticle(entity) {
  entity.destroy();
}

// The short-lived particles (trail puffs, sparks, dash ghosts) are pooled the
// same way: `physics[key]` is built on first use, `build(physics)` returns a new entity
// drawn with the shared material of its kind, and at most `max` idle ones are kept.
// The look of each particle (colours, opacity, glow) lives in mesh instance
// parameters, see particle-params.js.
function particlePool(physics, key, build, max) {
  if (!physics[key]) {
    physics[key] = createPool(() => {
      const entity = build(physics);
      physics.app.root.addChild(entity);
      return entity;
    }, max);
  }
  return physics[key];
}

// Parks a finished particle for reuse, or frees it when the pool is full.
function retireParticle(pool, entity) {
  entity.enabled = false;
  if (!pool.release(entity)) destroyParticle(entity);
}

// The `physics` field each pool lives on, named once so a typo fails as an
// undefined key in the tests instead of silently building a second pool.
const POOL_KEYS = Object.freeze({
  fireTrail: '_fireTrailPool',
  fireSpark: '_fireSparkPool',
  dashGhost: '_dashGhostPool',
});

// Frees the idle particles of every pool that was ever built. Runs once when
// the room is left, after the live effects are gone, so nothing is kept alive
// for a match that may never come.
function drainEffectPools(physics) {
  for (const key of Object.values(POOL_KEYS)) {
    if (physics[key]) physics[key].drain(destroyParticle);
  }
}

// Death explosion look. The particles of one explosion share one material.
const EXPLOSION_PARTICLES = 24;
const EXPLOSION_DURATION_MS = 1200;
const EXPLOSION_EMISSIVE = 2.0;
// Random ranges below are written as a minimum plus a width (see randomRange).
const EXPLOSION_SCALE_MIN = 0.05;
const EXPLOSION_SCALE_RANGE = 0.15;
const EXPLOSION_SPEED_MIN = 1.5;
const EXPLOSION_SPEED_RANGE = 3;
// Each particle gets a random kick now and then, which makes the cloud boil.
const EXPLOSION_KICK_MIN = 0.6;
const EXPLOSION_KICK_RANGE = 1.2;
const EXPLOSION_KICK_INTERVAL_MIN_MS = 20;
const EXPLOSION_KICK_INTERVAL_RANGE_MS = 100;
const EXPLOSION_FIRST_KICK_RANGE_MS = 80; // the first kick comes a little sooner
const EXPLOSION_SPAWN_JITTER = 0.2; // full width of the random spawn offset per axis
const EXPLOSION_DRAG = 0.96; // velocity kept per reference frame

function destroyExplosion(exp) {
  for (const p of exp.particles) p.entity.destroy();
  exp.material.destroy();
}

function stepExplosion(exp, decay, { step }, drag) {
  const elapsed = exp.elapsed;
  for (const p of exp.particles) {
    if (elapsed > p.nextDirChange) {
      const jitter = randomRange(EXPLOSION_KICK_MIN, EXPLOSION_KICK_RANGE);
      const dir = randomDirection();
      p.vx += dir.x * jitter;
      p.vy += dir.y * jitter;
      p.vz += dir.z * jitter;
      p.nextDirChange = elapsed + randomRange(EXPLOSION_KICK_INTERVAL_MIN_MS, EXPLOSION_KICK_INTERVAL_RANGE_MS);
    }
    p.vx *= drag;
    p.vy *= drag;
    p.vz *= drag;
    p.entity.translate(p.vx * step, p.vy * step, p.vz * step);
    const s = p.initialScale * decay;
    p.entity.setLocalScale(s, s, s);
  }
  exp.material.opacity = decay;
  exp.material.emissiveIntensity = decay * EXPLOSION_EMISSIVE;
  exp.material.update();
}

function updateExplosions(physics, tick) {
  stepEffects(physics._explosions, physics, tick, destroyExplosion, stepExplosion, dragFactor(EXPLOSION_DRAG, tick.frames));
}

function finishDashGhost(t, physics) {
  retireParticle(dashGhostPool(physics), t.entity);
}

function stepDashGhost(t, alpha, { step }) {
  setParticleFade(t.meshInstance, alpha * DASH_GHOST_OPACITY, alpha * DASH_GHOST_EMISSIVE_INTENSITY);

  t.entity.translate(t.driftX * alpha * step, t.driftY * alpha * step, t.driftZ * alpha * step);
  const s = DASH_GHOST_SCALE * shrinkTo(DASH_GHOST_MIN_SCALE_FRACTION, alpha);
  t.entity.setLocalScale(s, s, s);
}

function updateDashTrails(physics, tick) {
  stepEffects(physics._dashTrails, physics, tick, finishDashGhost, stepDashGhost);
}

function updateSlashes(physics, dt) {
  // Clamped like the other effects: a hitch pauses the sweep instead of
  // jumping past it or dropping the crescent unseen.
  const step = clampEffectDt(dt);
  for (let i = physics._slashes.length - 1; i >= 0; i--) {
    const s = physics._slashes[i];
    s.elapsed += step;

    if (slashExpired(s.elapsed)) {
      // The mesh and material are shared by every slash, so only the entity goes.
      if (s.entity.parent) s.entity.parent.removeChild(s.entity);
      s.entity.destroy();
      swapRemove(physics._slashes, i);
      continue;
    }

    setSlashUniforms(s.meshInstance, s.elapsed);
  }
}

// The three animated crescent uniforms all follow from the slash's age. Used at
// spawn (age 0) and every frame after, so a new slash can never be drawn with
// the uniforms unset, whatever the order of snapshot handling and effect update.
function setSlashUniforms(meshInstance, elapsed) {
  meshInstance.setParameter('uTime', elapsed);
  meshInstance.setParameter('uSweep', slashSweep(elapsed));
  meshInstance.setParameter('uAlpha', slashAlpha(elapsed));
}

// The hop height is written on every rendered frame, not only when a snapshot
// arrives, so it stays smooth above 60Hz and a player whose hop ends while
// snapshots are late is put back on the floor instead of hanging in the air.
function updateHurtBounces(physics, dt) {
  for (const [id, b] of physics._hurtBounces) {
    const landed = stepHurtBounce(b, dt);
    const entity = physics.playerEntities.get(id);
    const y = hurtBounceY(b);
    if (entity && y !== null) {
      const pos = entity.getPosition();
      entity.setPosition(pos.x, y, pos.z);
    }
    if (landed) physics._hurtBounces.delete(id);
  }
}

export function createExplosion(physics, x, y, z, rgb) {
  // Every particle of one explosion fades on the same curve, so they share a
  // single material: one material update per frame instead of one per particle.
  const color = toColor(rgb);
  const material = new StandardMaterial();
  material.diffuse = color;
  material.emissive = color;
  material.emissiveIntensity = EXPLOSION_EMISSIVE;
  material.opacity = 1;
  material.blendType = BLEND_NORMAL;
  material.alphaWrite = false;
  material.update();
  const particles = [];
  for (let i = 0; i < EXPLOSION_PARTICLES; i++) {
    const e = new Entity('explode');
    addParticleSphere(physics, e, material);
    const scale = randomRange(EXPLOSION_SCALE_MIN, EXPLOSION_SCALE_RANGE);
    e.setLocalScale(scale, scale, scale);
    e.setPosition(x + randomSpread(EXPLOSION_SPAWN_JITTER), y + randomSpread(EXPLOSION_SPAWN_JITTER), z + randomSpread(EXPLOSION_SPAWN_JITTER));
    physics.app.root.addChild(e);
    const speed = randomRange(EXPLOSION_SPEED_MIN, EXPLOSION_SPEED_RANGE);
    const dir = randomDirection();
    particles.push({
      entity: e,
      initialScale: scale,
      vx: dir.x * speed,
      vy: dir.y * speed,
      vz: dir.z * speed,
      nextDirChange: randomRange(EXPLOSION_KICK_INTERVAL_MIN_MS, EXPLOSION_FIRST_KICK_RANGE_MS),
    });
  }
  const explosion = { particles, material, elapsed: 0, duration: EXPLOSION_DURATION_MS };
  physics._explosions.push(explosion);
  return explosion;
}

// ---- Fireball trail / sparks / impact ----

// Each trail puff picks one of this many tones between the palette's trail core
// and trail edge colour, so a puff never has to build a colour of its own.
const FIRE_TRAIL_TONES = 8;

// Fire particle colours as uniform values (see particle-params.js), built once
// per player at module load from the shared palette. They are shared by every
// trail puff and spark and must never be mutated.
function fireParticleColors(pal) {
  return {
    trail: gradientRgb(pal.fireTrailCore, pal.fireTrailEdge, FIRE_TRAIL_TONES).map(colorUniform),
    sparks: pal.fireSparks.map(colorUniform)
  };
}

const FIRE_PALETTE = {
  1: fireParticleColors(PLAYER_PALETTE[1]),
  2: fireParticleColors(PLAYER_PALETTE[2])
};

// Look of the fire particles at spawn; the fades scale these same numbers down.
const FIRE_TRAIL_OPACITY = 0.55;
const FIRE_TRAIL_EMISSIVE_INTENSITY = 2.5;
const FIRE_SPARK_EMISSIVE_INTENSITY = 3.0; // sparks and impact burst, both start fully opaque

// Random size, speed and lifetime of each fire particle, as a minimum plus a
// width (see randomRange).
const FIRE_TRAIL_SCALE_MIN = 0.09;
const FIRE_TRAIL_SCALE_RANGE = 0.05;
const FIRE_TRAIL_DURATION_MIN_MS = 320;
const FIRE_TRAIL_DURATION_RANGE_MS = 120;
const FIRE_TRAIL_DRIFT_UP_MIN = 0.1;
const FIRE_TRAIL_DRIFT_UP_RANGE = 0.15;
const FIRE_SPARK_SCALE_MIN = 0.025;
const FIRE_SPARK_SCALE_RANGE = 0.045;
const FIRE_SPARK_SPEED_MIN = 0.8;
const FIRE_SPARK_SPEED_RANGE = 1.8;
const FIRE_SPARK_DURATION_MIN_MS = 220;
const FIRE_SPARK_DURATION_RANGE_MS = 160;
const FIRE_IMPACT_SCALE_MIN = 0.04;
const FIRE_IMPACT_SCALE_RANGE = 0.1;
const FIRE_IMPACT_SPEED_MIN = 1.0;
const FIRE_IMPACT_SPEED_RANGE = 2.2;

// Spawn offsets and sideways drift, as the full width of a centred random
// offset per axis (see randomSpread).
const FIRE_TRAIL_SPAWN_JITTER = 0.05;
const FIRE_TRAIL_DRIFT_SIDE = 0.15;
const FIRE_IMPACT_SPAWN_JITTER = 0.1;

// How each fire particle moves and ends. Drag is the velocity kept per
// reference frame, gravity the downward speed gained per reference frame.
const FIRE_TRAIL_MIN_SCALE_FRACTION = 0.3; // size left at the end of the fade
const FIRE_SPARK_LIFT = 0.5; // extra upward speed, so embers always rise first
const FIRE_SPARK_DRAG = 0.94;
const FIRE_SPARK_GRAVITY = 0.12;
const FIRE_IMPACT_PARTICLES = 9;
const FIRE_IMPACT_DURATION_MS = 420;
const FIRE_IMPACT_DRAG = 0.9;

// A fireball drops a trail puff every 28ms of flight and each lives under half a
// second, so finished puffs are parked and reused instead of
// being rebuilt about 36 times a second. Sized for three fireballs in the air.
const FIRE_TRAIL_POOL_MAX = 48;

function buildFireTrail(physics) {
  const entity = new Entity('fireTrail');
  addParticleSphere(physics, entity, getFireParticleMaterial(physics));
  return entity;
}

function fireTrailPool(physics) {
  return particlePool(physics, POOL_KEYS.fireTrail, buildFireTrail, FIRE_TRAIL_POOL_MAX);
}

// Embers and impact-burst particles are the same kind of spark (both start
// fully opaque), so they share one pool: an ember is born
// every 70ms of flight and each impact needs nine at once. Sized for the embers
// of three fireballs plus one burst.
const FIRE_SPARK_POOL_MAX = 32;

function buildFireSpark(physics) {
  const entity = new Entity('fireSpark');
  addParticleSphere(physics, entity, getFireParticleMaterial(physics));
  return entity;
}

function fireSparkPool(physics) {
  return particlePool(physics, POOL_KEYS.fireSpark, buildFireSpark, FIRE_SPARK_POOL_MAX);
}

// Hands out a spark at full strength. A reused spark still carries its faded
// look, so every field the fade touches is set again here.
function acquireFireSpark(physics, color, scale, x, y, z) {
  const spark = fireSparkPool(physics).acquire();
  const meshInstance = spark.render.meshInstances[0];
  setParticleColors(meshInstance, color, color);
  setParticleFade(meshInstance, 1, FIRE_SPARK_EMISSIVE_INTENSITY);
  spark.setLocalScale(scale, scale, scale);
  spark.setPosition(x, y, z);
  spark.enabled = true;
  return spark;
}


// Unlit additive glow: the one material of every trail puff, ember and impact
// spark, built on first use and kept for the whole session like the crescent
// material. It is never touched again; each particle overrides the colours,
// the opacity and the glow strength on its own mesh instance.
function getFireParticleMaterial(physics) {
  if (!physics._fireParticleMaterial) {
    const mat = new StandardMaterial();
    mat.blendType = BLEND_ADDITIVE;
    mat.alphaWrite = false;
    mat.useLighting = false;
    mat.update();
    physics._fireParticleMaterial = mat;
  }
  return physics._fireParticleMaterial;
}

// An unknown owner falls back to player 1's fire, like the fireball core does.
function firePalette(ownerId) {
  return FIRE_PALETTE[ownerId] || FIRE_PALETTE[1];
}

export function spawnFireTrailSegment(physics, ownerId, x, y, z) {
  const tones = firePalette(ownerId).trail;
  const color = randomPick(tones);

  // A reused puff still carries its faded look, so every field the fade
  // touches is set again here.
  const seg = fireTrailPool(physics).acquire();
  const meshInstance = seg.render.meshInstances[0];
  setParticleColors(meshInstance, color, color);
  setParticleFade(meshInstance, FIRE_TRAIL_OPACITY, FIRE_TRAIL_EMISSIVE_INTENSITY);
  seg.enabled = true;
  const scale = randomRange(FIRE_TRAIL_SCALE_MIN, FIRE_TRAIL_SCALE_RANGE);
  seg.setLocalScale(scale, scale, scale);
  seg.setPosition(x + randomSpread(FIRE_TRAIL_SPAWN_JITTER), y + randomSpread(FIRE_TRAIL_SPAWN_JITTER), z + randomSpread(FIRE_TRAIL_SPAWN_JITTER));

  const puff = {
    entity: seg,
    meshInstance,
    elapsed: 0,
    duration: randomRange(FIRE_TRAIL_DURATION_MIN_MS, FIRE_TRAIL_DURATION_RANGE_MS),
    initialScale: scale,
    driftX: randomSpread(FIRE_TRAIL_DRIFT_SIDE),
    driftY: randomRange(FIRE_TRAIL_DRIFT_UP_MIN, FIRE_TRAIL_DRIFT_UP_RANGE),
    driftZ: randomSpread(FIRE_TRAIL_DRIFT_SIDE)
  };
  physics._fireTrails.push(puff);
  return puff;
}

function finishFireTrail(t, physics) {
  retireParticle(fireTrailPool(physics), t.entity);
}

function stepFireTrail(t, alpha, { step }) {
  setParticleFade(t.meshInstance, alpha * FIRE_TRAIL_OPACITY, alpha * FIRE_TRAIL_EMISSIVE_INTENSITY);

  t.entity.translate(t.driftX * alpha * step, t.driftY * alpha * step, t.driftZ * alpha * step);
  const s = t.initialScale * shrinkTo(FIRE_TRAIL_MIN_SCALE_FRACTION, alpha);
  t.entity.setLocalScale(s, s, s);
}

function updateFireTrail(physics, tick) {
  stepEffects(physics._fireTrails, physics, tick, finishFireTrail, stepFireTrail);
}

export function spawnFireSpark(physics, ownerId, x, y, z) {
  const pal = firePalette(ownerId);
  const color = randomPick(pal.sparks);

  const scale = randomRange(FIRE_SPARK_SCALE_MIN, FIRE_SPARK_SCALE_RANGE);
  const spark = acquireFireSpark(physics, color, scale, x, y, z);

  const speed = randomRange(FIRE_SPARK_SPEED_MIN, FIRE_SPARK_SPEED_RANGE);
  const dir = randomDirection();

  physics._fireSparks.push({
    entity: spark,
    meshInstance: spark.render.meshInstances[0],
    initialScale: scale,
    vx: dir.x * speed,
    vy: Math.abs(dir.y * speed) + FIRE_SPARK_LIFT,
    vz: dir.z * speed,
    elapsed: 0,
    duration: randomRange(FIRE_SPARK_DURATION_MIN_MS, FIRE_SPARK_DURATION_RANGE_MS)
  });
}

function finishFireSpark(p, physics) {
  retireParticle(fireSparkPool(physics), p.entity);
}

// Moves one spark by its velocity and fades its size, opacity and glow with
// `decay`. Shared by the embers and the impact burst particles.
function moveAndFadeSpark(p, decay, step) {
  p.entity.translate(p.vx * step, p.vy * step, p.vz * step);
  const s = p.initialScale * decay;
  p.entity.setLocalScale(s, s, s);
  setParticleFade(p.meshInstance, decay, decay * FIRE_SPARK_EMISSIVE_INTENSITY);
}

function stepFireSpark(p, decay, { frames, step }, drag) {
  p.vx *= drag;
  p.vy -= FIRE_SPARK_GRAVITY * frames;
  p.vz *= drag;
  moveAndFadeSpark(p, decay, step);
}

function updateFireSparks(physics, tick) {
  stepEffects(physics._fireSparks, physics, tick, finishFireSpark, stepFireSpark, dragFactor(FIRE_SPARK_DRAG, tick.frames));
}

// (dirX, dirZ) is the fireball's travel direction: the whole burst leans that
// way (see impact-carry.js). Leave it out for an even burst.
export function spawnFireImpactBurst(physics, ownerId, x, y, z, dirX = 0, dirZ = 0) {
  const pal = firePalette(ownerId);
  const carry = impactCarry(dirX, dirZ);
  const carryX = carry.x;
  const carryZ = carry.z;
  const particles = [];
  for (let i = 0; i < FIRE_IMPACT_PARTICLES; i++) {
    const color = randomPick(pal.sparks);
    const scale = randomRange(FIRE_IMPACT_SCALE_MIN, FIRE_IMPACT_SCALE_RANGE);
    const e = acquireFireSpark(physics, color, scale, x + randomSpread(FIRE_IMPACT_SPAWN_JITTER), y + randomSpread(FIRE_IMPACT_SPAWN_JITTER), z + randomSpread(FIRE_IMPACT_SPAWN_JITTER));
    const speed = randomRange(FIRE_IMPACT_SPEED_MIN, FIRE_IMPACT_SPEED_RANGE);
    const dir = randomDirection();
    particles.push({
      entity: e,
      meshInstance: e.render.meshInstances[0],
      initialScale: scale,
      vx: dir.x * speed + carryX,
      vy: dir.y * speed,
      vz: dir.z * speed + carryZ
    });
  }
  physics._fireImpacts.push({ particles, elapsed: 0, duration: FIRE_IMPACT_DURATION_MS });
}

function finishFireImpact(imp, physics) {
  for (const p of imp.particles) finishFireSpark(p, physics);
}

function stepFireImpact(imp, decay, { step }, drag) {
  for (const p of imp.particles) {
    p.vx *= drag;
    p.vy *= drag;
    p.vz *= drag;
    moveAndFadeSpark(p, decay, step);
  }
}

function updateFireImpacts(physics, tick) {
  // The drag depends only on the frame, so it is worked out once for every burst.
  stepEffects(physics._fireImpacts, physics, tick, finishFireImpact, stepFireImpact, dragFactor(FIRE_IMPACT_DRAG, tick.frames));
}

// What "drop it now" means for one live item of each effect when the room is
// left; clearEffects() runs these over the whole list. Nothing goes back to a
// pool here, because the pools are drained right after.
function destroyParticleItem(item) {
  destroyParticle(item.entity);
}

function destroyFireImpact(imp) {
  for (const p of imp.particles) destroyParticle(p.entity);
}

// The crescent mesh and material are shared and cached, so only the entity goes.
function destroySlash(s) {
  s.entity.destroy();
}

function clearHurtBounces(physics) {
  physics._hurtBounces.clear();
}

// Dash ghost look. The fade and drift are applied in updateDashTrails().
const DASH_GHOST_DURATION_MS = 600;
const DASH_GHOST_SCALE = 0.5; // same size as the player box
const DASH_GHOST_MIN_SCALE_FRACTION = 0.3; // size left at the end of the fade
const DASH_GHOST_OPACITY = 0.35;
const DASH_GHOST_EMISSIVE_INTENSITY = 1.5;
const DASH_GHOST_DRIFT_SIDE = 0.3; // full width of the random sideways drift
const DASH_GHOST_DRIFT_UP_MIN = 0.2;
const DASH_GHOST_DRIFT_UP_RANGE = 0.3;

// A ghost is spawned every snapshot of a dash, so its colours (the player's
// body and glow colours from the shared palette) are built once per palette
// entry instead of per ghost, as uniform values (see particle-params.js).
// They are shared and must never be mutated.
const dashGhostColors = new Map();

function dashGhostColorsFor(playerId) {
  const pal = playerPalette(playerId);
  let colors = dashGhostColors.get(pal);
  if (!colors) {
    colors = {
      diffuse: colorUniform(pal.body),
      emissive: colorUniform(pal.glow),
    };
    dashGhostColors.set(pal, colors);
  }
  return colors;
}

// A dash drops a ghost every snapshot (about 20 over the third of a second it
// lasts) and each lives 600ms, so finished ghosts are
// parked and reused instead of being rebuilt. Sized for both players dashing
// at once.
const DASH_GHOST_POOL_MAX = 40;

// The one material of every dash ghost, built on first use and kept for the
// whole session. Each ghost overrides the colours, the opacity and the glow
// strength on its own mesh instance.
function getDashGhostMaterial(physics) {
  if (!physics._dashGhostMaterial) {
    const mat = new StandardMaterial();
    mat.blendType = BLEND_NORMAL;
    mat.alphaWrite = false;
    mat.update();
    physics._dashGhostMaterial = mat;
  }
  return physics._dashGhostMaterial;
}

function buildDashGhost(physics) {
  const entity = new Entity('dashGhost');
  // The material goes in with the component, so the box is built with it
  // instead of with the default material that is then swapped out.
  entity.addComponent('render', { type: 'box', material: getDashGhostMaterial(physics), ...NO_SHADOW });
  return entity;
}

function dashGhostPool(physics) {
  return particlePool(physics, POOL_KEYS.dashGhost, buildDashGhost, DASH_GHOST_POOL_MAX);
}

export function createDashGhost(physics, playerId, x, y, z, angle) {
  const col = dashGhostColorsFor(playerId);

  // A reused ghost still carries its faded look and may have been the other
  // player's, so every field the fade or the owner decides is set again here.
  const ghost = dashGhostPool(physics).acquire();
  const meshInstance = ghost.render.meshInstances[0];
  setParticleColors(meshInstance, col.diffuse, col.emissive);
  setParticleFade(meshInstance, DASH_GHOST_OPACITY, DASH_GHOST_EMISSIVE_INTENSITY);
  ghost.setLocalScale(DASH_GHOST_SCALE, DASH_GHOST_SCALE, DASH_GHOST_SCALE);
  ghost.setPosition(x, y, z);
  ghost.setEulerAngles(0, facingYawDeg(angle), 0);
  ghost.enabled = true;
  const record = {
    entity: ghost,
    meshInstance,
    elapsed: 0,
    duration: DASH_GHOST_DURATION_MS,
    driftX: randomSpread(DASH_GHOST_DRIFT_SIDE),
    driftY: randomRange(DASH_GHOST_DRIFT_UP_MIN, DASH_GHOST_DRIFT_UP_RANGE),
    driftZ: randomSpread(DASH_GHOST_DRIFT_SIDE),
  };
  physics._dashTrails.push(record);
  return record;
}

// Spawns the crescent in front of a player who slashed at (x, z) facing `angle`,
// in that player's slash colours.
// Returns the slash record ({ entity, elapsed, ... }).
export function spawnCrescentSlash(physics, playerId, x, z, angle) {
  const palette = playerPalette(playerId);

  const entity = new Entity('slash');
  // Built straight from the shared mesh and material: a primitive render type
  // would first create a box mesh instance only to have both swapped out.
  const meshInstance = new MeshInstance(getCrescentMesh(physics), getCrescentMaterial(physics), entity);
  entity.addComponent('render', { meshInstances: [meshInstance], ...NO_SHADOW });
  // Per-slash state lives on the mesh instance, so one material serves every slash.
  setSlashUniforms(meshInstance, 0);
  // Bright core, darker shade of the same hue for the inner edge.
  meshInstance.setParameter('uColorCore', palette.slashCore);
  meshInstance.setParameter('uColorEdge', palette.slashEdge);
  entity.setPosition(slashSpawnX(x, angle), SLASH_HEIGHT, slashSpawnZ(z, angle));
  entity.setEulerAngles(0, facingYawDeg(angle), 0);
  entity.setLocalScale(SLASH_SCALE_X, 1, SLASH_SCALE_Z);
  physics.app.root.addChild(entity);

  const slash = { entity, meshInstance, elapsed: 0 };
  physics._slashes.push(slash);
  return slash;
}

// Every slash has the same shape, so one crescent mesh is built on first use
// and kept for the whole session: a slash can fire every 0.5s per player, and
// rebuilding the vertex/index buffers each time was pure churn.
function getCrescentMesh(physics) {
  if (!physics._crescentMesh) {
    const { positions, uvs, indices } = buildCrescentGeometry();
    const mesh = createMesh(physics.app.graphicsDevice, positions, { uvs, indices });
    // Hold a reference of our own, so a finished slash's mesh instance
    // dropping its reference never destroys the shared mesh.
    mesh.incRefCount();
    physics._crescentMesh = mesh;
  }
  return physics._crescentMesh;
}

function getCrescentMaterial(physics) {
  if (!physics._crescentMaterial) physics._crescentMaterial = createCrescentMaterial();
  return physics._crescentMaterial;
}

function createCrescentMaterial() {
  const mat = new ShaderMaterial({
    uniqueName: 'crescentSlash',
    attributes: { aPosition: SEMANTIC_POSITION, aUv0: SEMANTIC_TEXCOORD0 },
    vertexGLSL: CRESCENT_VS,
    fragmentGLSL: CRESCENT_FS,
  });
  mat.blendType = BLEND_NORMAL;
  mat.depthWrite = false;
  mat.cull = CULLFACE_BACK;
  mat.update();
  return mat;
}

// Every timed effect, with the function that advances it and the one that
// drops it. The order is the per-frame update order. The five particle effects
// read the shared `effectTick` of the frame (ages in milliseconds); the slash
// crescent and the hurt bounce keep their own clocks in seconds and take the
// raw frame time. Function declarations are hoisted, so the table can name
// updates and clears defined anywhere in this file.
const EFFECTS = defineEffects([
  { name: 'explosions', update: updateExplosions, clear: (physics) => clearEffects(physics._explosions, destroyExplosion) },
  { name: 'dashTrails', update: updateDashTrails, clear: (physics) => clearEffects(physics._dashTrails, destroyParticleItem) },
  {
    name: 'slashes',
    update: (physics, _tick, dt) => updateSlashes(physics, dt),
    clear: (physics) => clearEffects(physics._slashes, destroySlash),
  },
  { name: 'hurtBounces', update: (physics, _tick, dt) => updateHurtBounces(physics, dt), clear: clearHurtBounces },
  { name: 'fireTrail', update: updateFireTrail, clear: (physics) => clearEffects(physics._fireTrails, destroyParticleItem) },
  { name: 'fireSparks', update: updateFireSparks, clear: (physics) => clearEffects(physics._fireSparks, destroyParticleItem) },
  { name: 'fireImpacts', update: updateFireImpacts, clear: (physics) => clearEffects(physics._fireImpacts, destroyFireImpact) },
]);

// Ends a timed effect returned by createExplosion(), spawnFireTrailSegment()
// or createDashGhost() early: the next updateEffects() retires it the normal
// way, before anything is drawn again. Used by warm-up.js.
export function expireEffect(item) {
  item.elapsed = item.duration;
}

// The same for a slash returned by spawnCrescentSlash().
export function expireSlash(slash) {
  slash.elapsed = SLASH_DURATION;
}

// The one per-frame entry point for every timed effect.
export function updateEffects(physics, dt) {
  updateEffectTable(EFFECTS, physics, effectTick(dt), dt);
}

// Disconnect cleanup: drop every effect still in flight, so nothing from the
// previous room lingers over an empty arena.
export function clearAllEffects(physics) {
  clearEffectTable(EFFECTS, physics);
  drainEffectPools(physics);
}
