// Length-prefixed framing of the server stream, without copying.
// A frame is [length: 4 bytes][msgType: 1 byte][payload], where length counts
// the type byte and the payload. The stream hands over chunks that can hold
// several frames, or end in the middle of one.
//
// The read loop used to copy on every chunk: once to append it to the pending
// bytes, once per frame for the payload and once per frame for what was left.
// At 60 snapshots a second that was three short-lived buffers per snapshot.
// In the usual case (nothing pending, the chunk ends on a frame boundary)
// these helpers copy nothing: the frames are read in place by offset and a
// payload is a view into the chunk.

export const FRAME_HEADER_BYTES = 5;

const EMPTY = new Uint8Array(0);

// The bytes to parse after a chunk arrived: the chunk itself when nothing is
// pending, otherwise the pending bytes followed by the chunk.
export function joinPending(pending, chunk) {
  if (pending.length === 0) return chunk;
  const joined = new Uint8Array(pending.length + chunk.length);
  joined.set(pending);
  joined.set(chunk, pending.length);
  return joined;
}

// Size in bytes of the frame that starts at `off`, prefix included, or 0 when
// the frame is not complete yet. The length is read as unsigned, so a corrupt
// prefix can never give a negative size and move the offset backwards.
export function frameSizeAt(buf, off) {
  if (buf.length - off < FRAME_HEADER_BYTES) return 0;
  const msgLen = ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;
  const size = 4 + msgLen;
  return buf.length - off < size ? 0 : size;
}

// What to keep until the next chunk: nothing when everything was consumed
// (one shared empty array, no allocation), otherwise a copy of the tail, so
// the chunk it came from is not kept alive by a view.
export function restAfter(buf, off) {
  return off >= buf.length ? EMPTY : buf.slice(off);
}
