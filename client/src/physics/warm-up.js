// Shader warm-up. The engine builds a shader the first time something that
// needs it is drawn, and its forward pass waits for the compile and link to
// finish before it draws on. Without this, the first fireball, shield and
// slash of a session each held up a frame in the middle of a fight. Here one
// of every effect is drawn once while the player is still typing a nickname,
// through the same code that spawns the real ones, so the same shaders are
// built.
//
// Nothing of it is seen: everything is put at one point under the floor.
// That is inside the rest camera's view (the engine skips what is outside,
// shaders included) and behind the opaque floor, which every one of these
// effects is depth-tested against.
import { showFireball, retireFireball } from './projectiles.js';
import { createShieldEntity, disposeShield } from './shields.js';
import { createDashGhost, createExplosion, expireEffect, expireSlash, spawnCrescentSlash, spawnFireTrailSegment } from './effects.js';
import { playerPalette } from '../palette.js';

// 4.5 units under the floor, a little behind its centre: close to the middle
// of the picture of the rest camera at (0, 10, 16), which looks at the
// origin. Deep enough that the fireball's light (range 1.2) lights nothing
// and that the explosion particles, which move for the one frame they exist,
// stay far under the floor.
export const WARM_UP_POSITION = Object.freeze({ x: 0, y: -5, z: -4 });

// Any player will do: the shaders do not depend on the colours.
const WARM_UP_PLAYER = 1;

// Spawns one of every effect at WARM_UP_POSITION: a fireball, a trail puff
// (which shares its shader with the embers and impact sparks), a dash ghost,
// an explosion, a slash and a shield. Returns the function that puts them all
// away again: call it once a frame has been rendered. The fireball, the puff
// and the ghost end up in their pools, ready for the first real ones.
export function warmUpEffectShaders(physics) {
  const { x, y, z } = WARM_UP_POSITION;
  const palette = playerPalette(WARM_UP_PLAYER);

  const fireball = showFireball(physics, WARM_UP_PLAYER, x, y, z);
  const timed = [
    spawnFireTrailSegment(physics, WARM_UP_PLAYER, x, y, z),
    createDashGhost(physics, WARM_UP_PLAYER, x, y, z, 0),
    createExplosion(physics, x, y, z, palette.explosion),
  ];
  // The crescent is placed at slash height in front of (x, z); move it down.
  const slash = spawnCrescentSlash(physics, WARM_UP_PLAYER, x, z, 0);
  slash.entity.setPosition(x, y, z);

  // Not registered as a player's shield, so updateAllShields() leaves it
  // alone. Its cone is closed (the uniforms it is created with), so the
  // shader discards every pixel of it anyway.
  const shield = createShieldEntity(physics, 'WarmUp', palette.shield);
  shield.entity.setPosition(x, y, z);
  shield.entity.enabled = true;

  let finished = false;
  return function finishWarmUp() {
    if (finished) return;
    finished = true;
    retireFireball(physics, fireball);
    disposeShield(shield);
    // Retired by the next updateEffects(), which runs before the next render.
    // If the room was left in between, the lists were emptied and this
    // changes nothing.
    for (const item of timed) expireEffect(item);
    expireSlash(slash);
  };
}
