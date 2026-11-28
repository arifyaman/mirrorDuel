// Pure logic behind the ?perf=1 overlay: the URL switch, the frame-time
// statistics and the text shown. Kept free of DOM and engine access so it can
// be unit tested; perf-overlay.js does the wiring.

// The overlay is opt-in: only `?perf=1` turns it on.
export function perfEnabled(search) {
  if (typeof search !== 'string' || search === '') return false;
  return new URLSearchParams(search).get('perf') === '1';
}

// Number of frames the statistics cover (2 seconds at 60Hz).
export const FRAME_WINDOW = 120;

// Frame intervals longer than this are not a frame time: the tab was hidden or
// the page was paused in a debugger. They are left out of the statistics.
export const MAX_FRAME_MS = 1000;

// A frame counts as slow when it took longer than this many times the median
// frame of the window. With vsync a frame that misses one refresh takes twice
// the median, so 1.5 catches every missed refresh and no timer jitter.
export const SLOW_FRAME_FACTOR = 1.5;

// A fixed-size ring of the most recent frame intervals in milliseconds.
// push() allocates nothing; summary() sorts a preallocated scratch copy and
// writes into one reused result object.
export function createFrameSampler(capacity = FRAME_WINDOW) {
  const ring = new Float64Array(capacity);
  const scratch = new Float64Array(capacity);
  const result = { frames: 0, fps: 0, p50: 0, p95: 0 };
  let count = 0;
  let next = 0;
  // For the slow frame count: the median of the last summary() (0 = none yet,
  // so the frames before the first summary are never counted as slow).
  let median = 0;
  let slow = 0;
  let slowest = 0;
  return {
    push(ms) {
      if (!(ms > 0) || ms > MAX_FRAME_MS) return;
      if (median > 0 && ms > SLOW_FRAME_FACTOR * median) {
        slow++;
        if (ms > slowest) slowest = ms;
      }
      ring[next] = ms;
      next = (next + 1) % capacity;
      if (count < capacity) count++;
    },
    // Average FPS over the window (frames divided by the time they took) and
    // the median and 95th percentile frame time. All zero before the first frame.
    summary() {
      result.frames = count;
      if (count === 0) {
        result.fps = 0;
        result.p50 = 0;
        result.p95 = 0;
        median = 0;
        return result;
      }
      let total = 0;
      for (let i = 0; i < count; i++) {
        scratch[i] = ring[i];
        total += ring[i];
      }
      const sorted = scratch.subarray(0, count).sort();
      result.fps = 1000 * count / total;
      result.p50 = percentile(sorted, count, 0.5);
      result.p95 = percentile(sorted, count, 0.95);
      median = result.p50;
      return result;
    },
    // Frames since the start (or reset) that took over SLOW_FRAME_FACTOR
    // times the median frame at the time. The percentiles hide a single long
    // frame (a shader compile, a garbage collection) and forget it after the
    // window; this count never forgets, so a hitch during a fight can still
    // be read afterwards.
    slowFrames() {
      return slow;
    },
    // The longest of those slow frames in milliseconds, 0 when there is none.
    slowestFrame() {
      return slowest;
    },
    reset() {
      count = 0;
      next = 0;
      median = 0;
      slow = 0;
      slowest = 0;
    },
  };
}

// Nearest-rank percentile of the first `count` values of an ascending array.
export function percentile(sorted, count, fraction) {
  if (count <= 0) return 0;
  const rank = Math.ceil(fraction * count);
  return sorted[Math.min(count - 1, Math.max(0, rank - 1))];
}

// Engine primitive type ids (PRIMITIVE_TRIANGLES, _TRISTRIP, _TRIFAN).
const PRIM_TRIANGLES = 4;
const PRIM_TRISTRIP = 5;
const PRIM_TRIFAN = 6;

// Triangles drawn by one draw call of `count` vertices or indices.
// Points and lines count as zero.
export function trianglesForDraw(type, count, numInstances) {
  let tris = 0;
  if (type === PRIM_TRIANGLES) tris = Math.floor(count / 3);
  else if (type === PRIM_TRISTRIP || type === PRIM_TRIFAN) tris = Math.max(0, count - 2);
  return tris * (numInstances > 0 ? numInstances : 1);
}

// The overlay text, one metric per line. The last line is only there once a
// slow frame has been counted: how many, and how long the longest one took.
export function formatPerf(summary, drawCalls, triangles, lights, width, height, pixelRatio, slow, slowest) {
  const lines = [
    `fps   ${summary.fps.toFixed(1)}`,
    `ms    ${summary.p50.toFixed(1)} p50  ${summary.p95.toFixed(1)} p95`,
    `draws ${drawCalls}`,
    `tris  ${triangles}`,
    `light ${lights}`,
    `res   ${width}x${height} @${pixelRatio.toFixed(2)}`,
  ];
  if (slow > 0) lines.push(`slow  ${slow}  max ${slowest.toFixed(1)}`);
  return lines.join('\n');
}
