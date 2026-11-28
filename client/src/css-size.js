// Size of the canvas in CSS pixels, which is the space mouse events and DOM
// overlays live in. The render size (canvas.width/height) is the CSS size
// times the pixel ratio, so the two differ whenever that ratio is not 1
// (?quality=low, or a browser zoomed out below 100%). Projecting with the
// render size there would put the aim point and the name labels off target.
// Falls back to the render size when the canvas has no layout yet.
export function cssWidth(canvas) {
  return canvas.clientWidth || canvas.width;
}

export function cssHeight(canvas) {
  return canvas.clientHeight || canvas.height;
}
