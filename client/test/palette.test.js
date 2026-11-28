import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexToRgb } from '../src/color.js';
import { PLAYER_PALETTE, NEUTRAL_PALETTE, INDICATOR_COLORS, playerPalette } from '../src/palette.js';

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

test('fire particle colours: in-range trail and spark triples, tinted per player, frozen', () => {
  const sum = (v) => v[0] + v[1] + v[2];
  for (const pal of [PLAYER_PALETTE[1], PLAYER_PALETTE[2], NEUTRAL_PALETTE]) {
    assert.equal(pal.fireSparks.length, 3);
    assert.ok(Object.isFrozen(pal.fireSparks));
    for (const rgb of [pal.fireTrailCore, pal.fireTrailEdge, ...pal.fireSparks]) {
      assert.equal(rgb.length, 3);
      assert.ok(Object.isFrozen(rgb));
      for (const c of rgb) assert.ok(c >= 0 && c <= 1);
    }
    // Trail puffs fade from a bright core to a darker edge; sparks go hot to cool.
    assert.ok(sum(pal.fireTrailCore) > sum(pal.fireTrailEdge));
    assert.ok(sum(pal.fireSparks[0]) > sum(pal.fireSparks[1]));
    assert.ok(sum(pal.fireSparks[1]) > sum(pal.fireSparks[2]));
  }
  // Even the near-white hottest tones keep a clear red (P1) or blue (P2) lead.
  for (const rgb of [PLAYER_PALETTE[1].fireTrailCore, PLAYER_PALETTE[1].fireTrailEdge, ...PLAYER_PALETTE[1].fireSparks]) {
    assert.ok(rgb[0] > rgb[1] && rgb[1] > rgb[2], 'P1 fire particles are warm');
  }
  for (const rgb of [PLAYER_PALETTE[2].fireTrailCore, PLAYER_PALETTE[2].fireTrailEdge, ...PLAYER_PALETTE[2].fireSparks]) {
    assert.ok(rgb[2] > rgb[1] && rgb[1] > rgb[0], 'P2 fire particles are cool');
  }
  // Pin the values so the move out of effects.js cannot have changed the look.
  assert.deepEqual([...PLAYER_PALETTE[1].fireTrailCore], [1, 0.85, 0.5]);
  assert.deepEqual([...PLAYER_PALETTE[1].fireTrailEdge], [1, 0.3, 0.05]);
  assert.deepEqual(PLAYER_PALETTE[1].fireSparks.map((v) => [...v]), [[1, 0.95, 0.7], [1, 0.55, 0.15], [1, 0.25, 0.05]]);
  assert.deepEqual([...PLAYER_PALETTE[2].fireTrailCore], [0.75, 0.9, 1]);
  assert.deepEqual([...PLAYER_PALETTE[2].fireTrailEdge], [0.15, 0.4, 1]);
  assert.deepEqual(PLAYER_PALETTE[2].fireSparks.map((v) => [...v]), [[0.8, 0.95, 1], [0.3, 0.6, 1], [0.1, 0.35, 1]]);
});

test('the forward indicator is a frozen green that neither player colour can be mistaken for', () => {
  assert.ok(Object.isFrozen(INDICATOR_COLORS));
  assert.deepEqual([...INDICATOR_COLORS.diffuse], [0, 1, 0.3]);
  assert.deepEqual([...INDICATOR_COLORS.emissive], [0, 1, 0.4]);
  for (const k of ['diffuse', 'emissive']) {
    const [r, g, b] = INDICATOR_COLORS[k];
    assert.ok(Object.isFrozen(INDICATOR_COLORS[k]), k);
    assert.ok(g > r && g > b, `${k} is green-dominant`);
    for (const id of [1, 2]) {
      const body = PLAYER_PALETTE[id].body;
      assert.ok(g > body[1], `${k} is greener than player ${id}'s body`);
    }
  }
});
