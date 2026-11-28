import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../src/input.js';

// Fake camera looking straight down from `pos.y`: a screen pixel maps to the
// world point under it, offset by the camera position (1 world unit per pixel).
function makeCamera(pos) {
  return {
    nearClip: 0.1,
    farClip: 100,
    screenToWorld(sx, sy, depth, w, h, out) {
      out.x = pos.x + (sx - w / 2);
      out.y = pos.y - depth;
      out.z = pos.z + (sy - h / 2);
      return out;
    },
  };
}

function makeInput(pos) {
  const canvas = {
    width: 20,
    height: 20,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  };
  const input = new Input(canvas, null);
  input.setCamera({ camera: makeCamera(pos) });
  return input;
}

test('mouse move projects the cursor onto the ground plane', () => {
  const input = makeInput({ x: 0, y: 10, z: 0 });
  input.onMouseMove({ clientX: 13, clientY: 6 });
  assert.equal(input.mouseX, 3);
  assert.equal(input.mouseY, -4);
});

test('refreshAim follows the camera while the mouse is still', () => {
  const pos = { x: 0, y: 10, z: 0 };
  const input = makeInput(pos);
  input.onMouseMove({ clientX: 13, clientY: 6 });
  pos.x = 2;
  pos.z = -1;
  input.refreshAim();
  assert.equal(input.mouseX, 5);
  assert.equal(input.mouseY, -5);
});

test('refreshAim is a no-op before the first mouse move', () => {
  const input = makeInput({ x: 4, y: 10, z: 4 });
  input.refreshAim();
  assert.equal(input.mouseX, 0);
  assert.equal(input.mouseY, 0);
});

test('refreshAim is a no-op without a camera', () => {
  const input = new Input({ width: 20, height: 20 }, null);
  input._hasPointer = true;
  input.refreshAim();
  assert.equal(input.mouseX, 0);
  assert.equal(input.mouseY, 0);
});

test('key down and key up track movement keys and skill flags, ignoring case', () => {
  const input = makeInput({ x: 0, y: 10, z: 0 });
  input.onKeyDown({ key: 'W' });
  input.onKeyDown({ key: 'R' });
  input.onKeyDown({ key: ' ' });
  input.onKeyDown({ key: 'f' });
  assert.equal(input.keys.w, true);
  assert.deepEqual([input.fire, input.dash, input.shield], [true, true, true]);
  input.onKeyUp({ key: 'w' });
  input.onKeyUp({ key: 'r' });
  input.onKeyUp({ key: ' ' });
  input.onKeyUp({ key: 'F' });
  assert.equal(input.keys.w, false);
  assert.deepEqual([input.fire, input.dash, input.shield], [false, false, false]);
});

test('releaseAll drops held keys and skill buttons but keeps the aim point', () => {
  const input = makeInput({ x: 0, y: 10, z: 0 });
  input.onMouseMove({ clientX: 13, clientY: 6 });
  for (const key of ['w', 'a', 's', 'd', 'r', ' ', 'f']) input.onKeyDown({ key });
  input.inputSlash = true;
  input.releaseAll();
  for (const key of ['w', 'a', 's', 'd']) assert.equal(input.keys[key], false);
  assert.deepEqual(
    [input.fire, input.dash, input.shield, input.inputSlash],
    [false, false, false, false],
  );
  assert.equal(input.mouseX, 3);
  assert.equal(input.mouseY, -4);
});

// init() wiring, with just enough of window/document faked to capture listeners.
function withFakeDom(run) {
  const listeners = { window: {}, document: {}, canvas: {} };
  const target = (name) => ({
    addEventListener: (type, fn) => { listeners[name][type] = fn; },
  });
  const saved = { window: globalThis.window, document: globalThis.document };
  globalThis.window = target('window');
  globalThis.document = { ...target('document'), hidden: false };
  try {
    const input = makeInput({ x: 0, y: 10, z: 0 });
    input._canvas.addEventListener = target('canvas').addEventListener;
    input.init();
    run(input, listeners);
  } finally {
    globalThis.window = saved.window;
    globalThis.document = saved.document;
  }
}

test('losing window focus releases held keys', () => {
  withFakeDom((input, listeners) => {
    listeners.window.keydown({ key: 'd' });
    listeners.window.keydown({ key: 'r' });
    listeners.window.blur();
    assert.equal(input.keys.d, false);
    assert.equal(input.fire, false);
  });
});

test('hiding the tab releases held keys, showing it again does not', () => {
  withFakeDom((input, listeners) => {
    listeners.window.keydown({ key: 'a' });
    listeners.document.visibilitychange();
    assert.equal(input.keys.a, true);
    globalThis.document.hidden = true;
    listeners.document.visibilitychange();
    assert.equal(input.keys.a, false);
  });
});

test('slash ends when the left button is released outside the canvas', () => {
  withFakeDom((input, listeners) => {
    listeners.canvas.mousedown({ button: 0 });
    assert.equal(input.inputSlash, true);
    listeners.window.mouseup({ button: 2 });
    assert.equal(input.inputSlash, true);
    listeners.window.mouseup({ button: 0 });
    assert.equal(input.inputSlash, false);
    assert.equal(listeners.canvas.mouseup, undefined);
  });
});
