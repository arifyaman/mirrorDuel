// Tells when frames have stopped being drawn while snapshots keep arriving.
//
// The browser stops calling the frame loop of a tab that is hidden, minimised
// or fully covered, but the network keeps delivering 60 snapshots a second.
// Some effects are spawned by snapshots (dash ghosts, slash crescents, impact
// bursts, death explosions) and only age in rendered frames, so they would
// pile up without limit for as long as the tab is away and all be drawn at
// once in the first frames after the player comes back.
//
// The count of snapshots since the last rendered frame says this without
// asking the DOM, so it covers every reason the frame loop can stop.
//
// Pure module (no PlayCanvas, no DOM) so it can be unit tested with plain node.

// Half a second of snapshots with no frame in between. A game that renders at
// all stays far below it: even at 5 frames per second a frame sees 12.
export const STALL_SNAPSHOTS = 30;

// `snapshotsSinceFrame` is the number of snapshots applied since the last
// rendered frame, the current one included. Anything that is not a number
// (a caller that does not count) reads as "not stalled".
export function framesStalled(snapshotsSinceFrame) {
  return snapshotsSinceFrame > STALL_SNAPSHOTS;
}
