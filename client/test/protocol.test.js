import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MSG_JOIN_ROOM, MSG_PLAYER_INPUT, MSG_PING, MSG_STATE_SNAPSHOT, MSG_ROOM_CREATED, MSG_PONG, MSG_DISCONNECT,
  EVENT_SLASH, EVENT_PERFECT_BLOCK, EVENT_SHIELD_BLOCK,
  INPUT_FLAG_FIRE, INPUT_FLAG_DASH, INPUT_FLAG_SHIELD, INPUT_FLAG_SLASH, INPUT_SIZE,
  encodeJoinRoom, encodePing, decodePong, encodePlayerInput, decodeStateSnapshot, decodeRoomCreated,
} from '../src/network/protocol.js';

// These tests use the same byte layouts that the server pins in
// server/internal/network/protocol_test.go, so both ends are held to one format.

const PLAYER_BYTES = 37;
const PROJECTILE_BYTES = 32;
const EVENT_BYTES = 14; // type byte + 13-byte positional payload

// Small little-endian writer for building server-shaped payloads.
class Writer {
  constructor(size) {
    this.buf = new Uint8Array(size);
    this.dv = new DataView(this.buf.buffer);
    this.off = 0;
  }
  u8(v) { this.dv.setUint8(this.off, v); this.off += 1; return this; }
  u16(v) { this.dv.setUint16(this.off, v, true); this.off += 2; return this; }
  f32(...vals) {
    for (const v of vals) { this.dv.setFloat32(this.off, v, true); this.off += 4; }
    return this;
  }
}

const f32 = Math.fround;

test('message, event and input flag values match the server', () => {
  assert.deepEqual(
    [MSG_JOIN_ROOM, MSG_PLAYER_INPUT, MSG_PING, MSG_STATE_SNAPSHOT, MSG_ROOM_CREATED, MSG_PONG, MSG_DISCONNECT],
    [1, 2, 3, 16, 17, 18, 255],
  );
  assert.deepEqual([EVENT_SLASH, EVENT_PERFECT_BLOCK, EVENT_SHIELD_BLOCK], [1, 2, 3]);
  assert.deepEqual([INPUT_FLAG_FIRE, INPUT_FLAG_DASH, INPUT_FLAG_SHIELD, INPUT_FLAG_SLASH], [0x01, 0x02, 0x04, 0x08]);
  assert.equal(INPUT_SIZE, 13);
});

test('encodePlayerInput writes the 13-byte layout the server decodes', () => {
  // Same values as the server's TestDecodePlayerInput.
  const buf = encodePlayerInput(0xFFFE, -1, 1, -7.25, 3.5, 0x0F);
  assert.equal(buf.length, 13);
  const dv = new DataView(buf.buffer);
  assert.equal(dv.getUint16(0, true), 0xFFFE);
  assert.equal(buf[2], 0xFF); // -1 as i8
  assert.equal(buf[3], 0x01);
  assert.equal(dv.getFloat32(4, true), -7.25);
  assert.equal(dv.getFloat32(8, true), 3.5);
  assert.equal(buf[12], 0x0F);
});

test('encodeJoinRoom length-prefixes the UTF-8 bytes, not the character count', () => {
  assert.deepEqual([...encodeJoinRoom('')], [0]);
  assert.deepEqual([...encodeJoinRoom('Bob')], [3, 0x42, 0x6f, 0x62]);
  const multi = encodeJoinRoom('Ayşe'); // ş is two bytes
  assert.equal(multi[0], 5);
  assert.equal(multi.length, 6);
});

test('encodePing writes timestamp f64 then last ping f32, -1 when unknown', () => {
  const buf = encodePing(123456.789, 42.5);
  assert.equal(buf.length, 12);
  const dv = new DataView(buf.buffer);
  assert.equal(dv.getFloat64(0, true), 123456.789);
  assert.equal(dv.getFloat32(8, true), 42.5);
  assert.equal(new DataView(encodePing(1).buffer).getFloat32(8, true), -1);
});

test('decodePong reads the echoed timestamp and the optional opponent ping', () => {
  assert.equal(decodePong(new Uint8Array(7)), null);

  const short = new Uint8Array(8);
  new DataView(short.buffer).setFloat64(0, 1000.25, true);
  assert.deepEqual(decodePong(short), { sentAt: 1000.25, opponentPing: null });

  const full = new Uint8Array(12);
  const dv = new DataView(full.buffer);
  dv.setFloat64(0, 1000.25, true);
  dv.setFloat32(8, 37.5, true);
  assert.deepEqual(decodePong(full), { sentAt: 1000.25, opponentPing: 37.5 });
});

