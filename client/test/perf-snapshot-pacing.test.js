import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSnapshotPacing, formatPerf } from '../src/perf-stats.js';
import { attachPerfOverlay } from '../src/perf-overlay.js';

const FRAME = 1000 / 60;
const SUMMARY = { frames: 120, fps: 59.94, p50: 16.68, p95: 21.04 };

test('no pacing is reported before the first snapshot', () => {
  const pacing = createSnapshotPacing();
  for (let i = 0; i < 30; i++) pacing.frame(FRAME);
  assert.equal(pacing.summary(), null);
});

test('one snapshot per frame repeats and skips nothing', () => {
  const pacing = createSnapshotPacing();
  for (let i = 0; i < 60; i++) { pacing.snapshot(); pacing.frame(FRAME); }
  const s = pacing.summary();
  assert.equal(s.snapshots, 60);
  assert.ok(Math.abs(s.perSecond - 60) < 1e-6);
  assert.equal(s.repeated, 0);
  assert.equal(s.skipped, 0);
});

test('a 120 Hz display repeats every other frame', () => {
  const pacing = createSnapshotPacing();
  for (let i = 0; i < 120; i++) {
    if (i % 2 === 0) pacing.snapshot();
    pacing.frame(1000 / 120);
  }
  const s = pacing.summary();
  assert.ok(Math.abs(s.perSecond - 60) < 1e-6);
  assert.equal(s.repeated, 0.5);
  assert.equal(s.skipped, 0);
});

test('a 30 fps frame rate never shows every other snapshot', () => {
  const pacing = createSnapshotPacing();
  for (let i = 0; i < 30; i++) { pacing.snapshot(); pacing.snapshot(); pacing.frame(1000 / 30); }
  const s = pacing.summary();
  assert.ok(Math.abs(s.perSecond - 60) < 1e-6);
  assert.equal(s.repeated, 0);
  assert.equal(s.skipped, 0.5);
});

test('uneven arrival at the display rate shows up as both', () => {
  // 60 snapshots in 60 frames, but every tenth pair arrives together: one
  // frame without a snapshot and one with two.
  const pacing = createSnapshotPacing();
  for (let i = 0; i < 60; i++) {
    const n = i % 10 === 0 ? 0 : i % 10 === 1 ? 2 : 1;
    for (let k = 0; k < n; k++) pacing.snapshot();
    pacing.frame(FRAME);
  }
  const s = pacing.summary();
  assert.equal(s.snapshots, 60);
  assert.equal(s.repeated, 0.1);
  assert.equal(s.skipped, 0.1);
});

test('a summary starts a new period', () => {
  const pacing = createSnapshotPacing();
  for (let i = 0; i < 10; i++) pacing.frame(FRAME);
  pacing.snapshot();
  pacing.frame(FRAME);
  assert.ok(pacing.summary().repeated > 0.9);
  for (let i = 0; i < 10; i++) { pacing.snapshot(); pacing.frame(FRAME); }
  const s = pacing.summary();
  assert.equal(s.snapshots, 10);
  assert.equal(s.repeated, 0);
  // The opponent left and the connection dropped: still reported, as zero.
  for (let i = 0; i < 10; i++) pacing.frame(FRAME);
  const idle = pacing.summary();
  assert.equal(idle.perSecond, 0);
  assert.equal(idle.repeated, 1);
  assert.equal(idle.skipped, 0);
});

test('the overlay text gets a snap line only with pacing, before the slow line', () => {
  const base = formatPerf(SUMMARY, 87, 4312, 3, 1920, 1080, 1);
  assert.equal(formatPerf(SUMMARY, 87, 4312, 3, 1920, 1080, 1, 0, 0, null), base);
  const pacing = { snapshots: 30, perSecond: 59.6, repeated: 0.104, skipped: 0.066 };
  assert.equal(
    formatPerf(SUMMARY, 87, 4312, 3, 1920, 1080, 1, 0, 0, pacing),
    base + '\nsnap  60/s  rep 10%  skip 7%'
  );
  assert.equal(
    formatPerf(SUMMARY, 87, 4312, 3, 1920, 1080, 1, 2, 50, pacing),
    base + '\nsnap  60/s  rep 10%  skip 7%\nslow  2  max 50.0'
  );
});

