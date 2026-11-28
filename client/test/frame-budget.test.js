// Draw call budget of a whole frame, counted on the engine's null device with
// the real scene, post-processing and effects (test-helpers/headless-game.js).
// The idle numbers are exact and are the ones recorded in ROADMAP-FPS.md: a
// change that adds a draw call to every frame fails here and has to be looked
// at, and updated in the roadmap if it is meant. The fight numbers are upper
// bounds, because the particles are random.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHeadlessGame, idleFrame, fightFrame, totalDraws } from '../test-helpers/headless-game.js';
import { QUALITY_PRESETS } from '../src/quality.js';

// Floor, 2 grid meshes, 4 walls, obstacles, and a body and an indicator per
// player. The health bars belong to ui.js and are not part of this scene.
const IDLE_FORWARD = 12;
// What casts a shadow: the floor, the obstacles and the two player bodies.
const IDLE_SHADOW = 4;
// What writes depth: everything in the forward pass but the 4 blended walls.
const IDLE_PREPASS = 8;

const IDLE_DRAWS = {
  low: {
    RenderPassShadowDirectional: IDLE_SHADOW,
    RenderPassForward: IDLE_FORWARD,
    RenderPassCompose: 1,
  },
  medium: {
    RenderPassPrepass: IDLE_PREPASS,
    RenderPassShadowDirectional: IDLE_SHADOW,
    RenderPassForward: IDLE_FORWARD,
    RenderPassTAA: 1,
    RenderPassCompose: 1,
  },
  // 1080p: 9 bloom levels, see "Post-processing cost" in ROADMAP-FPS.md.
  high: {
    RenderPassPrepass: IDLE_PREPASS,
    RenderPassShadowDirectional: IDLE_SHADOW,
    RenderPassForward: IDLE_FORWARD,
    RenderPassTAA: 1,
    RenderPassSceneHalf: 1,
    RenderPassDownsample: 9,
    RenderPassUpsample: 8,
    RenderPassCompose: 1,
  },
};

const IDLE_TOTAL = { low: 17, medium: 26, high: 44 };

// The sun and one omni light per player.
const IDLE_LIGHTS = 3;

async function settledIdle(qualityName) {
  const game = await createHeadlessGame(qualityName);
  let draws = null;
  for (let i = 0; i < 4; i++) draws = idleFrame(game);
  return { game, draws };
}

test('every preset has an idle budget', () => {
  assert.deepEqual(Object.keys(IDLE_DRAWS).sort(), Object.keys(QUALITY_PRESETS).sort());
});

for (const qualityName of Object.keys(QUALITY_PRESETS)) {
  test(`idle 1v1 frame draws exactly its budget (${qualityName})`, async () => {
    const { game, draws } = await settledIdle(qualityName);
    assert.deepEqual(draws, IDLE_DRAWS[qualityName]);
    assert.equal(totalDraws(draws), IDLE_TOTAL[qualityName]);
    assert.equal(game.lights(), IDLE_LIGHTS);
  });
}

// A fight busier than the cooldowns allow: two fireballs always in the air and
// one player dashing without a pause, for ten seconds.
async function fightPeak(qualityName) {
  const game = await createHeadlessGame(qualityName);
  for (let i = 0; i < 4; i++) idleFrame(game);
  let peakDraws = 0;
  let peakLights = 0;
  let last = null;
  for (let i = 0; i < 600; i++) {
    last = fightFrame(game, i);
    peakDraws = Math.max(peakDraws, totalDraws(last));
    peakLights = Math.max(peakLights, game.lights());
  }
  return { game, peakDraws, peakLights, last };
}

test('a fight only adds draws to the forward pass, and stays under its budget (high)', async () => {
  const { peakDraws, peakLights, last } = await fightPeak('high');
  // Measured peaks are around 137; the particles are random, hence the margin.
  assert.ok(peakDraws > IDLE_TOTAL.high + 40, `the fight scenario draws its effects (${peakDraws})`);
  assert.ok(peakDraws <= 160, `peak of ${peakDraws} draw calls in a frame`);
  // One omni light per fireball in the air on top of the idle three.
  assert.equal(peakLights, IDLE_LIGHTS + 2);
  // No effect casts a shadow or is drawn twice by the TAA depth pre-pass,
  // and the post-processing does not grow with the scene.
  for (const name of Object.keys(IDLE_DRAWS.high)) {
    if (name === 'RenderPassForward') continue;
    assert.equal(last[name], IDLE_DRAWS.high[name], name);
  }
});

test('the low preset keeps the fireball lights off in a fight', async () => {
  const { peakLights, peakDraws } = await fightPeak('low');
  assert.equal(peakLights, IDLE_LIGHTS);
  assert.ok(peakDraws <= 160 - (IDLE_TOTAL.high - IDLE_TOTAL.low));
});

test('after the fight the frame is back to the idle budget', async () => {
  const { game } = await fightPeak('high');
  // Every effect has run out after two seconds (the longest lives 1.2s).
  let draws = null;
  for (let i = 0; i < 120; i++) draws = idleFrame(game);
  assert.deepEqual(draws, IDLE_DRAWS.high);
  assert.equal(game.lights(), IDLE_LIGHTS);
});
