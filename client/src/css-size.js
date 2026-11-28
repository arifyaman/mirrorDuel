// Size of the canvas in CSS pixels, which is the space mouse events and DOM
// overlays live in. The render size (canvas.width/height) is the CSS size
// times the pixel ratio, so the two differ whenever that ratio is not 1
// (?quality=low, or a browser zoomed out below 100%). Projecting with the
// render size there would put the aim point and the name labels off target.
// Falls back to the render size when the canvas has no layout yet.
//
// Reading clientWidth/clientHeight or getBoundingClientRect() makes the
// browser bring its layout up to date first, and the HUD writes text and
// styles on most frames of a fight, so a read per frame, per snapshot and
// per mouse event is a forced layout each time. A canvas registered with
// trackCssSize() is therefore measured once and again only after its size
// may have changed (window resize, or a ResizeObserver callback). A canvas
// that was never registered is read directly on every call.

const tracked = new WeakMap(); // canvas -> cached measurements

// Start caching the CSS size and page position of `canvas`. `win` is the
// window it lives in. Returns a function that drops the cached values, for
// a caller that moves or resizes the canvas by hand.
export function trackCssSize(canvas, win) {
  const entry = { sizeValid: false, width: 0, height: 0, originValid: false, left: 0, top: 0 };
  const invalidate = () => {
    entry.sizeValid = false;
    entry.originValid = false;
  };
  tracked.set(canvas, entry);
  win.addEventListener('resize', invalidate);
  if (typeof win.ResizeObserver === 'function') {
    new win.ResizeObserver(invalidate).observe(canvas);
  }
  return invalidate;
}

// Fills the entry from the layout. A canvas without layout (size 0) is not
// cached, so it is measured again on the next call.
function measureSize(canvas, entry) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!(w > 0 && h > 0)) return false;
  entry.width = w;
  entry.height = h;
  entry.sizeValid = true;
  return true;
}

export function cssWidth(canvas) {
  const entry = tracked.get(canvas);
  if (entry && (entry.sizeValid || measureSize(canvas, entry))) return entry.width;
  return canvas.clientWidth || canvas.width;
}

export function cssHeight(canvas) {
  const entry = tracked.get(canvas);
  if (entry && (entry.sizeValid || measureSize(canvas, entry))) return entry.height;
  return canvas.clientHeight || canvas.height;
}

function origin(canvas, entry) {
  if (!entry.originValid) {
    const rect = canvas.getBoundingClientRect();
    entry.left = rect.left;
    entry.top = rect.top;
    // Same rule as the size: nothing is cached before the canvas has layout.
    entry.originValid = entry.sizeValid || measureSize(canvas, entry);
  }
  return entry;
}

// Left and top edge of the canvas in the viewport (CSS pixels), which is
// what a mouse event's clientX/clientY are measured from.
export function cssLeft(canvas) {
  const entry = tracked.get(canvas);
  return entry ? origin(canvas, entry).left : canvas.getBoundingClientRect().left;
}

export function cssTop(canvas) {
  const entry = tracked.get(canvas);
  return entry ? origin(canvas, entry).top : canvas.getBoundingClientRect().top;
}
