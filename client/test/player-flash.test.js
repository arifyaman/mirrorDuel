import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  flashState, hasPlayer,
  FLASH_IDLE, FLASH_HIT, FLASH_PERFECT, HIT_FLASH_MS, PERFECT_FLASH_MS,
} from '../src/physics/player-flash.js';

test('no flash was triggered: idle', () => {
  assert.equal(flashState(1000, undefined, undefined), FLASH_IDLE);
});

test('hit flash lasts 250ms and then returns to idle', () => {
  assert.equal(HIT_FLASH_MS, 250);
  assert.equal(flashState(1000, 1000, undefined), FLASH_HIT);
  assert.equal(flashState(1249, 1000, undefined), FLASH_HIT);
  assert.equal(flashState(1250, 1000, undefined), FLASH_IDLE);
});

test('perfect block flash lasts 400ms and then returns to idle', () => {
  assert.equal(PERFECT_FLASH_MS, 400);
  assert.equal(flashState(1000, undefined, 1000), FLASH_PERFECT);
  assert.equal(flashState(1399, undefined, 1000), FLASH_PERFECT);
  assert.equal(flashState(1400, undefined, 1000), FLASH_IDLE);
});

test('perfect block outranks a hit, and a still-running hit shows once it ends', () => {
  assert.equal(flashState(1100, 1050, 1000), FLASH_PERFECT);
  // Perfect flash (started 1000) is over at 1400; hit started at 1300 is still live.
  assert.equal(flashState(1450, 1300, 1000), FLASH_HIT);
  assert.equal(flashState(1550, 1300, 1000), FLASH_IDLE);
});

test('hasPlayer finds ids in a snapshot player list', () => {
  const players = [{ id: 1 }, { id: 2 }];
  assert.equal(hasPlayer(players, 1), true);
  assert.equal(hasPlayer(players, 2), true);
  assert.equal(hasPlayer(players, 3), false);
  assert.equal(hasPlayer([], 1), false);
});
