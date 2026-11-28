// How much brighter the bloom pass makes the picture, so a preset without
// bloom can be brought back to the same overall brightness.
//
// The engine's bloom is a chain of downsampled copies of the half-size scene
// (each half the size of the one before, down to 1 pixel) that are added
// together on the way back up. Every filter in the chain is normalised, so
// each level holds about the local average colour and the bloom texture is
// the sum of all of them. The compose pass then adds bloom * intensity to the
// scene, which for a large evenly lit area (the arena floor, most of the
// screen) is the area's own colour times intensity * levels: at 1080p with
// intensity 0.1 that is 9 levels, 1.9 times the colour without bloom.
// See "Post-processing cost" in ROADMAP-FPS.md.

// The engine default of CameraFrame.bloom.blurLevel, which scene.js leaves alone.
export const BLOOM_BLUR_LEVEL = 16;

// Number of levels the engine's bloom chain has for a render size of
// width x height pixels. Its source is the half-size scene texture.
export function bloomLevels(width, height, blurLevel = BLOOM_BLUR_LEVEL) {
  const min = Math.min(Math.floor(width * 0.5), Math.floor(height * 0.5));
  if (!(min >= 1)) return 1;
  return Math.max(1, Math.min(blurLevel, Math.floor(Math.log2(min))));
}

// Factor by which bloom of the given intensity brightens a large even area
// (before tone mapping) at that render size.
export function bloomGain(intensity, width, height) {
  return 1 + intensity * bloomLevels(width, height);
}

// Scale from a preset's render size to the size the reference preset renders
// at in the same window, so the gain matches what the reference shows there.
export function referenceSizeScale(maxPixelRatio, referenceMaxPixelRatio, devicePixelRatio = 1) {
  const dpr = devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(referenceMaxPixelRatio, dpr) / Math.min(maxPixelRatio, dpr);
}
