// Counts dropped (malformed) frames and reports them at most once per interval,
// so a broken server build shows up in the console without flooding it at the
// 60 Hz snapshot rate. The first drop is reported at once; later drops are
// counted and reported together when the interval has passed.
export const DROP_WARNING_INTERVAL_MS = 1000;

export function createDropWarner(label, warn, intervalMs = DROP_WARNING_INTERVAL_MS) {
  let pending = 0;
  let lastWarnAt = -Infinity;
  return function noteDrop(nowMs) {
    pending++;
    // A clock that jumps backward restarts the interval instead of muting the warner.
    if (nowMs < lastWarnAt) lastWarnAt = nowMs;
    if (nowMs - lastWarnAt < intervalMs) return;
    warn(`[WT] dropped ${pending} malformed ${label} frame${pending === 1 ? '' : 's'}`);
    pending = 0;
    lastWarnAt = nowMs;
  };
}
