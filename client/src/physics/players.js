import { Entity, StandardMaterial, BLEND_NORMAL } from 'playcanvas';
import { createShieldEntity, destroyShield } from './shields.js';
import { createDashGhost } from './effects.js';
import { cleanupProjectiles } from './projectiles.js';
import { playerPalette, INDICATOR_COLORS } from '../palette.js';
import { toColor } from './to-color.js';
import { NO_SHADOW } from '../no-shadow.js';
import { facingYawDeg } from '../facing.js';
import { hurtBounceOnSnapshot } from '../hurt-bounce.js';
import { isShieldActive } from '../game-constants.js';
import {
  flashState, flashEmissive, flashIntensity, hasPlayer,
  FLASH_IDLE, BODY_EMISSIVE_INTENSITY,
} from './player-flash.js';

// The player box is a uniformly scaled entity, so a child's local offset is
// multiplied by this scale in world space.
const PLAYER_SCALE = 0.5;
// World-space height of each player's point light above the player origin.
const PLAYER_LIGHT_HEIGHT = 0.8;
const PLAYER_LIGHT_RANGE = 6;
const PLAYER_LIGHT_DEFAULT_INTENSITY = 3.0;
const INDICATOR_EMISSIVE_INTENSITY = 1.5;

// Flash state last written to each player entity's body material. A new entity
// has no entry, so its first snapshot always applies the idle look.
const appliedFlash = new WeakMap();

export function applyPlayersLogic(physics, players) {
  for (const p of players) {
    let entity = physics.playerEntities.get(p.id);
    if (!entity) {
      // Colours are built once per player entity (not per snapshot).
      const pal = playerPalette(p.id);
      entity = createGlowingPlayer(physics, p.id, toColor(pal.body), toColor(pal.glow), toColor(pal.light), pal.lightIntensity);
      entity.enabled = false;
    }

    // Player hit flash. The material is only rewritten (and re-uploaded with
    // update()) when the flash state changes, not on every snapshot.
    const state = flashState(performance.now(), physics._playerFlash.get(p.id), physics._playerPerfectFlash.get(p.id));
    if (state === FLASH_IDLE) {
      physics._playerFlash.delete(p.id);
      physics._playerPerfectFlash.delete(p.id);
    }
    if (appliedFlash.get(entity) !== state) {
      appliedFlash.set(entity, state);
      const mat = entity.render.material;
      const col = flashEmissive(state, playerPalette(p.id).body);
      mat.emissive.set(col[0], col[1], col[2]);
      mat.emissiveIntensity = flashIntensity(state);
      mat.update();
    }

    // The hurt bounce is a visual-only Y offset on top of the server position.
    // updateHurtBounces() moves the height again on every rendered frame.
    const bounce = physics._hurtBounces.get(p.id);
    entity.setPosition(p.x, bounce ? hurtBounceOnSnapshot(bounce, p.y) : p.y, p.z);
    entity.setEulerAngles(0, facingYawDeg(p.angle), 0);
    entity.enabled = p.health > 0;

    const indicator = physics.indicatorEntities.get(p.id);
    if (indicator) {
      indicator.enabled = true;
    }

    // Dash ghost trail
    let prevPos = physics._prevPlayerPos.get(p.id);
    if (prevPos) {
      const dx = p.x - prevPos.x;
      const dz = p.z - prevPos.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist > 0.28) {
        createDashGhost(physics, p.id, prevPos.x, prevPos.y, prevPos.z, p.angle);
      }
    }
    if (!prevPos) {
      prevPos = { x: 0, y: 0, z: 0 };
      physics._prevPlayerPos.set(p.id, prevPos);
    }
    prevPos.x = p.x;
    prevPos.y = p.y;
    prevPos.z = p.z;

    // Shield visual per player
    const shieldColor = playerPalette(p.id).shield;
    const shieldActive = p.health > 0 && isShieldActive(p.shieldCooldown);
    let sd = physics._playerShields.get(p.id);

    if (shieldActive) {
      if (!sd) {
        sd = createShieldEntity(physics, p.id, shieldColor);
        physics._playerShields.set(p.id, sd);
      }
      sd.shieldCooldown = p.shieldCooldown || 0;
    }
    if (sd) {
      // Keep following the player while down too: a shield that was cut short
      // is still drawn for a few frames while it collapses.
      sd.active = shieldActive;
      sd.playerAngle = p.angle || 0;
      sd.playerPos.x = p.x;
      sd.playerPos.y = p.y;
      sd.playerPos.z = p.z;
    }
  }

  // Destroy entities for players no longer in snapshot
  for (const id of physics.playerEntities.keys()) {
    if (!hasPlayer(players, id)) {
      destroyPlayerEntity(physics, id);
    }
  }
}

