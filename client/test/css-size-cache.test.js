import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cssWidth, cssHeight, cssLeft, cssTop, trackCssSize } from '../src/css-size.js';
import { Input } from '../src/input.js';

// A canvas that counts every read that makes a browser update its layout.
function countingCanvas(layout) {
  const canvas = {
    width: 600,
    height: 300,
    layout,
    reads: 0,
    get clientWidth() { this.reads++; return this.layout.width; },
    get clientHeight() { this.reads++; return this.layout.height; },
    getBoundingClientRect() { this.reads++; return { left: this.layout.left, top: this.layout.top }; },
  };
  return canvas;
}

function fakeWindow({ resizeObserver = true } = {}) {
  const listeners = {};
  const win = {
    observers: [],
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    dispatch(type) { for (const fn of listeners[type] || []) fn(); },
  };
  if (resizeObserver) {
    win.ResizeObserver = class {
      constructor(callback) { this.callback = callback; this.targets = []; win.observers.push(this); }
      observe(target) { this.targets.push(target); }
    };
  }
  return win;
}

test('a tracked canvas is measured once, however often it is asked', () => {
  const canvas = countingCanvas({ width: 800, height: 400, left: 0, top: 0 });
  trackCssSize(canvas, fakeWindow());
  for (let i = 0; i < 100; i++) {
    assert.equal(cssWidth(canvas), 800);
    assert.equal(cssHeight(canvas), 400);
    assert.equal(cssLeft(canvas), 0);
    assert.equal(cssTop(canvas), 0);
  }
  // clientWidth + clientHeight once, getBoundingClientRect once.
  assert.equal(canvas.reads, 3);
});

test('an untracked canvas is read on every call, as before', () => {
  const canvas = countingCanvas({ width: 800, height: 400, left: 5, top: 7 });
  for (let i = 0; i < 10; i++) {
    assert.equal(cssWidth(canvas), 800);
    assert.equal(cssHeight(canvas), 400);
    assert.equal(cssLeft(canvas), 5);
    assert.equal(cssTop(canvas), 7);
  }
  assert.equal(canvas.reads, 40);
});

test('a window resize makes the next call measure again', () => {
  const canvas = countingCanvas({ width: 800, height: 400, left: 0, top: 0 });
  const win = fakeWindow();
  trackCssSize(canvas, win);
  assert.equal(cssWidth(canvas), 800);
  assert.equal(cssLeft(canvas), 0);

  canvas.layout = { width: 1280, height: 720, left: 10, top: 20 };
  // Not noticed until the browser reports the change.
  assert.equal(cssWidth(canvas), 800);
  win.dispatch('resize');
  assert.equal(cssWidth(canvas), 1280);
  assert.equal(cssHeight(canvas), 720);
  assert.equal(cssLeft(canvas), 10);
  assert.equal(cssTop(canvas), 20);

  const reads = canvas.reads;
  for (let i = 0; i < 50; i++) { cssWidth(canvas); cssHeight(canvas); cssLeft(canvas); cssTop(canvas); }
  assert.equal(canvas.reads, reads);
});

test('a ResizeObserver on the canvas also drops the cached size', () => {
  const canvas = countingCanvas({ width: 800, height: 400, left: 0, top: 0 });
  const win = fakeWindow();
  trackCssSize(canvas, win);
  assert.equal(win.observers.length, 1);
  assert.deepEqual(win.observers[0].targets, [canvas]);
  assert.equal(cssHeight(canvas), 400);

  canvas.layout = { width: 800, height: 300, left: 0, top: 50 };
  win.observers[0].callback();
  assert.equal(cssHeight(canvas), 300);
  assert.equal(cssTop(canvas), 50);
});

test('tracking works in a window without ResizeObserver', () => {
  const canvas = countingCanvas({ width: 800, height: 400, left: 0, top: 0 });
  const win = fakeWindow({ resizeObserver: false });
  trackCssSize(canvas, win);
  assert.equal(cssWidth(canvas), 800);
  canvas.layout = { width: 640, height: 360, left: 0, top: 0 };
  win.dispatch('resize');
  assert.equal(cssWidth(canvas), 640);
});

test('the function trackCssSize returns drops the cached values', () => {
  const canvas = countingCanvas({ width: 800, height: 400, left: 0, top: 0 });
  const invalidate = trackCssSize(canvas, fakeWindow());
  assert.equal(cssWidth(canvas), 800);
  canvas.layout = { width: 500, height: 250, left: 3, top: 4 };
  invalidate();
  assert.equal(cssWidth(canvas), 500);
  assert.equal(cssLeft(canvas), 3);
});

test('a tracked canvas without layout is not cached and falls back to the render size', () => {
  const canvas = countingCanvas({ width: 0, height: 0, left: 0, top: 0 });
  trackCssSize(canvas, fakeWindow());
  assert.equal(cssWidth(canvas), 600);
  assert.equal(cssHeight(canvas), 300);
  assert.equal(cssLeft(canvas), 0);
  // Layout arrives without any resize event: the next call sees it.
  canvas.layout = { width: 800, height: 400, left: 12, top: 0 };
  assert.equal(cssWidth(canvas), 800);
  assert.equal(cssHeight(canvas), 400);
  assert.equal(cssLeft(canvas), 12);
});

test('mouse moves and per-frame aim refreshes read no layout on a tracked canvas', () => {
  const canvas = countingCanvas({ width: 800, height: 400, left: 100, top: 50 });
  trackCssSize(canvas, fakeWindow());
  const input = new Input(canvas, null);
  input.setCamera({
    camera: {
      nearClip: 0.1,
      farClip: 100,
      screenToWorld(sx, sy, depth, w, h, out) {
        out.x = (sx / w - 0.5) * 800;
        out.y = 10 - depth;
        out.z = (sy / h - 0.5) * 400;
        return out;
      },
    },
  });
  input.onMouseMove({ clientX: 700, clientY: 150 });
  // The canvas starts at (100, 50), so the cursor is at (600, 100) inside it.
  assert.deepEqual([input.mouseX, input.mouseY], [200, -100]);
  const reads = canvas.reads;
  assert.equal(reads, 3);

  for (let i = 0; i < 200; i++) {
    input.onMouseMove({ clientX: 300 + i, clientY: 150 });
    input.refreshAim();
  }
  assert.equal(canvas.reads, reads);
  // Last move: clientX 499, so 399 inside the canvas, 1 unit left of centre.
  assert.ok(Math.abs(input.mouseX + 1) < 1e-9, String(input.mouseX));
  assert.equal(input.mouseY, -100);
});

const read = (file) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');

test('the game canvas is tracked, and nothing reads its layout directly', () => {
  assert.match(read('game.js'), /trackCssSize\(this\.canvas, window\)/);
  for (const file of ['input.js', 'ui.js', 'game.js']) {
    assert.doesNotMatch(read(file), /getBoundingClientRect|clientWidth|clientHeight/, file);
  }
});
