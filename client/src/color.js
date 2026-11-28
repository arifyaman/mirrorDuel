// Colour helpers shared by the palette and skill tables. No engine imports.

// '#rrggbb' -> frozen [r, g, b] with each channel in 0..1.
export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return Object.freeze([(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]);
}

// Linear blend of two [r, g, b] triples: `a` at t = 0, `b` at t = 1.
export function mixRgb(a, b, t) {
  return Object.freeze([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
}

// `steps` evenly spaced tones from `a` to `b`, both ends included (steps >= 2).
export function gradientRgb(a, b, steps) {
  const tones = [];
  for (let i = 0; i < steps; i++) tones.push(mixRgb(a, b, i / (steps - 1)));
  return Object.freeze(tones);
}