// The body, glow, edge and indicator materials are created per player, and
// entity.destroy() does not free materials, so collect them before the entity goes.
function destroyEntityWithMaterials(entity) {
  const materials = [];
  for (const render of entity.findComponents('render')) {
    for (const mi of render.meshInstances) {
      if (mi.material && !materials.includes(mi.material)) materials.push(mi.material);
    }
  }
  if (entity.parent) entity.parent.removeChild(entity);
  entity.destroy();
  for (const mat of materials) mat.destroy();
}

// Forget everything remembered about a player id, so nothing (a hit flash, a
// hurt bounce, a dash ghost from the last known position) replays on the next
// entity created for that id.
function clearPlayerState(physics, id) {
  physics._prevPlayerPos.delete(id);
  physics._playerFlash.delete(id);
  physics._playerPerfectFlash.delete(id);
  physics._hurtBounces.delete(id);
}

export function destroyPlayerEntity(physics, id) {
  const entity = physics.playerEntities.get(id);
  if (entity) {
    // The indicator and the point light are children, so they go with it.
    destroyEntityWithMaterials(entity);
    physics.playerEntities.delete(id);
  }
  physics.indicatorEntities.delete(id);
  destroyShield(physics, id);
  clearPlayerState(physics, id);
}

export function cleanupPlayerEntities(physics) {
  for (const id of [...physics.playerEntities.keys()]) {
    destroyPlayerEntity(physics, id);
  }
  // Shields are root entities tracked on their own; one left active at
  // disconnect would otherwise stay frozen in the arena.
  for (const id of [...physics._playerShields.keys()]) {
    destroyShield(physics, id);
  }
  physics._prevPlayerPos.clear();
  physics._playerFlash.clear();
  physics._playerPerfectFlash.clear();
  physics._hurtBounces.clear();
  cleanupProjectiles(physics);
}

function createGlowingPlayer(physics, id, color, emissiveColor, lightColor, lightIntensity) {
  const entity = new Entity('player' + id);
  // Each material goes in with its render component, so the box is built with
  // it instead of with the default material that is then swapped out.
  const material = new StandardMaterial();
  material.diffuse = color;
  material.emissive = emissiveColor;
  material.emissiveIntensity = BODY_EMISSIVE_INTENSITY;
  material.roughness = 0.2;
  material.metalness = 0.8;
  material.update();
  entity.addComponent('render', { type: 'box', material });
  entity.setLocalScale(PLAYER_SCALE, PLAYER_SCALE, PLAYER_SCALE);

  // Only the body above casts a shadow; the glow, edge and indicator layers
  // are light, not solid shapes.
  // Outer glow layer (slightly larger, brighter)
  const glow = new Entity('glow' + id);
  const glowMat = new StandardMaterial();
  glowMat.diffuse = emissiveColor;
  glowMat.emissive = emissiveColor;
  glowMat.emissiveIntensity = 3.0;
  glowMat.opacity = 0.6;
  glowMat.blendType = BLEND_NORMAL;
  glowMat.alphaWrite = false;
  glowMat.update();
  glow.addComponent('render', { type: 'box', material: glowMat, ...NO_SHADOW });
  glow.setLocalScale(0.65, 0.65, 0.65);

  entity.addChild(glow);

  // Inner bright edge (wireframe-like overlay)
  const edges = new Entity('edges' + id);
  const edgeMat = new StandardMaterial();
  edgeMat.diffuse = emissiveColor;
  edgeMat.emissive = emissiveColor;
  edgeMat.emissiveIntensity = 2.0;
  edgeMat.update();
  edges.addComponent('render', { type: 'box', material: edgeMat, ...NO_SHADOW });
  edges.setLocalScale(0.52, 0.52, 0.52);

  entity.addChild(edges);

  // Green forward indicator (bright glowing)
  const indicator = new Entity('indicator' + id);
  const indMat = new StandardMaterial();
  indMat.diffuse = toColor(INDICATOR_COLORS.diffuse);
  indMat.emissive = toColor(INDICATOR_COLORS.emissive);
  indMat.emissiveIntensity = INDICATOR_EMISSIVE_INTENSITY;
  indMat.update();
  indicator.addComponent('render', { type: 'box', material: indMat, ...NO_SHADOW });
  indicator.setLocalScale(1.1, 1.1, 0.2);
  indicator.setPosition(0, 0, -0.3);
  indicator.enabled = false;

  entity.addChild(indicator);

  // Real point light that illuminates the floor. It is a child of the player,
  // so it follows the player (and the hurt bounce) without any per-snapshot work.
  const lightEntity = new Entity('pointLight' + id);
  lightEntity.addComponent('light', {
    type: 'omni',
    color: lightColor,
    intensity: lightIntensity || PLAYER_LIGHT_DEFAULT_INTENSITY,
    range: PLAYER_LIGHT_RANGE
  });
  lightEntity.setLocalPosition(0, PLAYER_LIGHT_HEIGHT / PLAYER_SCALE, 0);
  entity.addChild(lightEntity);

  physics.app.root.addChild(entity);
  physics.playerEntities.set(id, entity);
  physics.indicatorEntities.set(id, indicator);
  return entity;
}
