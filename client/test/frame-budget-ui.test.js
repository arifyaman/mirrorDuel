// Draw call budget of the frame a player really gets: the scene of
// frame-budget.test.js plus the world-space bars of ui.js (two health bars,
// and the local player's four cooldown bars while a skill recharges).
// Counted on the engine's null device with the real UI class on a fake DOM
// (test-helpers/headless-game.js). These are the numbers the ?perf=1 overlay
// should show in a browser for an idle 1v1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHeadlessGame, addHeadlessUi, snapshotPlayer, totalDraws } from '../test-helpers/headless-game.js';
import { QUALITY_PRESETS } from '../src/quality.js';

// Scene only, as pinned in frame-budget.test.js.
const SCENE = {
  low: { RenderPassShadowDirectional: 4, RenderPassForward: 12, RenderPassCompose: 1 },
  medium: { RenderPassPrepass: 8, RenderPassShadowDirectional: 4, RenderPassForward: 12, RenderPassTAA: 1, RenderPassCompose: 1 },
  high: {
    RenderPassPrepass: 8, RenderPassShadowDirectional: 4, RenderPassForward: 12, RenderPassTAA: 1,
    RenderPassSceneHalf: 1, RenderPassDownsample: 9, RenderPassUpsample: 8, RenderPassCompose: 1,
  },
};

// A health bar is a see-through background box and an opaque fill box.
const HEALTH_BAR_FORWARD = 2;
// Only the opaque fill writes depth, so only it is drawn again by the TAA pre-pass.
const HEALTH_BAR_PREPASS = 1;
const PLAYERS = 2;
// Fire, dash, shield and slash: one see-through box each, local player only.
const COOLDOWN_BARS = 4;

// The whole idle frame, bars included.
const IDLE_WITH_UI_TOTAL = { low: 21, medium: 32, high: 50 };

const COOLING = { cooldown: 1, dashCooldown: 1, shieldCooldown: 1, slashCooldown: 0.2 };

function withBars(qualityName, forwardExtra) {
  const draws = { ...SCENE[qualityName] };
  draws.RenderPassForward += PLAYERS * HEALTH_BAR_FORWARD + forwardExtra;
  if ('RenderPassPrepass' in draws) draws.RenderPassPrepass += PLAYERS * HEALTH_BAR_PREPASS;
  return draws;
}

async function gameWithUi(qualityName) {
  delete globalThis.document;
  const game = await createHeadlessGame(qualityName);
  await addHeadlessUi(game);
  return game;
}

function settle(game, localExtra = {}) {
  let draws = null;
  for (let i = 0; i < 4; i++) draws = game.frame([snapshotPlayer(1, -2, 0, localExtra), snapshotPlayer(2, 2)], []);
  return draws;
}

test('every preset has an idle budget with the bars', () => {
  assert.deepEqual(Object.keys(IDLE_WITH_UI_TOTAL).sort(), Object.keys(QUALITY_PRESETS).sort());
  assert.deepEqual(Object.keys(SCENE).sort(), Object.keys(QUALITY_PRESETS).sort());
});

for (const qualityName of Object.keys(QUALITY_PRESETS)) {
  test(`idle 1v1 frame with the health bars draws exactly its budget (${qualityName})`, async () => {
    const game = await gameWithUi(qualityName);
    const draws = settle(game);
    assert.deepEqual(draws, withBars(qualityName, 0));
    assert.equal(totalDraws(draws), IDLE_WITH_UI_TOTAL[qualityName]);
    // The bars are not lights and switch none on.
    assert.equal(game.lights(), 3);
  });

  test(`four recharging skills add four forward draws and nothing else (${qualityName})`, async () => {
    const game = await gameWithUi(qualityName);
    settle(game);
    const cooling = settle(game, COOLING);
    assert.deepEqual(cooling, withBars(qualityName, COOLDOWN_BARS));
    // Once the skills are ready the bars are disabled, not drawn see-through.
    assert.deepEqual(settle(game), withBars(qualityName, 0));
  });
}

test('no bar casts a shadow', async () => {
  const game = await gameWithUi('high');
  const draws = settle(game, COOLING);
  assert.equal(draws.RenderPassShadowDirectional, SCENE.high.RenderPassShadowDirectional);
});

test('a dead local player has no bars in the frame', async () => {
  const game = await gameWithUi('high');
  settle(game, COOLING);
  const draws = settle(game, { ...COOLING, health: 0 });
  // The dead player's body and indicator are gone from the scene too, so what
  // is left of the UI is exactly the opponent's health bar.
  assert.equal(draws.RenderPassForward, SCENE.high.RenderPassForward - 2 + HEALTH_BAR_FORWARD);
  assert.equal(draws.RenderPassPrepass, SCENE.high.RenderPassPrepass - 2 + HEALTH_BAR_PREPASS);
  assert.equal(draws.RenderPassShadowDirectional, SCENE.high.RenderPassShadowDirectional - 1);
});

test('destroying the UI takes every bar out of the frame', async () => {
  const game = await gameWithUi('high');
  settle(game, COOLING);
  game.ui.destroy();
  game.ui = null;
  assert.deepEqual(settle(game), SCENE.high);
});

test('AGENTS.md states the idle draw calls with the health bars', async () => {
  const { readFileSync } = await import('node:fs');
  const doc = readFileSync(new URL('../../AGENTS.md', import.meta.url), 'utf8');
  const { low, medium, high } = IDLE_WITH_UI_TOTAL;
  assert.ok(doc.includes(`${low} / ${medium} / ${high} with the health bars`));
});
