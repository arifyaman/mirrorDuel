import { Entity, ShaderMaterial, StandardMaterial, BLEND_ADDITIVE, BLEND_NORMAL, CULLFACE_BACK, SEMANTIC_POSITION, SEMANTIC_NORMAL } from 'playcanvas';
import { PLAYER_PALETTE } from '../palette.js';
import { toColor } from './to-color.js';
import { NO_SHADOW } from '../no-shadow.js';
import { FIREBALL_CORE_VS, FIREBALL_CORE_FS } from '../fireball-shader.js';
import { projectileTravel } from '../projectile-motion.js';
import { syncProjectiles } from '../projectile-sync.js';
import { createPool } from '../pool.js';
import { spawnFireTrailSegment, spawnFireSpark, spawnFireImpactBurst } from './effects.js';

const CORE_SCALE = 0.18; // world diameter of the fireball core
const LIGHT_HEIGHT = 0.15; // world units the glow light sits above the core
const LIGHT_INTENSITY = 7; // brightness of the point light a fireball carries
const LIGHT_RANGE = 1.2; // world radius that light reaches on the floor and players
const TRAIL_INTERVAL = 0.028; // seconds of flight time between trail segment spawns
const SPARK_INTERVAL = 0.07; // seconds of flight time between spark spawns
const TRAIL_BACK_OFFSET = 0.12; // world units behind the core a trail segment spawns
const SPARK_LIFT = 0.05; // world units above the core an ember spawns

// Engine colours for the aura and the light, built once per player at module
// load from the shared palette so spawning a fireball allocates no Color.
function fireColors(pal) {
  return {
    core: pal.fireCore,
    edge: pal.fireEdge,
    aura: toColor(pal.fireAura),
    light: toColor(pal.fireLight)
  };
}

const FIRE_CORE_PALETTE = {
  1: fireColors(PLAYER_PALETTE[1]),
  2: fireColors(PLAYER_PALETTE[2])
};

// An unknown owner falls back to player 1's fireball, as it always has.
function corePalette(ownerId) {
  return FIRE_CORE_PALETTE[ownerId] || FIRE_CORE_PALETTE[1];
}

const AURA_EMISSIVE_INTENSITY = 2.2;
const AURA_OPACITY = 0.45;
const AURA_SCALE = 1.8; // aura diameter relative to the core

// The aura depends only on the owner's colour and never animates, so every
// fireball of a player shares one material. Built on that player's first shot
// and kept for the rest of the session; nothing destroys it per fireball.
const auraMaterials = new Map();

function getAuraMaterial(pal) {
  let mat = auraMaterials.get(pal);
  if (!mat) {
    mat = new StandardMaterial();
    mat.diffuse = pal.aura;
    mat.emissive = pal.aura;
    mat.emissiveIntensity = AURA_EMISSIVE_INTENSITY;
    mat.opacity = AURA_OPACITY;
    mat.blendType = BLEND_ADDITIVE;
    mat.alphaWrite = false;
    mat.useLighting = false;
    mat.update();
    auraMaterials.set(pal, mat);
  }
  return mat;
}

// Builds the entity and the flight data for a fireball seen for the first time.
function spawnProjectile(physics, proj) {
  const ownerId = proj.ownerId || 1;
  // Placed once, on creation. updateProjectiles() owns the position from
  // here on: resetting it on every snapshot would leave a fireball that
  // has reached the end of its path at its start for a frame, and put its
  // impact burst there.
  const rig = showFireball(physics, ownerId, proj.startX, proj.y, proj.startZ);
  const entity = rig.entity;
  return {
    rig, // the pooled entities; handed back to the pool when the fireball ends
    entity,
    core: rig.core, // mesh instance of the shader core; carries this fireball's uniforms
    ownerId,
    spawnTime: physics.clock.timeOfTick(proj.spawnTick),
    startX: proj.startX,
    startY: proj.y,
    startZ: proj.startZ,
    dirX: proj.dirX,
    dirZ: proj.dirZ,
    speed: proj.speed,
    maxReach: proj.maxReach,
    lastTrailElapsed: -TRAIL_INTERVAL,
    lastSparkElapsed: -SPARK_INTERVAL
  };
}

