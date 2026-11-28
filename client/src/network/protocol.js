// Message types (must match server)
export const MSG_JOIN_ROOM = 1;
export const MSG_PLAYER_INPUT = 2;
export const MSG_PING = 3;
export const MSG_STATE_SNAPSHOT = 16;
export const MSG_ROOM_CREATED = 17;
export const MSG_PONG = 18;
export const MSG_DISCONNECT = 255;

// Game event sub-types embedded in STATE_SNAPSHOT
export const EVENT_SLASH = 1;
export const EVENT_PERFECT_BLOCK = 2;
export const EVENT_SHIELD_BLOCK = 3;

// PLAYER_INPUT flag bits (must match server)
export const INPUT_FLAG_FIRE = 0x01;
export const INPUT_FLAG_DASH = 0x02;
export const INPUT_FLAG_SHIELD = 0x04;
export const INPUT_FLAG_SLASH = 0x08;

export const INPUT_SIZE = 13;

// STATE_SNAPSHOT record sizes in bytes (must match the server encoder).
// Player slots of a 1v1 room, as assigned by the server.
const MIN_PLAYER_ID = 1;
const MAX_PLAYER_ID = 2;

const SNAPSHOT_PLAYER_BYTES = 37;      // id u8 + 9 f32
const SNAPSHOT_PROJECTILE_BYTES = 32;  // id u8 + spawnTick u16 + 7 f32 + ownerId u8
const POSITIONAL_EVENT_BYTES = 13;     // playerId u8 + 3 f32

export function encodeJoinRoom(name) {
  const raw = new TextEncoder().encode(name);
  const buf = new Uint8Array(1 + raw.length);
  buf[0] = raw.length;
  buf.set(raw, 1);
  return buf;
}

// PING payload is the client's own local timestamp (performance.now()),
// echoed back by the server as part of PONG. RTT is measured purely with
// the client's own clock, so no client/server clock sync is needed.
// A second field carries the client's own last-measured RTT (ms), which the
// server stores and later reports back to the *opponent* in their PONG;
// -1 if not yet known.
export function encodePing(timestamp, lastPing = -1) {
  const buf = new Uint8Array(12);
  const dv = new DataView(buf.buffer);
  dv.setFloat64(0, timestamp, true);
  dv.setFloat32(8, lastPing, true);
  return buf;
}

function decodePositionalEvent(dv, off) {
  const playerId = dv.getUint8(off); off += 1;
  const x = dv.getFloat32(off, true); off += 4;
  const z = dv.getFloat32(off, true); off += 4;
  const angle = dv.getFloat32(off, true); off += 4;
  return { playerId, x, z, angle, bytesRead: POSITIONAL_EVENT_BYTES };
}

// PONG payload: [timestamp: f64][opponentPingMs: f32 (optional)] - timestamp
// is our own echoed PING send time (for our RTT calc); opponentPingMs (if
// present) is our opponent's last self-reported RTT, piggybacked on this
// same round trip instead of a separate message. -1 = opponent ping unknown.
export function decodePong(data) {
  if (data.length < 8) return null;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const sentAt = dv.getFloat64(0, true);
  const opponentPing = data.length >= 12 ? dv.getFloat32(8, true) : null;
  return { sentAt, opponentPing };
}

export function encodePlayerInput(tick, moveX, moveZ, mouseX, mouseY, flags) {
  const buf = new Uint8Array(INPUT_SIZE);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  dv.setUint16(0, tick, true);
  dv.setInt8(2, moveX);
  dv.setInt8(3, moveZ);
  dv.setFloat32(4, mouseX, true);
  dv.setFloat32(8, mouseY, true);
  dv.setUint8(12, flags);
  return buf;
}

// The finite checks below add the floats of a record and test the sum once.
// A sum is NaN or infinite as soon as one term is, and float32 values cannot
// overflow a double when added, so one check covers a whole record. The sums
// are written out in place: a helper with rest parameters would build an
// array per record, on every snapshot.

