// Colour helpers shared by the palette and skill tables. No engine imports.

// '#rrggbb' -> frozen [r, g, b] with each channel in 0..1.
export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return Object.freeze([(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]);
}
