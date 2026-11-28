import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Network } from '../src/network.js';
import { NetworkClient } from '../src/network/webtransport.js';

// PONG payload as the server sends it: [timestamp: f64][opponentPingMs: f32].
function pong(sentAt, opponentPing) {
  const bytes = new Uint8Array(12);
  const dv = new DataView(bytes.buffer);
  dv.setFloat64(0, sentAt, true);
  dv.setFloat32(8, opponentPing, true);
  return bytes;
}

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

test('forgetting the opponent drops their last reported ping but keeps our own', () => {
  const client = new NetworkClient('localhost:4433');
  const net = new Network(client, fakeGame());
  net.onJoin(1, 'Rival');
  client.handlePong(pong(performance.now() - 20, 85));
  assert.equal(client.opponentPing, 85);
  const ownPing = client.ping;
  net.forgetOpponent();
  assert.equal(client.opponentPing, null);
  assert.equal(client.ping, ownPing);
});

test('a lost connection drops the opponent ping as well', () => {
  const client = new NetworkClient('localhost:4433');
  client.handlePong(pong(performance.now(), 85));
  const net = new Network(client, fakeGame());
  net.onDisconnect();
  assert.equal(client.opponentPing, null);
});

test('after the opponent is forgotten a PONG with no opponent keeps the ping unknown', () => {
  const client = new NetworkClient('localhost:4433');
  client.handlePong(pong(performance.now(), 85));
  client.forgetOpponentPing();
  // The server answers -1 while the room has no opponent, or one that has not
  // reported a ping yet.
  client.handlePong(pong(performance.now(), -1));
  assert.equal(client.opponentPing, null);
  client.handlePong(pong(performance.now(), 42));
  assert.equal(client.opponentPing, 42);
});
