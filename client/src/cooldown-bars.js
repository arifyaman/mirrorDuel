// World-space cooldown bars shown above the local player (cosmetic only): one thin
// bar per skill that fills from the left while the skill recharges and hides when
// it is ready. Kept free of engine imports so the layout can be unit tested.
import { SKILLS } from './skills.js';
import { FIRE_COOLDOWN, DASH_COOLDOWN, SHIELD_COOLDOWN, SLASH_COOLDOWN } from './game-constants.js';

export const COOLDOWN_BAR_WIDTH = 1.6;
export const COOLDOWN_BAR_THICKNESS = 0.04;
export const COOLDOWN_BAR_OPACITY = 0.8;

const bar = (name, skill, field, max, height) => Object.freeze({ name, color: hexToRgb(skill.color), field, max, height });

// '#rrggbb' -> [r, g, b] in 0..1.
export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return Object.freeze([(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]);
}

// `field` is the snapshot player field holding the remaining cooldown in seconds,
// `height` the bar's offset above the player position. Stacked bottom to top:
// shield, fire, dash, slash.
export const COOLDOWN_BARS = Object.freeze([
  bar('shieldCd', SKILLS.shield, 'shieldCooldown', SHIELD_COOLDOWN, 1.15),
  bar('fireCd', SKILLS.fire, 'cooldown', FIRE_COOLDOWN, 1.2),
  bar('dashCd', SKILLS.dash, 'dashCooldown', DASH_COOLDOWN, 1.25),
  bar('slashCd', SKILLS.slash, 'slashCooldown', SLASH_COOLDOWN, 1.3),
]);

// Fraction of the bar that is filled (0 just after use, 1 when ready), or -1 when
// the bar should be hidden because the skill is ready (or the value is missing).
export function cooldownBarFill(remaining, max) {
  if (!(remaining > 0)) return -1;
  return Math.max(0, Math.min(1, 1 - remaining / max));
}

// X offset of the bar centre from the player so the bar stays left-anchored
// while it grows.
export function cooldownBarOffsetX(fill) {
  return (fill - 1) * COOLDOWN_BAR_WIDTH * 0.5;
}
