// Single source of truth for the two players' colours (cosmetic only).
// Plain numbers and strings, no engine types, so every module (3D materials,
// shaders, DOM labels) can read the same table and it stays unit-testable.
// All RGB triples are 0..1 (except the HDR `fireCore` / `fireEdge`, which
// exceed 1 on purpose) and must never be mutated by callers.
import { hexToRgb } from './color.js';

// `explosion` (death explosion particles) is always the DOM `hex` colour, so it
// is derived here instead of being written out a second time by hand.
function entry(e) {
  e.explosion = hexToRgb(e.hex);
  for (const k in e) {
    if (!Array.isArray(e[k])) continue;
    // `fireSparks` is a list of triples; freeze the inner ones too.
    for (const v of e[k]) if (Array.isArray(v)) Object.freeze(v);
    Object.freeze(e[k]);
  }
  return Object.freeze(e);
}

export const PLAYER_PALETTE = Object.freeze({
  1: entry({
    hex: '#ff4444',               // DOM text (name labels) and death explosion
    body: [1, 0.2, 0.2],          // box diffuse and resting emissive
    glow: [1, 0.1, 0.05],         // glow shell and edge overlay
    light: [1, 0.3, 0.2],         // point light under the player
    lightIntensity: 3.0,
    shield: [1.0, 0.3, 0.3],
    slashCore: [1, 0.2, 0.2],
    slashEdge: [0.47, 0.1, 0.05],
    fireCore: [3.0, 2.5, 1.7],    // fireball shader centre (HDR, feeds bloom)
    fireEdge: [2.4, 0.35, 0.12],  // fireball shader rim (HDR)
    fireAura: [1, 0.35, 0.12],    // additive aura shell around the fireball
    fireLight: [1, 0.4, 0.15],    // point light carried by the fireball
    fireTrailCore: [1, 0.85, 0.5],  // trail puffs are a random mix of core and edge
    fireTrailEdge: [1, 0.3, 0.05],
    fireSparks: [[1, 0.95, 0.7], [1, 0.55, 0.15], [1, 0.25, 0.05]], // embers and impact burst pick one
  }),
  2: entry({
    hex: '#4488ff',
    body: [0.2, 0.2, 1],
    glow: [0.05, 0.05, 1],
    light: [0.2, 0.3, 1],
    lightIntensity: 5.0,
    shield: [0.1, 0.5, 1.0],
    slashCore: [0.2, 0.2, 1],
    slashEdge: [0.05, 0.2, 0.47],
    fireCore: [2.1, 2.4, 3.0],
    fireEdge: [0.25, 0.45, 2.4],
    fireAura: [0.3, 0.5, 1],
    fireLight: [0.3, 0.5, 1],
    fireTrailCore: [0.75, 0.9, 1],
    fireTrailEdge: [0.15, 0.4, 1],
    fireSparks: [[0.8, 0.95, 1], [0.3, 0.6, 1], [0.1, 0.35, 1]],
  }),
});

// Used only if a snapshot ever carries an id other than 1 or 2.
export const NEUTRAL_PALETTE = entry({
  hex: '#ffffff',
  body: [0.5, 0.5, 0.5],
  glow: [0.2, 0.2, 0.2],
  light: [0.5, 0.5, 0.5],
  lightIntensity: 3.0,
  shield: [0.5, 0.5, 0.5],
  slashCore: [0.5, 0.5, 0.5],
  slashEdge: [0.2, 0.2, 0.2],
  fireCore: [2.5, 2.5, 2.5],
  fireEdge: [1.0, 1.0, 1.0],
  fireAura: [0.5, 0.5, 0.5],
  fireLight: [0.5, 0.5, 0.5],
  fireTrailCore: [0.9, 0.9, 0.9],
  fireTrailEdge: [0.4, 0.4, 0.4],
  fireSparks: [[0.95, 0.95, 0.95], [0.6, 0.6, 0.6], [0.35, 0.35, 0.35]],
});

// Forward indicator strip on the opponent's box. Deliberately the same green
// for every player: it marks facing, not ownership, and green is far from both
// the red and the blue body colour.
export const INDICATOR_COLORS = Object.freeze({
  diffuse: Object.freeze([0, 1, 0.3]),
  emissive: Object.freeze([0, 1, 0.4]),
});

export function playerPalette(id) {
  return PLAYER_PALETTE[id] || NEUTRAL_PALETTE;
}
