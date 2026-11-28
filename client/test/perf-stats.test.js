import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  perfEnabled, createFrameSampler, percentile, trianglesForDraw, formatPerf,
  FRAME_WINDOW, MAX_FRAME_MS,
} from '../src/perf-stats.js';
import { attachPerfOverlay } from '../src/perf-overlay.js';

test('the overlay is off unless the URL says perf=1', () => {
  assert.equal(perfEnabled(''), false);
  assert.equal(perfEnabled(undefined), false);
  assert.equal(perfEnabled('?quality=low'), false);
  assert.equal(perfEnabled('?perf=0'), false);
  assert.equal(perfEnabled('?perf=true'), false);
  assert.equal(perfEnabled('?perf'), false);
  assert.equal(perfEnabled('?perf=1'), true);
  assert.equal(perfEnabled('?quality=low&perf=1'), true);
});

test('an empty sampler reports zeros', () => {
  const s = createFrameSampler().summary();
  assert.deepEqual({ ...s }, { frames: 0, fps: 0, p50: 0, p95: 0 });
});

test('a steady 60Hz stream reads as 60 fps and 16.7ms', () => {
  const sampler = createFrameSampler();
  for (let i = 0; i < 300; i++) sampler.push(1000 / 60);
  const s = sampler.summary();
  assert.equal(s.frames, FRAME_WINDOW);
  assert.ok(Math.abs(s.fps - 60) < 1e-9);
  assert.ok(Math.abs(s.p50 - 1000 / 60) < 1e-9);
  assert.ok(Math.abs(s.p95 - 1000 / 60) < 1e-9);
});

test('average fps is frames over elapsed time, and p95 shows the slow frames', () => {
  const sampler = createFrameSampler(100);
  for (let i = 0; i < 90; i++) sampler.push(10);
  for (let i = 0; i < 10; i++) sampler.push(50);
  const s = sampler.summary();
  // 100 frames in 1400ms
  assert.ok(Math.abs(s.fps - 100000 / 1400) < 1e-9);
  assert.equal(s.p50, 10);
  assert.equal(s.p95, 50);
});

test('the window only keeps the most recent frames', () => {
  const sampler = createFrameSampler(4);
  for (const ms of [100, 100, 100, 100, 10, 10, 10, 10]) sampler.push(ms);
  const s = sampler.summary();
  assert.equal(s.frames, 4);
  assert.equal(s.p95, 10);
  assert.ok(Math.abs(s.fps - 100) < 1e-9);
});

test('pauses and bad values are not counted as frames', () => {
  const sampler = createFrameSampler();
  sampler.push(0);
  sampler.push(-5);
  sampler.push(NaN);
  sampler.push(MAX_FRAME_MS + 1);
  assert.equal(sampler.summary().frames, 0);
  sampler.push(20);
  assert.equal(sampler.summary().frames, 1);
  sampler.reset();
  assert.equal(sampler.summary().frames, 0);
});

test('summary reuses one result object', () => {
  const sampler = createFrameSampler();
  sampler.push(16);
  assert.equal(sampler.summary(), sampler.summary());
});

test('percentile is nearest rank', () => {
  const v = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.equal(percentile(v, 10, 0.5), 5);
  assert.equal(percentile(v, 10, 0.95), 10);
  assert.equal(percentile(v, 10, 0), 1);
  assert.equal(percentile(v, 1, 0.95), 1);
  assert.equal(percentile(v, 0, 0.5), 0);
});

test('triangles per draw call by primitive type', () => {
  assert.equal(trianglesForDraw(4, 36, undefined), 12); // a box
  assert.equal(trianglesForDraw(4, 36, 0), 12);
  assert.equal(trianglesForDraw(4, 36, 10), 120); // instanced
  assert.equal(trianglesForDraw(5, 4, undefined), 2); // strip quad
  assert.equal(trianglesForDraw(6, 5, undefined), 3); // fan
  assert.equal(trianglesForDraw(5, 1, undefined), 0);
  assert.equal(trianglesForDraw(1, 10, undefined), 0); // lines
  assert.equal(trianglesForDraw(0, 10, undefined), 0); // points
});

test('the primitive ids match the engine constants', async () => {
  const pc = await import('playcanvas');
  assert.equal(pc.PRIMITIVE_TRIANGLES, 4);
  assert.equal(pc.PRIMITIVE_TRISTRIP, 5);
  assert.equal(pc.PRIMITIVE_TRIFAN, 6);
});

