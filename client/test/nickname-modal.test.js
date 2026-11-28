import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Minimal DOM stand-in: just enough of an element for NicknameModal to build itself.
function fakeElement(tag) {
  const listeners = {};
  const attrs = {};
  return {
    tagName: tag.toUpperCase(),
    style: {},
    children: [],
    value: '',
    textContent: '',
    offsetWidth: 0,
    offsetHeight: 0,
    classList: { add() {}, remove() {} },
    appendChild(child) { this.children.push(child); child.parentNode = this; },
    removeChild() {},
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) { return name in attrs ? attrs[name] : null; },
    removeAttribute(name) { delete attrs[name]; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    dispatch(type, event = {}) { (listeners[type] || []).forEach(fn => fn(event)); },
    focus() { this.focused = true; },
    blur() { this.focused = false; },
    select() {},
  };
}

let NicknameModal;

beforeEach(async () => {
  globalThis.document = {
    getElementById: () => null,
    createElement: fakeElement,
    head: fakeElement('head'),
    body: fakeElement('body'),
  };
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  globalThis.requestAnimationFrame = fn => fn();
  ({ NicknameModal } = await import('../src/nickname-modal.js'));
});

test('the nickname field and its hint are announced to a screen reader', () => {
  const modal = new NicknameModal(null);
  assert.equal(modal.input.getAttribute('aria-label'), 'Nickname');
  assert.equal(modal.input.getAttribute('aria-describedby'), modal.hint.id);
  assert.ok(modal.hint.id);
  assert.equal(modal.panel.getAttribute('role'), 'dialog');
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
