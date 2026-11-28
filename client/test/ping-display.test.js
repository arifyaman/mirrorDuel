import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pingMs, pingColor, PingReadout,
  PING_COLOR_GOOD, PING_COLOR_OK, PING_COLOR_BAD, PING_COLOR_UNKNOWN,
} from '../src/ping-display.js';

function fakeEl() {
  const el = { writes: 0, style: {}, _text: '' };
  Object.defineProperty(el, 'textContent', {
    get() { return this._text; },
    set(v) { this._text = v; this.writes++; },
  });
  return el;
}

test('pingMs rounds and reports -1 when there is no measurement', () => {
  assert.equal(pingMs(41.6, true), 42);
  assert.equal(pingMs(0, true), 0);
  assert.equal(pingMs(null, true), -1);
  assert.equal(pingMs(undefined, true), -1);
  assert.equal(pingMs(NaN, true), -1);
  assert.equal(pingMs(30, false), -1);
  assert.equal(pingMs(-0.4, true), 0);
});

test('pingColor follows the 60ms / 120ms bands', () => {
  assert.equal(pingColor(-1), PING_COLOR_UNKNOWN);
  assert.equal(pingColor(0), PING_COLOR_GOOD);
  assert.equal(pingColor(60), PING_COLOR_GOOD);
  assert.equal(pingColor(61), PING_COLOR_OK);
  assert.equal(pingColor(120), PING_COLOR_OK);
  assert.equal(pingColor(121), PING_COLOR_BAD);
});

test('readout shows "--" in grey while disconnected', () => {
  const el = fakeEl();
  const r = new PingReadout(el);
  r.set(null, false);
  assert.equal(el.textContent, '--');
  assert.equal(el.style.color, PING_COLOR_UNKNOWN);
});

test('readout formats the value and colour', () => {
  const el = fakeEl();
  const r = new PingReadout(el);
  r.set(84.2, true);
  assert.equal(el.textContent, '84ms');
  assert.equal(el.style.color, PING_COLOR_OK);
});

test('readout only writes to the DOM when the rounded value changes', () => {
  const el = fakeEl();
  const r = new PingReadout(el);
  assert.equal(r.set(40.1, true), true);
  assert.equal(r.set(40.3, true), false);
  assert.equal(r.set(39.9, true), false);
  assert.equal(el.writes, 1);
  assert.equal(r.set(41, true), true);
  assert.equal(el.writes, 2);
  // Dropping the connection and coming back with the same value must redraw both times.
  assert.equal(r.set(41, false), true);
  assert.equal(el.textContent, '--');
  assert.equal(r.set(41, true), true);
  assert.equal(el.textContent, '41ms');
});

test('opponent readout uses its prefix and an empty unknown text', () => {
  const el = fakeEl();
  const r = new PingReadout(el, 'opp: ', '');
  r.set(null, true);
  assert.equal(el.textContent, '');
  r.set(130, true);
  assert.equal(el.textContent, 'opp: 130ms');
  assert.equal(el.style.color, PING_COLOR_BAD);
});

test('a missing element is tolerated', () => {
  const r = new PingReadout(null);
  assert.equal(r.set(10, true), false);
});
