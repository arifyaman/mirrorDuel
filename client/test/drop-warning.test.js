import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDropWarner, DROP_WARNING_INTERVAL_MS } from '../src/network/drop-warning.js';

function setup(intervalMs) {
  const messages = [];
  const note = createDropWarner('snapshot', (m) => messages.push(m), intervalMs);
  return { messages, note };
}

test('the first dropped frame is reported at once', () => {
  const { messages, note } = setup();
  note(5000);
  assert.deepEqual(messages, ['[WT] dropped 1 malformed snapshot frame']);
});

test('drops inside the interval are counted, not logged', () => {
  const { messages, note } = setup();
  note(0);
  for (let t = 16; t < DROP_WARNING_INTERVAL_MS; t += 16) note(t);
  assert.equal(messages.length, 1);
});

test('the next report after the interval carries the count since the last one', () => {
  const { messages, note } = setup(1000);
  note(0);
  note(300);
  note(600);
  note(1000);
  assert.deepEqual(messages, [
    '[WT] dropped 1 malformed snapshot frame',
    '[WT] dropped 3 malformed snapshot frames',
  ]);
});

test('a steady 60 Hz run of drops logs about once per second', () => {
  const { messages, note } = setup(1000);
  for (let i = 0; i < 300; i++) note(i * (1000 / 60));
  assert.ok(messages.length >= 5 && messages.length <= 6, `got ${messages.length}`);
});

test('a clock that jumps backward does not mute the warner for long', () => {
  const { messages, note } = setup(1000);
  note(100000);
  note(10);
  note(1010);
  assert.equal(messages.length, 2);
  assert.equal(messages[1], '[WT] dropped 2 malformed snapshot frames');
});
