import { Entity, ShaderMaterial, StandardMaterial, BLEND_ADDITIVE, BLEND_NORMAL, CULLFACE_BACK, SEMANTIC_POSITION, SEMANTIC_NORMAL } from 'playcanvas';
import { PLAYER_PALETTE } from '../palette.js';
import { toColor } from './to-color.js';
import { NO_SHADOW } from '../no-shadow.js';
import { projectileTravel } from '../projectile-motion.js';
import { syncProjectiles } from '../projectile-sync.js';
import { spawnFireTrailSegment, spawnFireSpark, spawnFireImpactBurst, clearFireParticles } from './effects.js';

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
  const { entity, core } = createFireballCore(physics, proj.id, ownerId);
  // Placed once, on creation. updateProjectiles() owns the position from
  // here on: resetting it on every snapshot would leave a fireball that
  // has reached the end of its path at its start for a frame, and put its
  // impact burst there.
  entity.setPosition(proj.startX, proj.y, proj.startZ);
  return {
    entity,
    core, // mesh instance of the shader core; carries this fireball's uniforms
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
  const pos = data.entity.getPosition();
  spawnFireImpactBurst(physics, data.ownerId, pos.x, pos.y, pos.z, data.dirX, data.dirZ);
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
    if (data.entity.parent) data.entity.parent.removeChild(data.entity);
    data.entity.destroy();
    physics.projectileEntities.delete(id);
  }
}

export function cleanupProjectiles(physics) {
  for (const [id] of physics.projectileEntities) {
    destroyProjectile(physics, id);
  }
  clearFireParticles(physics);
}

function createFireballCore(physics, id, ownerId) {
  const pal = corePalette(ownerId);
  const seed = Math.random() * 100;

  const entity = new Entity('proj' + id);
  // The material goes in with the component: the render system applies
  // `material` before `type`, so the sphere is built with it straight away
  // instead of with the default material that is then swapped out.
  entity.addComponent('render', { type: 'sphere', material: getCoreMaterial(), ...NO_SHADOW });
  entity.setLocalScale(CORE_SCALE, CORE_SCALE, CORE_SCALE);

  // The material is shared by every fireball, so what differs per shot
  // (colours, flicker phase, flight time) is set on the mesh instance. All
  // four uniforms are written here: a shared material has no sane default.
  const core = entity.render.meshInstances[0];
  core.setParameter('uTime', 0);
  core.setParameter('uSeed', seed);
  core.setParameter('uColorCore', pal.core);
  core.setParameter('uColorEdge', pal.edge);

  // Soft additive aura layer behind the shader core for bloom spread
  const aura = new Entity('projAura' + id);
  aura.addComponent('render', { type: 'sphere', material: getAuraMaterial(pal), ...NO_SHADOW });
  aura.setLocalScale(AURA_SCALE, AURA_SCALE, AURA_SCALE);
  entity.addChild(aura);

  // Intense point light for projectile glow, tinted per-player
  const lightEntity = new Entity('projLight' + id);
  lightEntity.addComponent('light', {
    type: 'omni',
    color: pal.light,
    intensity: LIGHT_INTENSITY,
    range: LIGHT_RANGE
  });
  // Child of the scaled core, so the local offset is divided by the scale to
  // land LIGHT_HEIGHT world units up; it then follows the core by itself.
  lightEntity.setLocalPosition(0, LIGHT_HEIGHT / CORE_SCALE, 0);
  entity.addChild(lightEntity);

  physics.app.root.addChild(entity);
  return { entity, core };
}

// One shader material for every fireball of both players, built on the first
// shot and kept for the rest of the session; nothing destroys it per fireball.
let coreMaterial = null;

function getCoreMaterial() {
  if (!coreMaterial) coreMaterial = createFireballShaderMaterial();
  return coreMaterial;
}

function createFireballShaderMaterial() {
  const vshader = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;

    uniform mat4 matrix_model;
    uniform mat4 matrix_viewProjection;
    uniform mat3 matrix_normal;

    varying vec3 vNormalW;
    varying vec3 vPositionW;

    void main(void) {
      vec4 posW = matrix_model * vec4(aPosition, 1.0);
      vPositionW = posW.xyz;
      vNormalW = normalize(matrix_normal * aNormal);
      gl_Position = matrix_viewProjection * posW;
    }
  `;

  const fshader = `
    precision highp float;

    varying vec3 vNormalW;
    varying vec3 vPositionW;

    uniform vec3 view_position; // set per camera by the engine
    uniform float uTime;
    uniform float uSeed;
    uniform vec3 uColorCore;
    uniform vec3 uColorEdge;

    void main(void) {
      vec3 N = normalize(vNormalW);
      vec3 V = normalize(view_position - vPositionW);
      float ndv = clamp(dot(N, V), 0.0, 1.0);
      float fresnel = pow(1.0 - ndv, 2.2);
      float hotspot = pow(ndv, 5.0);

      float flicker = 0.88 + 0.12 * sin(uTime * 26.0 + uSeed * 6.2831);
      float pulse = 0.93 + 0.07 * sin(uTime * 7.0 + uSeed * 3.0);

      vec3 col = mix(uColorEdge, uColorCore, hotspot);
      col += uColorCore * hotspot * 0.6 * flicker;
      col *= pulse;

      float alpha = clamp(0.82 + fresnel * 0.18, 0.0, 1.0);

      gl_FragColor = vec4(col, alpha);
    }
  `;

  const mat = new ShaderMaterial({
    uniqueName: 'fireballCore',
    attributes: { aPosition: SEMANTIC_POSITION, aNormal: SEMANTIC_NORMAL },
    vertexGLSL: vshader,
    fragmentGLSL: fshader,
  });
  mat.blendType = BLEND_NORMAL;
  mat.depthWrite = true;
  mat.cull = CULLFACE_BACK;
  mat.update();

  return mat;
}
