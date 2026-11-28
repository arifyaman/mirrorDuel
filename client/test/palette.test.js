import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexToRgb } from '../src/color.js';
import { PLAYER_PALETTE, NEUTRAL_PALETTE, playerPalette } from '../src/palette.js';

const RGB_KEYS = ['explosion', 'body', 'glow', 'light', 'shield', 'slashCore', 'slashEdge'];

test('both players and the fallback define the same complete set of colours', () => {
  for (const pal of [PLAYER_PALETTE[1], PLAYER_PALETTE[2], NEUTRAL_PALETTE]) {
    assert.match(pal.hex, /^#[0-9a-f]{6}$/);
    assert.ok(pal.lightIntensity > 0);
    for (const k of RGB_KEYS) {
      assert.equal(pal[k].length, 3, k);
      for (const c of pal[k]) assert.ok(c >= 0 && c <= 1, `${k} component in 0..1`);
    }
  }
});

test('player 1 is red-dominant and player 2 is blue-dominant in every colour', () => {
  for (const k of RGB_KEYS) {
    const [r1, g1, b1] = PLAYER_PALETTE[1][k];
    const [r2, g2, b2] = PLAYER_PALETTE[2][k];
    assert.ok(r1 > g1 && r1 > b1, `P1 ${k} is red`);
    assert.ok(b2 > r2 && b2 > g2, `P2 ${k} is blue`);
  }
});

test('playerPalette returns the player entry, or the neutral fallback for unknown ids', () => {
  assert.equal(playerPalette(1), PLAYER_PALETTE[1]);
  assert.equal(playerPalette(2), PLAYER_PALETTE[2]);
  assert.equal(playerPalette(0), NEUTRAL_PALETTE);
  assert.equal(playerPalette(undefined), NEUTRAL_PALETTE);
});

test('the palette is frozen so shared colours cannot be mutated by a caller', () => {
  assert.ok(Object.isFrozen(PLAYER_PALETTE));
  for (const pal of [PLAYER_PALETTE[1], PLAYER_PALETTE[2], NEUTRAL_PALETTE]) {
    assert.ok(Object.isFrozen(pal));
    for (const k of RGB_KEYS) assert.ok(Object.isFrozen(pal[k]), k);
  }
});

test('the explosion colour is derived from the DOM hex colour of the same player', () => {
  for (const pal of [PLAYER_PALETTE[1], PLAYER_PALETTE[2], NEUTRAL_PALETTE]) {
    assert.deepEqual([...pal.explosion], [...hexToRgb(pal.hex)]);
  }
});

test('fireball colours: HDR core and rim, in-range aura and light, tinted per player', () => {
  for (const pal of [PLAYER_PALETTE[1], PLAYER_PALETTE[2], NEUTRAL_PALETTE]) {
    for (const k of ['fireCore', 'fireEdge', 'fireAura', 'fireLight']) {
      assert.equal(pal[k].length, 3, k);
      assert.ok(Object.isFrozen(pal[k]), k);
      for (const c of pal[k]) assert.ok(c >= 0, `${k} component is not negative`);
    }
    for (const k of ['fireAura', 'fireLight']) {
      for (const c of pal[k]) assert.ok(c <= 1, `${k} component in 0..1`);
    }
    // The core must be brighter than the rim so the fireball reads as hot in the middle.
    const sum = (v) => v[0] + v[1] + v[2];
    assert.ok(sum(pal.fireCore) > sum(pal.fireEdge));
  }
  for (const k of ['fireCore', 'fireEdge', 'fireAura', 'fireLight']) {
    const [r1, g1, b1] = PLAYER_PALETTE[1][k];
    const [r2, g2, b2] = PLAYER_PALETTE[2][k];
    assert.ok(r1 > g1 && r1 > b1, `P1 ${k} is warm`);
    assert.ok(b2 > r2 && b2 > g2, `P2 ${k} is cool`);
  }
  // Pin the values so the move out of projectiles.js cannot have changed the look.
  assert.deepEqual([...PLAYER_PALETTE[1].fireCore], [3.0, 2.5, 1.7]);
  assert.deepEqual([...PLAYER_PALETTE[1].fireEdge], [2.4, 0.35, 0.12]);
  assert.deepEqual([...PLAYER_PALETTE[1].fireAura], [1, 0.35, 0.12]);
  assert.deepEqual([...PLAYER_PALETTE[1].fireLight], [1, 0.4, 0.15]);
  assert.deepEqual([...PLAYER_PALETTE[2].fireCore], [2.1, 2.4, 3.0]);
  assert.deepEqual([...PLAYER_PALETTE[2].fireEdge], [0.25, 0.45, 2.4]);
  assert.deepEqual([...PLAYER_PALETTE[2].fireAura], [0.3, 0.5, 1]);
  assert.deepEqual([...PLAYER_PALETTE[2].fireLight], [0.3, 0.5, 1]);
});
