import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  flashState, flashEmissive, flashIntensity, hasPlayer,
  BODY_EMISSIVE_INTENSITY, HIT_FLASH_INTENSITY, PERFECT_FLASH_INTENSITY, PERFECT_FLASH_EMISSIVE,
  FLASH_IDLE, FLASH_HIT, FLASH_PERFECT, HIT_FLASH_MS, PERFECT_FLASH_MS,
  FLASH_HIT_FADE_1, FLASH_HIT_FADE_2, HIT_FLASH_FADE_1_MS, HIT_FLASH_FADE_2_MS,
} from '../src/physics/player-flash.js';

test('no flash was triggered: idle', () => {
  assert.equal(flashState(1000, undefined, undefined), FLASH_IDLE);
});

test('hit flash lasts 250ms and then returns to idle', () => {
  assert.equal(HIT_FLASH_MS, 250);
  assert.equal(flashState(1000, 1000, undefined), FLASH_HIT);
  assert.equal(flashState(1249, 1000, undefined), FLASH_HIT_FADE_2);
  assert.equal(flashState(1250, 1000, undefined), FLASH_IDLE);
});

test('hit flash steps down twice inside its 250ms instead of cutting to idle', () => {
  assert.ok(0 < HIT_FLASH_FADE_1_MS && HIT_FLASH_FADE_1_MS < HIT_FLASH_FADE_2_MS && HIT_FLASH_FADE_2_MS < HIT_FLASH_MS);
  assert.equal(flashState(1000 + HIT_FLASH_FADE_1_MS - 1, 1000, undefined), FLASH_HIT);
  assert.equal(flashState(1000 + HIT_FLASH_FADE_1_MS, 1000, undefined), FLASH_HIT_FADE_1);
  assert.equal(flashState(1000 + HIT_FLASH_FADE_2_MS - 1, 1000, undefined), FLASH_HIT_FADE_1);
  assert.equal(flashState(1000 + HIT_FLASH_FADE_2_MS, 1000, undefined), FLASH_HIT_FADE_2);
  // Brightness only goes down: full flash > step 1 > step 2 > idle glow.
  const levels = [FLASH_HIT, FLASH_HIT_FADE_1, FLASH_HIT_FADE_2, FLASH_IDLE].map(flashIntensity);
  for (let i = 1; i < levels.length; i++) assert.ok(levels[i] < levels[i - 1], levels.join(' > '));
  // The fade steps keep the player's own colour, like the full flash.
  const body = [1, 0.1, 0.1];
  assert.equal(flashEmissive(FLASH_HIT_FADE_1, body), body);
  assert.equal(flashEmissive(FLASH_HIT_FADE_2, body), body);
  // A new hit during the tail goes straight back to the full flash.
  assert.equal(flashState(1200, 1195, undefined), FLASH_HIT);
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
  assert.equal(flashState(1410, 1300, 1000), FLASH_HIT);
  assert.equal(flashState(1550, 1300, 1000), FLASH_IDLE);
});

test('hasPlayer finds ids in a snapshot player list', () => {
  const players = [{ id: 1 }, { id: 2 }];
  assert.equal(hasPlayer(players, 1), true);
  assert.equal(hasPlayer(players, 2), true);
  assert.equal(hasPlayer(players, 3), false);
  assert.equal(hasPlayer([], 1), false);
});

test('a hit flash uses the body colour, also right after a perfect block flash', () => {
  const body = [1, 0.1, 0.1];
  assert.equal(flashEmissive(FLASH_PERFECT, body), PERFECT_FLASH_EMISSIVE);
  // The material still holds the teal from the perfect block here; the hit
  // state must name the body colour so the teal does not carry over.
  assert.equal(flashEmissive(FLASH_HIT, body), body);
  assert.equal(flashEmissive(FLASH_IDLE, body), body);
});

test('each flash state has its own emissive intensity', () => {
  assert.equal(flashIntensity(FLASH_IDLE), BODY_EMISSIVE_INTENSITY);
  assert.equal(flashIntensity(FLASH_HIT), HIT_FLASH_INTENSITY);
  assert.equal(flashIntensity(FLASH_PERFECT), PERFECT_FLASH_INTENSITY);
  assert.ok(BODY_EMISSIVE_INTENSITY < HIT_FLASH_INTENSITY);
  assert.ok(HIT_FLASH_INTENSITY < PERFECT_FLASH_INTENSITY);
});
