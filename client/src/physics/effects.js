import { Color, Entity, ShaderMaterial, StandardMaterial, Vec3, BLEND_ADDITIVE, BLEND_NORMAL, CULLFACE_BACK, SEMANTIC_POSITION, SEMANTIC_TEXCOORD0, createMesh } from 'playcanvas';
import { swapRemove } from '../swap-remove.js';
import { PLAYER_PALETTE, playerPalette } from '../palette.js';

// The particle effects were tuned as per-frame steps at 60Hz. `frameStep(dt)`
// turns the real frame time into a number of those reference frames, so drift,
// drag and gravity cover the same distance per second at any refresh rate.
const REFERENCE_FPS = 60;
const REFERENCE_STEP = 0.016; // seconds of travel applied per reference frame
const MAX_EFFECT_DT = 0.05; // a hitch or a background tab must not fling particles away

function frameStep(dt) {
  return Math.min(dt, MAX_EFFECT_DT) * REFERENCE_FPS;
}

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

function destroyExplosion(exp) {
  for (const p of exp.particles) p.entity.destroy();
  exp.material.destroy();
}

export function updateExplosions(physics, dt) {
  const frames = frameStep(dt);
  const step = REFERENCE_STEP * frames;
  // Age advances with the same clamped frame time as the motion, so a hitch or a
  // background tab cannot fade the particles out before they have travelled.
  const elapsedStep = (frames / REFERENCE_FPS) * 1000;
  for (let i = physics._explosions.length - 1; i >= 0; i--) {
    const exp = physics._explosions[i];
    exp.elapsed += elapsedStep;
    const elapsed = exp.elapsed;
    if (elapsed >= exp.duration) {
      destroyExplosion(exp);
      swapRemove(physics._explosions, i);
      continue;
    }
    const t = elapsed / exp.duration;
    const decay = 1 - t;
    const drag = Math.pow(0.96, frames);
    for (const p of exp.particles) {
      if (elapsed > p.nextDirChange) {
        const jitter = 0.6 + Math.random() * 1.2;
        const theta2 = Math.random() * Math.PI * 2;
        const phi2 = Math.random() * Math.PI;
        p.vx += Math.sin(phi2) * Math.cos(theta2) * jitter;
        p.vy += Math.sin(phi2) * Math.sin(theta2) * jitter;
        p.vz += Math.cos(phi2) * jitter;
        p.nextDirChange = elapsed + 20 + Math.random() * 100;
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

export function updateDashTrails(physics, dt) {
  const now = performance.now();
  const frames = frameStep(dt);
  const step = REFERENCE_STEP * frames;
  for (let i = physics._dashTrails.length - 1; i >= 0; i--) {
    const t = physics._dashTrails[i];
    const elapsed = now - t.createdAt;
    if (elapsed >= t.duration) {
      destroyParticle(t.entity);
      swapRemove(physics._dashTrails, i);
      continue;
    }
    const alpha = 1 - elapsed / t.duration;
    const mat = t.entity.render.material;
    mat.opacity = alpha * DASH_GHOST_OPACITY;
    mat.emissiveIntensity = alpha * DASH_GHOST_EMISSIVE_INTENSITY;
    mat.update();

    t.entity.translate(t.driftX * alpha * step, t.driftY * alpha * step, t.driftZ * alpha * step);
    const s = DASH_GHOST_SCALE * (DASH_GHOST_MIN_SCALE_FRACTION + alpha * (1 - DASH_GHOST_MIN_SCALE_FRACTION));
    t.entity.setLocalScale(s, s, s);
  }
}

export function updateSlashes(physics, dt) {
  for (let i = physics._slashes.length - 1; i >= 0; i--) {
    const s = physics._slashes[i];
    s.elapsed += dt;

    if (s.elapsed >= s.duration) {
      // The mesh and material are shared by every slash, so only the entity goes.
      if (s.entity.parent) s.entity.parent.removeChild(s.entity);
      s.entity.destroy();
      swapRemove(physics._slashes, i);
      continue;
    }

    const sweep = s.elapsed < s.sweepDuration ? s.elapsed / s.sweepDuration : 1;
    let alpha = 1;
    const fadeStart = s.sweepDuration + s.holdDuration;
    if (s.elapsed > fadeStart) {
      alpha = 1 - Math.min((s.elapsed - fadeStart) / s.fadeDuration, 1);
    }
    s.meshInstance.setParameter('uTime', s.elapsed);
    s.meshInstance.setParameter('uSweep', sweep);
    s.meshInstance.setParameter('uAlpha', alpha);
  }
}

export function updateHurtBounces(physics, dt) {
  for (const [id, b] of physics._hurtBounces) {
    b.velocity -= 15.0 * dt;
    b.offset += b.velocity * dt;
    if (b.offset <= 0) {
      b.offset = 0;
      physics._hurtBounces.delete(id);
    }
  }
}

export function createExplosion(physics, x, y, z, rgb) {
  // Every particle of one explosion fades on the same curve, so they share a
  // single material: one material update per frame instead of one per particle.
  const color = new Color(rgb[0], rgb[1], rgb[2]);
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
    e.addComponent('render', { type: 'sphere' });
    e.render.material = material;
    const scale = 0.05 + Math.random() * 0.15;
    e.setLocalScale(scale, scale, scale);
    e.setPosition(x + (Math.random() - 0.5) * 0.2, y + (Math.random() - 0.5) * 0.2, z + (Math.random() - 0.5) * 0.2);
    physics.app.root.addChild(e);
    const speed = 1.5 + Math.random() * 3;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.random() * Math.PI;
    particles.push({
      entity: e,
      initialScale: scale,
      vx: Math.sin(phi) * Math.cos(theta) * speed,
      vy: Math.sin(phi) * Math.sin(theta) * speed,
      vz: Math.cos(phi) * speed,
      nextDirChange: 20 + Math.random() * 80,
    });
  }
  physics._explosions.push({ particles, material, elapsed: 0, duration: EXPLOSION_DURATION_MS });
}

// ---- Fireball trail / sparks / impact ----

// Fire particle colours as engine `Color`s, built once per player at module load
// from the shared palette. The spark colours are shared by every spark material
// and must never be mutated.
function toColor(rgb) {
  return new Color(rgb[0], rgb[1], rgb[2]);
}

function fireParticleColors(pal) {
  return {
    trailCore: toColor(pal.fireTrailCore),
    trailEdge: toColor(pal.fireTrailEdge),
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
  const pal = firePalette(ownerId);
  const t = Math.random();
  const color = new Color(
    pal.trailCore.r + (pal.trailEdge.r - pal.trailCore.r) * t,
    pal.trailCore.g + (pal.trailEdge.g - pal.trailCore.g) * t,
    pal.trailCore.b + (pal.trailEdge.b - pal.trailCore.b) * t
  );

  const seg = new Entity('fireTrail');
  seg.addComponent('render', { type: 'sphere' });
  const mat = makeFireParticleMaterial(color, FIRE_TRAIL_EMISSIVE_INTENSITY, FIRE_TRAIL_OPACITY);
  seg.render.material = mat;
  const scale = 0.09 + Math.random() * 0.05;
  seg.setLocalScale(scale, scale, scale);
  seg.setPosition(x + (Math.random() - 0.5) * 0.05, y + (Math.random() - 0.5) * 0.05, z + (Math.random() - 0.5) * 0.05);
  physics.app.root.addChild(seg);

  physics._fireTrails.push({
    entity: seg,
    createdAt: performance.now(),
    duration: 320 + Math.random() * 120,
    initialScale: scale,
    driftX: (Math.random() - 0.5) * 0.15,
    driftY: 0.1 + Math.random() * 0.15,
    driftZ: (Math.random() - 0.5) * 0.15
  });
}

export function updateFireTrail(physics, dt) {
  const now = performance.now();
  const frames = frameStep(dt);
  const step = REFERENCE_STEP * frames;
  for (let i = physics._fireTrails.length - 1; i >= 0; i--) {
    const t = physics._fireTrails[i];
    const elapsed = now - t.createdAt;
    if (elapsed >= t.duration) {
      destroyParticle(t.entity);
      swapRemove(physics._fireTrails, i);
      continue;
    }
    const alpha = 1 - elapsed / t.duration;
    const mat = t.entity.render.material;
    mat.opacity = alpha * FIRE_TRAIL_OPACITY;
    mat.emissiveIntensity = alpha * FIRE_TRAIL_EMISSIVE_INTENSITY;
    mat.update();

    t.entity.translate(t.driftX * alpha * step, t.driftY * alpha * step, t.driftZ * alpha * step);
    const s = t.initialScale * (0.3 + alpha * 0.7);
    t.entity.setLocalScale(s, s, s);
  }
}

export function spawnFireSpark(physics, ownerId, x, y, z) {
  const pal = firePalette(ownerId);
  const color = pal.sparks[Math.floor(Math.random() * pal.sparks.length)];

  const spark = new Entity('fireSpark');
  spark.addComponent('render', { type: 'sphere' });
  const mat = makeFireParticleMaterial(color, FIRE_SPARK_EMISSIVE_INTENSITY, 1);
  spark.render.material = mat;
  const scale = 0.025 + Math.random() * 0.045;
  spark.setLocalScale(scale, scale, scale);
  spark.setPosition(x, y, z);
  physics.app.root.addChild(spark);

  const speed = 0.8 + Math.random() * 1.8;
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.random() * Math.PI;

  physics._fireSparks.push({
    entity: spark,
    initialScale: scale,
    vx: Math.sin(phi) * Math.cos(theta) * speed,
    vy: Math.abs(Math.sin(phi) * Math.sin(theta) * speed) + 0.5,
    vz: Math.cos(phi) * speed,
    startTime: performance.now(),
    duration: 220 + Math.random() * 160
  });
}

export function updateFireSparks(physics, dt) {
  const now = performance.now();
  const frames = frameStep(dt);
  const step = REFERENCE_STEP * frames;
  for (let i = physics._fireSparks.length - 1; i >= 0; i--) {
    const p = physics._fireSparks[i];
    const elapsed = now - p.startTime;
    if (elapsed >= p.duration) {
      destroyParticle(p.entity);
      swapRemove(physics._fireSparks, i);
      continue;
    }
    const decay = 1 - elapsed / p.duration;
    const drag = Math.pow(0.94, frames);
    p.vx *= drag;
    p.vy -= 0.12 * frames;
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

export function spawnFireImpactBurst(physics, ownerId, x, y, z) {
  const pal = firePalette(ownerId);
  const count = 9;
  const particles = [];
  for (let i = 0; i < count; i++) {
    const color = pal.sparks[Math.floor(Math.random() * pal.sparks.length)];
    const e = new Entity('fireImpact');
    e.addComponent('render', { type: 'sphere' });
    const mat = makeFireParticleMaterial(color, FIRE_SPARK_EMISSIVE_INTENSITY, 1);
    e.render.material = mat;
    const scale = 0.04 + Math.random() * 0.1;
    e.setLocalScale(scale, scale, scale);
    e.setPosition(x + (Math.random() - 0.5) * 0.1, y + (Math.random() - 0.5) * 0.1, z + (Math.random() - 0.5) * 0.1);
    physics.app.root.addChild(e);
    const speed = 1.0 + Math.random() * 2.2;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.random() * Math.PI;
    particles.push({
      entity: e,
      initialScale: scale,
      vx: Math.sin(phi) * Math.cos(theta) * speed,
      vy: Math.sin(phi) * Math.sin(theta) * speed,
      vz: Math.cos(phi) * speed
    });
  }
  physics._fireImpacts.push({ particles, startTime: performance.now(), duration: 420 });
}

export function updateFireImpacts(physics, dt) {
  const now = performance.now();
  const frames = frameStep(dt);
  const step = REFERENCE_STEP * frames;
  for (let i = physics._fireImpacts.length - 1; i >= 0; i--) {
    const imp = physics._fireImpacts[i];
    const elapsed = now - imp.startTime;
    if (elapsed >= imp.duration) {
      for (const p of imp.particles) {
        destroyParticle(p.entity);
      }
      swapRemove(physics._fireImpacts, i);
      continue;
    }
    const decay = 1 - elapsed / imp.duration;
    const drag = Math.pow(0.9, frames);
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

export function clearFireParticles(physics) {
  for (const t of physics._fireTrails) {
    destroyParticle(t.entity);
  }
  physics._fireTrails.length = 0;

  for (const p of physics._fireSparks) {
    destroyParticle(p.entity);
  }
  physics._fireSparks.length = 0;

  for (const imp of physics._fireImpacts) {
    for (const p of imp.particles) {
      destroyParticle(p.entity);
    }
  }
  physics._fireImpacts.length = 0;
}

// Disconnect cleanup: drop every effect still in flight, so nothing from the
// previous room lingers over an empty arena.
export function clearAllEffects(physics) {
  clearFireParticles(physics);

  for (const exp of physics._explosions) destroyExplosion(exp);
  physics._explosions.length = 0;

  for (const t of physics._dashTrails) {
    destroyParticle(t.entity);
  }
  physics._dashTrails.length = 0;

  // The crescent mesh and material are shared and cached, so only the entities go.
  for (const s of physics._slashes) {
    s.entity.destroy();
  }
  physics._slashes.length = 0;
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
      diffuse: new Color(pal.body[0], pal.body[1], pal.body[2]),
      emissive: new Color(pal.glow[0], pal.glow[1], pal.glow[2]),
    };
    dashGhostColors.set(pal, colors);
  }
  return colors;
}

export function createDashGhost(physics, playerId, x, y, z, angle) {
  const col = dashGhostColorsFor(playerId);

  const ghost = new Entity('dashGhost');
  ghost.addComponent('render', { type: 'box' });
  const mat = new StandardMaterial();
  mat.diffuse = col.diffuse;
  mat.emissive = col.emissive;
  mat.emissiveIntensity = DASH_GHOST_EMISSIVE_INTENSITY;
  mat.opacity = DASH_GHOST_OPACITY;
  mat.blendType = BLEND_NORMAL;
  mat.alphaWrite = false;
  mat.update();
  ghost.render.material = mat;
  ghost.setLocalScale(DASH_GHOST_SCALE, DASH_GHOST_SCALE, DASH_GHOST_SCALE);
  ghost.setPosition(x, y, z);
  const angleDeg = Number.isFinite(angle) ? (angle + Math.PI) * (180 / Math.PI) : 0;
  ghost.setEulerAngles(0, angleDeg, 0);
  physics.app.root.addChild(ghost);
  physics._dashTrails.push({
    entity: ghost,
    createdAt: performance.now(),
    duration: DASH_GHOST_DURATION_MS,
    driftX: (Math.random() - 0.5) * DASH_GHOST_DRIFT_SIDE,
    driftY: DASH_GHOST_DRIFT_UP_MIN + Math.random() * DASH_GHOST_DRIFT_UP_RANGE,
    driftZ: (Math.random() - 0.5) * DASH_GHOST_DRIFT_SIDE,
  });
}

export function spawnCrescentSlash(physics, options = {}) {
  const {
    position = SLASH_DEFAULT_POSITION,
    facingAngle = 0,
    coreColor = [0.45, 0.9, 1.0],
    edgeColor = [0.05, 0.2, 0.47],
    radius = 1,
    arcAngle = 220,
    duration = 0.60
  } = options;

  const entity = new Entity('slash');
  entity.addComponent('render', { type: 'box' });
  const meshInstance = entity.render.meshInstances[0];
  meshInstance.mesh = getCrescentMesh(physics, radius, arcAngle);
  meshInstance.material = getCrescentMaterial(physics);
  // Per-slash state lives on the mesh instance, so one material serves every slash.
  meshInstance.setParameter('uTime', 0);
  meshInstance.setParameter('uAlpha', 1);
  meshInstance.setParameter('uSweep', 0);
  meshInstance.setParameter('uColorCore', coreColor);
  meshInstance.setParameter('uColorEdge', edgeColor);
  entity.setPosition(position);
  entity.setEulerAngles(0, (facingAngle + Math.PI) * 180 / Math.PI, 0);
  entity.setLocalScale(0.45, 1, 0.35);
  physics.app.root.addChild(entity);

  physics._slashes.push({
    entity, meshInstance,
    elapsed: 0,
    duration,
    sweepDuration: duration * 0.30,
    holdDuration: 0.1,
    fadeDuration: duration * 0.6
  });
}

const SLASH_DEFAULT_POSITION = new Vec3(0, 0.05, 0);

// Crescent meshes are cached per shape and kept for the whole session: a slash
// can fire every 0.5s per player, and rebuilding the vertex/index buffers each
// time was pure churn.
function getCrescentMesh(physics, radius, arcAngleDeg) {
  if (!physics._crescentMeshes) physics._crescentMeshes = new Map();
  const key = radius + '|' + arcAngleDeg;
  let mesh = physics._crescentMeshes.get(key);
  if (!mesh) {
    mesh = createCrescentMesh(physics, { outerRadius: radius, arcAngle: arcAngleDeg * (Math.PI / 180) });
    // Hold a reference of our own, so a finished slash's mesh instance
    // dropping its reference never destroys the shared mesh.
    mesh.incRefCount();
    physics._crescentMeshes.set(key, mesh);
  }
  return mesh;
}

function getCrescentMaterial(physics) {
  if (!physics._crescentMaterial) physics._crescentMaterial = createCrescentMaterial();
  return physics._crescentMaterial;
}

function createCrescentMesh(physics, opts = {}) {
  const arcAngle = opts.arcAngle !== undefined ? opts.arcAngle : 110 * (Math.PI / 180);
  const outerRadius = opts.outerRadius !== undefined ? opts.outerRadius : 1.3;
  const thickness = opts.thickness !== undefined ? opts.thickness : 0.55;
  const segments = opts.segments !== undefined ? opts.segments : 40;
  const taperPower = opts.taperPower !== undefined ? opts.taperPower : 1.3;

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const theta = -arcAngle / 2 + t * arcAngle;
    const taper = Math.pow(Math.sin(t * Math.PI), taperPower);
    const rOuter = outerRadius;
    const rInner = outerRadius - thickness * taper;

    const sinT = Math.sin(theta), cosT = Math.cos(theta);

    positions.push(sinT * rOuter, 0, -cosT * rOuter);
    uvs.push(t, 1);

    positions.push(sinT * rInner, 0, -cosT * rInner);
    uvs.push(t, 0);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, d = (i + 1) * 2 + 1;
    indices.push(a, b, c, b, d, c);
  }

  return createMesh(physics.app.graphicsDevice, positions, { uvs, indices });
}

const CRESCENT_VSHADER = `
  attribute vec3 aPosition;
  attribute vec2 aUv0;

  uniform mat4 matrix_model;
  uniform mat4 matrix_viewProjection;

  varying vec2 vUv;

  void main(void) {
    vUv = aUv0;
    gl_Position = matrix_viewProjection * matrix_model * vec4(aPosition, 1.0);
  }
`;

// vUv.x runs along the arc (sweep direction), vUv.y from the inner edge (0) to the outer edge (1).
const CRESCENT_FSHADER = `
  precision mediump float;

  varying vec2 vUv;

  uniform float uTime;
  uniform float uAlpha;
  uniform float uSweep;
  uniform vec3 uColorCore;
  uniform vec3 uColorEdge;

  const float SWEEP_EDGE = 0.021;

  void main(void) {
    float u = vUv.x;
    float v = vUv.y;

    float reveal = smoothstep(u + SWEEP_EDGE, u - SWEEP_EDGE, uSweep);
    float endFade = smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.95, u);

    vec3 col = mix(uColorEdge, uColorCore, pow(v, 1.6));

    // Outer rim (v^4) and travelling streaks (s^6) both add core colour;
    // the integer powers are plain multiplies instead of pow().
    float v2 = v * v;
    float streak = sin(u * 40.0 - uTime * 9.0) * 0.5 + 0.5;
    float streak2 = streak * streak;
    col += (v2 * v2 * 1.4 + streak2 * streak2 * streak2 * 0.35) * uColorCore;

    float alpha = reveal * endFade * uAlpha * smoothstep(0.0, 0.25, v);

    gl_FragColor = vec4(col, alpha);
  }
`;

function createCrescentMaterial() {
  const mat = new ShaderMaterial({
    uniqueName: 'crescentSlash',
    attributes: { aPosition: SEMANTIC_POSITION, aUv0: SEMANTIC_TEXCOORD0 },
    vertexGLSL: CRESCENT_VSHADER,
    fragmentGLSL: CRESCENT_FSHADER,
  });
  mat.blendType = BLEND_NORMAL;
  mat.depthWrite = false;
  mat.cull = CULLFACE_BACK;
  mat.update();
  return mat;
}
