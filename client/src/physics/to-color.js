import { Color } from 'playcanvas';

// Palette colours are plain [r, g, b] triples (0..1) so the palette stays
// engine-free; this is the one place they become engine `Color`s.
export function toColor(rgb) {
  return new Color(rgb[0], rgb[1], rgb[2]);
}