test('decodeStateSnapshot rejects a payload shorter than an empty snapshot header', () => {
  assert.equal(decodeStateSnapshot(new Uint8Array(3)), null);
});

test('decodeStateSnapshot reads the empty snapshot the server encodes', () => {
  // Server TestEncodeStateSnapshotEmpty: tick 0x1234, no players, projectiles or events.
  const snap = decodeStateSnapshot(new Uint8Array([0x34, 0x12, 0, 0, 0]));
  assert.deepEqual(snap, { tick: 0x1234, players: [], projectiles: [], events: [] });
});

test('decodeStateSnapshot reads players, projectiles and events in wire order', () => {
  const size = 2 + 1 + 2 * PLAYER_BYTES + 1 + PROJECTILE_BYTES + 1 + 3 * EVENT_BYTES;
  const w = new Writer(size);
  w.u16(0xFFFF);
  w.u8(2);
  // id, x, y, z, angle, cooldown, health, dashCooldown, shieldCooldown, slashCooldown
  w.u8(1).f32(-2, -0.2, 0.5, 1.5, 3, 100, 7, 6.5, 0.5);
  w.u8(2).f32(2, -0.2, -0.5, -1.5, 0, 57.75, 0, 0, 0.25);
  w.u8(1);
  // id, spawnTick, startX, y, startZ, dirX, dirZ, speed, maxReach, ownerId
  w.u8(9).u16(0xBEEF).f32(1, -0.2, 3, 0.6, -0.8, 13.5, 8).u8(2);
  w.u8(3);
  w.u8(EVENT_SLASH).u8(1).f32(-2, 0.5, 1.5);
  w.u8(EVENT_PERFECT_BLOCK).u8(2).f32(2, -0.5, -1.5);
  w.u8(EVENT_SHIELD_BLOCK).u8(2).f32(4, 5, 6);
  assert.equal(w.off, size);

  const snap = decodeStateSnapshot(w.buf);
  assert.equal(snap.tick, 0xFFFF);
  assert.deepEqual(snap.players, [
    { id: 1, x: -2, y: f32(-0.2), z: 0.5, angle: 1.5, cooldown: 3, health: 100, dashCooldown: 7, shieldCooldown: 6.5, slashCooldown: 0.5 },
    { id: 2, x: 2, y: f32(-0.2), z: -0.5, angle: -1.5, cooldown: 0, health: 57.75, dashCooldown: 0, shieldCooldown: 0, slashCooldown: 0.25 },
  ]);
  assert.deepEqual(snap.projectiles, [
    { id: 9, spawnTick: 0xBEEF, startX: 1, y: f32(-0.2), startZ: 3, dirX: f32(0.6), dirZ: f32(-0.8), speed: 13.5, maxReach: 8, ownerId: 2 },
  ]);
  assert.deepEqual(snap.events, [
    { type: EVENT_SLASH, playerId: 1, x: -2, z: 0.5, angle: 1.5 },
    { type: EVENT_PERFECT_BLOCK, playerId: 2, x: 2, z: -0.5, angle: -1.5 },
    { type: EVENT_SHIELD_BLOCK, playerId: 2, x: 4, z: 5, angle: 6 },
  ]);
});

test('decodeStateSnapshot honours the byte offset of a view into a larger buffer', () => {
  // The framing layer hands out subarrays of its read buffer.
  const backing = new Uint8Array([0xEE, 0xEE, 0xEE, 0x34, 0x12, 0, 0, 0, 0xEE]);
  const snap = decodeStateSnapshot(backing.subarray(3, 8));
  assert.deepEqual(snap, { tick: 0x1234, players: [], projectiles: [], events: [] });
});

