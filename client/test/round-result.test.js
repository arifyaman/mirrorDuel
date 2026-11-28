import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepsShownResult, shouldPlayDeathSound } from '../src/round-result.js';

// Replays a sequence of reported deaths and returns whose result ends on screen.
function finalBanner(deaths) {
  let shown = false;
  let shownIsMe = false;
  for (const isMe of deaths) {
    if (keepsShownResult(shown, shownIsMe, isMe)) continue;
    shown = true;
    shownIsMe = isMe;
  }
  return shown ? (shownIsMe ? 'lose' : 'win') : 'none';
}

test('a single death shows that result', () => {
  assert.equal(finalBanner([true]), 'lose');
  assert.equal(finalBanner([false]), 'win');
});

test('a double knockout shows my defeat in either report order', () => {
  assert.equal(finalBanner([true, false]), 'lose');
  assert.equal(finalBanner([false, true]), 'lose');
});

test('nothing is kept while no banner is shown (after a round reset)', () => {
  assert.equal(keepsShownResult(false, true, false), false);
  assert.equal(keepsShownResult(false, false, false), false);
});

test('a repeated report of the same result is shown again, not kept', () => {
  assert.equal(keepsShownResult(true, true, true), false);
  assert.equal(keepsShownResult(true, false, false), false);
});

test('only the first death in a snapshot plays the death sound', () => {
  assert.equal(shouldPlayDeathSound(0), true);
  assert.equal(shouldPlayDeathSound(1), false);
});
