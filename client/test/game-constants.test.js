import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MAX_HEALTH, FIRE_COOLDOWN, DASH_COOLDOWN, SHIELD_COOLDOWN, SLASH_COOLDOWN,
  SHIELD_ACTIVE_DURATION, SHIELD_OPEN_DURATION, SHIELD_CLOSE_DURATION, HUD_COOLDOWN_MAX,
  SHIELD_COLLAPSE_DURATION, shieldElapsed, isShieldActive, shieldConeFraction,
  nextShieldConeFraction, shieldActiveRemaining,
} from '../src/game-constants.js';

const serverConfig = readFileSync(
  new URL('../../server/internal/config/config.go', import.meta.url), 'utf8');

// Reads `Field: <number>,` from inside the `Section: XConfig{ ... }` literal of Default().
function serverDefault(section, field) {
  let body = serverConfig;
  if (section) {
    const m = serverConfig.match(new RegExp(`\\b${section}:\\s*\\w+\\{([^}]*)\\}`));
    assert.ok(m, `section ${section} not found in config.go`);
    body = m[1];
  }
  const v = body.match(new RegExp(`\\b${field}:\\s*([0-9.]+)\\s*,`));
  assert.ok(v, `${section || 'Config'}.${field} not found in config.go`);
  return Number(v[1]);
}

test('client display constants match the server defaults', () => {
  assert.equal(MAX_HEALTH, serverDefault(null, 'MaxHealth'));
  assert.equal(FIRE_COOLDOWN, serverDefault('Projectile', 'Cooldown'));
  assert.equal(DASH_COOLDOWN, serverDefault('Dash', 'Cooldown'));
  assert.equal(SHIELD_COOLDOWN, serverDefault('Shield', 'Cooldown'));
  assert.equal(SHIELD_ACTIVE_DURATION, serverDefault('Shield', 'ActiveDuration'));
  assert.equal(SLASH_COOLDOWN, serverDefault('Slash', 'Cooldown'));
});

test('HUD maxima are in slot order fire, dash, shield', () => {
  assert.deepEqual(HUD_COOLDOWN_MAX, [FIRE_COOLDOWN, DASH_COOLDOWN, SHIELD_COOLDOWN]);
});

test('shield is active only during the first second of its cooldown', () => {
  assert.equal(isShieldActive(0), false);
  assert.equal(isShieldActive(undefined), false);
  assert.equal(isShieldActive(SHIELD_COOLDOWN), true);
  assert.equal(isShieldActive(SHIELD_COOLDOWN - 0.5), true);
  assert.equal(isShieldActive(SHIELD_COOLDOWN - SHIELD_ACTIVE_DURATION), false);
  assert.equal(isShieldActive(1), false);
  assert.equal(shieldElapsed(SHIELD_COOLDOWN), 0);
  assert.equal(shieldElapsed(undefined), SHIELD_COOLDOWN);
});

test('shield active share drains from 1 to 0 over the active second', () => {
  assert.equal(shieldActiveRemaining(SHIELD_COOLDOWN), 1);
  assert.ok(Math.abs(shieldActiveRemaining(SHIELD_COOLDOWN - SHIELD_ACTIVE_DURATION / 4) - 0.75) < 1e-9);
  assert.equal(shieldActiveRemaining(SHIELD_COOLDOWN - SHIELD_ACTIVE_DURATION), 0);
  // Cut short by the mirror halving: the cooldown jumps below the active window.
  assert.equal(shieldActiveRemaining(SHIELD_COOLDOWN / 2), 0);
  assert.equal(shieldActiveRemaining(0), 0);
  assert.equal(shieldActiveRemaining(undefined), 0);
  // A cooldown above the maximum must not report more than a full ring.
  assert.equal(shieldActiveRemaining(SHIELD_COOLDOWN + 1), 1);
});

test('shield cone opens with ease-out, holds, then closes linearly', () => {
  assert.equal(shieldConeFraction(0), 0);
  assert.equal(shieldConeFraction(-0.1), 0);
  // Ease-out quad: past the halfway point at half the opening time.
  assert.ok(Math.abs(shieldConeFraction(SHIELD_OPEN_DURATION / 2) - 0.75) < 1e-9);
  assert.equal(shieldConeFraction(SHIELD_OPEN_DURATION), 1);
  assert.equal(shieldConeFraction(0.5), 1);
  const closeStart = SHIELD_ACTIVE_DURATION - SHIELD_CLOSE_DURATION;
  assert.equal(shieldConeFraction(closeStart), 1);
  assert.ok(Math.abs(shieldConeFraction(closeStart + SHIELD_CLOSE_DURATION / 2) - 0.5) < 1e-9);
  assert.equal(shieldConeFraction(SHIELD_ACTIVE_DURATION), 0);
  assert.equal(shieldConeFraction(SHIELD_ACTIVE_DURATION + 1), 0);
});

test('shield cone fraction never leaves 0..1 and has no jump', () => {
  let prev = shieldConeFraction(0);
  for (let t = 0; t <= SHIELD_ACTIVE_DURATION; t += 1 / 240) {
    const f = shieldConeFraction(t);
    assert.ok(f >= 0 && f <= 1, `fraction ${f} at ${t}`);
    assert.ok(Math.abs(f - prev) < 0.05, `jump at ${t}`);
    prev = f;
  }
});

test('an active shield follows the timed cone curve whatever was drawn before', () => {
  assert.equal(nextShieldConeFraction(0, true, 0.5, 0.016), 1);
  assert.equal(nextShieldConeFraction(1, true, SHIELD_ACTIVE_DURATION, 0.016), 0);
  assert.equal(nextShieldConeFraction(0.2, true, SHIELD_OPEN_DURATION / 2, 0.016),
    shieldConeFraction(SHIELD_OPEN_DURATION / 2));
});

test('a shield cut short collapses over SHIELD_COLLAPSE_DURATION instead of popping', () => {
  // Elapsed is ignored once the shield is down (the mirror halving makes it jump).
  const half = nextShieldConeFraction(1, false, 3.75, SHIELD_COLLAPSE_DURATION / 2);
  assert.ok(Math.abs(half - 0.5) < 1e-9);
  assert.equal(nextShieldConeFraction(half, false, 3.75, SHIELD_COLLAPSE_DURATION), 0);
  // Much shorter than the normal close, so it does not look like a live shield.
  assert.ok(SHIELD_COLLAPSE_DURATION < SHIELD_CLOSE_DURATION);
});

test('a shield that closed on its own ends within one frame and stays closed', () => {
  // One 60Hz snapshot before the end of the normal close the cone is at ~0.055.
  const last = shieldConeFraction(SHIELD_ACTIVE_DURATION - 1 / 60);
  assert.equal(nextShieldConeFraction(last, false, SHIELD_ACTIVE_DURATION, 1 / 60), 0);
  assert.equal(nextShieldConeFraction(0, false, 5, 1 / 60), 0);
});
