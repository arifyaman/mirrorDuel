// The ?perf=1 overlay: average FPS, frame time percentiles, the count of slow
// frames (hitches) and the longest of them, the GPU time of a frame where the
// browser reports it, draw calls, triangles, lights, the
// render resolution and how the server snapshots line up with the frames, in
// the top-left corner.
// This module is only loaded (dynamic import in game.js) when the overlay is
// asked for, so a normal session pays nothing for it: no listener, no DOM
// node, no wrapped engine call.
import { createFrameSampler, createSnapshotPacing, createGpuTimer, gpuFrameMs, trianglesForDraw, formatPerf } from './perf-stats.js';

// The text is rewritten twice a second: often enough to read, rare enough that
// the overlay itself does not show up in the numbers it reports.
const REFRESH_MS = 500;

const OVERLAY_STYLE = [
  'position:fixed', 'top:8px', 'left:8px', 'z-index:300', 'margin:0', 'padding:6px 8px',
  'font:11px/1.35 monospace', 'color:#9f9', 'background:rgba(0,0,0,0.65)',
  'border-radius:4px', 'pointer-events:none', 'white-space:pre',
].join(';');

// `snapSource` (optional) is the network client: its `snapHandler` is wrapped
// while the overlay is attached, so every snapshot is counted before the game
// applies it.
export function attachPerfOverlay(app, snapSource) {
  const device = app.graphicsDevice;
  const el = document.createElement('pre');
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = OVERLAY_STYLE;
  el.textContent = 'perf ...';
  document.body.appendChild(el);

  // The production engine build counts draw calls but not primitives, so the
  // triangles are tallied here, at the one call every draw goes through.
  let frameTriangles = 0;
  const draw = device.draw;
  device.draw = function (primitive, indexBuffer, numInstances, drawCommands, first, last) {
    if (primitive) frameTriangles += trianglesForDraw(primitive.type, primitive.count, numInstances);
    // Named arguments, not a rest array: nothing is allocated per draw call.
    return draw.call(this, primitive, indexBuffer, numInstances, drawCommands, first, last);
  };

  // GPU time per frame: the engine's profiler is off until asked for, and
  // does nothing where the browser has no timer query extension.
  const profiler = device.gpuProfiler || null;
  const profilerWasEnabled = profiler ? profiler.enabled : false;
  if (profiler) profiler.enabled = true;
  const gpuTimer = createGpuTimer();

  const sampler = createFrameSampler();
  const pacing = createSnapshotPacing();
  const snapHandler = snapSource ? snapSource.snapHandler : null;
  let countingHandler = null;
  if (snapHandler) {
    countingHandler = function (tick, players, projectiles, events) {
      pacing.snapshot();
      return snapHandler.call(this, tick, players, projectiles, events);
    };
    snapSource.snapHandler = countingHandler;
  }
  let sinceRefresh = 0;
  // Highest per-frame counts since the last refresh: effects come in bursts,
  // and the peak is what an optimisation has to bring down.
  let peakDraws = 0;
  let peakTriangles = 0;
  let peakLights = 0;

  // 'frameupdate' fires at the start of a frame with the time since the
  // previous one; the engine has just stored that frame's draw call count.
  const onFrame = (ms) => {
    sampler.push(ms);
    pacing.frame(ms);
    gpuTimer.push(gpuFrameMs(profiler));
    peakDraws = Math.max(peakDraws, app.stats.drawCalls.total);
    peakTriangles = Math.max(peakTriangles, frameTriangles);
    peakLights = Math.max(peakLights, app.stats.scene.lights || 0);
    frameTriangles = 0;

    sinceRefresh += ms;
    if (sinceRefresh < REFRESH_MS) return;
    sinceRefresh = 0;
    el.textContent = formatPerf(
      sampler.summary(), peakDraws, peakTriangles, peakLights,
      device.width, device.height, device.maxPixelRatio,
      sampler.slowFrames(), sampler.slowestFrame(), pacing.summary(), gpuTimer.summary()
    );
    peakDraws = 0;
    peakTriangles = 0;
    peakLights = 0;
  };
  app.on('frameupdate', onFrame);

  return {
    destroy() {
      app.off('frameupdate', onFrame);
      device.draw = draw;
      if (profiler) profiler.enabled = profilerWasEnabled;
      // Only if nobody replaced the handler in the meantime.
      if (countingHandler && snapSource.snapHandler === countingHandler) snapSource.snapHandler = snapHandler;
      el.remove();
    },
  };
}
