// The stream framing reads frames in place: no copy per chunk or per frame in
// the usual case, and the same frames out as before for chunks that are split
// or joined in any way.
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { FRAME_HEADER_BYTES, joinPending, frameSizeAt, restAfter } from '../src/network/frame-reader.js';
import { NetworkClient } from '../src/network/webtransport.js';
import { MSG_STATE_SNAPSHOT, MSG_PONG, MSG_DISCONNECT } from '../src/network/protocol.js';

function frame(msgType, payload) {
  const len = 1 + payload.length;
  return [(len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff, msgType, ...payload];
}

test('joinPending hands the chunk itself back when nothing is pending', () => {
  const chunk = Uint8Array.from([1, 2, 3]);
  assert.equal(joinPending(new Uint8Array(0), chunk), chunk);
});

test('joinPending puts the pending bytes in front of the chunk', () => {
  const joined = joinPending(Uint8Array.from([9, 8]), Uint8Array.from([1, 2, 3]));
  assert.deepEqual([...joined], [9, 8, 1, 2, 3]);
});

test('frameSizeAt gives the whole frame size, or 0 while the frame is incomplete', () => {
  const buf = Uint8Array.from([...frame(7, [1, 2, 3]), ...frame(8, [])]);
  assert.equal(FRAME_HEADER_BYTES, 5);
  assert.equal(frameSizeAt(buf, 0), 8);
  assert.equal(frameSizeAt(buf, 8), 5);
  assert.equal(frameSizeAt(buf, 13), 0);
  assert.equal(frameSizeAt(buf.subarray(0, 7), 0), 0);
  assert.equal(frameSizeAt(buf.subarray(0, 4), 0), 0);
  assert.equal(frameSizeAt(new Uint8Array(0), 0), 0);
});

test('frameSizeAt reads the length as unsigned: a corrupt prefix never moves backwards', () => {
  const buf = Uint8Array.from([0xff, 0xff, 0xff, 0xf0, 1, 2, 3, 4, 5, 6]);
  assert.equal(frameSizeAt(buf, 0), 0);
});

test('restAfter keeps a copy of the tail and allocates nothing when all was consumed', () => {
  const buf = Uint8Array.from([1, 2, 3, 4]);
  const rest = restAfter(buf, 3);
  assert.deepEqual([...rest], [4]);
  assert.notEqual(rest.buffer, buf.buffer);
  assert.equal(restAfter(buf, 4).length, 0);
  assert.equal(restAfter(buf, 4), restAfter(Uint8Array.from([1]), 1));
});

// The client's read loop on a fake stream, as in reconnect.test.js.
class FakeTransport {
  static last = null;
  constructor() {
    this.pending = null;
    this.ready = Promise.resolve();
    FakeTransport.last = this;
  }
  close() {}
  async createBidirectionalStream() {
    const reader = { read: () => new Promise((resolve) => { this.pending = resolve; }) };
    const writer = { write: async () => {}, close: async () => {} };
    return { readable: { getReader: () => reader }, writable: { getWriter: () => writer } };
  }
  feed(chunk) { this.pending({ done: false, value: chunk }); }
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

// A client whose three frame handlers record what they are given.
async function listening() {
  const client = new NetworkClient('localhost:4433');
  client.buildWtOptions = async () => ({});
  const seen = [];
  const note = (type) => (payload) => seen.push({ type, bytes: [...payload], buffer: payload.buffer });
  client.handleSnapshot = note(MSG_STATE_SNAPSHOT);
  client.handlePong = note(MSG_PONG);
  await client.connect('Tester');
  await settle();
  return { client, seen, transport: FakeTransport.last };
}

let errorLog;
beforeEach(() => {
  globalThis.WebTransport = FakeTransport;
  mock.timers.enable({ apis: ['setTimeout'] });
  errorLog = mock.method(console, 'error', () => {});
});
afterEach(() => {
  mock.timers.reset();
  errorLog.mock.restore();
  delete globalThis.WebTransport;
});

test('a chunk of whole frames is parsed in place: payloads are views, nothing is left pending', async () => {
  const { client, seen, transport } = await listening();
  const empty = client._readBuf;
  const chunk = Uint8Array.from([...frame(MSG_STATE_SNAPSHOT, [1, 2, 3]), ...frame(MSG_PONG, [4, 5])]);
  transport.feed(chunk);
  await settle();
  assert.deepEqual(seen.map((s) => [s.type, s.bytes]), [[MSG_STATE_SNAPSHOT, [1, 2, 3]], [MSG_PONG, [4, 5]]]);
  for (const s of seen) assert.equal(s.buffer, chunk.buffer);
  assert.equal(client._readBuf.length, 0);

  // The steady state of a match: one snapshot per chunk. The pending buffer
  // stays the same empty array from chunk to chunk.
  const idle = client._readBuf;
  assert.equal(idle.length, empty.length);
  for (let i = 0; i < 5; i++) {
    transport.feed(Uint8Array.from(frame(MSG_STATE_SNAPSHOT, [i])));
    await settle();
    assert.equal(client._readBuf, idle);
  }
  assert.equal(seen.length, 7);
});

test('any split of the stream into chunks gives the same frames', async () => {
  const stream = [
    ...frame(MSG_STATE_SNAPSHOT, [1, 2, 3, 4, 5, 6, 7]),
    ...frame(MSG_PONG, []),
    ...frame(MSG_STATE_SNAPSHOT, [8]),
    ...frame(MSG_PONG, [9, 10, 11, 12]),
  ];
  const expected = [
    [MSG_STATE_SNAPSHOT, [1, 2, 3, 4, 5, 6, 7]],
    [MSG_PONG, []],
    [MSG_STATE_SNAPSHOT, [8]],
    [MSG_PONG, [9, 10, 11, 12]],
  ];
  for (const step of [1, 2, 3, 4, 5, 6, 7, 11, 13, stream.length]) {
    const { client, seen, transport } = await listening();
    for (let i = 0; i < stream.length; i += step) {
      transport.feed(Uint8Array.from(stream.slice(i, i + step)));
      await settle();
    }
    assert.deepEqual(seen.map((s) => [s.type, s.bytes]), expected, `chunks of ${step}`);
    assert.equal(client._readBuf.length, 0, `chunks of ${step}`);
  }
});

test('the tail of a chunk that ends inside a frame is kept as a copy, not as a view of the chunk', async () => {
  const { client, seen, transport } = await listening();
  const chunk = Uint8Array.from([...frame(MSG_PONG, [1]), 0, 0, 0, 9, MSG_STATE_SNAPSHOT, 7]);
  transport.feed(chunk);
  await settle();
  assert.equal(seen.length, 1);
  assert.deepEqual([...client._readBuf], [0, 0, 0, 9, MSG_STATE_SNAPSHOT, 7]);
  assert.notEqual(client._readBuf.buffer, chunk.buffer);
});

test('frames after a DISCONNECT in the same chunk are not delivered', async () => {
  const { seen, transport } = await listening();
  transport.feed(Uint8Array.from([
    ...frame(MSG_PONG, [1]),
    ...frame(MSG_DISCONNECT, []),
    ...frame(MSG_STATE_SNAPSHOT, [2]),
  ]));
  await settle();
  assert.deepEqual(seen.map((s) => s.type), [MSG_PONG]);
});

test('a handler that disconnects ends the delivery of the rest of the chunk', async () => {
  const { client, seen, transport } = await listening();
  const note = client.handlePong;
  client.handlePong = (payload) => { note(payload); client.disconnect(); };
  transport.feed(Uint8Array.from([...frame(MSG_PONG, [1]), ...frame(MSG_STATE_SNAPSHOT, [2])]));
  await settle();
  assert.deepEqual(seen.map((s) => s.type), [MSG_PONG]);
  assert.equal(client.state, 'disconnected');
});

test('only the newest input of a send interval is sent, from one reused record', async () => {
  const { client } = await listening();
  const sent = [];
  client.writer = { write: async (msg) => { sent.push([...msg]); }, close: async () => {} };
  const record = client._latestInput;
  client.update(0.004, 1, 0, 0.5, 0.25, 0);
  client.update(0.004, 0, 1, 1.5, 2.5, 8);
  assert.equal(sent.length, 0);
  client.update(0.010, -1, 1, 3, 4, 3);
  await settle();
  assert.equal(client._latestInput, record);
  const inputs = sent.filter((m) => m[4] === 2);
  assert.equal(inputs.length, 1);
  const dv = new DataView(Uint8Array.from(inputs[0]).buffer, 5);
  assert.equal(dv.getUint16(0, true), client.tick);
  assert.equal(dv.getInt8(2), -1);
  assert.equal(dv.getInt8(3), 1);
  assert.equal(dv.getFloat32(4, true), 3);
  assert.equal(dv.getFloat32(8, true), 4);
  assert.equal(dv.getUint8(12), 3);

  // Nothing new since the last send: a flush sends nothing.
  await client.flushInputs();
  assert.equal(sent.filter((m) => m[4] === 2).length, 1);
});
