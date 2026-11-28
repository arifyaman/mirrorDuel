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
  modal.show(payload => names.push(payload.name));
  modal.input.value = 'Ada';
  modal.submitBtn.dispatch('click');
  modal.submitBtn.dispatch('click');
  assert.deepEqual(names, ['Ada']);
  assert.equal(modal.submitBtn.focused, false);
});

test('an empty name shows the error and marks the field invalid, typing clears it', () => {
  const modal = new NicknameModal(null);
  const names = [];
  modal.show(payload => names.push(payload.name));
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

test('the pre-join controls start from the URL switches', () => {
  globalThis.window.location = { search: '?quality=low&perf=1' };
  const modal = new NicknameModal(null);
  modal.show(() => {});
  assert.equal(modal._quality, 'low');
  assert.equal(modal.perfToggle.checked, true);
});

test('the pre-join controls default to high quality with the overlay off', () => {
  globalThis.window.location = { search: '' };
  const modal = new NicknameModal(null);
  modal.show(() => {});
  assert.equal(modal._quality, 'high');
  assert.equal(modal.perfToggle.checked, false);
});

test('the payload carries the chosen pre-join parameters', () => {
  const modal = new NicknameModal(null);
  const payloads = [];
  modal.show(payload => payloads.push(payload));
  modal.input.value = 'Ada';
  const lowBtn = modal.qualityButtons[0];
  lowBtn.dispatch('click');
  modal.perfToggle.checked = true;
  modal.submitBtn.dispatch('click');
  assert.deepEqual(payloads, [{ name: 'Ada', quality: 'low', perf: true }]);
});

test('an unknown quality falls back to the default', () => {
  const modal = new NicknameModal(null);
  const payloads = [];
  modal.show(payload => payloads.push(payload));
  modal.input.value = 'Ada';
  modal._quality = 'ultra';
  modal.submitBtn.dispatch('click');
  assert.equal(payloads[0].quality, 'high');
});

test('a second show resets the pre-join controls to the URL defaults', () => {
  globalThis.window.location = { search: '?quality=medium' };
  const modal = new NicknameModal(null);
  modal.show(() => {});
  modal._selectQuality('low');
  modal.perfToggle.checked = true;
  modal.show(() => {});
  assert.equal(modal._quality, 'medium');
  assert.equal(modal.perfToggle.checked, false);
});

test('the selected button is marked, the description updates and one button keeps Tab', () => {
  const modal = new NicknameModal(null);
  modal.show(() => {});
  modal._selectQuality('medium');
  const [lowBtn, mediumBtn, highBtn] = modal.qualityButtons;
  assert.equal(mediumBtn.getAttribute('aria-checked'), 'true');
  assert.equal(lowBtn.getAttribute('aria-checked'), 'false');
  assert.equal(highBtn.getAttribute('aria-checked'), 'false');
  assert.equal(mediumBtn.tabIndex, 0);
  assert.equal(lowBtn.tabIndex, -1);
  assert.match(modal.qualityDesc.textContent, /TAA/);
  assert.match(modal.qualityDesc.textContent, /no bloom/);
});

test('arrow keys move the selection between presets', () => {
  const modal = new NicknameModal(null);
  modal.show(() => {});
  modal._selectQuality('medium');
  const event = { key: 'ArrowRight', preventDefault() { this.prevented = true; }, prevented: false };
  modal.qualityButtons[1].dispatch('keydown', event);
  assert.equal(modal._quality, 'high');
  assert.equal(event.prevented, true);

  const back = { key: 'ArrowLeft', preventDefault() { this.prevented = true; }, prevented: false };
  modal.qualityButtons[2].dispatch('keydown', back);
  assert.equal(modal._quality, 'medium');
});
