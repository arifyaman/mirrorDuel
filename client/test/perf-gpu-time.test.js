// The `gpu` line of the ?perf=1 overlay: the GPU time of a frame, read from
// the engine's GPU profiler. With vsync the frame rate stops at the display
// rate, so this is the number that still tells two quality presets apart on a
// machine that reaches the display rate with both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGpuTimer, gpuFrameMs, formatPerf } from '../src/perf-stats.js';
import { attachPerfOverlay } from '../src/perf-overlay.js';
// The profiler class is not part of the engine's public exports; this is the
// file the production build ships.
import { WebglGpuProfiler } from '../node_modules/playcanvas/build/playcanvas/src/platform/graphics/webgl/webgl-gpu-profiler.js';
import { createHeadlessGame } from '../test-helpers/headless-game.js';

const SUMMARY = { frames: 120, fps: 59.94, p50: 16.68, p95: 21.04 };

test('no profiler, no result yet and a broken value all read as no timing', () => {
  assert.equal(gpuFrameMs(null), 0);
  assert.equal(gpuFrameMs(undefined), 0);
  assert.equal(gpuFrameMs({}), 0);
  assert.equal(gpuFrameMs({ _frameTime: 0 }), 0);
  assert.equal(gpuFrameMs({ _frameTime: -1 }), 0);
  assert.equal(gpuFrameMs({ _frameTime: NaN }), 0);
  assert.equal(gpuFrameMs({ _frameTime: Infinity }), 0);
  assert.equal(gpuFrameMs({ _frameTime: 3.25 }), 3.25);
});

test('the timer gives the average and the longest of a period, then starts over', () => {
  const timer = createGpuTimer();
  assert.equal(timer.summary(), null);
  timer.push(2);
  timer.push(0); // a frame without a result is left out, not averaged in as 0
  timer.push(4);
  timer.push(9);
  const first = timer.summary();
  assert.equal(first.avg, 5);
  assert.equal(first.max, 9);
  assert.equal(timer.summary(), null);
  timer.push(1);
  const second = timer.summary();
  assert.equal(second.avg, 1);
  assert.equal(second.max, 1);
  assert.equal(second, first, 'one reused result object');
});

test('the overlay text gets a gpu line under the frame time only when there are timings', () => {
  const base = formatPerf(SUMMARY, 87, 4312, 3, 1920, 1080, 1);
  assert.equal(formatPerf(SUMMARY, 87, 4312, 3, 1920, 1080, 1, 0, 0, null, null), base);
  const lines = formatPerf(SUMMARY, 87, 4312, 3, 1920, 1080, 1, 0, 0, null, { avg: 3.21, max: 7.96 }).split('\n');
  assert.equal(lines[2], 'gpu   3.2 avg  8.0 max');
  lines.splice(2, 1);
  assert.equal(lines.join('\n'), base);
});

// A WebGL context that answers timer queries: every query takes `ns`
// nanoseconds and its result is available one frame later, never in the frame
// that made it (a real GPU has not even started on that frame by then).
function fakeTimerDevice(ns) {
  const ext = { TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb };
  const gl = {
    QUERY_RESULT: 1, QUERY_RESULT_AVAILABLE: 2,
    created: 0, begun: 0, ended: 0, disjoint: false,
    createQuery() { gl.created++; return { frame: 0, ns: 0 }; },
    deleteQuery() {},
    beginQuery(target, query) {
      assert.equal(target, ext.TIME_ELAPSED_EXT);
      query.frame = device.renderVersion;
      query.ns = ns();
      gl.begun++;
    },
    endQuery(target) { assert.equal(target, ext.TIME_ELAPSED_EXT); gl.ended++; },
    getQueryParameter(query, what) {
      if (what === gl.QUERY_RESULT_AVAILABLE) return query.frame < device.renderVersion;
      return query.ns;
    },
    getParameter(what) { assert.equal(what, ext.GPU_DISJOINT_EXT); return gl.disjoint; },
  };
  const device = { gl, extDisjointTimerQuery: ext, renderVersion: 0 };
  return device;
}

// One engine frame the way WebglGraphicsDevice.frameStart() / frameEnd() drive the profiler.
function profilerFrame(device, profiler) {
  device.renderVersion++;
  profiler.frameStart();
  profiler.frameEnd();
  profiler.request();
}

