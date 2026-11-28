// Client-side estimate of the server's simulation time, in seconds.
//
// The server sends its tick counter as a u16 in every snapshot, so it wraps to 0
// every 65536 ticks (about 18 minutes at 60Hz). This clock unwraps it into a value
// that keeps growing, so effects positioned from tick stamps (projectiles) carry on
// across a wrap instead of freezing until the estimate catches up.
//
// Pure module (no PlayCanvas, no DOM) so it can be unit tested with plain node.

export const TICK_DT = 0.01667; // seconds per server tick, same constant the server uses
const TICK_WRAP = 0x10000; // the wire tick is a u16
const TICK_MASK = TICK_WRAP - 1;
const TICK_HALF = TICK_WRAP >> 1;
const SYNC_RATE = 0.1; // fraction of the remaining error removed per snapshot
const SNAP_THRESHOLD = 0.25; // seconds of error beyond which easing is pointless: jump

export class SimClock {
  constructor() {
    this.reset();
  }

  // Forget the server tick. Call when the room changes (join / disconnect).
  reset() {
    this.time = 0;
    this._tick = -1; // unwrapped tick of the latest snapshot, -1 before the first one
  }

  // Advance with local frame time between snapshots.
  advance(dt) {
    this.time += dt;
  }

  // Feed the u16 tick of a snapshot. Small errors (network jitter) are eased out so
  // motion stays smooth; a large one (a long stall) snaps.
  sync(wireTick) {
    if (this._tick < 0) {
      // First snapshot of a room: nothing to ease from, adopt the server time as is.
      this._tick = wireTick;
      this.time = wireTick * TICK_DT;
      return;
    }
    // Shortest signed distance on the u16 circle, so a wrap reads as +1, not -65535.
    this._tick += ((wireTick - this._tick + TICK_HALF) & TICK_MASK) - TICK_HALF;
    const error = this._tick * TICK_DT - this.time;
    if (Math.abs(error) > SNAP_THRESHOLD) {
      this.time += error;
    } else {
      this.time += error * SYNC_RATE;
    }
  }

  // Convert a u16 tick stamp taken at or before the latest snapshot (a projectile's
  // spawn tick) to this clock's time base. Valid for stamps under one wrap old.
  timeOfTick(wireTick) {
    const age = (this._tick - wireTick) & TICK_MASK;
    return (this._tick - age) * TICK_DT;
  }
}
