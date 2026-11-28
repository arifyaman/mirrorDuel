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
