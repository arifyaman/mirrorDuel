import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SimClock, TICK_DT } from '../src/sim-clock.js';

const FRAME = 1 / 60;

// Run `ticks` server ticks starting after `fromTick` (unwrapped), one frame and one
// snapshot per tick, as in steady play. Returns the last unwrapped tick.
function run(clock, fromTick, ticks) {
  let tick = fromTick;
  for (let i = 0; i < ticks; i++) {
    tick++;
    clock.advance(FRAME);
    clock.sync(tick & 0xffff);
  }
  return tick;
}

test('first snapshot snaps straight to the server time', () => {
  const clock = new SimClock();
  clock.sync(30000);
  assert.ok(Math.abs(clock.time - 30000 * TICK_DT) < 1e-9);
});

test('a projectile spawned on the first snapshot of a long-lived room starts moving at once', () => {
  const clock = new SimClock();
  clock.sync(30000);
  const elapsed = clock.time - clock.timeOfTick(29990);
  assert.ok(Math.abs(elapsed - 10 * TICK_DT) < 1e-9);
});

test('steady play tracks the server within a frame', () => {
  const clock = new SimClock();
  clock.sync(100);
  const tick = run(clock, 100, 600);
  assert.ok(Math.abs(clock.time - tick * TICK_DT) < FRAME);
});

test('small jitter is eased, not snapped', () => {
  const clock = new SimClock();
  clock.sync(100);
  const before = clock.time;
  clock.sync(103); // 3 ticks (50ms) ahead with no frames in between
  const moved = clock.time - before;
  assert.ok(moved > 0 && moved < 3 * TICK_DT * 0.2);
});

test('time keeps growing smoothly across the u16 tick wrap', () => {
  const clock = new SimClock();
  clock.sync(65000);
  let tick = 65000;
  let prev = clock.time;
  for (let i = 0; i < 1200; i++) { // crosses 65535 -> 0
    tick = run(clock, tick, 1);
    const step = clock.time - prev;
    assert.ok(step > 0 && step < 2 * FRAME, `step ${step} at tick ${tick}`);
    prev = clock.time;
  }
  assert.ok(tick > 0xffff);
  assert.ok(Math.abs(clock.time - tick * TICK_DT) < FRAME);
});

test('a projectile spawned just before the wrap keeps its age after it', () => {
  const clock = new SimClock();
  clock.sync(65500);
  const tick = run(clock, 65500, 40); // now at unwrapped 65540, wire tick 4
  assert.equal(tick & 0xffff, 4);
  const elapsed = clock.time - clock.timeOfTick(65530);
  assert.ok(Math.abs(elapsed - 10 * TICK_DT) < FRAME);
  // and one spawned after the wrap
  const elapsed2 = clock.time - clock.timeOfTick(2);
  assert.ok(Math.abs(elapsed2 - 2 * TICK_DT) < FRAME);
});

test('a long stall snaps instead of crawling', () => {
  const clock = new SimClock();
  clock.sync(1000);
  clock.sync(1600); // 10s of ticks arrive with no frames rendered
  assert.ok(Math.abs(clock.time - 1600 * TICK_DT) < 1e-9);
});

test('reset forgets the previous room', () => {
  const clock = new SimClock();
  clock.sync(50000);
  clock.reset();
  assert.equal(clock.time, 0);
  clock.sync(12);
  assert.ok(Math.abs(clock.time - 12 * TICK_DT) < 1e-9);
  assert.ok(Math.abs(clock.timeOfTick(10) - 10 * TICK_DT) < 1e-9);
});