// A fireball the server dropped bursts where it was last drawn, with the
// sparks leaning along its travel direction.
function burstProjectile(physics, id, data) {
  // No burst while no frame is drawn (frame-stall.js): it would not be seen.
  if (!physics.framesStalled) {
    const pos = data.entity.getPosition();
    spawnFireImpactBurst(physics, data.ownerId, pos.x, pos.y, pos.z, data.dirX, data.dirZ);
  }
  destroyProjectile(physics, id);
}

export function applyProjectilesLogic(physics, projectiles) {
  syncProjectiles(physics.projectileEntities, projectiles, physics, spawnProjectile, burstProjectile);
}

export function updateProjectiles(physics) {
  for (const data of physics.projectileEntities.values()) {
    const elapsed = physics.clock.time - data.spawnTime;
    const traveled = projectileTravel(elapsed, data.speed, data.maxReach);
    const px = data.startX + data.dirX * traveled;
    const py = data.startY;
    const pz = data.startZ + data.dirZ * traveled;
    data.entity.setPosition(px, py, pz);

    // Not yet launched on the client clock, or waiting at the end of its path
    // for the server to remove it: hold still, no flicker, trail or embers.
    if (traveled <= 0 || traveled >= data.maxReach) continue;

    // Flicker / pulse on the shader core
    data.core.setParameter('uTime', elapsed);

    // Spawn trail segments behind the fireball at fixed flight-time intervals
    if (elapsed - data.lastTrailElapsed >= TRAIL_INTERVAL) {
      data.lastTrailElapsed = elapsed;
      const backX = px - data.dirX * TRAIL_BACK_OFFSET;
      const backZ = pz - data.dirZ * TRAIL_BACK_OFFSET;
      spawnFireTrailSegment(physics, data.ownerId, backX, py, backZ);
    }

    // Spawn embers trickling off the fireball
    if (elapsed - data.lastSparkElapsed >= SPARK_INTERVAL) {
      data.lastSparkElapsed = elapsed;
      spawnFireSpark(physics, data.ownerId, px, py + SPARK_LIFT, pz);
    }
  }
}

export function destroyProjectile(physics, id) {
  const data = physics.projectileEntities.get(id);
  if (data) {
    retireFireball(physics, data.rig);
    physics.projectileEntities.delete(id);
  }
}

export function cleanupProjectiles(physics) {
  for (const [id] of physics.projectileEntities) {
    destroyProjectile(physics, id);
  }
  // Leaving the room frees the parked rigs too, so nothing of the old room
  // stays in the scene.
  if (physics._fireballPool) physics._fireballPool.drain(destroyFireball);
  // The trail, embers and impact bursts are timed effects: clearAllEffects
  // drops them right after this, on the same room-leave path.
}

// Fireball rigs (core, aura and, if the preset has it, the light) that are not
// in flight. A player can have a new fireball out every 1.5 seconds at best
// and one flies for 0.6 seconds, so a fight keeps reusing the same one or two
// rigs instead of building and destroying three entities, two mesh instances
// and a light per shot. A perfect block adds a free shot, hence the headroom.
const MAX_IDLE_FIREBALLS = 4;

function fireballPool(physics) {
  if (!physics._fireballPool) {
    physics._fireballPool = createPool(() => buildFireball(physics), MAX_IDLE_FIREBALLS);
  }
  return physics._fireballPool;
}

// Takes a rig from the pool, gives it `ownerId`'s colours and switches it on
// at (x, y, z). It is placed before it is switched on, so a reused rig is
// never drawn where its last flight ended. Also used by warm-up.js.
export function showFireball(physics, ownerId, x, y, z) {
  const rig = fireballPool(physics).acquire();
  dressFireball(rig, ownerId);
  rig.entity.setPosition(x, y, z);
  rig.entity.enabled = true;
  return rig;
}

