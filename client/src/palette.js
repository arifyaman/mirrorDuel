// Single source of truth for the two players' colours (cosmetic only).
// Plain numbers and strings, no engine types, so every module (3D materials,
// shaders, DOM labels) can read the same table and it stays unit-testable.
// All RGB triples are linear 0..1 and must never be mutated by callers.

function entry(e) {
  for (const k in e) if (Array.isArray(e[k])) Object.freeze(e[k]);
  return Object.freeze(e);
}

export const PLAYER_PALETTE = Object.freeze({
  1: entry({
    hex: '#ff4444',               // DOM text (name labels)
    explosion: [1, 0.267, 0.267], // death explosion particles (same as hex)
    body: [1, 0.2, 0.2],          // box diffuse and resting emissive
    glow: [1, 0.1, 0.05],         // glow shell and edge overlay
    light: [1, 0.3, 0.2],         // point light under the player
    lightIntensity: 3.0,
    shield: [1.0, 0.3, 0.3],
    slashCore: [1, 0.2, 0.2],
    slashEdge: [0.47, 0.1, 0.05],
  }),
  2: entry({
    hex: '#4488ff',
    explosion: [0.267, 0.533, 1],
    body: [0.2, 0.2, 1],
    glow: [0.05, 0.05, 1],
    light: [0.2, 0.3, 1],
    lightIntensity: 5.0,
    shield: [0.1, 0.5, 1.0],
    slashCore: [0.2, 0.2, 1],
    slashEdge: [0.05, 0.2, 0.47],
  }),
});

// Used only if a snapshot ever carries an id other than 1 or 2.
export const NEUTRAL_PALETTE = entry({
  hex: '#ffffff',
    explosion: [1, 1, 1],
  body: [0.5, 0.5, 0.5],
  glow: [0.2, 0.2, 0.2],
  light: [0.5, 0.5, 0.5],
  lightIntensity: 3.0,
  shield: [0.5, 0.5, 0.5],
  slashCore: [0.5, 0.5, 0.5],
  slashEdge: [0.2, 0.2, 0.2],
});

export function playerPalette(id) {
  return PLAYER_PALETTE[id] || NEUTRAL_PALETTE;
}
