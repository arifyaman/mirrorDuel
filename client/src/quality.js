// Quality presets, chosen with ?quality=low|medium|high. Pure data and URL
// parsing only (no DOM, no engine), so it can be unit tested; scene.js and
// the projectile code read the settings and apply them.
//
// Every preset sets the same fields:
//   maxPixelRatio     cap on the render pixel ratio (graphicsDevice.maxPixelRatio)
//   taa               temporal anti-aliasing on or off
//   bloom             bloom pass on or off
//                     (off: the scene is brightened to match instead, bloom-brightness.js)
//   shadowResolution  size of the sun's shadow map in texels
//   shadowDistance    world distance from the camera that gets sun shadows
//   shadowType        'pcf1' | 'pcf3' | 'pcf5' shadow filtering
//   projectileLights  whether each fireball carries an omni light
//
// The presets below the default also have a ceiling on the pixels they render
// in a large window; that lives in pixel-budget.js.

export const DEFAULT_QUALITY = 'high';

export const SHADOW_TYPES = Object.freeze(['pcf1', 'pcf3', 'pcf5']);

export const QUALITY_PRESETS = Object.freeze({
  low: Object.freeze({
    name: 'low',
    maxPixelRatio: 0.75,
    taa: false,
    bloom: false,
    shadowResolution: 512,
    shadowDistance: 30,
    shadowType: 'pcf1',
    projectileLights: false,
  }),
  medium: Object.freeze({
    name: 'medium',
    maxPixelRatio: 1,
    taa: true,
    bloom: false,
    shadowResolution: 1024,
    shadowDistance: 30,
    shadowType: 'pcf3',
    projectileLights: true,
  }),
  // The default. Its shadow map was 2048 until the FPS pass (ROADMAP-FPS.md,
  // item b); the rest is what the game has always shipped with.
  // shadowDistance stays at 30 in every preset: shadow-reach.js shows the far
  // edge of the arena is already 27.6 units deep from the rest camera.
  high: Object.freeze({
    name: 'high',
    maxPixelRatio: 1,
    taa: true,
    bloom: true,
    shadowResolution: 1024,
    shadowDistance: 30,
    shadowType: 'pcf3',
    projectileLights: true,
  }),
});

// The preset name asked for in a URL query string. Anything missing or
// unknown falls back to the default, so a typo never breaks the game.
export function qualityName(search) {
  if (typeof search !== 'string' || search === '') return DEFAULT_QUALITY;
  const value = new URLSearchParams(search).get('quality');
  if (value === null) return DEFAULT_QUALITY;
  const name = value.trim().toLowerCase();
  return Object.hasOwn(QUALITY_PRESETS, name) ? name : DEFAULT_QUALITY;
}

// The (frozen) settings for a URL query string.
export function qualitySettings(search) {
  return QUALITY_PRESETS[qualityName(search)];
}

// A one-line summary of a preset, shown under the segmented control in the
// pre-join modal. Derived from the preset itself, so it cannot drift from it.
export function presetDescription(name) {
  const preset = Object.hasOwn(QUALITY_PRESETS, name) ? QUALITY_PRESETS[name] : QUALITY_PRESETS[DEFAULT_QUALITY];
  const parts = [`${preset.maxPixelRatio}x render`];
  parts.push(preset.taa ? 'TAA' : 'no TAA');
  parts.push(preset.bloom ? 'bloom' : 'no bloom');
  parts.push(`${preset.shadowResolution}px shadows`);
  if (preset.projectileLights) parts.push('fireball lights');
  return parts.join(' - ');
}
