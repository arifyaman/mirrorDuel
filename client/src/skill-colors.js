// Single source of truth for the skill accent colours (cosmetic only), shared
// by the HUD cooldown rings/icons and the help modal. These are skill colours,
// not player colours, so they stay separate from PLAYER_PALETTE.
export const SKILL_COLORS = Object.freeze({
  fire: '#ff4444',
  dash: '#ffaa00',
  shield: '#4488ff',
  slash: '#44ffee',
});

// HUD indicator order (Skill 1..3). Slash has no ring: it uses the world-space
// bar under the player instead.
export const HUD_SKILL_COLORS = Object.freeze([
  SKILL_COLORS.fire,
  SKILL_COLORS.dash,
  SKILL_COLORS.shield,
]);
