import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Network } from '../src/network.js';

function fakeGame() {
  const calls = [];
  return {
    calls,
    resetSnapshotTracking: () => calls.push('reset'),
    recreateHUD: () => calls.push('hud'),
    ui: { clearDeathLabels: () => calls.push('labels') },
    physics: { cleanupPlayerEntities: () => calls.push('entities') },
  };
}

test('joining a room stores the local id and the cleaned opponent name', () => {
  const net = new Network(null, fakeGame());
  net.onJoin(2, '  Rival  ');
  assert.equal(net.myPlayerId, 2);
  assert.equal(net.opponentName, 'Rival');
  net.onJoin(1, '');
  assert.equal(net.opponentName, null);
});

test('an opponent who left is forgotten until the next join names a new one', () => {
  const net = new Network(null, fakeGame());
  net.onJoin(1, 'Rival');
  net.forgetOpponent();
  assert.equal(net.opponentName, null);
  assert.equal(net.myPlayerId, 1);
  net.onJoin(1, 'Next');
  assert.equal(net.opponentName, 'Next');
});

test('a lost connection forgets the opponent name and clears the arena', () => {
  const game = fakeGame();
  const net = new Network(null, game);
  net.onJoin(1, 'Rival');
  game.calls.length = 0;
  net.onDisconnect();
  assert.equal(net.opponentName, null);
  assert.deepEqual(game.calls, ['reset', 'entities', 'labels', 'hud']);
});
