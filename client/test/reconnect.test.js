// NetworkClient connection loss: a stream that ends, errors or is closed by the
// server must leave the 'connected' state, tell the game, and retry.
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { NetworkClient, RECONNECT_DELAY_MS } from '../src/network/webtransport.js';
import { MSG_DISCONNECT } from '../src/network/protocol.js';

// Minimal stand-in for the browser WebTransport: one bidirectional stream whose
// reads are fed by the test.
class FakeTransport {
  static instances = [];
  static failNext = false;
  constructor() {
    if (FakeTransport.failNext) {
      FakeTransport.failNext = false;
      throw new Error('refused');
    }
    this.closed = false;
    this.written = [];
    this.pending = null;
    this.ready = Promise.resolve();
    FakeTransport.instances.push(this);
  }
  close() { this.closed = true; }
  async createBidirectionalStream() {
    const reader = { read: () => new Promise((resolve, reject) => { this.pending = { resolve, reject }; }) };
    const writer = { write: async (msg) => { this.written.push(msg); }, close: async () => {} };
    return { readable: { getReader: () => reader }, writable: { getWriter: () => writer } };
  }
  end() { this.pending.resolve({ done: true }); }
  fail() { this.pending.reject(new Error('reset')); }
  feed(bytes) { this.pending.resolve({ done: false, value: Uint8Array.from(bytes) }); }
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

async function connected() {
  const client = new NetworkClient('localhost:4433');
  client.buildWtOptions = async () => ({});
  const statuses = [];
  const reasons = [];
  client.onStatus((s) => statuses.push(s));
  client.onDisconnect((r) => reasons.push(r));
  await client.connect('Tester');
  await settle();
  return { client, statuses, reasons, transport: FakeTransport.instances.at(-1) };
}

let errorLog;
beforeEach(() => {
  FakeTransport.instances = [];
  FakeTransport.failNext = false;
  globalThis.WebTransport = FakeTransport;
  mock.timers.enable({ apis: ['setTimeout'] });
  errorLog = mock.method(console, 'error', () => {});
});
afterEach(() => {
  mock.timers.reset();
  errorLog.mock.restore();
  delete globalThis.WebTransport;
});

test('connect reaches the connected state', async () => {
  const { client, statuses } = await connected();
  assert.equal(client.state, 'connected');
  assert.deepEqual(statuses, ['connecting', 'connected']);
});

for (const [name, lose, reason] of [
  ['a stream that ends', (t) => t.end(), 'Connection closed'],
  ['a stream that errors', (t) => t.fail(), 'Connection error'],
  ['a server DISCONNECT message', (t) => t.feed([0, 0, 0, 1, MSG_DISCONNECT]), 'Server disconnected'],
]) {
  test(`${name} tells the game once and starts reconnecting`, async () => {
    const { client, statuses, reasons, transport } = await connected();
    lose(transport);
    await settle();
    assert.equal(client.state, 'reconnecting');
    assert.deepEqual(reasons, [reason]);
    assert.equal(transport.closed, true);
    assert.equal(client.writer, null);
    assert.equal(client.ping, null);

    mock.timers.tick(RECONNECT_DELAY_MS);
    await settle();
    assert.equal(client.state, 'connected');
    assert.equal(FakeTransport.instances.length, 2);
    assert.deepEqual(statuses, ['connecting', 'connected', 'reconnecting', 'connecting', 'connected']);
    assert.deepEqual(reasons, [reason]);
  });
}

test('a reconnect keeps the nickname and drops the half-read frame of the old stream', async () => {
  const { client, transport } = await connected();
  transport.feed([0, 0, 0, 9, 16, 1, 2]);
  await settle();
  assert.equal(client._readBuf.length, 7);
  transport.end();
  await settle();
  mock.timers.tick(RECONNECT_DELAY_MS);
  await settle();
  assert.equal(client._readBuf.length, 0);
  const join = FakeTransport.instances[1].written[0];
  assert.equal(new TextDecoder().decode(join.slice(-6)), 'Tester');
});

test('a failed reconnect attempt is retried until one succeeds', async () => {
  const { client, transport } = await connected();
  transport.end();
  await settle();
  FakeTransport.failNext = true;
  mock.timers.tick(RECONNECT_DELAY_MS);
  await settle();
  assert.equal(client.state, 'reconnecting');
  mock.timers.tick(RECONNECT_DELAY_MS);
  await settle();
  assert.equal(client.state, 'connected');
});

test('disconnect() stops for good: no retry and no game callback from the old stream', async () => {
  const { client, reasons, transport } = await connected();
  client.disconnect();
  transport.end();
  await settle();
  mock.timers.tick(RECONNECT_DELAY_MS * 3);
  await settle();
  assert.equal(client.state, 'disconnected');
  assert.equal(transport.closed, true);
  assert.deepEqual(reasons, []);
  assert.equal(FakeTransport.instances.length, 1);
});

test('a late end of the old stream does not tear down the new connection', async () => {
  const { client, reasons, transport } = await connected();
  transport.fail();
  await settle();
  mock.timers.tick(RECONNECT_DELAY_MS);
  await settle();
  const fresh = FakeTransport.instances[1];
  client.connectionLost({}, 'stale');
  assert.equal(client.state, 'connected');
  assert.equal(fresh.closed, false);
  assert.equal(reasons.length, 1);
});