// One valid snapshot: 1 player, 1 projectile, 2 events (slash, perfect block).
function fullSnapshot() {
  const w = new Writer(2 + 1 + PLAYER_BYTES + 1 + PROJECTILE_BYTES + 1 + 2 * EVENT_BYTES);
  w.u16(7).u8(1);
  w.u8(1).f32(-2, -0.2, 0.5, 1.5, 3, 100, 7, 6.5, 0.5);
  w.u8(1);
  w.u8(9).u16(5).f32(1, -0.2, 3, 0.6, -0.8, 13.5, 8).u8(2);
  w.u8(2);
  w.u8(EVENT_SLASH).u8(1).f32(-2, 0.5, 1.5);
  w.u8(EVENT_PERFECT_BLOCK).u8(2).f32(2, -0.5, -1.5);
  return w.buf;
}

test('decodeStateSnapshot never throws on a truncated payload, at any cut point', () => {
  const full = fullSnapshot();
  const stateEnd = 2 + 1 + PLAYER_BYTES + 1 + PROJECTILE_BYTES;
  for (let len = 0; len < full.length; len++) {
    let snap;
    assert.doesNotThrow(() => { snap = decodeStateSnapshot(full.subarray(0, len)); }, `length ${len}`);
    if (len < stateEnd) {
      // Cut inside the player or projectile section: the snapshot is dropped.
      assert.equal(snap, null, `length ${len}`);
    } else {
      // Cut inside the events: state is kept, only whole events are reported.
      assert.equal(snap.players.length, 1, `length ${len}`);
      assert.equal(snap.projectiles.length, 1, `length ${len}`);
      const wholeEvents = Math.max(0, Math.floor((len - stateEnd - 1) / EVENT_BYTES));
      assert.equal(snap.events.length, wholeEvents, `length ${len}`);
    }
  }
  assert.equal(decodeStateSnapshot(full).events.length, 2);
});

test('decodeStateSnapshot rejects counts that claim more records than the payload holds', () => {
  assert.equal(decodeStateSnapshot(new Uint8Array([0, 0, 2, 0, 0])), null);   // 2 players, none present
  assert.equal(decodeStateSnapshot(new Uint8Array([0, 0, 0, 255, 0])), null); // 255 projectiles, none present
});

test('decodeStateSnapshot stops at an unknown event type instead of misreading later events', () => {
  const full = fullSnapshot();
  const firstEventType = 2 + 1 + PLAYER_BYTES + 1 + PROJECTILE_BYTES + 1;
  const secondEventType = firstEventType + EVENT_BYTES;

  const unknownSecond = full.slice();
  unknownSecond[secondEventType] = 200;
  assert.deepEqual(decodeStateSnapshot(unknownSecond).events, [
    { type: EVENT_SLASH, playerId: 1, x: -2, z: 0.5, angle: 1.5 },
  ]);

  const unknownFirst = full.slice();
  unknownFirst[firstEventType] = 200;
  const snap = decodeStateSnapshot(unknownFirst);
  assert.deepEqual(snap.events, []);
  assert.equal(snap.players.length, 1);
});

test('decodeStateSnapshot drops a snapshot with a NaN or infinite player or projectile float', () => {
  const playerFloats = 2 + 1 + 1;                            // first float of the player record
  const projFloats = 2 + 1 + PLAYER_BYTES + 1 + 1 + 2;       // first float of the projectile record
  const cases = [];
  for (let i = 0; i < 9; i++) cases.push(playerFloats + i * 4);
  for (let i = 0; i < 7; i++) cases.push(projFloats + i * 4);
  for (const off of cases) {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const buf = fullSnapshot();
      new DataView(buf.buffer).setFloat32(off, bad, true);
      assert.equal(decodeStateSnapshot(buf), null, `offset ${off} value ${bad}`);
    }
  }
  assert.notEqual(decodeStateSnapshot(fullSnapshot()), null);
});

test('decodeStateSnapshot skips only the event that carries a NaN or infinite float', () => {
  const firstEventFloats = 2 + 1 + PLAYER_BYTES + 1 + PROJECTILE_BYTES + 1 + 1 + 1;
  for (let i = 0; i < 3; i++) {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const buf = fullSnapshot();
      new DataView(buf.buffer).setFloat32(firstEventFloats + i * 4, bad, true);
      const snap = decodeStateSnapshot(buf);
      assert.equal(snap.players.length, 1);
      assert.equal(snap.projectiles.length, 1);
      assert.deepEqual(snap.events, [
        { type: EVENT_PERFECT_BLOCK, playerId: 2, x: 2, z: -0.5, angle: -1.5 },
      ]);
    }
  }
});