// A parked rig is disabled, which takes its two meshes out of the draw lists
// and its light out of the scene's light list, exactly as destroying it did.
export function retireFireball(physics, rig) {
  rig.entity.enabled = false;
  if (!fireballPool(physics).release(rig)) destroyFireball(rig);
}

function destroyFireball(rig) {
  if (rig.entity.parent) rig.entity.parent.removeChild(rig.entity);
  rig.entity.destroy();
}

// Everything that differs from one shot to the next: the owner's colours and
// a fresh flicker phase. All four core uniforms are written here: the
// material is shared by every fireball, so it has no sane default, and a
// reused rig still carries the values of its last flight.
function dressFireball(rig, ownerId) {
  const pal = corePalette(ownerId);
  const core = rig.core;
  core.setParameter('uTime', 0);
  core.setParameter('uSeed', Math.random() * 100);
  core.setParameter('uColorCore', pal.core);
  core.setParameter('uColorEdge', pal.edge);
  rig.aura.material = getAuraMaterial(pal);
  if (rig.light) rig.light.color = pal.light;
}

// Builds one rig, disabled and without an owner: dressFireball() gives it its
// colours and spawnProjectile() switches it on.
function buildFireball(physics) {
  const entity = new Entity('proj');
  entity.enabled = false;
  // The material goes in with the component: the render system applies
  // `material` before `type`, so the sphere is built with it straight away
  // instead of with the default material that is then swapped out.
  entity.addComponent('render', { type: 'sphere', material: getCoreMaterial(), ...NO_SHADOW });
  entity.setLocalScale(CORE_SCALE, CORE_SCALE, CORE_SCALE);

  // The material is shared by every fireball, so what differs per shot
  // (colours, flicker phase, flight time) is set on the mesh instance.
  const core = entity.render.meshInstances[0];

  // Soft additive aura layer behind the shader core for bloom spread. It is
  // built with player 1's aura material so the sphere never gets the engine's
  // default one; dressFireball() sets the owner's before it is ever drawn.
  const aura = new Entity('projAura');
  aura.addComponent('render', { type: 'sphere', material: getAuraMaterial(FIRE_CORE_PALETTE[1]), ...NO_SHADOW });
  aura.setLocalScale(AURA_SCALE, AURA_SCALE, AURA_SCALE);
  entity.addChild(aura);

  // Intense point light for projectile glow, tinted per-player. Skipped by
  // the quality presets that turn projectile lights off.
  let light = null;
  if (physics.quality.projectileLights) {
    const lightEntity = new Entity('projLight');
    lightEntity.addComponent('light', {
      type: 'omni',
      intensity: LIGHT_INTENSITY,
      range: LIGHT_RANGE
    });
    // Child of the scaled core, so the local offset is divided by the scale to
    // land LIGHT_HEIGHT world units up; it then follows the core by itself.
    lightEntity.setLocalPosition(0, LIGHT_HEIGHT / CORE_SCALE, 0);
    entity.addChild(lightEntity);
    light = lightEntity.light;
  }

  physics.app.root.addChild(entity);
  return { entity, core, aura: aura.render, light };
}

// One shader material for every fireball of both players, built on the first
// shot and kept for the rest of the session; nothing destroys it per fireball.
let coreMaterial = null;

function getCoreMaterial() {
  if (!coreMaterial) coreMaterial = createFireballShaderMaterial();
  return coreMaterial;
}

function createFireballShaderMaterial() {
  const mat = new ShaderMaterial({
    uniqueName: 'fireballCore',
    attributes: { aPosition: SEMANTIC_POSITION, aNormal: SEMANTIC_NORMAL },
    vertexGLSL: FIREBALL_CORE_VS,
    fragmentGLSL: FIREBALL_CORE_FS,
  });
  mat.blendType = BLEND_NORMAL;
  mat.depthWrite = true;
  mat.cull = CULLFACE_BACK;
  mat.update();

  return mat;
}
