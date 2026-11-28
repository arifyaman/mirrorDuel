// Ping readout formatting, kept free of DOM access so it can be unit tested.
// Colour bands match the HUD spec: green up to 60ms, yellow up to 120ms, red above.

export const PING_GOOD_MS = 60;
export const PING_OK_MS = 120;

export const PING_COLOR_GOOD = '#0f0';
export const PING_COLOR_OK = '#ff0';
export const PING_COLOR_BAD = '#f00';
export const PING_COLOR_UNKNOWN = '#888';

export const PING_TEXT_UNKNOWN = '--';

// Rounded milliseconds, or -1 when there is no usable measurement
// (not connected, or no PONG received yet).
export function pingMs(ping, connected) {
  if (!connected || ping === null || ping === undefined || !Number.isFinite(ping)) return -1;
  return Math.max(0, Math.round(ping));
}

// The band is decided on the rounded value, so the colour always agrees with the number shown.
export function pingColor(ms) {
  if (ms < 0) return PING_COLOR_UNKNOWN;
  return ms <= PING_GOOD_MS ? PING_COLOR_GOOD : ms <= PING_OK_MS ? PING_COLOR_OK : PING_COLOR_BAD;
}

// Writes a ping readout into a DOM element, touching it only when the rounded value changes.
// Called every frame, while the value itself changes about once per second.
export class PingReadout {
  constructor(el, prefix = '', unknownText = PING_TEXT_UNKNOWN) {
    this.el = el;
    this.prefix = prefix;
    this.unknownText = unknownText;
    this.shownMs = NaN; // NaN never equals anything, so the first set() always writes
  }

  set(ping, connected) {
    const ms = pingMs(ping, connected);
    if (ms === this.shownMs || !this.el) return false;
    this.shownMs = ms;
    this.el.textContent = ms < 0 ? this.unknownText : `${this.prefix}${ms}ms`;
    this.el.style.color = pingColor(ms);
    return true;
  }
}
