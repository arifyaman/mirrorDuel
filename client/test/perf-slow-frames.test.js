import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrameSampler, formatPerf, SLOW_FRAME_FACTOR, MAX_FRAME_MS } from '../src/perf-stats.js';
import { attachPerfOverlay } from '../src/perf-overlay.js';

const FRAME = 1000 / 60;

// A sampler that has seen a second of steady 60Hz frames and one summary.
function steadySampler() {
  const sampler = createFrameSampler();
  for (let i = 0; i < 60; i++) sampler.push(FRAME);
  sampler.summary();
  return sampler;
}

test('a steady stream has no slow frames', () => {
  const sampler = steadySampler();
  for (let i = 0; i < 600; i++) sampler.push(FRAME * (i % 2 ? 1.1 : 0.9));
  assert.equal(sampler.slowFrames(), 0);
  assert.equal(sampler.slowestFrame(), 0);
});

test('a frame that misses one refresh is counted, jitter below the factor is not', () => {
  const sampler = steadySampler();
  sampler.push(FRAME * SLOW_FRAME_FACTOR); // exactly at the limit: not slow
  assert.equal(sampler.slowFrames(), 0);
  sampler.push(FRAME * 2);
  assert.equal(sampler.slowFrames(), 1);
  assert.equal(sampler.slowestFrame(), FRAME * 2);
});

test('the count and the longest slow frame outlive the window', () => {
  const sampler = steadySampler();
  sampler.push(180); // a shader compile
  sampler.push(40);
  for (let round = 0; round < 10; round++) {
    for (let i = 0; i < 120; i++) sampler.push(FRAME);
    sampler.summary();
  }
  // The window has long forgotten both, and p95 never showed them.
  assert.ok(Math.abs(sampler.summary().p95 - FRAME) < 1e-9);
  assert.equal(sampler.slowFrames(), 2);
  assert.equal(sampler.slowestFrame(), 180);
});

test('a single hitch is invisible in p95, which is why it is counted', () => {
  const sampler = steadySampler();
  for (let i = 0; i < 119; i++) sampler.push(FRAME);
  sampler.push(250);
  const s = sampler.summary();
  assert.ok(Math.abs(s.p95 - FRAME) < 1e-9);
  assert.equal(sampler.slowFrames(), 1);
});

test('frames before the first summary are not judged', () => {
  const sampler = createFrameSampler();
  sampler.push(FRAME);
  sampler.push(400); // start-up: there is no median to compare with yet
  assert.equal(sampler.slowFrames(), 0);
});

test('slow is relative to the display rate', () => {
  const sampler = createFrameSampler();
  for (let i = 0; i < 144; i++) sampler.push(1000 / 144);
  sampler.summary();
  sampler.push(FRAME); // a fine frame at 60Hz is a missed refresh at 144Hz
  assert.equal(sampler.slowFrames(), 1);
});

test('pauses are not slow frames and reset forgets them all', () => {
  const sampler = steadySampler();
  sampler.push(MAX_FRAME_MS + 1); // the tab was hidden
  assert.equal(sampler.slowFrames(), 0);
  sampler.push(100);
  assert.equal(sampler.slowFrames(), 1);
  sampler.reset();
  assert.equal(sampler.slowFrames(), 0);
  assert.equal(sampler.slowestFrame(), 0);
  sampler.push(100); // and there is no median again
  assert.equal(sampler.slowFrames(), 0);
});

test('the overlay text gets a slow line only once there is a slow frame', () => {
  const summary = { frames: 120, fps: 59.94, p50: 16.68, p95: 21.04 };
  const base = formatPerf(summary, 87, 4312, 3, 1920, 1080, 1);
  assert.equal(formatPerf(summary, 87, 4312, 3, 1920, 1080, 1, 0, 0), base);
  assert.equal(
    formatPerf(summary, 87, 4312, 3, 1920, 1080, 1, 3, 212.44),
    base + '\nslow  3  max 212.4'
  );
});

test('the overlay shows a hitch after the refresh that follows it', () => {
  const handlers = new Map();
  const app = {
    graphicsDevice: { width: 800, height: 600, maxPixelRatio: 1, draw() {} },
    stats: { drawCalls: { total: 0 }, scene: { lights: 0 } },
    on(name, fn) { handlers.set(name, fn); },
    off() {},
  };
  const saved = globalThis.document;
  let el;
  globalThis.document = {
    createElement() { el = { style: {}, textContent: '', setAttribute() {}, remove() {} }; return el; },
    body: { appendChild() {} },
  };
  try {
    attachPerfOverlay(app);
    const frame = handlers.get('frameupdate');
    for (let i = 0; i < 50; i++) frame(20); // two refreshes, no hitch
    assert.ok(!el.textContent.includes('slow'));
    frame(120);
    for (let i = 0; i < 25; i++) frame(20);
    assert.match(el.textContent, /\nslow  1  max 120\.0$/);
  } finally {
    if (saved === undefined) delete globalThis.document;
    else globalThis.document = saved;
  }
});
