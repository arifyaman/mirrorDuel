import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cssWidth, cssHeight } from '../src/css-size.js';
import { Input } from '../src/input.js';
import { QUALITY_PRESETS } from '../src/quality.js';

test('the CSS size is the layout size, not the render size', () => {
  const canvas = { width: 600, height: 300, clientWidth: 800, clientHeight: 400 };
  assert.equal(cssWidth(canvas), 800);
  assert.equal(cssHeight(canvas), 400);
});

test('a canvas without layout falls back to its render size', () => {
  assert.equal(cssWidth({ width: 600, height: 300 }), 600);
  assert.equal(cssHeight({ width: 600, height: 300 }), 300);
  assert.equal(cssWidth({ width: 600, height: 300, clientWidth: 0, clientHeight: 0 }), 600);
  assert.equal(cssHeight({ width: 600, height: 300, clientWidth: 0, clientHeight: 0 }), 300);
});

// Camera looking straight down, 1 world unit per CSS pixel when it is handed
// the CSS size of the canvas.
function aimAt(canvas, clientX, clientY) {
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
  input.onMouseMove({ clientX, clientY });
  return [input.mouseX, input.mouseY];
}

test('aiming is the same at every render pixel ratio', () => {
  const rect = { getBoundingClientRect: () => ({ left: 0, top: 0 }), clientWidth: 800, clientHeight: 400 };
  const full = aimAt({ ...rect, width: 800, height: 400 }, 600, 100);
  assert.deepEqual(full, [200, -100]);
  for (const preset of Object.values(QUALITY_PRESETS)) {
    const ratio = preset.maxPixelRatio;
    const scaled = aimAt({ ...rect, width: Math.floor(800 * ratio), height: Math.floor(400 * ratio) }, 600, 100);
    assert.deepEqual(scaled, full, preset.name);
  }
});

const read = (file) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');

test('screen projections never use the render size of the canvas', () => {
  for (const file of ['input.js', 'ui.js']) {
    const src = read(file);
    assert.doesNotMatch(src, /canvas\.(width|height)/i, file);
    assert.match(src, /cssWidth\(/, file);
    assert.match(src, /cssHeight\(/, file);
  }
});

test('game.js applies the pixel ratio cap before the canvas is sized', () => {
  const src = read('game.js');
  const cap = src.indexOf('graphicsDevice.maxPixelRatio = this.quality.maxPixelRatio');
  const sized = src.indexOf('setCanvasResolution(');
  assert.ok(cap > 0, 'cap not applied');
  assert.ok(sized > cap, 'canvas sized before the cap');
});

test('the fireball light is only built when the preset asks for it', () => {
  const src = read('physics/projectiles.js');
  const guard = src.indexOf('if (physics.quality.projectileLights)');
  const light = src.indexOf("addComponent('light'");
  assert.ok(guard > 0, 'no quality guard');
  assert.ok(light > guard, 'light built outside the guard');
  assert.match(read('game.js'), /this\.physics\.quality = this\.quality;/);
});
