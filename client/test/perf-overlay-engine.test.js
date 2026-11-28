// The ?perf=1 overlay against the real engine frame loop. The other overlay
// tests drive it with a hand-made app; this one checks what those stand-ins
// assume: that AppBase.tick() fires 'frameupdate' with the frame's
// milliseconds, that the draw call and light counts are where the overlay
// reads them at that moment, and that wrapping device.draw sees every draw of
// the frame (shadow, pre-pass, forward and post-processing).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHeadlessGame, snapshotPlayer } from '../test-helpers/headless-game.js';
import { attachPerfOverlay } from '../src/perf-overlay.js';

const FRAME = 1000 / 60;
const PLAYERS = [snapshotPlayer(1, -2), snapshotPlayer(2, 2)];

function overlayElement() {
  return {
    style: {}, textContent: '', removed: false,
    setAttribute() {},
    remove() { this.removed = true; },
  };
}

// Runs `fn` with a document that hands out `el`, and the two frame-loop
// globals the engine's tick() may call.
async function withBrowserGlobals(el, fn) {
  const saved = {
    document: globalThis.document,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  globalThis.document = { createElement: () => el, body: { appendChild() {} } };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  try {
    await fn();
  } finally {
    for (const name in saved) {
      if (saved[name] === undefined) delete globalThis[name];
      else globalThis[name] = saved[name];
    }
  }
}

// The WebGL device counts a draw call in draw(); the null device's draw() is
// empty. Count the same way here, and add up the triangles independently of
// the overlay (every mesh and quad of this game is an indexed triangle list).
function countLikeWebgl(device, tally) {
  const draw = device.draw;
  device.draw = function (primitive, ...rest) {
    device._drawCallsPerFrame++;
    assert.equal(primitive.type, 4, 'triangle list');
    tally.triangles += primitive.count / 3;
    tally.draws++;
    return draw.call(this, primitive, ...rest);
  };
}

function overlayNumbers(text) {
  const read = (label) => Number(new RegExp('^' + label + '\\s+([\\d.]+)', 'm').exec(text)[1]);
  return {
    fps: read('fps'), p50: read('ms'), draws: read('draws'),
    tris: read('tris'), light: read('light'), res: /^res\s+(.*)$/m.exec(text)[1],
  };
}

test('the overlay reports the real frame: time, draw calls, triangles, lights, resolution', async () => {
  const game = await createHeadlessGame('high');
  const { app, physics } = game;
  const device = app.graphicsDevice;
  const tally = { draws: 0, triangles: 0 };
  countLikeWebgl(device, tally);
  const el = overlayElement();

  await withBrowserGlobals(el, async () => {
    attachPerfOverlay(app);
    physics.applySnapshot(PLAYERS, []);
    let perFrame = null;
    let now = 1000;
    // 40 frames at 60Hz: the text is written once half a second has passed.
    for (let i = 0; i < 40; i++) {
      tally.draws = 0;
      tally.triangles = 0;
      app.tick(now);
      now += FRAME;
      if (i === 10) perFrame = { ...tally };
    }
    assert.notEqual(el.textContent, 'perf ...', 'the overlay text was written');
    const shown = overlayNumbers(el.textContent);
    assert.ok(Math.abs(shown.fps - 60) < 0.1, `fps ${shown.fps}`);
    assert.ok(Math.abs(shown.p50 - FRAME) < 0.06, `p50 ${shown.p50}`);
    // The idle frame of the default preset (see frame-budget.test.js).
    assert.equal(perFrame.draws, 44);
    assert.equal(shown.draws, perFrame.draws);
    assert.equal(shown.tris, perFrame.triangles);
    assert.ok(shown.tris > 0);
    // The sun and one omni light per player.
    assert.equal(shown.light, 3);
    assert.equal(game.lights(), 3);
    assert.equal(shown.res, '1920x1080 @' + device.maxPixelRatio.toFixed(2));
  });
  app.destroy();
});

test('a fireball in flight shows up in the peak counts, and detaching leaves the engine as it was', async () => {
  const game = await createHeadlessGame('high');
  const { app, physics } = game;
  const device = app.graphicsDevice;
  const tally = { draws: 0, triangles: 0 };
  countLikeWebgl(device, tally);
  const wrapped = device.draw;
  const el = overlayElement();

  await withBrowserGlobals(el, async () => {
    const overlay = attachPerfOverlay(app);
    let now = 1000;
    const run = (frames, projectiles) => {
      for (let i = 0; i < frames; i++) {
        game.tick++;
        physics.clock.sync(game.tick);
        physics.applySnapshot(PLAYERS, projectiles);
        app.tick(now);
        now += FRAME;
      }
    };
    run(40, []);
    const idle = overlayNumbers(el.textContent);
    const shot = {
      id: 1, ownerId: 1, spawnTick: game.tick & 0xffff,
      startX: -2, y: -0.2, startZ: 0, dirX: 1, dirZ: 0, speed: 0.01, maxReach: 8,
    };
    run(40, [shot]);
    const firing = overlayNumbers(el.textContent);
    assert.equal(firing.light, idle.light + 1, 'the fireball light is counted');
    assert.ok(firing.draws >= idle.draws + 2, `draws ${idle.draws} -> ${firing.draws}`);
    assert.ok(firing.tris >= idle.tris + 1024, `triangles ${idle.tris} -> ${firing.tris}`);

    overlay.destroy();
    assert.equal(device.draw, wrapped, 'device.draw is the one from before');
    assert.ok(el.removed);
    const text = el.textContent;
    run(40, []);
    assert.equal(el.textContent, text, 'nothing is written after detaching');
  });
  app.destroy();
});
