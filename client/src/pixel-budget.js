// Render pixel budget of the cheaper quality presets.
//
// A preset's maxPixelRatio (quality.js) scales the render size with the
// window, so on a large display even `low` shades a lot of pixels: 0.75 of a
// 3840x2160 window is 2880x1620, more than twice a full 1920x1080 picture.
// Every full-screen pass and every fragment shader costs per pixel, so the
// presets below the default also get a ceiling on the pixels they render:
// in a window that would go over it, the pixel ratio is lowered until the
// canvas fits. The default preset has no ceiling and is not touched.
//
// Pure maths, no DOM and no engine; game.js applies the result to
// graphicsDevice.maxPixelRatio before the canvas is sized and on every
// window resize.

// Most pixels each preset renders (canvas width x height).
//   low     a 1920x1080 picture. With its ratio of 0.75 that is reached in a
//           2560x1440 window, so only larger windows are affected.
//   medium  a 2560x1440 picture: only windows larger than that are affected.
//   high    no limit (the default: renders what it always did).
export const PIXEL_BUDGET = Object.freeze({
  low: 1920 * 1080,
  medium: 2560 * 1440,
  high: Infinity,
});

// The value for graphicsDevice.maxPixelRatio: the preset's own cap, lowered
// as far as needed for a window of cssWidth x cssHeight CSS pixels to render
// at most maxPixels. The engine sizes the canvas to floor(css size * ratio)
// (with the ratio never above the display's own), so the result never goes
// over the budget. A missing size or budget leaves the preset's cap as it is.
export function budgetPixelRatio(maxPixelRatio, maxPixels, cssWidth, cssHeight) {
  const area = cssWidth * cssHeight;
  if (!(area > 0) || !(maxPixels > 0) || maxPixels === Infinity) return maxPixelRatio;
  return Math.min(maxPixelRatio, Math.sqrt(maxPixels / area));
}