test('decodeRoomCreated reads ids, a multi-byte opponent name and the LSB-first obstacle grid', () => {
  // Server TestEncodeRoomCreated: room 0x0102, player 2, "Ayşe", 20x20 grid.
  const name = new TextEncoder().encode('Ayşe');
  const bitmask = new Uint8Array(50);
  bitmask.set([0xAA, 0x55, 0x01]);
  bitmask[49] = 0x80; // last tile (index 399)
  const data = new Uint8Array([0x02, 0x01, 2, name.length, ...name, 20, 20, ...bitmask]);

  const room = decodeRoomCreated(data);
  assert.equal(room.roomId, 0x0102);
  assert.equal(room.myPlayerId, 2);
  assert.equal(room.opponentName, 'Ayşe');
  assert.equal(room.gridWidth, 20);
  assert.equal(room.gridHeight, 20);
  assert.equal(room.obstacleGrid.length, 400);
  const blocked = [];
  room.obstacleGrid.forEach((b, i) => { if (b) blocked.push(i); });
  // 0xAA -> bits 1,3,5,7; 0x55 -> bits 8,10,12,14; 0x01 -> bit 16; 0x80 in byte 49 -> bit 399.
  assert.deepEqual(blocked, [1, 3, 5, 7, 8, 10, 12, 14, 16, 399]);
});

test('decodeRoomCreated handles no opponent and a missing grid', () => {
  assert.equal(decodeRoomCreated(new Uint8Array(3)), null);

  // Older server: no grid section at all.
  assert.deepEqual(decodeRoomCreated(new Uint8Array([7, 0, 1, 0])), {
    roomId: 7, myPlayerId: 1, opponentName: '', gridWidth: 0, gridHeight: 0, obstacleGrid: null,
  });

  // A declared 0x0 grid is complete: an empty grid, not a missing one.
  assert.deepEqual(decodeRoomCreated(new Uint8Array([7, 0, 1, 0, 0, 0])).obstacleGrid, []);
});

test('decodeRoomCreated rejects a frame whose obstacle grid is cut short', () => {
  const bitmask = new Uint8Array(50).fill(0xFF);
  const full = new Uint8Array([7, 0, 1, 2, 65, 66, 20, 20, ...bitmask]);
  assert.equal(decodeRoomCreated(full).obstacleGrid.length, 400);

  // Every prefix that ends inside the grid section (width only, sizes only,
  // partial bitmask) is malformed; the prefix ending right after the name is
  // the valid "no grid" frame.
  const gridStart = 6;
  assert.equal(decodeRoomCreated(full.subarray(0, gridStart)).obstacleGrid, null);
  for (let len = gridStart + 1; len < full.length; len++) {
    assert.equal(decodeRoomCreated(full.subarray(0, len)), null, `length ${len}`);
  }
});

test('decodeRoomCreated reads the grid from a view with a byte offset', () => {
  // The frame parser hands over subarrays of its read buffer.
  const backing = new Uint8Array([9, 9, 9, 7, 0, 1, 0, 2, 2, 0b0110]);
  const room = decodeRoomCreated(backing.subarray(3));
  assert.deepEqual(room.obstacleGrid, [false, true, true, false]);
});

test('decodeRoomCreated rejects a frame whose opponent name is cut short', () => {
  const name = new TextEncoder().encode('Rival');
  const full = new Uint8Array([7, 0, 2, name.length, ...name]);
  assert.equal(decodeRoomCreated(full).opponentName, 'Rival');

  // Every shorter prefix that still declares five name bytes is malformed.
  for (let len = 4; len < full.length; len++) {
    assert.equal(decodeRoomCreated(full.subarray(0, len)), null, `length ${len}`);
  }

  // Declared length far beyond the payload, with bytes that would otherwise
  // be misread as a name.
  assert.equal(decodeRoomCreated(new Uint8Array([7, 0, 2, 255, 65, 66])), null);
});

test('decodeRoomCreated rejects a player id outside the two room slots', () => {
  assert.equal(decodeRoomCreated(new Uint8Array([7, 0, 1, 0])).myPlayerId, 1);
  assert.equal(decodeRoomCreated(new Uint8Array([7, 0, 2, 0])).myPlayerId, 2);
  for (const id of [0, 3, 255]) {
    assert.equal(decodeRoomCreated(new Uint8Array([7, 0, id, 0])), null, `id ${id}`);
  }
});
