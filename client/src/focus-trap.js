// Keeps keyboard focus inside an open dialog: Tab from the last control wraps to the
// first, Shift+Tab from the first wraps to the last, and a Tab from outside the dialog
// (for example after a click on the backdrop) lands on a dialog control instead of the
// page behind it.

/**
 * The element a Tab press must be redirected to, or null when the browser's own
 * Tab order already stays inside the dialog.
 * @param {object[]} focusables - the dialog's controls in Tab order
 * @param {object|null} active - the element that holds focus now
 * @param {boolean} backwards - true for Shift+Tab
 */
export function focusTrapTarget(focusables, active, backwards) {
  const count = focusables.length;
  if (count === 0) return null;
  const first = focusables[0];
  const last = focusables[count - 1];
  const index = focusables.indexOf(active);
  if (index === -1) return backwards ? last : first;
  if (backwards) return index === 0 ? last : null;
  return index === count - 1 ? first : null;
}

/**
 * Traps Tab inside `focusables` while `isActive()` is true.
 * Returns a function that removes the listener.
 */
export function trapFocus(focusables, isActive) {
  const onKeyDown = e => {
    if (e.key !== 'Tab' || !isActive()) return;
    const target = focusTrapTarget(focusables, document.activeElement, !!e.shiftKey);
    if (!target) return;
    e.preventDefault();
    target.focus();
  };
  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
