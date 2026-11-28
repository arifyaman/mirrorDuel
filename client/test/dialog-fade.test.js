import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDialogFade, DIALOG_FADE_MS, DIALOG_FADE_CSS } from '../src/dialog-fade.js';

function fakeBackdrop() {
  const classes = new Set();
  return {
    style: { display: 'none' },
    offsetHeight: 0,
    classes,
    classList: { add: c => classes.add(c), remove: c => classes.delete(c) },
  };
}

/** Timers that only fire when the test says so. */
function fakeTimers() {
  let nextId = 1;
  const pending = new Map();
  return {
    pending,
    setTimeout(fn, ms) { pending.set(nextId, { fn, ms }); return nextId++; },
    clearTimeout(id) { pending.delete(id); },
    runAll() {
      const due = [...pending.values()];
      pending.clear();
      for (const t of due) t.fn();
    },
  };
}

test('the CSS time and the hide delay are the same length', () => {
  assert.equal(DIALOG_FADE_CSS, `${DIALOG_FADE_MS / 1000}s`);
  assert.equal(DIALOG_FADE_MS, 200);
});

test('show makes the backdrop visible at once', () => {
  const backdrop = fakeBackdrop();
  const fade = createDialogFade(backdrop, fakeTimers());
  fade.show();
  assert.equal(backdrop.style.display, 'flex');
  assert.equal(backdrop.classes.has('visible'), true);
});

test('hide starts the fade and removes the backdrop from layout after the fade length', () => {
  const backdrop = fakeBackdrop();
  const timers = fakeTimers();
  const fade = createDialogFade(backdrop, timers);
  fade.show();
  fade.hide();
  assert.equal(backdrop.classes.has('visible'), false);
  assert.equal(backdrop.style.display, 'flex');
  assert.deepEqual([...timers.pending.values()].map(t => t.ms), [DIALOG_FADE_MS]);
  timers.runAll();
  assert.equal(backdrop.style.display, 'none');
});

test('reopening during the fade-out drops the pending hide', () => {
  const backdrop = fakeBackdrop();
  const timers = fakeTimers();
  const fade = createDialogFade(backdrop, timers);
  fade.show();
  fade.hide();
  fade.show();
  assert.equal(timers.pending.size, 0);
  timers.runAll();
  assert.equal(backdrop.style.display, 'flex');
  assert.equal(backdrop.classes.has('visible'), true);
});

test('a close, reopen and close again leaves one hide, timed from the last close', () => {
  const backdrop = fakeBackdrop();
  const timers = fakeTimers();
  const fade = createDialogFade(backdrop, timers);
  fade.show();
  fade.hide();
  fade.show();
  fade.hide();
  assert.equal(timers.pending.size, 1);
});

test('cancel stops a pending hide and is safe with nothing pending', () => {
  const backdrop = fakeBackdrop();
  const timers = fakeTimers();
  const fade = createDialogFade(backdrop, timers);
  fade.cancel();
  fade.show();
  fade.hide();
  fade.cancel();
  assert.equal(timers.pending.size, 0);
  assert.equal(backdrop.style.display, 'flex');
});

test('both dialogs take their fade from the shared helper and keep no timer of their own', () => {
  for (const file of ['help-modal.js', 'nickname-modal.js']) {
    const src = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    assert.match(src, /createDialogFade\(backdrop\)/, file);
    assert.doesNotMatch(src, /setTimeout/, file);
    assert.match(src, /transition: opacity \$\{DIALOG_FADE_CSS\}/, file);
    assert.match(src, /transition: transform \$\{DIALOG_FADE_CSS\}/, file);
    assert.match(src, /this\._fade\.cancel\(\);/, file);
  }
});
