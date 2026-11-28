import { Color, Entity, ShaderMaterial, StandardMaterial, BLEND_ADDITIVE, BLEND_NORMAL, CULLFACE_BACK, SEMANTIC_POSITION, SEMANTIC_NORMAL } from 'playcanvas';
import { PLAYER_PALETTE } from '../palette.js';
import { spawnFireTrailSegment, spawnFireSpark, spawnFireImpactBurst, clearFireParticles } from './effects.js';

const TRAIL_INTERVAL = 0.028; // seconds of flight time between trail segment spawns
const SPARK_INTERVAL = 0.07; // seconds of flight time between spark spawns

// Engine colours for the aura and the light, built once per player at module
// load from the shared palette so spawning a fireball allocates no Color.
function fireColors(pal) {
  return {
    core: pal.fireCore,
    edge: pal.fireEdge,
    aura: new Color(pal.fireAura[0], pal.fireAura[1], pal.fireAura[2]),
    light: new Color(pal.fireLight[0], pal.fireLight[1], pal.fireLight[2])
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

// Ids present in the snapshot being applied. Reused across snapshots so the
// 60Hz apply path allocates nothing while no fireball spawns or dies.
const liveIds = new Set();

export function applyProjectilesLogic(physics, projectiles) {
  liveIds.clear();

  for (let i = 0; i < projectiles.length; i++) {
    const proj = projectiles[i];
    liveIds.add(proj.id);
    let data = physics.projectileEntities.get(proj.id);
    if (!data) {
      const ownerId = proj.ownerId || 1;
      const { entity, lightEntity, mat, auraMat, seed } = createFireballCore(physics, proj.id, ownerId);
      data = {
        entity,
        lightEntity,
        mat,
        auraMat,
        seed,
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
      physics.projectileEntities.set(proj.id, data);
    }
    data.entity.setPosition(data.startX, data.startY, data.startZ);
    data.entity.enabled = true;
  }

  // Deleting the current entry while iterating a Map is well defined, so the
  // fireballs the server dropped are removed in the same pass.
  for (const [id, data] of physics.projectileEntities) {
    if (liveIds.has(id)) continue;
    const pos = data.entity.getPosition();
    spawnFireImpactBurst(physics, data.ownerId, pos.x, pos.y, pos.z);
    destroyProjectile(physics, id);
  }
}

export function updateProjectiles(physics) {
  for (const data of physics.projectileEntities.values()) {
    const elapsed = physics.clock.time - data.spawnTime;
    if (elapsed < 0) continue;
    const traveled = elapsed * data.speed;
    if (traveled >= data.maxReach) continue;
    const px = data.startX + data.dirX * traveled;
    const py = data.startY;
    const pz = data.startZ + data.dirZ * traveled;
    data.entity.setPosition(px, py, pz);
    data.lightEntity.setPosition(px, py + 0.15, pz);

    // Flicker / pulse on the shader core
    if (data.mat) {
      data.mat.setParameter('uTime', elapsed);
    }

    // Spawn trail segments behind the fireball at fixed flight-time intervals
    if (elapsed - data.lastTrailElapsed >= TRAIL_INTERVAL) {
      data.lastTrailElapsed = elapsed;
      const backX = px - data.dirX * 0.12;
      const backZ = pz - data.dirZ * 0.12;
      spawnFireTrailSegment(physics, data.ownerId, backX, py, backZ);
    }

    // Spawn embers trickling off the fireball
    if (elapsed - data.lastSparkElapsed >= SPARK_INTERVAL) {
      data.lastSparkElapsed = elapsed;
      spawnFireSpark(physics, data.ownerId, px, py + 0.05, pz);
    }
  }
}

export function destroyProjectile(physics, id) {
  const data = physics.projectileEntities.get(id);
  if (data) {
    if (data.entity.parent) data.entity.parent.removeChild(data.entity);
    data.entity.destroy();
    if (data.mat) data.mat.destroy();
    if (data.auraMat) data.auraMat.destroy();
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
  entity.addComponent('render', { type: 'sphere' });
  const mat = createFireballShaderMaterial(pal.core, pal.edge, seed);
  entity.render.meshInstances[0].material = mat;
  entity.setLocalScale(0.18, 0.18, 0.18);

  // Soft additive aura layer behind the shader core for bloom spread
  const aura = new Entity('projAura' + id);
  aura.addComponent('render', { type: 'sphere' });
  const auraMat = new StandardMaterial();
  auraMat.diffuse = pal.aura;
  auraMat.emissive = pal.aura;
  auraMat.emissiveIntensity = 2.2;
  auraMat.opacity = 0.45;
  auraMat.blendType = BLEND_ADDITIVE;
  auraMat.alphaWrite = false;
  auraMat.useLighting = false;
  auraMat.update();
  aura.render.material = auraMat;
  aura.setLocalScale(1.8, 1.8, 1.8);
  entity.addChild(aura);

  // Intense point light for projectile glow, tinted per-player
  const lightEntity = new Entity('projLight' + id);
  lightEntity.addComponent('light', {
    type: 'omni',
    color: pal.light,
    intensity: 7,
    range: 1.2,
    shadow: false
  });
  lightEntity.setPosition(0, 0.15, 0);
  entity.addChild(lightEntity);

  physics.app.root.addChild(entity);
  return { entity, lightEntity, mat, auraMat, seed };
}

function createFireballShaderMaterial(coreColor, edgeColor, seed) {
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

  mat.setParameter('uTime', 0);
  mat.setParameter('uSeed', seed);
  mat.setParameter('uColorCore', coreColor);
  mat.setParameter('uColorEdge', edgeColor);

  return mat;
}
