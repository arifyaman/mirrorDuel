import { Entity, MeshInstance, ShaderMaterial, StandardMaterial, BLEND_ADDITIVE, BLEND_NORMAL, CULLFACE_BACK, SEMANTIC_POSITION, SEMANTIC_TEXCOORD0, createMesh } from 'playcanvas';
import { swapRemove } from '../swap-remove.js';
import { createPool } from '../pool.js';
import { PLAYER_PALETTE, playerPalette } from '../palette.js';
import { toColor } from './to-color.js';
import { gradientRgb } from '../color.js';
import { clampEffectDt, effectTick, shrinkTo, dragFactor, lifeLeft, effectDone } from '../effect-clock.js';
import { stepHurtBounce } from '../hurt-bounce.js';
import { slashExpired, slashSweep, slashAlpha } from '../slash-timing.js';
import { SLASH_HEIGHT, SLASH_SCALE_X, SLASH_SCALE_Z, slashSpawnX, slashSpawnZ, buildCrescentGeometry } from '../slash-placement.js';
import { CRESCENT_VS, CRESCENT_FS } from '../slash-shader.js';
import { facingYawDeg } from '../facing.js';
import { randomDirection, randomPick, randomRange, randomSpread } from '../random-dir.js';
import { impactCarry } from '../impact-carry.js';
import { NO_SHADOW } from '../no-shadow.js';
import { defineEffects, updateEffectTable, clearEffectTable } from '../effect-table.js';


