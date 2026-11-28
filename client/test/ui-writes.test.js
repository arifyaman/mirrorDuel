// What the HUD and the world-space bars write per snapshot (ROADMAP-FPS.md,
// items f, h and k). Built on the engine's null device and a counting fake
// DOM, so no browser is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDocument, fakeElement } from '../test-helpers/fake-dom.js';

const HUD_MAX = [3, 7, 7];

// A fake document whose elements count every attribute, style and text write.
function countingDocument(writes) {
  const make = (tag) => {
    const el = fakeElement(tag);
    const setAttribute = el.setAttribute;
    el.setAttribute = function (name, value) { writes.dom++; return setAttribute.call(this, name, value); };
    el.style = new Proxy({}, { set(target, key, value) { writes.dom++; target[key] = value; return true; } });
    let text = '';
    Object.defineProperty(el, 'textContent', {
      get() { return text; },
      set(v) { writes.dom++; text = v; },
    });
    el.remove = () => { writes.removed++; };
    return el;
  };
  const doc = fakeDocument();
  doc.createElement = make;
  doc.createElementNS = (_ns, tag) => make(tag);
  doc.body = make('body');
  return doc;
}

async function headlessUi() {
  const pc = await import('playcanvas');
  const writes = { dom: 0, removed: 0, transforms: 0 };
  // The engine only hooks page events when a document exists, so the app is
  // built without one and the counting document is installed for the UI alone.
  delete globalThis.document;
  const canvas = {
    width: 800,
    height: 600,
    style: {},
    getBoundingClientRect: () => ({ width: 800, height: 600 }),
    addEventListener() {},
    removeEventListener() {},
  };
  const device = new pc.NullGraphicsDevice(canvas);
  const app = new pc.AppBase(canvas);
  const options = new pc.AppOptions();
  options.graphicsDevice = device;
  options.componentSystems = [pc.RenderComponentSystem];
  options.resourceHandlers = [];
  app.init(options);
  globalThis.document = countingDocument(writes);
  // A camera that maps world to screen linearly is enough for the labels.
  const cameraComponent = {
    camera: { worldToScreen(w, _sw, _sh, out) { out.set(400 + w.x * 20, 300 - w.y * 20, 0); return out; } },
  };
  const { UI } = await import('../src/ui.js');
  const ui = new UI(app, 2 * Math.PI * 32, cameraComponent);
  return { ui, writes };
}

function player(id, x, extra = {}) {
  return {
    id, x, y: -0.2, z: 0, angle: 0, health: 100,
    cooldown: 0, dashCooldown: 0, shieldCooldown: 0, slashCooldown: 0, ...extra,
  };
}

// Counts setPosition / setLocalScale calls on every health bar entity from now on.
function countBarTransforms(ui, writes) {
  for (const bar of ui.healthBarEntities.values()) {
    for (const entity of [bar.bg, bar.fill]) {
      for (const method of ['setPosition', 'setLocalScale']) {
        const original = entity[method];
        entity[method] = function (...args) { writes.transforms++; return original.apply(this, args); };
      }
    }
  }
}

const snapshot = (ui, players, cooldowns = [0, 0, 0]) => ui.update(players, cooldowns, HUD_MAX, 1, [undefined, 'me', 'them']);

test('an idle snapshot writes nothing to the DOM and moves no bar', async () => {
  const { ui, writes } = await headlessUi();
  const players = [player(1, -2), player(2, 2)];
  snapshot(ui, players);
  countBarTransforms(ui, writes);
  writes.dom = 0;
  for (let i = 0; i < 100; i++) snapshot(ui, [player(1, -2), player(2, 2)]);
  assert.equal(writes.dom, 0);
  assert.equal(writes.transforms, 0);
  assert.equal(writes.removed, 0);
});

test('a moving player moves only its own bar, and does not resize it', async () => {
  const { ui, writes } = await headlessUi();
  snapshot(ui, [player(1, -2), player(2, 2)]);
  countBarTransforms(ui, writes);
  snapshot(ui, [player(1, -1.5), player(2, 2)]);
  // Background and fill of player 1, one setPosition each.
  assert.equal(writes.transforms, 2);
  const bar = ui.healthBarEntities.get(1);
  assert.equal(bar.bg.getPosition().x, -1.5);
  assert.equal(bar.fill.getPosition().x, -1.5);
});

test('a health change resizes and re-anchors the fill, the background stays', async () => {
  const { ui, writes } = await headlessUi();
  snapshot(ui, [player(1, -2), player(2, 2)]);
  countBarTransforms(ui, writes);
  snapshot(ui, [player(1, -2, { health: 50 }), player(2, 2)]);
  assert.equal(writes.transforms, 2); // fill scale + fill position
  const bar = ui.healthBarEntities.get(1);
  assert.ok(Math.abs(bar.fill.getLocalScale().x - 0.8) < 1e-6);
  // Left-anchored: the fill's centre moves left by half of the lost width.
  assert.ok(Math.abs(bar.fill.getPosition().x - (-2 - 0.4)) < 1e-6);
  assert.equal(bar.bg.getPosition().x, -2);
});

