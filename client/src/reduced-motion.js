// One shared `prefers-reduced-motion` check for every cosmetic motion effect
// (camera shake, HUD ready pulse, low-health breathing, banner pop).
// The media query list is created lazily and kept, so the preference is read
// live: changing the OS setting mid-session takes effect on the next effect.
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

let cached; // undefined = not looked up yet, null = matchMedia unavailable

// `win` is injectable for tests; the default is the browser window (if any).
export function reducedMotionList(win = typeof window !== 'undefined' ? window : null) {
  if (!win || typeof win.matchMedia !== 'function') return null;
  return win.matchMedia(REDUCED_MOTION_QUERY);
}

export function prefersReducedMotion() {
  if (cached === undefined) cached = reducedMotionList();
  return cached !== null && cached.matches === true;
}