function fakeOverlayHost() {
  const handlers = new Map();
  const app = {
    graphicsDevice: { width: 800, height: 600, maxPixelRatio: 1, draw() {} },
    stats: { drawCalls: { total: 0 }, scene: { lights: 0 } },
    on(name, fn) { handlers.set(name, fn); },
    off(name) { handlers.delete(name); },
  };
  const host = { app, handlers, el: null };
  globalThis.document = {
    createElement() { host.el = { style: {}, textContent: '', setAttribute() {}, remove() {} }; return host.el; },
    body: { appendChild() {} },
  };
  return host;
}

function withFakeDocument(fn) {
  const saved = globalThis.document;
  try {
    fn(fakeOverlayHost());
  } finally {
    if (saved === undefined) delete globalThis.document;
    else globalThis.document = saved;
  }
}

test('the overlay counts the snapshots of the network client and passes them on unchanged', () => {
  withFakeDocument((host) => {
    const received = [];
    const original = function (tick, players, projectiles, events) {
      received.push([this, tick, players, projectiles, events]);
    };
    const client = { snapHandler: original };
    const overlay = attachPerfOverlay(host.app, client);
    assert.notEqual(client.snapHandler, original);

    const frame = host.handlers.get('frameupdate');
    for (let i = 0; i < 20; i++) frame(FRAME);
    assert.ok(!host.el.textContent.includes('snap'), 'no snap line before the first snapshot');

    const players = [{ id: 1 }];
    const projectiles = [];
    const events = [{ type: 1 }];
    // The network client calls it as a method, like webtransport.js does.
    client.snapHandler(7, players, projectiles, events);
    assert.equal(received.length, 1);
    assert.equal(received[0][0], client);
    assert.equal(received[0][1], 7);
    assert.equal(received[0][2], players);
    assert.equal(received[0][3], projectiles);
    assert.equal(received[0][4], events);

    // One snapshot on two frames out of three, for two refreshes.
    for (let i = 0; i < 60; i++) {
      if (i % 3 !== 0) client.snapHandler(8 + i, players, projectiles, events);
      frame(FRAME);
    }
    assert.match(host.el.textContent, /\nsnap  40\/s  rep 33%  skip 0%$/);

    overlay.destroy();
    assert.equal(client.snapHandler, original);
  });
});

test('destroy leaves a handler alone that was set after the overlay attached', () => {
  withFakeDocument((host) => {
    const client = { snapHandler() {} };
    const overlay = attachPerfOverlay(host.app, client);
    const later = () => {};
    client.snapHandler = later;
    overlay.destroy();
    assert.equal(client.snapHandler, later);
  });
});

test('the overlay works without a network client or before a handler is set', () => {
  withFakeDocument((host) => {
    attachPerfOverlay(host.app);
    const client = { snapHandler: null };
    attachPerfOverlay(host.app, client);
    assert.equal(client.snapHandler, null);
    const frame = host.handlers.get('frameupdate');
    for (let i = 0; i < 40; i++) frame(FRAME);
    assert.ok(!host.el.textContent.includes('snap'));
  });
});

test('the game hands its network client to the overlay and sets the snapshot handler first', () => {
  const game = readFileSync(new URL('../src/game.js', import.meta.url), 'utf8');
  const handler = game.indexOf('this.networkClient.onSnap(');
  const attach = game.indexOf('m.attachPerfOverlay(this.app, this.networkClient)');
  assert.ok(handler >= 0 && attach > handler);
  // The default path has no counting: the network client knows nothing of the overlay.
  const client = readFileSync(new URL('../src/network/webtransport.js', import.meta.url), 'utf8');
  assert.ok(!/perf-|pacing/i.test(client));
});