test('bars end up exactly where writing on every snapshot would put them', async () => {
  const { ui } = await headlessUi();
  const steps = [
    [player(1, -2), player(2, 2)],
    [player(1, -2, { health: 70 }), player(2, 2.5, { z: 1 })],
    [player(1, -2, { health: 0 }), player(2, 2.5, { z: 1 })],
    [player(1, -2, { health: 0 }), player(2, 3, { z: 1 })],
    // Respawn at a new place with full health.
    [player(1, 4, { z: -3 }), player(2, 3, { z: 1, health: 20 })],
  ];
  for (const players of steps) {
    snapshot(ui, players);
    for (const p of players) {
      const bar = ui.healthBarEntities.get(p.id);
      assert.equal(bar.bg.enabled, p.health > 0);
      assert.equal(bar.fill.enabled, p.health > 0);
      if (p.health <= 0) continue;
      const ratio = p.health / 100;
      const bg = bar.bg.getPosition();
      const fill = bar.fill.getPosition();
      assert.ok(Math.abs(bg.x - p.x) < 1e-6 && Math.abs(bg.y - (p.y + 1.4)) < 1e-6 && Math.abs(bg.z - p.z) < 1e-6);
      assert.ok(Math.abs(fill.x - (p.x + (ratio - 1) * 0.8)) < 1e-6);
      assert.ok(Math.abs(fill.y - (p.y + 1.4)) < 1e-6 && Math.abs(fill.z - p.z) < 1e-6);
      assert.ok(Math.abs(bar.fill.getLocalScale().x - 1.6 * ratio) < 1e-6);
    }
  }
});

test('a player that left loses its bar and its label, the other keeps both', async () => {
  const { ui, writes } = await headlessUi();
  snapshot(ui, [player(1, -2), player(2, 2)]);
  snapshot(ui, [player(1, -2)]);
  assert.deepEqual([...ui.healthBarEntities.keys()], [1]);
  assert.deepEqual([...ui.nameLabels.keys()], [1]);
  assert.equal(writes.removed, 1);
});

test('a cooling skill costs one ring write per snapshot, plus the label when its text changes', async () => {
  const { ui, writes } = await headlessUi();
  const players = [player(1, -2), player(2, 2)];
  snapshot(ui, players, [0, 0, 0]);
  snapshot(ui, players, [0, 6.9, 0]); // dash cooldown starts: restyle once
  writes.dom = 0;
  // 30 snapshots within the same whole second: the label stays "7s".
  for (let i = 1; i <= 30; i++) snapshot(ui, players, [0, 6.9 - i / 60, 0]);
  assert.equal(writes.dom, 30);
});

// The hit flash (item h4): a fade that restarts without touching the style
// or asking the browser for a layout.
function countFlashReads(ui) {
  const reads = { layout: 0 };
  Object.defineProperty(ui.flashOverlay, 'offsetHeight', { get() { reads.layout++; return 0; } });
  return reads;
}

test('a hit flash is one animation: no style write and no layout read', async () => {
  const { ui, writes } = await headlessUi();
  const started = [];
  let cancelled = 0;
  ui.flashOverlay.animate = (keyframes, timing) => {
    started.push({ keyframes, timing });
    return { cancel() { cancelled++; } };
  };
  const reads = countFlashReads(ui);
  writes.dom = 0;

  ui.showHitIndicator(0.6);
  assert.equal(writes.dom, 0);
  assert.equal(reads.layout, 0);
  assert.equal(cancelled, 0);
  // The same fade the transition gave: from the hit's strength to 0 in 0.25s, ease-out.
  assert.deepEqual(started, [{
    keyframes: [{ opacity: 0.6 }, { opacity: 0 }],
    timing: { duration: 250, easing: 'ease-out' },
  }]);

  // A second hit during the fade replaces it and starts from its own strength.
  ui.showHitIndicator(1);
  assert.equal(cancelled, 1);
  assert.equal(started.length, 2);
  assert.deepEqual(started[1].keyframes, [{ opacity: 1 }, { opacity: 0 }]);
  assert.equal(writes.dom, 0);
  assert.equal(reads.layout, 0);

  // Leaving the room does not leave a fade running on a removed element.
  ui.destroy();
  assert.equal(cancelled, 2);
});

test('without Web Animations the hit flash falls back to the transition it was', async () => {
  const { ui, writes } = await headlessUi();
  const reads = countFlashReads(ui);
  writes.dom = 0;
  ui.showHitIndicator(0.6);
  assert.equal(writes.dom, 4);
  assert.equal(reads.layout, 1);
  assert.equal(ui.flashOverlay.style.transition, 'opacity 0.25s ease-out');
  assert.equal(ui.flashOverlay.style.opacity, '0');
});

// The label's transform string is only built after a move of a whole pixel
// (the test camera maps one world unit to 20 pixels).
test('a name label follows its player pixel by pixel and is not written in between', async () => {
  const { ui, writes } = await headlessUi();
  const frame = (x) => ui.update([player(1, x), player(2, 2)], [0, 0, 0], HUD_MAX, 1, {});
  const label = () => ui.nameLabels.get(1).el.style.transform;
  const { nameLabelTransform } = await import('../src/name-label.js');
  const screenY = 300 - (-0.2 + 1.0) * 20;
  frame(-2);
  const y = label().match(/, (-?\d+)px, 0\)/)[1];
  assert.ok(Math.abs(Number(y) - screenY) < 40, 'the label is above the player');
  assert.equal(label(), nameLabelTransform(360, Number(y)));

  writes.dom = 0;
  frame(-2.01); // 0.2 of a pixel
  assert.equal(writes.dom, 0);
  assert.equal(label(), nameLabelTransform(360, Number(y)));

  frame(-1.5);
  assert.equal(writes.dom, 1);
  assert.equal(label(), nameLabelTransform(370, Number(y)));

  frame(-2); // back to a place it has been before
  assert.equal(writes.dom, 2);
  assert.equal(label(), nameLabelTransform(360, Number(y)));
});
