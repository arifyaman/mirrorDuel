import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectileTravel } from '../src/projectile-motion.js';

// Numbers from AGENTS.md: speed 13.5 units/sec, reach 8 units.
const SPEED = 13.5;
const REACH = 8;

test('a fireball flies at its speed while on its path', () => {
  assert.equal(projectileTravel(0.2, SPEED, REACH), 0.2 * SPEED);
});

test('a fireball whose spawn tick is still ahead of the client clock waits at its start', () => {
  assert.equal(projectileTravel(-0.05, SPEED, REACH), 0);
  assert.equal(projectileTravel(0, SPEED, REACH), 0);
});

test('a fireball past its reach waits at the end of the path, not beyond it', () => {
  assert.equal(projectileTravel(REACH / SPEED + 0.05, SPEED, REACH), REACH);
  assert.equal(projectileTravel(10, SPEED, REACH), REACH);
});

test('a bad clock value does not move the fireball', () => {
  assert.equal(projectileTravel(NaN, SPEED, REACH), 0);
});
