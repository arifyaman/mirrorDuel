// Quality presets, chosen with ?quality=low|medium|high. Pure data and URL
// parsing only (no DOM, no engine), so it can be unit tested; scene.js and
// the projectile code read the settings and apply them.
//
// Every preset sets the same fields:
//   maxPixelRatio     cap on the render pixel ratio (graphicsDevice.maxPixelRatio)
//   taa               temporal anti-aliasing on or off
//   bloom             bloom pass on or off
//   shadowResolution  size of the sun's shadow map in texels
//   shadowDistance    world distance from the camera that gets sun shadows
//   shadowType        'pcf1' | 'pcf3' | 'pcf5' shadow filtering
//   projectileLights  whether each fireball carries an omni light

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
  // The default: the visuals the game has always shipped with.
  high: Object.freeze({
    name: 'high',
    maxPixelRatio: 1,
    taa: true,
    bloom: true,
    shadowResolution: 2048,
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
