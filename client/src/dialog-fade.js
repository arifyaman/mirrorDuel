// Show and hide steps shared by the help and nickname dialogs.
// The backdrop fades through its `visible` class, and is taken out of layout once the fade is over.

/** Length of the dialog fade. The CSS transitions and the hide delay both come from this one number. */
export const DIALOG_FADE_MS = 200;

/** The same length as a CSS time, for the `transition` rules of the backdrop and the panel. */
export const DIALOG_FADE_CSS = `${DIALOG_FADE_MS / 1000}s`;

/**
 * Returns `{ show, hide, cancel }` for one backdrop element.
 * A `show()` or `cancel()` during the fade-out drops the pending hide, so an earlier close can never
 * cut a later fade short, and nothing runs after the dialog is destroyed.
 */
export function createDialogFade(backdrop, timers = globalThis) {
  let pending = null;

  function cancel() {
    if (pending === null) return;
    timers.clearTimeout(pending);
    pending = null;
  }

  function show() {
    cancel();
    backdrop.style.display = 'flex';
    // Force a reflow, so the transition starts from the hidden state.
    void backdrop.offsetHeight;
    backdrop.classList.add('visible');
  }

  function hide() {
    cancel();
    backdrop.classList.remove('visible');
    pending = timers.setTimeout(() => {
      pending = null;
      backdrop.style.display = 'none';
    }, DIALOG_FADE_MS);
  }

  return { show, hide, cancel };
}