// Each particle owns its material, and entity.destroy() does not free
// materials, so both go together or the materials pile up over a session.
function destroyParticle(entity) {
  const mat = entity.render.material;
  entity.destroy();
  mat.destroy();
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

function updateExplosions(physics, { frames, ageStep, step }) {
  const drag = dragFactor(EXPLOSION_DRAG, frames);
  for (let i = physics._explosions.length - 1; i >= 0; i--) {
    const exp = physics._explosions[i];
    exp.elapsed += ageStep;
    const elapsed = exp.elapsed;
    if (effectDone(elapsed, exp.duration)) {
      destroyExplosion(exp);
      swapRemove(physics._explosions, i);
      continue;
    }
    const decay = lifeLeft(elapsed, exp.duration);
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
}

function updateDashTrails(physics, { ageStep, step }) {
  for (let i = physics._dashTrails.length - 1; i >= 0; i--) {
    const t = physics._dashTrails[i];
    t.elapsed += ageStep;
    const elapsed = t.elapsed;
    if (effectDone(elapsed, t.duration)) {
      retireDashGhost(physics, t.entity);
      swapRemove(physics._dashTrails, i);
      continue;
    }
    const alpha = lifeLeft(elapsed, t.duration);
    const mat = t.entity.render.material;
    mat.opacity = alpha * DASH_GHOST_OPACITY;
    mat.emissiveIntensity = alpha * DASH_GHOST_EMISSIVE_INTENSITY;
    mat.update();

    t.entity.translate(t.driftX * alpha * step, t.driftY * alpha * step, t.driftZ * alpha * step);
    const s = DASH_GHOST_SCALE * shrinkTo(DASH_GHOST_MIN_SCALE_FRACTION, alpha);
    t.entity.setLocalScale(s, s, s);
  }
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

function updateHurtBounces(physics, dt) {
  for (const [id, b] of physics._hurtBounces) {
    if (stepHurtBounce(b, dt)) physics._hurtBounces.delete(id);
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
    e.addComponent('render', { type: 'sphere', material, ...NO_SHADOW });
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
  physics._explosions.push({ particles, material, elapsed: 0, duration: EXPLOSION_DURATION_MS });
}

// ---- Fireball trail / sparks / impact ----

// Each trail puff picks one of this many tones between the palette's trail core
// and trail edge colour, so a puff never has to build a colour of its own.
const FIRE_TRAIL_TONES = 8;

// Fire particle colours as engine `Color`s, built once per player at module load
// from the shared palette. They are shared by every trail and spark material and
// must never be mutated.
function fireParticleColors(pal) {
  return {
    trail: gradientRgb(pal.fireTrailCore, pal.fireTrailEdge, FIRE_TRAIL_TONES).map(toColor),
    sparks: pal.fireSparks.map(toColor)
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
// second, so finished puffs (entity + material) are parked and reused instead of
// being rebuilt about 36 times a second. Sized for three fireballs in the air.
const FIRE_TRAIL_POOL_MAX = 48;

function fireTrailPool(physics) {
  if (!physics._fireTrailPool) {
    physics._fireTrailPool = createPool(() => {
      const entity = new Entity('fireTrail');
      const material = makeFireParticleMaterial(FIRE_PALETTE[1].trail[0], FIRE_TRAIL_EMISSIVE_INTENSITY, FIRE_TRAIL_OPACITY);
      entity.addComponent('render', { type: 'sphere', material, ...NO_SHADOW });
      physics.app.root.addChild(entity);
      return entity;
    }, FIRE_TRAIL_POOL_MAX);
  }
  return physics._fireTrailPool;
}

// Parks a finished puff for reuse, or frees it when the pool is full.
function retireFireTrail(physics, entity) {
  entity.enabled = false;
  if (!fireTrailPool(physics).release(entity)) destroyParticle(entity);
}

// Embers and impact-burst particles are the same kind of spark (same material
// setup, both start fully opaque), so they share one pool: an ember is born
// every 70ms of flight and each impact needs nine at once. Sized for the embers
// of three fireballs plus one burst.
const FIRE_SPARK_POOL_MAX = 32;

function fireSparkPool(physics) {
  if (!physics._fireSparkPool) {
    physics._fireSparkPool = createPool(() => {
      const entity = new Entity('fireSpark');
      const material = makeFireParticleMaterial(FIRE_PALETTE[1].sparks[0], FIRE_SPARK_EMISSIVE_INTENSITY, 1);
      entity.addComponent('render', { type: 'sphere', material, ...NO_SHADOW });
      physics.app.root.addChild(entity);
      return entity;
    }, FIRE_SPARK_POOL_MAX);
  }
  return physics._fireSparkPool;
}

// Hands out a spark at full strength. A reused spark still carries its faded
// look, so every field the fade touches is set again here.
function acquireFireSpark(physics, color, scale, x, y, z) {
  const spark = fireSparkPool(physics).acquire();
  const mat = spark.render.material;
  mat.diffuse = color;
  mat.emissive = color;
  mat.emissiveIntensity = FIRE_SPARK_EMISSIVE_INTENSITY;
  mat.opacity = 1;
  mat.update();
  spark.setLocalScale(scale, scale, scale);
  spark.setPosition(x, y, z);
  spark.enabled = true;
  return spark;
}

// Parks a finished spark for reuse, or frees it when the pool is full.
function retireFireSpark(physics, entity) {
  entity.enabled = false;
  if (!fireSparkPool(physics).release(entity)) destroyParticle(entity);
}

// Unlit additive glow shared by the trail, the sparks and the impact burst.
function makeFireParticleMaterial(color, emissiveIntensity, opacity) {
  const mat = new StandardMaterial();
  mat.diffuse = color;
  mat.emissive = color;
  mat.emissiveIntensity = emissiveIntensity;
  mat.opacity = opacity;
  mat.blendType = BLEND_ADDITIVE;
  mat.alphaWrite = false;
  mat.useLighting = false;
  mat.update();
  return mat;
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
  const mat = seg.render.material;
  mat.diffuse = color;
  mat.emissive = color;
  mat.emissiveIntensity = FIRE_TRAIL_EMISSIVE_INTENSITY;
  mat.opacity = FIRE_TRAIL_OPACITY;
  mat.update();
  seg.enabled = true;
  const scale = randomRange(FIRE_TRAIL_SCALE_MIN, FIRE_TRAIL_SCALE_RANGE);
  seg.setLocalScale(scale, scale, scale);
  seg.setPosition(x + randomSpread(FIRE_TRAIL_SPAWN_JITTER), y + randomSpread(FIRE_TRAIL_SPAWN_JITTER), z + randomSpread(FIRE_TRAIL_SPAWN_JITTER));

  physics._fireTrails.push({
    entity: seg,
    elapsed: 0,
    duration: randomRange(FIRE_TRAIL_DURATION_MIN_MS, FIRE_TRAIL_DURATION_RANGE_MS),
    initialScale: scale,
    driftX: randomSpread(FIRE_TRAIL_DRIFT_SIDE),
    driftY: randomRange(FIRE_TRAIL_DRIFT_UP_MIN, FIRE_TRAIL_DRIFT_UP_RANGE),
    driftZ: randomSpread(FIRE_TRAIL_DRIFT_SIDE)
  });
}

function updateFireTrail(physics, { ageStep, step }) {
  for (let i = physics._fireTrails.length - 1; i >= 0; i--) {
    const t = physics._fireTrails[i];
    t.elapsed += ageStep;
    const elapsed = t.elapsed;
    if (effectDone(elapsed, t.duration)) {
      retireFireTrail(physics, t.entity);
      swapRemove(physics._fireTrails, i);
      continue;
    }
    const alpha = lifeLeft(elapsed, t.duration);
    const mat = t.entity.render.material;
    mat.opacity = alpha * FIRE_TRAIL_OPACITY;
    mat.emissiveIntensity = alpha * FIRE_TRAIL_EMISSIVE_INTENSITY;
    mat.update();

    t.entity.translate(t.driftX * alpha * step, t.driftY * alpha * step, t.driftZ * alpha * step);
    const s = t.initialScale * shrinkTo(FIRE_TRAIL_MIN_SCALE_FRACTION, alpha);
    t.entity.setLocalScale(s, s, s);
  }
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
    initialScale: scale,
    vx: dir.x * speed,
    vy: Math.abs(dir.y * speed) + FIRE_SPARK_LIFT,
    vz: dir.z * speed,
    elapsed: 0,
    duration: randomRange(FIRE_SPARK_DURATION_MIN_MS, FIRE_SPARK_DURATION_RANGE_MS)
  });
}

function updateFireSparks(physics, { frames, ageStep, step }) {
  const drag = dragFactor(FIRE_SPARK_DRAG, frames);
  for (let i = physics._fireSparks.length - 1; i >= 0; i--) {
    const p = physics._fireSparks[i];
    p.elapsed += ageStep;
    const elapsed = p.elapsed;
    if (effectDone(elapsed, p.duration)) {
      retireFireSpark(physics, p.entity);
      swapRemove(physics._fireSparks, i);
      continue;
    }
    const decay = lifeLeft(elapsed, p.duration);
    p.vx *= drag;
    p.vy -= FIRE_SPARK_GRAVITY * frames;
    p.vz *= drag;
    p.entity.translate(p.vx * step, p.vy * step, p.vz * step);
    const s = p.initialScale * decay;
    p.entity.setLocalScale(s, s, s);
    const mat = p.entity.render.material;
    mat.opacity = decay;
    mat.emissiveIntensity = decay * FIRE_SPARK_EMISSIVE_INTENSITY;
    mat.update();
  }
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
      initialScale: scale,
      vx: dir.x * speed + carryX,
      vy: dir.y * speed,
      vz: dir.z * speed + carryZ
    });
  }
  physics._fireImpacts.push({ particles, elapsed: 0, duration: FIRE_IMPACT_DURATION_MS });
}

function updateFireImpacts(physics, { frames, ageStep, step }) {
  // Depends only on the frame, so it is worked out once for every burst.
  const drag = dragFactor(FIRE_IMPACT_DRAG, frames);
  for (let i = physics._fireImpacts.length - 1; i >= 0; i--) {
    const imp = physics._fireImpacts[i];
    imp.elapsed += ageStep;
    const elapsed = imp.elapsed;
    if (effectDone(elapsed, imp.duration)) {
      for (const p of imp.particles) {
        retireFireSpark(physics, p.entity);
      }
      swapRemove(physics._fireImpacts, i);
      continue;
    }
    const decay = lifeLeft(elapsed, imp.duration);
    for (const p of imp.particles) {
      p.vx *= drag;
      p.vy *= drag;
      p.vz *= drag;
      p.entity.translate(p.vx * step, p.vy * step, p.vz * step);
      const s = p.initialScale * decay;
      p.entity.setLocalScale(s, s, s);
      const mat = p.entity.render.material;
      mat.opacity = decay;
      mat.emissiveIntensity = decay * FIRE_SPARK_EMISSIVE_INTENSITY;
      mat.update();
    }
  }
}

function clearFireTrail(physics) {
  for (const t of physics._fireTrails) {
    destroyParticle(t.entity);
  }
  physics._fireTrails.length = 0;
  // Idle puffs go too: this runs when the room is left, so nothing is kept
  // alive for a match that may never come.
  if (physics._fireTrailPool) physics._fireTrailPool.drain(destroyParticle);
}

// Embers and impact bursts share one pool; draining it twice is harmless.
function drainFireSparkPool(physics) {
  if (physics._fireSparkPool) physics._fireSparkPool.drain(destroyParticle);
}

function clearFireSparks(physics) {
  for (const p of physics._fireSparks) {
    destroyParticle(p.entity);
  }
  physics._fireSparks.length = 0;
  drainFireSparkPool(physics);
}

function clearFireImpacts(physics) {
  for (const imp of physics._fireImpacts) {
    for (const p of imp.particles) {
      destroyParticle(p.entity);
    }
  }
  physics._fireImpacts.length = 0;
  drainFireSparkPool(physics);
}

export function clearFireParticles(physics) {
  clearFireTrail(physics);
  clearFireSparks(physics);
  clearFireImpacts(physics);
}

function clearExplosions(physics) {
  for (const exp of physics._explosions) destroyExplosion(exp);
  physics._explosions.length = 0;
}

function clearDashTrails(physics) {
  for (const t of physics._dashTrails) {
    destroyParticle(t.entity);
  }
  physics._dashTrails.length = 0;
  // Idle ghosts go too: this runs when the room is left, so nothing is kept
  // alive for a match that may never come.
  if (physics._dashGhostPool) physics._dashGhostPool.drain(destroyParticle);
}

// The crescent mesh and material are shared and cached, so only the entities go.
function clearSlashes(physics) {
  for (const s of physics._slashes) {
    s.entity.destroy();
  }
  physics._slashes.length = 0;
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
// entry instead of per ghost. Materials only read them, they are never mutated.
const dashGhostColors = new Map();

function dashGhostColorsFor(playerId) {
  const pal = playerPalette(playerId);
  let colors = dashGhostColors.get(pal);
  if (!colors) {
    colors = {
      diffuse: toColor(pal.body),
      emissive: toColor(pal.glow),
    };
    dashGhostColors.set(pal, colors);
  }
  return colors;
}

// A dash drops a ghost every snapshot (about 20 over the third of a second it
// lasts) and each lives 600ms, so finished ghosts (entity + material) are
// parked and reused instead of being rebuilt. Sized for both players dashing
// at once.
const DASH_GHOST_POOL_MAX = 40;

function dashGhostPool(physics) {
  if (!physics._dashGhostPool) {
    physics._dashGhostPool = createPool(() => {
      const entity = new Entity('dashGhost');
      const mat = new StandardMaterial();
      mat.blendType = BLEND_NORMAL;
      mat.alphaWrite = false;
      // The material goes in with the component, so the box is built with it
      // instead of with the default material that is then swapped out.
      entity.addComponent('render', { type: 'box', material: mat, ...NO_SHADOW });
      physics.app.root.addChild(entity);
      return entity;
    }, DASH_GHOST_POOL_MAX);
  }
  return physics._dashGhostPool;
}

// Parks a finished ghost for reuse, or frees it when the pool is full.
function retireDashGhost(physics, entity) {
  entity.enabled = false;
  if (!dashGhostPool(physics).release(entity)) destroyParticle(entity);
}

export function createDashGhost(physics, playerId, x, y, z, angle) {
  const col = dashGhostColorsFor(playerId);

  // A reused ghost still carries its faded look and may have been the other
  // player's, so every field the fade or the owner decides is set again here.
  const ghost = dashGhostPool(physics).acquire();
  const mat = ghost.render.material;
  mat.diffuse = col.diffuse;
  mat.emissive = col.emissive;
  mat.emissiveIntensity = DASH_GHOST_EMISSIVE_INTENSITY;
  mat.opacity = DASH_GHOST_OPACITY;
  mat.update();
  ghost.setLocalScale(DASH_GHOST_SCALE, DASH_GHOST_SCALE, DASH_GHOST_SCALE);
  ghost.setPosition(x, y, z);
  ghost.setEulerAngles(0, facingYawDeg(angle), 0);
  ghost.enabled = true;
  physics._dashTrails.push({
    entity: ghost,
    elapsed: 0,
    duration: DASH_GHOST_DURATION_MS,
    driftX: randomSpread(DASH_GHOST_DRIFT_SIDE),
    driftY: randomRange(DASH_GHOST_DRIFT_UP_MIN, DASH_GHOST_DRIFT_UP_RANGE),
    driftZ: randomSpread(DASH_GHOST_DRIFT_SIDE),
  });
}

// Spawns the crescent in front of a player who slashed at (x, z) facing `angle`,
// in that player's slash colours.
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

  physics._slashes.push({ entity, meshInstance, elapsed: 0 });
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
  { name: 'explosions', update: updateExplosions, clear: clearExplosions },
  { name: 'dashTrails', update: updateDashTrails, clear: clearDashTrails },
  { name: 'slashes', update: (physics, _tick, dt) => updateSlashes(physics, dt), clear: clearSlashes },
  { name: 'hurtBounces', update: (physics, _tick, dt) => updateHurtBounces(physics, dt), clear: clearHurtBounces },
  { name: 'fireTrail', update: updateFireTrail, clear: clearFireTrail },
  { name: 'fireSparks', update: updateFireSparks, clear: clearFireSparks },
  { name: 'fireImpacts', update: updateFireImpacts, clear: clearFireImpacts },
]);

// The one per-frame entry point for every timed effect.
export function updateEffects(physics, dt) {
  updateEffectTable(EFFECTS, physics, effectTick(dt), dt);
}

// Disconnect cleanup: drop every effect still in flight, so nothing from the
// previous room lingers over an empty arena.
export function clearAllEffects(physics) {
  clearEffectTable(EFFECTS, physics);
}
