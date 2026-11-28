import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDocument, fakeElement } from '../test-helpers/fake-dom.js';

let NicknameModal;

beforeEach(async () => {
  globalThis.document = fakeDocument();
  globalThis.window = fakeElement('window');
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  globalThis.requestAnimationFrame = fn => fn();
  ({ NicknameModal } = await import('../src/nickname-modal.js'));
});

test('the nickname field and its hint are announced to a screen reader', () => {
  const modal = new NicknameModal(null);
  assert.equal(modal.input.getAttribute('aria-label'), 'Nickname');
  assert.equal(modal.input.getAttribute('aria-describedby'), modal.hint.id);
  assert.ok(modal.hint.id);
  // The panel is the backdrop's only child; the modal itself keeps no reference to it.
  const [panel] = modal.backdrop.children;
  assert.equal(panel.getAttribute('role'), 'dialog');
  // The length hint is in place, without an error, before the modal is first shown.
  assert.match(modal.hint.textContent, /^Max \d+ characters$/);
  assert.equal(modal.input.getAttribute('aria-invalid'), null);
});

test('the join control is a real button', () => {
  const modal = new NicknameModal(null);
  assert.equal(modal.submitBtn.tagName, 'BUTTON');
  assert.equal(modal.submitBtn.type, 'button');
});

test('a second activation while the modal closes does not submit twice', () => {
  const modal = new NicknameModal(null);
  const names = [];
  modal.show(name => names.push(name));
  modal.input.value = 'Ada';
  modal.submitBtn.dispatch('click');
  modal.submitBtn.dispatch('click');
  assert.deepEqual(names, ['Ada']);
  assert.equal(modal.submitBtn.focused, false);
});

test('an empty name shows the error and marks the field invalid, typing clears it', () => {
  const modal = new NicknameModal(null);
  const names = [];
  modal.show(name => names.push(name));
  modal.input.value = '   ';
  modal.submitBtn.dispatch('click');
  assert.deepEqual(names, []);
  assert.equal(modal.hint.textContent, 'Please enter a name');
  assert.equal(modal.input.getAttribute('aria-invalid'), 'true');

  modal.input.value = 'A';
  modal.input.dispatch('input', {});
  assert.equal(modal.hint.textContent, 'Max 12 characters');
  assert.equal(modal.input.getAttribute('aria-invalid'), null);
});

test('reopening the modal after an error starts with the plain hint', () => {
  const modal = new NicknameModal(null);
  modal.show(() => {});
  modal.input.value = '';
  modal.submitBtn.dispatch('click');
  modal.show(() => {});
  assert.equal(modal.hint.textContent, 'Max 12 characters');
  assert.equal(modal.input.getAttribute('aria-invalid'), null);
});

function pressTab(shiftKey = false) {
  const event = { key: 'Tab', shiftKey, prevented: false, preventDefault() { this.prevented = true; } };
  globalThis.window.dispatch('keydown', event);
  return event;
}

test('Tab wraps between the name field and the join button while the modal is open', () => {
  const modal = new NicknameModal(null);
  modal.show(() => {});

  globalThis.document.activeElement = modal.submitBtn;
  assert.equal(pressTab().prevented, true);
  assert.equal(modal.input.focused, true);

  globalThis.document.activeElement = modal.input;
  assert.equal(pressTab(true).prevented, true);
  assert.equal(modal.submitBtn.focused, true);

  // Inside the dialog the browser's own Tab order is left alone.
  assert.equal(pressTab().prevented, false);
});

test('Tab is not touched once the nickname modal is closed or destroyed', () => {
  const modal = new NicknameModal(null);
  globalThis.document.activeElement = null;
  assert.equal(pressTab().prevented, false);

  modal.show(() => {});
  modal.destroy();
  assert.equal(pressTab().prevented, false);
});

test('the page behind is inert while the modal is open and restored after joining', () => {
  const page = fakeElement('canvas');
  globalThis.document.body.appendChild(page);
  const modal = new NicknameModal(null);

  modal.show(() => {});
  modal.show(() => {}); // shown again while open: still released by one close
  assert.equal(page.inert, true);
  assert.ok(!modal.backdrop.inert);

  modal.input.value = 'Ada';
  modal.submitBtn.dispatch('click');
  assert.equal(page.inert, false);
});
