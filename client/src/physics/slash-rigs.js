// Slash crescent entities, reused from slash to slash.
//
// The slash is the most frequent spawn of a fight: its cooldown is half a
// second and the mirror mechanic halves it again, and a crescent lives 0.6
// seconds. Each one used to build an entity, a render component and a mesh
// instance, add them to the scene and the draw lists, and destroy them all
// 0.6 seconds later. A finished crescent is now parked disabled and the next
// slash takes it over, like the fireball rigs in projectiles.js.
//
// The per-slash look (colours, sweep, fade) lives in mesh instance
// parameters that effects.js writes again on every spawn, so a reused
// crescent carries nothing over from its last use.
import { Entity, MeshInstance, ShaderMaterial, BLEND_NORMAL, CULLFACE_BACK, SEMANTIC_POSITION, SEMANTIC_TEXCOORD0, createMesh } from 'playcanvas';
import { createPool } from '../pool.js';
import { SLASH_SCALE_X, SLASH_SCALE_Z, buildCrescentGeometry } from '../slash-placement.js';
import { CRESCENT_VS, CRESCENT_FS } from '../slash-shader.js';
import { NO_SHADOW } from '../no-shadow.js';

// Both players slashing as fast as the mirrored cooldown allows keep about
// two or three crescents each on screen, so this covers a whole fight.
export const MAX_IDLE_SLASHES = 6;

// Every slash has the same shape, so one crescent mesh is built on first use
// and kept for the whole session.
function getCrescentMesh(physics) {
  if (!physics._crescentMesh) {
    const { positions, uvs, indices } = buildCrescentGeometry();
    const mesh = createMesh(physics.app.graphicsDevice, positions, { uvs, indices });
    // Hold a reference of our own, so a destroyed crescent's mesh instance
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

function buildSlashRig(physics) {
  const entity = new Entity('slash');
  // Built straight from the shared mesh and material: a primitive render type
  // would first create a box mesh instance only to have both swapped out.
  const meshInstance = new MeshInstance(getCrescentMesh(physics), getCrescentMaterial(physics), entity);
  entity.addComponent('render', { meshInstances: [meshInstance], ...NO_SHADOW });
  // Every crescent has the same size.
  entity.setLocalScale(SLASH_SCALE_X, 1, SLASH_SCALE_Z);
  // Off until showSlashRig() has placed it.
  entity.enabled = false;
  physics.app.root.addChild(entity);
  return entity;
}

function slashPool(physics) {
  if (!physics._slashPool) {
    physics._slashPool = createPool(() => buildSlashRig(physics), MAX_IDLE_SLASHES);
  }
  return physics._slashPool;
}

// Takes a crescent entity from the pool (or builds one). It comes back
// disabled: the caller sets its uniforms, colours and pose and then calls
// showSlashRig(), so a reused crescent is never drawn the way its last
// slash left it.
export function acquireSlashRig(physics) {
  return slashPool(physics).acquire();
}

export function showSlashRig(entity) {
  entity.enabled = true;
}

// The mesh and the material are shared, so only the entity goes.
export function destroySlashRig(entity) {
  entity.destroy();
}

// Parks a finished crescent for the next slash, or frees it when enough are
// parked already. A parked crescent is disabled, so it is in no draw list.
export function retireSlashRig(physics, entity) {
  entity.enabled = false;
  if (!slashPool(physics).release(entity)) destroySlashRig(entity);
}

// Frees the parked crescents when the room is left.
export function drainSlashRigs(physics) {
  if (physics._slashPool) physics._slashPool.drain(destroySlashRig);
}