test('the engine profiler reports the whole frame in milliseconds where the overlay reads it', () => {
  let ns = 4_500_000;
  const device = fakeTimerDevice(() => ns);
  const profiler = new WebglGpuProfiler(device);

  // Off until asked for: no query is made and nothing is reported.
  profilerFrame(device, profiler);
  assert.equal(device.gl.begun, 0);
  assert.equal(gpuFrameMs(profiler), 0);

  profiler.enabled = true;
  for (let i = 0; i < 3; i++) profilerFrame(device, profiler);
  assert.equal(device.gl.begun, 3, 'one timer query around each frame');
  assert.equal(device.gl.ended, 3);
  assert.ok(Math.abs(gpuFrameMs(profiler) - 4.5) < 1e-9);

  ns = 12_000_000;
  profilerFrame(device, profiler);
  assert.ok(Math.abs(gpuFrameMs(profiler) - 4.5) < 1e-9, 'the value shown is one frame behind');
  for (let i = 0; i < 2; i++) profilerFrame(device, profiler);
  assert.ok(Math.abs(gpuFrameMs(profiler) - 12) < 1e-9);
  assert.ok(device.gl.created <= 3, 'queries are reused, not created per frame');

  // A disjoint timer (the GPU was interrupted) drops the pending results and
  // keeps the last good value instead of reporting a wrong one.
  device.gl.disjoint = true;
  ns = 900_000_000;
  for (let i = 0; i < 2; i++) profilerFrame(device, profiler);
  assert.ok(Math.abs(gpuFrameMs(profiler) - 12) < 1e-9);
  device.gl.disjoint = false;

  // Switched off again (the overlay was removed): the stale value is dropped.
  profiler.enabled = false;
  profilerFrame(device, profiler);
  assert.equal(gpuFrameMs(profiler), 0);
  assert.equal(device.gl.begun, 8);
});

test('a browser without the timer query extension gives no timing and makes no query', () => {
  const device = fakeTimerDevice(() => 1_000_000);
  device.extDisjointTimerQuery = null;
  const profiler = new WebglGpuProfiler(device);
  profiler.enabled = true;
  for (let i = 0; i < 5; i++) profilerFrame(device, profiler);
  assert.equal(device.gl.begun, 0);
  assert.equal(device.gl.created, 0);
  assert.equal(gpuFrameMs(profiler), 0);
});

function fakeApp(gpuProfiler) {
  const handlers = new Map();
  const graphicsDevice = { width: 800, height: 600, maxPixelRatio: 1, draw() {} };
  if (gpuProfiler !== undefined) graphicsDevice.gpuProfiler = gpuProfiler;
  return {
    graphicsDevice, handlers,
    stats: { drawCalls: { total: 0 }, scene: { lights: 0 } },
    on(name, fn) { handlers.set(name, fn); },
    off(name) { handlers.delete(name); },
  };
}

function withOverlay(app, fn) {
  const saved = globalThis.document;
  let el;
  globalThis.document = {
    createElement() { el = { style: {}, textContent: '', setAttribute() {}, remove() {} }; return el; },
    body: { appendChild() {} },
  };
  try {
    const overlay = attachPerfOverlay(app);
    fn(app.handlers.get('frameupdate'), el, overlay);
  } finally {
    if (saved === undefined) delete globalThis.document;
    else globalThis.document = saved;
  }
}

test('the overlay switches the profiler on, shows its timings and puts it back when removed', () => {
  const profiler = { enabled: false, _frameTime: 0 };
  withOverlay(fakeApp(profiler), (frame, el, overlay) => {
    assert.equal(profiler.enabled, true);
    // No result yet: the first refresh has no gpu line.
    for (let i = 0; i < 30; i++) frame(17);
    assert.ok(!el.textContent.includes('gpu'));
    // 20 frames at 3 ms and 10 at 6 ms: average 4, longest 6.
    profiler._frameTime = 3;
    for (let i = 0; i < 20; i++) frame(17);
    profiler._frameTime = 6;
    for (let i = 0; i < 10; i++) frame(17);
    assert.match(el.textContent, /^gpu   4\.0 avg  6\.0 max$/m);
    // Each refresh covers its own half second only.
    for (let i = 0; i < 30; i++) frame(17);
    assert.match(el.textContent, /^gpu   6\.0 avg  6\.0 max$/m);
    // The timings stop (context lost, extension gone): the line goes away.
    profiler._frameTime = 0;
    for (let i = 0; i < 30; i++) frame(17);
    assert.ok(!el.textContent.includes('gpu'));
    overlay.destroy();
    assert.equal(profiler.enabled, false);
  });
});

test('a profiler that something else had switched on stays on', () => {
  const profiler = { enabled: true, _frameTime: 2 };
  withOverlay(fakeApp(profiler), (_frame, _el, overlay) => {
    overlay.destroy();
    assert.equal(profiler.enabled, true);
  });
});

test('a device without a profiler shows the overlay without a gpu line', async () => {
  for (const missing of [undefined, null]) {
    withOverlay(fakeApp(missing), (frame, el, overlay) => {
      for (let i = 0; i < 30; i++) frame(17);
      assert.match(el.textContent, /^fps /);
      assert.ok(!el.textContent.includes('gpu'));
      overlay.destroy();
    });
  }
  // The engine's null device, which the other overlay tests run on, is one of those.
  const game = await createHeadlessGame('high');
  assert.equal(gpuFrameMs(game.app.graphicsDevice.gpuProfiler), 0);
});
