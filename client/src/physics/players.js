import { Color, Entity, StandardMaterial, BLEND_NORMAL } from 'playcanvas';
import { createShieldEntity, destroyShield } from './shields.js';
import { createDashGhost } from './effects.js';
import { cleanupProjectiles } from './projectiles.js';
import { playerPalette } from '../palette.js';
import { flashState, hasPlayer, FLASH_IDLE, FLASH_HIT, FLASH_PERFECT } from './player-flash.js';

const BODY_EMISSIVE_INTENSITY = 1.5;
const HIT_FLASH_INTENSITY = 5.0;
const PERFECT_FLASH_INTENSITY = 8.0;
const PERFECT_FLASH_EMISSIVE = [0.2, 1.0, 0.8];

// The player box is a uniformly scaled entity, so a child's local offset is
// multiplied by this scale in world space.
const PLAYER_SCALE = 0.5;
// World-space height of each player's point light above the player origin.
const PLAYER_LIGHT_HEIGHT = 0.8;
const PLAYER_LIGHT_RANGE = 6;
const PLAYER_LIGHT_DEFAULT_INTENSITY = 3.0;

// Flash state last written to each player entity's body material. A new entity
// has no entry, so its first snapshot always applies the idle look.
const appliedFlash = new WeakMap();

export function applyPlayersLogic(physics, players) {
  for (const p of players) {
    let entity = physics.playerEntities.get(p.id);
    if (!entity) {
      // Colours are built once per player entity (not per snapshot).
      const pal = playerPalette(p.id);
      entity = createGlowingPlayer(physics, p.id, new Color(...pal.body), new Color(...pal.glow), new Color(...pal.light), pal.lightIntensity);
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
      if (state === FLASH_PERFECT) {
        mat.emissive.set(PERFECT_FLASH_EMISSIVE[0], PERFECT_FLASH_EMISSIVE[1], PERFECT_FLASH_EMISSIVE[2]);
        mat.emissiveIntensity = PERFECT_FLASH_INTENSITY;
      } else if (state === FLASH_HIT) {
        mat.emissiveIntensity = HIT_FLASH_INTENSITY;
      } else {
        const col = playerPalette(p.id).body;
        mat.emissive.set(col[0], col[1], col[2]);
        mat.emissiveIntensity = BODY_EMISSIVE_INTENSITY;
      }
      mat.update();
    }

    // The hurt bounce is a visual-only Y offset on top of the server position.
    const bounce = physics._hurtBounces.get(p.id);
    entity.setPosition(p.x, bounce ? p.y + bounce.offset : p.y, p.z);
    const angleDeg = (typeof p.angle === 'number' && !isNaN(p.angle)) ? (p.angle + Math.PI) * (180 / Math.PI) : 0;
    entity.setEulerAngles(0, angleDeg, 0);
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
    const activeWin = 7 - (p.shieldCooldown || 0);
    const shieldActive = p.health > 0 && p.shieldCooldown > 0 && activeWin < 1.0;
    let sd = physics._playerShields.get(p.id);

    if (shieldActive) {
      if (!sd) {
        sd = createShieldEntity(physics, p.id, shieldColor);
        physics._playerShields.set(p.id, sd);
      }
      sd.active = true;
      sd.shieldCooldown = p.shieldCooldown || 0;
      sd.playerAngle = p.angle || 0;
      sd.playerPos.x = p.x;
      sd.playerPos.y = p.y;
      sd.playerPos.z = p.z;
    } else if (sd) {
      sd.active = false;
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
  entity.addComponent('render', { type: 'box' });
  const material = new StandardMaterial();
  material.diffuse = color;
  material.emissive = emissiveColor;
  material.emissiveIntensity = BODY_EMISSIVE_INTENSITY;
  material.roughness = 0.2;
  material.metalness = 0.8;
  material.castShadows = true;
  material.receiveShadows = true;
  material.update();
  entity.render.material = material;
  entity.setLocalScale(PLAYER_SCALE, PLAYER_SCALE, PLAYER_SCALE);

  // Outer glow layer (slightly larger, brighter)
  const glow = new Entity('glow' + id);
  const glowRender = glow.addComponent('render', { type: 'box' });
  const glowMat = new StandardMaterial();
  glowMat.diffuse = emissiveColor;
  glowMat.emissive = emissiveColor;
  glowMat.emissiveIntensity = 3.0;
  glowMat.opacity = 0.6;
  glowMat.blendType = BLEND_NORMAL;
  glowMat.alphaWrite = false;
  glowMat.update();
  glowRender.material = glowMat;
  glow.setLocalScale(0.65, 0.65, 0.65);

  entity.addChild(glow);

  // Inner bright edge (wireframe-like overlay)
  const edges = new Entity('edges' + id);
  const edgeRender = edges.addComponent('render', { type: 'box' });
  const edgeMat = new StandardMaterial();
  edgeMat.diffuse = emissiveColor;
  edgeMat.emissive = emissiveColor;
  edgeMat.emissiveIntensity = 2.0;
  edgeMat.update();
  edgeRender.material = edgeMat;
  edges.setLocalScale(0.52, 0.52, 0.52);

  entity.addChild(edges);

  // Green forward indicator (bright glowing)
  const indicator = new Entity('indicator' + id);
  indicator.addComponent('render', { type: 'box' });
  const indMat = new StandardMaterial();
  indMat.diffuse = new Color(0.0, 1.0, 0.3);
  indMat.emissive = new Color(0.0, 1.0, 0.4);
  indMat.emissiveIntensity = 1.5;
  indMat.update();
  indicator.render.material = indMat;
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
    range: PLAYER_LIGHT_RANGE,
    shadow: false
  });
  lightEntity.setLocalPosition(0, PLAYER_LIGHT_HEIGHT / PLAYER_SCALE, 0);
  entity.addChild(lightEntity);

  physics.app.root.addChild(entity);
  physics.playerEntities.set(id, entity);
  physics.indicatorEntities.set(id, indicator);
  return entity;
}
