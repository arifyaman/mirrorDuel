// A tab that is hidden gets no frames but keeps getting snapshots. The effects
// that snapshots spawn only age in rendered frames, so without a limit they
// would all still be there, and be drawn at once, when the player comes back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STALL_SNAPSHOTS, framesStalled } from '../src/frame-stall.js';
import {
  createHeadlessGame, idleFrame, snapshotPlayer, totalDraws,
} from '../test-helpers/headless-game.js';

test('a game that renders at all is not stalled', () => {
  assert.equal(framesStalled(0), false);
  assert.equal(framesStalled(1), false);
  // 5 frames per second: 12 snapshots per frame.
  assert.equal(framesStalled(12), false);
  assert.equal(framesStalled(STALL_SNAPSHOTS), false);
  assert.equal(framesStalled(STALL_SNAPSHOTS + 1), true);
  // Half a second of snapshots at most.
  assert.ok(STALL_SNAPSHOTS <= 30);
});

test('a caller that does not count is never stalled', () => {
  assert.equal(framesStalled(undefined), false);
  assert.equal(framesStalled(NaN), false);
});

const DASH_STEP = 0.3; // world units per snapshot, above the dash ghost threshold

// What game.js does with one snapshot, without the frame that normally
// follows: player 2 dashes back and forth, both players slash four times a
// second, a fireball is dropped by the server every half second and player 2
// dies every ten seconds.
function snapshotWithoutFrame(game, i) {
  const { physics } = game;
  game.tick++;
  physics.clock.sync(game.tick & 0xffff);
  const leg = i % 40;
  const dashX = leg < 20 ? leg * DASH_STEP : (40 - leg) * DASH_STEP;
  const players = [snapshotPlayer(1, -2), snapshotPlayer(2, 2 + dashX, 3)];
  const shotId = 1 + (Math.floor(i / 30) % 100);
  const shot = {
    id: shotId, ownerId: 1, spawnTick: game.tick & 0xffff,
    startX: -4, y: -0.2, startZ: 1, dirX: 1, dirZ: 0, speed: 13.5, maxReach: 8,
  };
  if (i % 600 === 599) physics.createExplosion(2, -0.2, 3, [1, 0, 0]);
  physics.applySnapshot(players, [shot]);
  if (i % 15 === 0) {
    physics.spawnCrescentSlash(1, -2, 0, 0.3);
    physics.spawnCrescentSlash(2, 2, 3, 1);
  }
}

function liveEffects(physics) {
  return physics._explosions.length + physics._dashTrails.length + physics._slashes.length
    + physics._fireTrails.length + physics._fireSparks.length + physics._fireImpacts.length;
}

function entityCount(app) {
  let count = 0;
  app.root.forEach(() => { count++; });
  return count;
}

test('ten minutes in a hidden tab leave no pile of effects behind', async () => {
  const game = await createHeadlessGame('high');
  const { physics, app } = game;
  for (let i = 0; i < 120; i++) idleFrame(game);
  const idleDraws = totalDraws(idleFrame(game));

  // The first half second without a frame still spawns, as a visible game does.
  for (let i = 0; i < STALL_SNAPSHOTS; i++) snapshotWithoutFrame(game, i);
  assert.equal(physics.framesStalled, false);
  const afterHalfSecond = liveEffects(physics);
  assert.ok(afterHalfSecond > 20, `effects spawn until the stall is noticed (${afterHalfSecond})`);
  const entitiesAfterHalfSecond = entityCount(app);

  for (let i = STALL_SNAPSHOTS; i < 36000; i++) snapshotWithoutFrame(game, i);
  assert.equal(physics.framesStalled, true);
  assert.equal(liveEffects(physics), afterHalfSecond, 'nothing was added while no frame was drawn');
  // One fireball in the air and nothing else new: the dropped fireballs went
  // back to their pool.
  assert.equal(physics.projectileEntities.size, 1);
  assert.ok(entityCount(app) <= entitiesAfterHalfSecond + 3);

  // The first frame back draws what the half second left, not ten minutes' worth.
  const firstBack = totalDraws(idleFrame(game));
  assert.ok(firstBack <= idleDraws + afterHalfSecond + 30, `first frame back: ${firstBack} draws`);
  assert.equal(physics.framesStalled, false);
});

test('effects spawn again from the first frame after the tab is back', async () => {
  const game = await createHeadlessGame('high');
  const { physics } = game;
  for (let i = 0; i < 10; i++) idleFrame(game);
  for (let i = 0; i < 300; i++) snapshotWithoutFrame(game, i);
  assert.equal(physics.framesStalled, true);
  // Two seconds of frames: everything from before has run out.
  for (let i = 0; i < 120; i++) idleFrame(game);
  assert.equal(liveEffects(physics), 0);

  physics.spawnCrescentSlash(1, -2, 0, 0.3);
  assert.equal(physics._slashes.length, 1);
  physics.createExplosion(2, -0.2, 0, [1, 0, 0]);
  assert.equal(physics._explosions.length, 1);
  // A dash step between two frames leaves a ghost.
  game.frame([snapshotPlayer(1, -2), snapshotPlayer(2, 2 + DASH_STEP)], []);
  assert.equal(physics._dashTrails.length, 1);
});

test('a slow frame rate never counts as a stall', async () => {
  const game = await createHeadlessGame('high');
  const { physics } = game;
  for (let i = 0; i < 10; i++) idleFrame(game);
  // 2 frames per second: 30 snapshots, then a frame.
  let before = physics._slashes.length;
  for (let i = 0; i < 300; i++) {
    snapshotWithoutFrame(game, i);
    assert.equal(physics.framesStalled, false);
    if (i % 30 === 29) {
      assert.equal(physics._slashes.length, before + 4, 'every slash of the half second was spawned');
      physics.updateEffects(1 / 60);
      before = physics._slashes.length;
    }
  }
});
