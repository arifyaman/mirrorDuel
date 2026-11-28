// Hides the page behind an open dialog from keyboard focus and from a screen reader's
// browse mode by setting `inert` on every sibling of the dialog root. The focus trap
// (focus-trap.js) only redirects Tab; `inert` also covers the reading cursor and clicks.

// Elements that are never focusable or read out, so marking them would be noise.
const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE']);

/**
 * Marks every child of `container` except `dialogRoot` as inert.
 * Children that are already inert (for example behind another open dialog) are left
 * alone, so two overlapping dialogs release only what each of them marked.
 * Returns a function that undoes exactly this call; calling it twice is harmless.
 * @param {object} dialogRoot - the dialog's top-level element (its backdrop)
 * @param {object} [container] - parent whose other children are hidden, default `document.body`
 */
export function inertBackground(dialogRoot, container = document.body) {
  const marked = [];
  for (const child of Array.from(container.children)) {
    if (child === dialogRoot || child.inert || SKIPPED_TAGS.has(child.tagName)) continue;
    child.inert = true;
    marked.push(child);
  }
  return () => {
    for (const child of marked) child.inert = false;
    marked.length = 0;
  };
}
