// A long session must not get slower: nothing may pile up from round to round.
// The real scene, post-processing and effects run on the engine's null device
// (test-helpers/headless-game.js) through rounds that use every effect, and a
// census of what is alive is taken after each one. Every number has to be the
// same after the first round as after the last one, apart from the idle
// objects in the pools, which have their own caps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createHeadlessGame, idleFrame, fightFrame, snapshotPlayer,
} from '../test-helpers/headless-game.js';

const ROUNDS = 6;
const FIGHT_FRAMES = 300;

// One round with every effect in it: fireballs with trails, embers and
// impacts, dashes, slashes by both players, hit and perfect block flashes,
// hurt bounces, a shield that opens and closes, a death with its explosion,
// and the opponent leaving and joining again.
function playRound(game) {
  const { physics } = game;
  for (let i = 0; i < FIGHT_FRAMES; i++) {
    fightFrame(game, i);
    if (i % 15 === 0) {
      physics.spawnCrescentSlash(1, -2, 0, 0.3);
      physics.spawnCrescentSlash(2, 2, 0, 1);
    }
    if (i % 60 === 0) {
      physics.flashPlayer(1);
      physics.bouncePlayer(1);
      physics.perfectBlockFlash(2);
    }
  }
  for (let i = 0; i < 90; i++) {
    game.frame([snapshotPlayer(1, -2, 0, { shieldCooldown: 7 - i / 60 }), snapshotPlayer(2, 2)], []);
  }
  physics.createExplosion(2, -0.2, 0, [1, 0, 0]);
  for (let i = 0; i < 100; i++) {
    game.frame([snapshotPlayer(1, -2), snapshotPlayer(2, 2, 0, { health: 0 })], []);
  }
  for (let i = 0; i < 10; i++) game.frame([snapshotPlayer(1, -2)], []);
  // Every effect has run out after two seconds (the longest lives 1.2s).
  for (let i = 0; i < 120; i++) idleFrame(game);
}

const POOLS = ['_fireTrailPool', '_fireSparkPool', '_dashGhostPool', '_fireballPool', '_slashPool'];

function idleInPools(physics) {
  let idle = 0;
  for (const key of POOLS) if (physics[key]) idle += physics[key].idle;
  return idle;
}

// Counts materials built and destroyed from here on. The engine numbers its
// materials, so a probe material's id says how many were built before it.
function trackMaterials(pc) {
  const destroy = pc.Material.prototype.destroy;
  let destroyed = 0;
  let probes = 0;
  pc.Material.prototype.destroy = function countedDestroy() {
    destroyed++;
    return destroy.call(this);
  };
  const probeId = () => {
    probes++;
    const probe = new pc.Material();
    const id = probe.id;
    destroy.call(probe);
    return id;
  };
  const first = probeId();
  return {
    // Materials of the game that are alive and were built since tracking began.
    alive: () => probeId() - first - (probes - 1) - destroyed,
    restore() {
      pc.Material.prototype.destroy = destroy;
    },
  };
}

function census(game, materials) {
  const { app, physics } = game;
  const device = app.graphicsDevice;
  // A parked pool object is a disabled child of the root (a fireball rig with
  // its children counts once). Everything else is the scene and the players.
  let parked = 0;
  let live = 0;
  for (const child of app.root.children) {
    if (!child.enabled) {
      parked++;
      continue;
    }
    child.forEach(() => { live++; });
  }
  let meshInstances = 0;
  let lights = 0;
  for (const layer of app.scene.layers.layerList) {
    meshInstances += layer.meshInstances.length;
    lights += layer._lights.length;
  }
  return {
    counts: {
      live,
      meshInstances,
      lights,
      buffers: device.buffers.size,
      vertexBytes: device._vram.vb,
      indexBytes: device._vram.ib,
      textures: device.textures.size,
      targets: device.targets.size,
      materials: materials.alive(),
      liveEffects: physics._explosions.length + physics._dashTrails.length + physics._slashes.length
        + physics._fireTrails.length + physics._fireSparks.length + physics._fireImpacts.length
        + physics._hurtBounces.size + physics.projectileEntities.size,
    },
    parked,
    idle: idleInPools(physics),
  };
}

for (const qualityName of ['high', 'low']) {
  test(`nothing piles up over ${ROUNDS} rounds (${qualityName})`, async () => {
    const game = await createHeadlessGame(qualityName);
    const materials = trackMaterials(game.pc);
    try {
      playRound(game);
      const first = census(game, materials);
      assert.equal(first.counts.liveEffects, 0);
      assert.ok(first.idle > 20, `the round filled the pools (${first.idle} idle)`);
      for (let round = 1; round < ROUNDS; round++) {
        playRound(game);
        const now = census(game, materials);
        assert.deepEqual(now.counts, first.counts, `after round ${round + 1}`);
        // Every disabled entity under the root is an idle pool object or the
        // closed shield of a player who is in the room. The pools are capped,
        // so this number cannot grow either.
        assert.equal(now.parked, now.idle + game.physics._playerShields.size, `after round ${round + 1}`);
        assert.equal(game.physics._playerShields.size, 1);
      }
    } finally {
      materials.restore();
    }
  });
}

test('leaving the room frees everything the rounds built, every time', async () => {
  const game = await createHeadlessGame('high');
  const materials = trackMaterials(game.pc);
  try {
    const leave = () => {
      game.physics.cleanupPlayerEntities();
      // The scene alone, drawn once so the engine has dropped what it held.
      game.app.render();
      return census(game, materials);
    };
    playRound(game);
    const first = leave();
    assert.equal(first.parked, 0);
    assert.equal(first.idle, 0);
    assert.equal(first.counts.liveEffects, 0);
    // Only the sun is left: no player light and no fireball light.
    assert.equal(game.lights(), 1);
    for (let i = 0; i < 3; i++) {
      playRound(game);
      const now = leave();
      assert.deepEqual(now.counts, first.counts, `after leaving room ${i + 2}`);
      assert.equal(now.parked, 0);
      assert.equal(now.idle, 0);
    }
  } finally {
    materials.restore();
  }
});
