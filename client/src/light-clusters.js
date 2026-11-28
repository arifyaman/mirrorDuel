// Settings of the engine's clustered lighting, which handles every omni light
// (one per player, one per fireball). The sun is a directional light and does
// not go through it. See ROADMAP-FPS.md item (m).
//
// The engine splits the box around all omni lights into cells and, on every
// frame, clears and uploads a texture with one byte per cell per light slot.
// Its default is 255 slots per cell, far more than this game can ever fill.

// Most omni lights the engine keeps for one cell; lights beyond it are left
// out of that cell. The arena holds 2 player lights plus one per fireball in
// flight (a fireball lives 0.59s of a 3s cooldown, so a handful at most).
export const MAX_LIGHTS_PER_CELL = 16;

// Bytes of the cluster texture the engine clears and uploads per frame:
// `cells` is the cell count per axis, each cell has `maxLightsPerCell` slots.
export function clusterTextureBytes(cells, maxLightsPerCell) {
  return cells.x * cells.y * cells.z * maxLightsPerCell;
}

// `lighting` is app.scene.lighting.
export function applyLightClusterSettings(lighting) {
  lighting.maxLightsPerCell = MAX_LIGHTS_PER_CELL;
  // No omni light casts a shadow (only the sun does, and it is not clustered),
  // so the shadow atlas code is compiled out of every lit fragment shader.
  lighting.shadowsEnabled = false;
}
