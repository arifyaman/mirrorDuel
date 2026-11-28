// Minimal DOM stand-in for unit tests: just enough of an element for the DOM-built UI
// classes (nickname modal, help modal) to construct themselves under plain Node.
// Lives outside test/ so the Node test runner does not pick it up as a test file.

export function fakeElement(tag) {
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
    removeEventListener(type, fn) {
      listeners[type] = (listeners[type] || []).filter(f => f !== fn);
    },
    dispatch(type, event = {}) { (listeners[type] || []).forEach(fn => fn(event)); },
    focus() { this.focused = true; },
    blur() { this.focused = false; },
    select() {},
  };
}

// A fresh fake `document`; assign it to globalThis.document before importing a UI module.
export function fakeDocument() {
  return {
    getElementById: () => null,
    createElement: fakeElement,
    head: fakeElement('head'),
    body: fakeElement('body'),
  };
}
