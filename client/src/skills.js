// Single source of truth for how each skill is presented (cosmetic only): its
// display name, the key shown to the player and its accent colour. Shared by the
// HUD cooldown rings/icons and the help modal. These are skill colours, not
// player colours, so they stay separate from PLAYER_PALETTE.
const skill = (name, key, color) => Object.freeze({ name, key, color });

export const SKILLS = Object.freeze({
  fire: skill('Fire', 'R', '#ff4444'),
  dash: skill('Dash', 'Space', '#ffaa00'),
  shield: skill('Shield', 'F', '#4488ff'),
  slash: skill('Slash', 'Click', '#44ffee'),
});

// HUD ring order (fire, dash, shield). Slash has no ring: it uses the world-space
// bar under the player instead.
export const HUD_SKILLS = Object.freeze([SKILLS.fire, SKILLS.dash, SKILLS.shield]);