test('the overlay text lists every metric', () => {
  const text = formatPerf({ frames: 120, fps: 59.94, p50: 16.68, p95: 21.04 }, 87, 4312, 3, 1920, 1080, 1.5);
  assert.equal(text, [
    'fps   59.9',
    'ms    16.7 p50  21.0 p95',
    'draws 87',
    'tris  4312',
    'light 3',
    'res   1920x1080 @1.50',
  ].join('\n'));
});

// A stand-in for the page and the engine, just enough to drive the overlay.
function fakeApp() {
  const handlers = new Map();
  const drawn = [];
  const device = {
    width: 800, height: 600, maxPixelRatio: 2,
    draw(primitive, indexBuffer, numInstances, drawCommands, first, last) {
      drawn.push({ primitive, indexBuffer, numInstances, drawCommands, first, last, self: this });
      return 'drawn';
    },
  };
  return {
    drawn,
    graphicsDevice: device,
    stats: { drawCalls: { total: 0 }, scene: { lights: 0 } },
    on(name, fn) { handlers.set(name, fn); },
    off(name, fn) { if (handlers.get(name) === fn) handlers.delete(name); },
    fire(name, arg) { const fn = handlers.get(name); if (fn) fn(arg); },
    listening(name) { return handlers.has(name); },
  };
}

function withFakeDocument(run) {
  const body = [];
  const saved = globalThis.document;
  globalThis.document = {
    createElement() {
      const el = { style: {}, textContent: '', setAttribute() {}, remove() { body.splice(body.indexOf(el), 1); } };
      return el;
    },
    body: { appendChild(el) { body.push(el); } },
  };
  try {
    run(body);
  } finally {
    if (saved === undefined) delete globalThis.document;
    else globalThis.document = saved;
  }
}

test('the overlay reports the peak counts of the refresh window', () => {
  withFakeDocument((body) => {
    const app = fakeApp();
    attachPerfOverlay(app);
    assert.equal(body.length, 1);
    const el = body[0];

    // Frame 1: a box and an instanced strip quad.
    const box = { type: 4, count: 36 };
    assert.equal(app.graphicsDevice.draw(box, 'ib', undefined, undefined, true, false), 'drawn');
    app.graphicsDevice.draw({ type: 5, count: 4 }, null, 3);
    // The wrapped call passes everything through, on the device.
    assert.deepEqual(
      { ...app.drawn[0], self: undefined },
      { primitive: box, indexBuffer: 'ib', numInstances: undefined, drawCommands: undefined, first: true, last: false, self: undefined }
    );
    assert.equal(app.drawn[0].self, app.graphicsDevice);
    app.stats.drawCalls.total = 2;
    app.stats.scene.lights = 5;
    app.fire('frameupdate', 20);
    assert.equal(el.textContent, 'perf ...', 'not rewritten before the refresh interval');

    // Frame 2 is lighter; the peak of the window is still frame 1.
    app.graphicsDevice.draw(box, 'ib');
    app.stats.drawCalls.total = 1;
    app.stats.scene.lights = 3;
    for (let i = 0; i < 24; i++) app.fire('frameupdate', 20);
    assert.equal(el.textContent, [
      'fps   50.0',
      'ms    20.0 p50  20.0 p95',
      'draws 2',
      'tris  18',
      'light 5',
      'res   800x600 @2.00',
    ].join('\n'));
  });
});

test('destroying the overlay leaves nothing behind', () => {
  withFakeDocument((body) => {
    const app = fakeApp();
    const draw = app.graphicsDevice.draw;
    const overlay = attachPerfOverlay(app);
    assert.notEqual(app.graphicsDevice.draw, draw);
    overlay.destroy();
    assert.equal(app.graphicsDevice.draw, draw);
    assert.equal(app.listening('frameupdate'), false);
    assert.equal(body.length, 0);
  });
});

test('the game only loads the overlay behind the perf switch', () => {
  const game = readFileSync(new URL('../src/game.js', import.meta.url), 'utf8');
  assert.ok(!/^import .*perf-overlay/m.test(game), 'perf-overlay.js must not be a static import');
  // The overlay is loaded only when the user asks for it: from the pre-join
  // modal (or its URL default), never unconditionally.
  assert.match(game, /if \(this\._perfOverlay\) \{\s*import\('\.\/perf-overlay\.js'\)/);
  assert.match(game, /this\._perfOverlay = perfEnabled\(window\.location\.search\)/);
});
