// Which end-of-round result the banner shows (cosmetic only, see
// UI.showDeathLabel). Kept free of the DOM so the rule can be unit tested.

// `shown` and `shownIsMe` describe the banner currently on screen; `isMe` is
// the player whose death is being reported now. Returns true when the banner
// on screen must stay as it is.
// The local player's own defeat always wins: on a double knockout, or when the
// opponent falls to a shot still in flight, "WINNER!" must not replace it,
// whichever order the two deaths are reported in.
export function keepsShownResult(shown, shownIsMe, isMe) {
  return shown && shownIsMe && !isMe;
}

// Counts deaths seen in one snapshot so the death sound plays once: two copies
// started on the same audio frame only add up to a louder, clipping sound.
export function shouldPlayDeathSound(deathsSoFarThisSnapshot) {
  return deathsSoFarThisSnapshot === 0;
}
