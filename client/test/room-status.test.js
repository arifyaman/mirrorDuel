import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OPPONENT_UNKNOWN, OPPONENT_WAITING, OPPONENT_PRESENT, OPPONENT_LEFT,
  hasOpponent, nextOpponentState, opponentJustLeft, opponentPingVisible, statusLine,
} from '../src/room-status.js';
import { PingReadout } from '../src/ping-display.js';

test('only a player with another id counts as an opponent', () => {
  assert.equal(hasOpponent([{ id: 1 }], 1), false);
  assert.equal(hasOpponent([{ id: 1 }, { id: 2 }], 1), true);
  assert.equal(hasOpponent([{ id: 2 }], 1), true);
  assert.equal(hasOpponent([], 1), false);
});

test('nobody is an opponent before the local id is known', () => {
  assert.equal(hasOpponent([{ id: 1 }, { id: 2 }], 0), false);
});

test('alone in a fresh room means waiting, not left', () => {
  assert.equal(nextOpponentState(OPPONENT_UNKNOWN, false), OPPONENT_WAITING);
  assert.equal(nextOpponentState(OPPONENT_WAITING, false), OPPONENT_WAITING);
});

test('an opponent who disappears is reported as left until a new one arrives', () => {
  let s = nextOpponentState(OPPONENT_WAITING, true);
  assert.equal(s, OPPONENT_PRESENT);
  s = nextOpponentState(s, false);
  assert.equal(s, OPPONENT_LEFT);
  s = nextOpponentState(s, false);
  assert.equal(s, OPPONENT_LEFT);
  s = nextOpponentState(s, true);
  assert.equal(s, OPPONENT_PRESENT);
});

test('connection states keep their old text and colours', () => {
  assert.deepEqual(statusLine('disconnected', OPPONENT_UNKNOWN), { text: 'Disconnected', color: '#f00' });
  assert.deepEqual(statusLine('connecting', OPPONENT_UNKNOWN), { text: 'Connecting...', color: '#ff0' });
  assert.deepEqual(statusLine('reconnecting', OPPONENT_UNKNOWN), { text: 'Reconnecting...', color: '#ff0' });
  assert.deepEqual(statusLine('connected', OPPONENT_UNKNOWN), { text: 'Connected', color: '#0f0' });
  assert.deepEqual(statusLine('connected', OPPONENT_PRESENT), { text: 'Connected', color: '#0f0' });
  assert.deepEqual(statusLine('something-new', OPPONENT_PRESENT), { text: 'something-new', color: '#f00' });
});

test('while connected the room state is shown in the pending colour', () => {
  assert.deepEqual(statusLine('connected', OPPONENT_WAITING), { text: 'Waiting for opponent...', color: '#ff0' });
  assert.deepEqual(statusLine('connected', OPPONENT_LEFT), { text: 'Opponent left - waiting...', color: '#ff0' });
});

test('the room state never hides a lost connection', () => {
  assert.equal(statusLine('reconnecting', OPPONENT_LEFT).text, 'Reconnecting...');
  assert.equal(statusLine('disconnected', OPPONENT_WAITING).text, 'Disconnected');
});

test('an opponent has just left only on the first snapshot without them', () => {
  assert.equal(opponentJustLeft(OPPONENT_PRESENT, OPPONENT_LEFT), true);
  assert.equal(opponentJustLeft(OPPONENT_LEFT, OPPONENT_LEFT), false);
  assert.equal(opponentJustLeft(OPPONENT_UNKNOWN, OPPONENT_WAITING), false);
  assert.equal(opponentJustLeft(OPPONENT_WAITING, OPPONENT_WAITING), false);
  assert.equal(opponentJustLeft(OPPONENT_LEFT, OPPONENT_PRESENT), false);
});

test('the opponent ping is only shown while connected with an opponent in the room', () => {
  assert.equal(opponentPingVisible('connected', OPPONENT_PRESENT), true);
  assert.equal(opponentPingVisible('connected', OPPONENT_LEFT), false);
  assert.equal(opponentPingVisible('connected', OPPONENT_WAITING), false);
  assert.equal(opponentPingVisible('connected', OPPONENT_UNKNOWN), false);
  assert.equal(opponentPingVisible('reconnecting', OPPONENT_PRESENT), false);
  assert.equal(opponentPingVisible('disconnected', OPPONENT_PRESENT), false);
});

test('a stale opponent ping is blanked as soon as the opponent leaves', () => {
  const el = { textContent: '', style: { color: '' } };
  const readout = new PingReadout(el, 'opp: ', '');
  readout.set(42, opponentPingVisible('connected', OPPONENT_PRESENT));
  assert.equal(el.textContent, 'opp: 42ms');
  // The network client still holds 42 until the next PONG says otherwise.
  readout.set(42, opponentPingVisible('connected', OPPONENT_LEFT));
  assert.equal(el.textContent, '');
  readout.set(42, opponentPingVisible('connected', OPPONENT_PRESENT));
  assert.equal(el.textContent, 'opp: 42ms');
});
