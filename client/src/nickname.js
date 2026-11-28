// Display-name cleanup shared by the nickname modal (the local name before it is
// sent) and the opponent name received in ROOM_CREATED (before it is shown).
// It mirrors the server's sanitizeNickname: control characters are removed, the
// name is trimmed and capped at MAX_NICKNAME_LENGTH characters.
// The cap counts code points, not UTF-16 units, so an emoji at the limit is kept
// or dropped whole instead of being cut into a broken half (which would be sent
// and shown as U+FFFD). Lone surrogate halves already in the input are removed.
export const MAX_NICKNAME_LENGTH = 12;

const UNSHOWABLE = /[\p{Cc}\p{Cs}]/gu;

export function cleanNickname(raw, maxLength = MAX_NICKNAME_LENGTH) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(UNSHOWABLE, '').trim();
  // Fast path: a name with few enough UTF-16 units cannot exceed the code point cap.
  if (cleaned.length <= maxLength) return cleaned;
  // Cutting can end right after an inner space, so trim once more.
  return Array.from(cleaned).slice(0, maxLength).join('').trim();
}

// Live cap for the nickname text field, applied on every `input` event in place
// of the `maxlength` attribute (which counts UTF-16 units and so allows only 6
// emoji). Unlike cleanNickname it does not trim, so a space can still be typed
// in the middle of a name; the final trim happens on submit.
export function limitNicknameInput(raw, maxLength = MAX_NICKNAME_LENGTH) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(UNSHOWABLE, '');
  if (cleaned.length <= maxLength) return cleaned;
  return Array.from(cleaned).slice(0, maxLength).join('');
}
