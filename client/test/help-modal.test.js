import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDocument, fakeElement } from '../test-helpers/fake-dom.js';

let HelpModal;

function fakeAudio() {
  return { clicks: 0, playUiClick() { this.clicks++; } };
}

beforeEach(async () => {
  globalThis.document = fakeDocument();
  globalThis.window = fakeElement('window');
  ({ HelpModal } = await import('../src/help-modal.js'));
});

test('the help button and the close control are real, labelled buttons', () => {
  const modal = new HelpModal(null);
  for (const btn of [modal.button, modal.closeBtn]) {
    assert.equal(btn.tagName, 'BUTTON');
    assert.equal(btn.type, 'button');
    assert.ok(btn.getAttribute('aria-label'));
  }
});

test('the help panel is a dialog labelled by its heading', () => {
  const modal = new HelpModal(null);
  // The panel is the backdrop's only child; the modal itself keeps no reference to it.
  const [panel] = modal.backdrop.children;
  assert.equal(panel.getAttribute('role'), 'dialog');
  assert.equal(panel.getAttribute('aria-modal'), 'true');
  const headingId = panel.getAttribute('aria-labelledby');
  assert.ok(panel.children.some(child => child.id === headingId));
});

test('opening moves focus to the close button, closing drops focus from both buttons', () => {
  const modal = new HelpModal(null);
  modal.button.focus();
  modal.button.dispatch('click');
  assert.equal(modal.isOpen, true);
  assert.equal(modal.closeBtn.focused, true);

  modal.closeBtn.dispatch('click');
  assert.equal(modal.isOpen, false);
  assert.equal(modal.closeBtn.focused, false);
  assert.equal(modal.button.focused, false);
});

test('Escape closes an open help, and does nothing when it is closed', () => {
  const audio = fakeAudio();
  const modal = new HelpModal(audio);
  globalThis.window.dispatch('keydown', { key: 'Escape' });
  assert.equal(audio.clicks, 0);

  modal.open();
  globalThis.window.dispatch('keydown', { key: 'Escape' });
  assert.equal(modal.isOpen, false);
  assert.equal(audio.clicks, 2);
});

test('a repeated open or close plays the click only once', () => {
  const audio = fakeAudio();
  const modal = new HelpModal(audio);
  modal.open();
  modal.open();
  assert.equal(audio.clicks, 1);
  modal.close();
  modal.close();
  assert.equal(audio.clicks, 2);
});

test('Tab stays on the close button while the help is open, and is left alone when it is closed', () => {
  const modal = new HelpModal(null);
  const press = () => {
    const event = { key: 'Tab', prevented: false, preventDefault() { this.prevented = true; } };
    globalThis.window.dispatch('keydown', event);
    return event;
  };
  assert.equal(press().prevented, false);

  modal.open();
  modal.closeBtn.focused = false;
  globalThis.document.activeElement = modal.button;
  assert.equal(press().prevented, true);
  assert.equal(modal.closeBtn.focused, true);

  modal.close();
  assert.equal(press().prevented, false);
});

test('the page behind is inert while the help is open and restored on close', () => {
  const page = fakeElement('canvas');
  globalThis.document.body.appendChild(page);
  const modal = new HelpModal(null);

  modal.open();
  assert.equal(page.inert, true);
  assert.equal(modal.button.inert, true);
  assert.ok(!modal.backdrop.inert);

  modal.close();
  assert.equal(page.inert, false);
  assert.equal(modal.button.inert, false);
});
