// Screen placement of a player's name label.
// The label sits at the top-left of the page and is moved with a transform only,
// so following a player never triggers layout. The position is rounded to whole
// pixels: the text stays crisp and a label that has not moved a full pixel
// produces the same string, which lets the caller skip the style write.
export function nameLabelTransform(x, y) {
  return `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) translate(-50%, -100%)`;
}