// Returns null for a payload that is cut short inside the player or projectile
// section, so a malformed snapshot is dropped instead of throwing a RangeError
// out of the read loop (which would end it and freeze the game).
// It also returns null when a player or projectile float is NaN or infinite:
// such a value would reach entity transforms, the camera midpoint and the HUD,
// so the snapshot is dropped here once and the last good state stays on screen.
export function decodeStateSnapshot(data) {
  if (data.length < 4) return null;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let off = 0;
  const tick = dv.getUint16(off, true); off += 2;
  const playerCount = dv.getUint8(off); off += 1;

  // All player records plus the projectile count byte must be present.
  if (off + playerCount * SNAPSHOT_PLAYER_BYTES + 1 > data.length) return null;
  const players = [];
  for (let i = 0; i < playerCount; i++) {
    const id = dv.getUint8(off); off += 1;
    const x = dv.getFloat32(off, true); off += 4;
    const y = dv.getFloat32(off, true); off += 4;
    const z = dv.getFloat32(off, true); off += 4;
    const angle = dv.getFloat32(off, true); off += 4;
    const cooldown = dv.getFloat32(off, true); off += 4;
    const health = dv.getFloat32(off, true); off += 4;
    const dashCooldown = dv.getFloat32(off, true); off += 4;
    const shieldCooldown = dv.getFloat32(off, true); off += 4;
    const slashCooldown = dv.getFloat32(off, true); off += 4;
    if (!Number.isFinite(x + y + z + angle + cooldown + health + dashCooldown + shieldCooldown + slashCooldown)) return null;
    players.push({ id, x, y, z, angle, cooldown, health, dashCooldown, shieldCooldown, slashCooldown });
  }

  const projCount = dv.getUint8(off); off += 1;
  if (off + projCount * SNAPSHOT_PROJECTILE_BYTES > data.length) return null;
  const projectiles = [];
  for (let i = 0; i < projCount; i++) {
    const id = dv.getUint8(off); off += 1;
    const spawnTick = dv.getUint16(off, true); off += 2;
    const startX = dv.getFloat32(off, true); off += 4;
    const y = dv.getFloat32(off, true); off += 4;
    const startZ = dv.getFloat32(off, true); off += 4;
    const dirX = dv.getFloat32(off, true); off += 4;
    const dirZ = dv.getFloat32(off, true); off += 4;
    const speed = dv.getFloat32(off, true); off += 4;
    const maxReach = dv.getFloat32(off, true); off += 4;
    const ownerId = dv.getUint8(off); off += 1;
    if (!Number.isFinite(startX + y + startZ + dirX + dirZ + speed + maxReach)) return null;
    projectiles.push({ id, spawnTick, startX, y, startZ, dirX, dirZ, speed, maxReach, ownerId });
  }

  // Events are cosmetic (VFX and sound), so a bad event section never discards
  // the player and projectile state above: parsing stops at the first event
  // that is cut short or of an unknown type. An unknown type has an unknown
  // payload size, so everything after it would be misread. An event of a known
  // type with a NaN or infinite float is skipped on its own (its size is known),
  // so no effect is ever spawned at a broken position or angle.
  const events = [];
  if (off < data.length) {
    const eventCount = dv.getUint8(off); off += 1;
    for (let i = 0; i < eventCount; i++) {
      if (off + 1 + POSITIONAL_EVENT_BYTES > data.length) break;
      const eventType = dv.getUint8(off); off += 1;
      if (eventType !== EVENT_SLASH && eventType !== EVENT_PERFECT_BLOCK && eventType !== EVENT_SHIELD_BLOCK) break;
      const { playerId, x, z, angle, bytesRead } = decodePositionalEvent(dv, off);
      off += bytesRead;
      if (!Number.isFinite(x + z + angle)) continue;
      events.push({ type: eventType, playerId, x, z, angle });
    }
  }

  return { tick, players, projectiles, events };
}

export function decodeRoomCreated(data) {
  if (data.length < 4) return null;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const roomId = dv.getUint16(0, true);
  const myPlayerId = dv.getUint8(2);
  // A 1v1 room only has slots 1 and 2. Any other id means the frame is
  // malformed: with it the client would not find its own player in the
  // snapshots (no camera follow, no HUD, neutral colours), so reject it here.
  if (myPlayerId < MIN_PLAYER_ID || myPlayerId > MAX_PLAYER_ID) return null;
  const nameLen = dv.getUint8(3);
  let off = 4;
  // A name cut short means the frame is malformed: reject it rather than show
  // a shortened name and silently lose the obstacle grid that follows it.
  if (off + nameLen > data.length) return null;
  const opponentName = new TextDecoder().decode(data.subarray(off, off + nameLen));
  off += nameLen;

  // Obstacle grid, appended after the name. It is either absent altogether
  // (older servers: no obstacles) or complete. A grid section cut short is a
  // malformed frame and is rejected, so the caller never has to guess between
  // "this room has no obstacles" and "the obstacles got lost".
  let obstacleGrid = null;
  let gridWidth = 0;
  let gridHeight = 0;
  if (off < data.length) {
    if (off + 2 > data.length) return null;
    gridWidth = dv.getUint8(off); off += 1;
    gridHeight = dv.getUint8(off); off += 1;
    const cells = gridWidth * gridHeight;
    if (off + Math.ceil(cells / 8) > data.length) return null;
    obstacleGrid = new Array(cells);
    for (let i = 0; i < cells; i++) {
      obstacleGrid[i] = (data[off + (i >> 3)] & (1 << (i & 7))) !== 0;
    }
  }

  return { roomId, myPlayerId, opponentName, gridWidth, gridHeight, obstacleGrid };
}
