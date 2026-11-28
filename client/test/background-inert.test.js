import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inertBackground } from '../src/background-inert.js';

const el = (tagName, inert = false) => ({ tagName, inert });

test('every sibling of the dialog becomes inert, the dialog itself does not', () => {
  const canvas = el('CANVAS');
  const hud = el('DIV');
  const dialog = el('DIV');
  inertBackground(dialog, { children: [canvas, dialog, hud] });
  assert.equal(canvas.inert, true);
  assert.equal(hud.inert, true);
  assert.equal(dialog.inert, false);
});

test('release restores the siblings, and a second release is harmless', () => {
  const canvas = el('CANVAS');
  const dialog = el('DIV');
  const release = inertBackground(dialog, { children: [canvas, dialog] });
  release();
  assert.equal(canvas.inert, false);
  canvas.inert = true; // marked by someone else afterwards
  release();
  assert.equal(canvas.inert, true);
});

test('script and style elements are left alone', () => {
  const script = el('SCRIPT');
  const style = el('STYLE');
  inertBackground(el('DIV'), { children: [script, style] });
  assert.equal(script.inert, false);
  assert.equal(style.inert, false);
});

test('overlapping dialogs release only what each of them marked', () => {
  const canvas = el('CANVAS');
  const first = el('DIV');
  const second = el('DIV');
  const body = { children: [canvas, first, second] };

  const releaseFirst = inertBackground(first, body);
  const releaseSecond = inertBackground(second, body);
  assert.equal(first.inert, true);

  releaseSecond();
  assert.equal(first.inert, false);
  assert.equal(canvas.inert, true); // still held by the first dialog
  assert.equal(second.inert, true);

  releaseFirst();
  assert.equal(canvas.inert, false);
  assert.equal(second.inert, false);
});

test('a container that changes while the dialog is open still releases the marked elements', () => {
  const canvas = el('CANVAS');
  const dialog = el('DIV');
  const body = { children: [canvas, dialog] };
  const release = inertBackground(dialog, body);
  const late = el('DIV');
  body.children.push(late);
  release();
  assert.equal(canvas.inert, false);
  assert.equal(late.inert, false);
});
