// WebGL context options for the game canvas.
//
// The scene is never drawn into the canvas itself: CameraFrame (scene.js)
// renders it into its own targets and only the final full-screen compose quad
// is written to the canvas. So the canvas needs no depth or stencil buffer
// (the engine asks for both by default), and one buffer less is allocated at
// full resolution and cleared by the browser on every frame.
//
// alpha: false tells the browser the canvas is opaque, so it can put it on
// screen without blending it over the page. The picture is the same: the
// only thing behind the canvas is the black page background (index.html),
// and with the default premultiplied alpha a pixel shows as its colour plus
// (1 - alpha) times black, which is its colour.
//
// antialias stays off as before: the canvas only receives the compose quad,
// and the scene is anti-aliased by TAA.
// The engine writes a property into this object (initOptions.xrCompatible
// gets assigned when the browser offers WebXR), so it must stay mutable: a
// frozen object makes that write throw in strict mode and the page never
// opens. It is never shared between devices, so mutability is safe.
export const GRAPHICS_DEVICE_OPTIONS = {
  antialias: false,
  alpha: false,
  depth: false,
  stencil: false,
};

// Bytes per pixel the canvas costs with the given context options: 4 for the
// colour buffer (an opaque canvas is still stored with four channels on most
// platforms) plus 4 for a packed 24 bit depth + 8 bit stencil buffer when
// either is asked for. Used for the numbers in ROADMAP-FPS.md.
export function canvasBytesPerPixel(options) {
  return 4 + (options.depth || options.stencil ? 4 : 0);
}
