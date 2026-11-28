import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleJump, TITLE_JUMP_MS } from '../src/game-title.js';

const rest = (r) => r.scale === 1 && r.y === 0;

test('title jump is at rest before, at and after its window', () => {
  const out = { scale: 9, y: 9 };
  assert.ok(rest(titleJump(0, out)));
  assert.ok(rest(titleJump(-5, out)));
  assert.ok(rest(titleJump(TITLE_JUMP_MS, out)));
  assert.ok(rest(titleJump(TITLE_JUMP_MS + 100, out)));
  assert.ok(rest(titleJump(NaN, out)));
  assert.deepEqual(out, { scale: 9, y: 9 }); // scratch untouched when at rest
});

test('title jump peaks at mid-way: 12% bigger, 6px up', () => {
  const out = { scale: 1, y: 0 };
  const r = titleJump(TITLE_JUMP_MS / 2, out);
  assert.equal(r, out); // reuses the scratch object, no allocation
  assert.ok(Math.abs(r.scale - 1.12) < 1e-9);
  assert.ok(Math.abs(r.y + 6) < 1e-9);
});

test('title jump is symmetric and stays within its peak', () => {
  const a = { ...titleJump(100, { scale: 1, y: 0 }) };
  const b = { ...titleJump(TITLE_JUMP_MS - 100, { scale: 1, y: 0 }) };
  assert.ok(Math.abs(a.scale - b.scale) < 1e-9);
  assert.ok(Math.abs(a.y - b.y) < 1e-9);
  assert.ok(a.scale > 1 && a.scale < 1.12);
  assert.ok(a.y < 0 && a.y > -6);
});

// --- DOM writes of the title (ROADMAP-FPS.md, item h2) ---

// Builds a GameTitle on a fake DOM whose two transform styles count their writes.
async function countedTitle({ reducedMotion = false } = {}) {
  const { fakeDocument, fakeElement } = await import('../test-helpers/fake-dom.js');
  const { GameTitle } = await import('../src/game-title.js');
  globalThis.document = fakeDocument();
  const win = fakeElement('window');
  win.innerWidth = 1000;
  win.innerHeight = 800;
  // reduced-motion.js looks the query list up once and keeps it, so every
  // test window hands out the same object and the tests flip its `matches`.
  win.matchMedia = () => motion;
  motion.matches = reducedMotion;
  globalThis.window = win;
  const title = new GameTitle();
  const writes = { container: 0, subtitle: 0 };
  const count = (el, key) => {
    let value = el.style.transform;
    el.style = {
      get transform() { return value; },
      set transform(v) { value = v; writes[key]++; },
    };
  };
  count(title.container, 'container');
  count(title.subtitle, 'subtitle');
  return { title, win, writes };
}

const motion = { matches: false };

test('an idle title writes its transforms once and then leaves the DOM alone', async () => {
  const { title, writes } = await countedTitle();
  title.update();
  assert.deepEqual(writes, { container: 1, subtitle: 1 });
  assert.equal(title.subtitle.style.transform, 'scale(1)');
  for (let i = 0; i < 100; i++) title.update();
  assert.deepEqual(writes, { container: 1, subtitle: 1 });
});

test('the title follows the mouse and the window size, one write per change', async () => {
  const { title, win, writes } = await countedTitle();
  title.update();
  const centred = title.container.style.transform;

  win.dispatch('mousemove', { clientX: 1000, clientY: 800 });
  title.update();
  title.update();
  assert.equal(writes.container, 2);
  assert.equal(writes.subtitle, 1); // the subtitle scale did not change
  const corner = title.container.style.transform;
  assert.notEqual(corner, centred);
  assert.match(corner, /translateX\(calc\(-50% \+ 12px\)\)/);
  assert.match(corner, /translateY\(6px\)/);
  assert.match(corner, /rotateX\(-2deg\)/);
  assert.match(corner, /rotateY\(3deg\)/);

  // A mousemove event that reports the same point is not a change.
  win.dispatch('mousemove', { clientX: 1000, clientY: 800 });
  title.update();
  assert.equal(writes.container, 2);

  // Twice the window: the same mouse point is now the centre.
  win.innerWidth = 2000;
  win.innerHeight = 1600;
  win.dispatch('resize');
  title.update();
  title.update();
  assert.equal(writes.container, 3);
  assert.match(title.container.style.transform, /translateX\(calc\(-50% \+ 0px\)\)/);
});

test('a jump writes every frame while it runs and ends back at rest', async (t) => {
  const { title, win, writes } = await countedTitle();
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  win.dispatch('mousemove', { clientX: 500, clientY: 400 }); // centre: no parallax
  title.update();
  title.triggerJump();
  now += TITLE_JUMP_MS / 2;
  title.update();
  assert.deepEqual(writes, { container: 2, subtitle: 2 });
  assert.match(title.container.style.transform, /translateY\(-6px\)/);
  assert.match(title.subtitle.style.transform, /^scale\(1\.12/);

  now += TITLE_JUMP_MS;
  title.update(); // the frame that ends the jump puts everything back
  assert.deepEqual(writes, { container: 3, subtitle: 3 });
  assert.equal(title.subtitle.style.transform, 'scale(1)');
  assert.match(title.container.style.transform, /translateY\(0px\)/);
  assert.equal(title.jumping, false);

  for (let i = 0; i < 10; i++) title.update();
  assert.deepEqual(writes, { container: 3, subtitle: 3 });
});

test('leaving reduced motion writes the parallax pose again', async () => {
  const { title, writes } = await countedTitle({ reducedMotion: true });
  title.update();
  title.update();
  assert.deepEqual(writes, { container: 1, subtitle: 1 });
  assert.equal(title.container.style.transform, 'translateX(-50%)');
  assert.equal(title.subtitle.style.transform, 'none');

  motion.matches = false;
  title.update();
  title.update();
  assert.deepEqual(writes, { container: 2, subtitle: 2 });
  assert.equal(title.subtitle.style.transform, 'scale(1)');
  assert.match(title.container.style.transform, /rotateX/);
});
