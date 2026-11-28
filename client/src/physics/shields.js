import { nextShieldConeFraction, shieldElapsed } from '../game-constants.js';
import { facingDirX, facingDirZ } from '../facing.js';
import { NO_SHADOW } from '../no-shadow.js';
import { SHIELD_VS, SHIELD_FS } from '../shield-shader.js';
import { Entity, ShaderMaterial, BLEND_NORMAL, CULLFACE_NONE, SEMANTIC_POSITION, SEMANTIC_NORMAL } from 'playcanvas';

export function createShieldEntity(physics, id, color) {
  const mat = new ShaderMaterial({
    uniqueName: 'voronoiShield',
    attributes: { aPosition: SEMANTIC_POSITION, aNormal: SEMANTIC_NORMAL },
    vertexGLSL: SHIELD_VS,
    fragmentGLSL: SHIELD_FS,
  });
  mat.blendType = BLEND_NORMAL;
  mat.depthWrite = false;
  mat.cull = CULLFACE_NONE;
  mat.update();

  const entity = new Entity('shield' + id);
  // Material passed with the component, so the sphere is never built with the
  // default material first (the render system applies `material` before `type`).
  entity.addComponent('render', { type: 'sphere', material: mat, ...NO_SHADOW });
  entity.setLocalScale(1.4, 1.4, 1.4);
  entity.enabled = false;
  physics.app.root.addChild(entity);

  mat.setParameter('uColor', color);
  mat.setParameter('uTime', 0);
  mat.setParameter('uConeCos', 1);
  mat.setParameter('uConeFrac', 0);
  // Reused every frame so the facing upload allocates nothing.
  const facing = new Float32Array([0, 1]);
  mat.setParameter('uFacing', facing);

  return { entity, mat, facing, time: 0, coneFrac: 0, active: false, shieldCooldown: 0, playerAngle: 0, playerPos: { x: 0, y: 0, z: 0 } };
}

// Half angle of the fully open shield cone (the server blocks within a 100 degree cone).
const SHIELD_MAX_HALF_CONE = 50 * Math.PI / 180;

export function updateAllShields(physics, dt) {
  for (const sd of physics._playerShields.values()) {
    const coneFrac = nextShieldConeFraction(sd.coneFrac, sd.active, shieldElapsed(sd.shieldCooldown), dt);
    sd.coneFrac = coneFrac;
    if (coneFrac <= 0) {
      // Fully closed (or not raised): skip the draw instead of discarding every
      // fragment, and restart the pattern clock so uTime stays small. It only
      // ever counts one activation, so the scrolling hex UV keeps full float
      // precision however long the session runs.
      sd.entity.enabled = false;
      sd.time = 0;
      continue;
    }

    sd.time += dt;
    sd.entity.enabled = true;
    sd.entity.setPosition(sd.playerPos.x, sd.playerPos.y, sd.playerPos.z);

    const mat = sd.mat;
    mat.setParameter('uTime', sd.time);
    sd.facing[0] = facingDirX(sd.playerAngle);
    sd.facing[1] = facingDirZ(sd.playerAngle);
    mat.setParameter('uFacing', sd.facing);

    mat.setParameter('uConeCos', Math.cos(coneFrac * SHIELD_MAX_HALF_CONE));
    mat.setParameter('uConeFrac', coneFrac);
  }
}

export function destroyShield(physics, id) {
  const shield = physics._playerShields.get(id);
  if (shield) {
    if (shield.entity.parent) shield.entity.parent.removeChild(shield.entity);
    shield.entity.destroy();
    shield.mat.destroy();
    physics._playerShields.delete(id);
  }
}
