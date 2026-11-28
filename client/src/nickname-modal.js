import { REDUCED_MOTION_QUERY } from './reduced-motion.js';
import { trapFocus } from './focus-trap.js';
import { inertBackground } from './background-inert.js';
import { createDialogFade, DIALOG_FADE_CSS } from './dialog-fade.js';
import { cleanNickname, limitNicknameInput, MAX_NICKNAME_LENGTH } from './nickname.js';
import { QUALITY_PRESETS, DEFAULT_QUALITY, qualityName, presetDescription } from './quality.js';
import { perfEnabled } from './perf-stats.js';

const STYLE_ID = 'nickname-modal-styles';
const STORAGE_KEY = 'mirrorDuel.nickname';
const HEADING_ID = 'nickname-heading';
const HINT_ID = 'nickname-hint';
const HINT_TEXT = `Max ${MAX_NICKNAME_LENGTH} characters`;
const HINT_EMPTY_TEXT = 'Please enter a name';
const HINT_COLOR = '#888';
const HINT_ERROR_COLOR = '#ff6666';
const QUALITY_LABEL_ID = 'nickname-quality-label';
const QUALITY_DESC_ID = 'nickname-quality-desc';
const PERF_TOGGLE_ID = 'nickname-perf';
const PRESET_ORDER = ['low', 'medium', 'high'];

// The query string the URL was loaded with, so the URL's own ?quality=/?perf=1
// switches are the defaults. Guarded the same way qualityName()/perfEnabled() are.
function currentSearch() {
  return typeof window !== 'undefined' && window.location && typeof window.location.search === 'string'
    ? window.location.search
    : '';
}

// The name from a control's value, or the default when it is not a known preset.
function normalizeQuality(raw) {
  const name = String(raw || '').trim().toLowerCase();
  return Object.hasOwn(QUALITY_PRESETS, name) ? name : DEFAULT_QUALITY;
}

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #nickname-backdrop {
      opacity: 0;
      transition: opacity ${DIALOG_FADE_CSS} ease-out;
    }
    #nickname-backdrop.visible {
      opacity: 1;
    }
    #nickname-panel {
      transform: scale(0.92);
      transition: transform ${DIALOG_FADE_CSS} ease-out;
    }
    #nickname-backdrop.visible #nickname-panel {
      transform: scale(1);
    }
    #nickname-input {
      transition: border-color 0.15s ease-out, box-shadow 0.15s ease-out;
    }
    #nickname-input:focus {
      outline: none;
      border-color: #ffaa44;
      box-shadow: 0 0 10px rgba(255,170,68,0.5);
    }
    #nickname-input.shake {
      animation: nicknameShake 0.3s ease-out;
    }
    @keyframes nicknameShake {
      0%, 100% { transform: translateX(0); }
      20% { transform: translateX(-6px); }
      40% { transform: translateX(6px); }
      60% { transform: translateX(-4px); }
      80% { transform: translateX(4px); }
    }
    @keyframes nicknameErrorFlash {
      0%, 60% { border-color: #ff6666; box-shadow: 0 0 10px rgba(255,102,102,0.6); }
    }
    @media ${REDUCED_MOTION_QUERY} {
      /* No wiggle and no panel zoom: the error is a red border flash, the panel only fades. */
      #nickname-input.shake { animation: nicknameErrorFlash 0.6s ease-out; }
      #nickname-panel,
      #nickname-backdrop.visible #nickname-panel { transform: none; transition: none; }
    }
    #nickname-submit {
      transition: box-shadow 0.15s ease-out, background 0.15s ease-out, transform 0.1s ease-out;
    }
    #nickname-submit:hover {
      box-shadow: 0 0 12px rgba(255,170,68,0.7), 0 0 26px rgba(255,100,0,0.3);
      background: rgba(60,40,15,0.95) !important;
    }
    #nickname-submit:active {
      transform: scale(0.96);
    }
    #nickname-submit:focus-visible {
      outline: 2px solid #fff;
      outline-offset: 2px;
    }
    .nickname-quality-btn {
      background: rgba(0,0,0,0.4);
      color: #aaaaaa;
      border: 1px solid #444;
      box-shadow: none;
    }
    .nickname-quality-btn:hover {
      border-color: #ffaa44;
      color: #ffcc66;
    }
    .nickname-quality-btn:focus-visible {
      outline: 2px solid #fff;
      outline-offset: 2px;
    }
    .nickname-quality-btn[aria-checked="true"] {
      border-color: #ffaa44;
      background: rgba(255,170,68,0.16);
      color: #ffcc66;
      box-shadow: 0 0 10px rgba(255,170,68,0.45), inset 0 0 6px rgba(255,170,68,0.25);
    }
    .nickname-quality-btn:active {
      transform: scale(0.97);
    }
    .nickname-perf-switch {
      background: rgba(0,0,0,0.5);
      border: 1px solid #555;
      border-radius: 10px;
      transition: background 0.2s ease-out, border-color 0.2s ease-out, box-shadow 0.2s ease-out;
    }
    .nickname-perf-knob {
      border-radius: 50%;
      background: #999;
      transition: transform 0.2s ease-out, background 0.2s ease-out;
    }
    #nickname-perf:focus-visible + .nickname-perf-switch {
      outline: 2px solid #fff;
      outline-offset: 2px;
    }
    #nickname-perf:checked + .nickname-perf-switch {
      background: rgba(255,170,68,0.22);
      border-color: #ffaa44;
      box-shadow: 0 0 8px rgba(255,170,68,0.35);
    }
    #nickname-perf:checked + .nickname-perf-switch .nickname-perf-knob {
      transform: translateX(16px);
      background: #ffcc66;
    }
  `;
  document.head.appendChild(style);
}

function randomNickname() {
  return 'Player' + Math.floor(Math.random() * 1000);
}

export class NicknameModal {
  constructor(audio) {
    ensureStyles();
    this.audio = audio;
    this.isOpen = false;
    this._onSubmit = null;
    this._releaseBackground = () => {};
    const { backdrop, input, hint, qualityButtons, qualityDesc, perfToggle, submitBtn } = this._createModal();
    this.backdrop = backdrop;
    this._fade = createDialogFade(backdrop);
    this.input = input;
    this.hint = hint;
    this._quality = DEFAULT_QUALITY;
    this.qualityButtons = qualityButtons;
    this.qualityDesc = qualityDesc;
    this.perfToggle = perfToggle;
    this.submitBtn = submitBtn;
    this._hintIsError = false;
    this._setHint(false);
    // Tab and Shift+Tab wrap between the controls instead of reaching the page behind.
    this._releaseFocusTrap = trapFocus([this.input, ...this.qualityButtons, this.perfToggle, this.submitBtn], () => this.isOpen);
  }

  /** Builds the dialog and returns the elements the modal keeps; the panel is only needed here. */
  _createModal() {
    const backdrop = document.createElement('div');
    backdrop.id = 'nickname-backdrop';
    backdrop.style.cssText = `
      position: fixed;
      inset: 0;
      background: rgba(0,0,0,0.75);
      backdrop-filter: blur(3px);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 300;
      pointer-events: auto;
    `;

    const panel = document.createElement('div');
    panel.id = 'nickname-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', HEADING_ID);
    panel.style.cssText = `
      position: relative;
      width: 380px;
      max-width: 90vw;
      background: linear-gradient(180deg, rgba(20,16,24,0.98) 0%, rgba(10,8,14,0.98) 100%);
      border: 1px solid #ff6644;
      box-shadow: 0 0 24px rgba(255,60,20,0.35), 0 0 60px rgba(0,0,0,0.6);
      border-radius: 10px;
      padding: 30px 32px;
      color: #fff;
    `;

    const heading = document.createElement('div');
    heading.style.cssText = `
      font-family: 'Orbitron', 'Segoe UI', sans-serif;
      font-size: 26px;
      font-weight: 900;
      letter-spacing: 3px;
      text-transform: uppercase;
      text-align: center;
      margin-bottom: 4px;
      background: linear-gradient(180deg, #fff 0%, #ff6644 50%, #ff2200 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    `;
    heading.id = HEADING_ID;
    heading.textContent = 'Mirror Duel';
    panel.appendChild(heading);

    const intro = document.createElement('div');
    intro.style.cssText = `
      font-family: 'Courier New', monospace;
      font-size: 13px;
      color: #ffaa44;
      text-align: center;
      margin-bottom: 20px;
      opacity: 0.9;
    `;
    intro.textContent = 'Enter your name to join the arena';
    panel.appendChild(intro);

    const input = document.createElement('input');
    input.id = 'nickname-input';
    input.type = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    // Announced by a screen reader as the field name, followed by the hint below it.
    input.setAttribute('aria-label', 'Nickname');
    input.setAttribute('aria-describedby', HINT_ID);
    input.style.cssText = `
      display: block;
      width: 100%;
      box-sizing: border-box;
      font-family: 'Courier New', monospace;
      font-size: 16px;
      color: #fff;
      background: rgba(0,0,0,0.4);
      border: 1px solid #666;
      border-radius: 6px;
      padding: 10px 12px;
      margin-bottom: 8px;
      text-align: center;
      letter-spacing: 1px;
    `;
    panel.appendChild(input);

    const hint = document.createElement('div');
    hint.id = HINT_ID;
    // Polite live region, so the "Please enter a name" error is read out when it appears.
    hint.setAttribute('aria-live', 'polite');
    hint.style.cssText = `
      font-family: 'Courier New', monospace;
      font-size: 11px;
      text-align: center;
      margin-bottom: 14px;
      min-height: 14px;
    `;
    panel.appendChild(hint);

    // The pre-join parameters: quality and the perf overlay, chosen before the
    // room is joined and read by the game from the payload. Defaults are the
    // URL's ?quality=/?perf=1 switches, so a shared link keeps its settings.
    const qualitySection = document.createElement('div');
    qualitySection.style.cssText = 'margin-bottom: 12px;';
    const qualityLabel = document.createElement('div');
    qualityLabel.id = QUALITY_LABEL_ID;
    qualityLabel.textContent = 'Quality';
    qualityLabel.style.cssText = `
      font-family: 'Courier New', monospace;
      font-size: 11px;
      letter-spacing: 2px;
      text-transform: uppercase;
      color: #cccccc;
      margin-bottom: 6px;
    `;
    const qualityGroup = document.createElement('div');
    qualityGroup.setAttribute('role', 'radiogroup');
    qualityGroup.setAttribute('aria-labelledby', QUALITY_LABEL_ID);
    qualityGroup.style.cssText = `
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
    `;
    const qualityButtons = PRESET_ORDER.map(name => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.classList.add('nickname-quality-btn');
      btn.textContent = name.charAt(0).toUpperCase() + name.slice(1);
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      btn.tabIndex = -1;
      btn.style.cssText = `
        text-align: center;
        font-family: 'Courier New', monospace;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 1px;
        padding: 8px 4px;
        border-radius: 6px;
        cursor: pointer;
        transition: border-color 0.15s ease-out, color 0.15s ease-out, background 0.15s ease-out, box-shadow 0.15s ease-out, transform 0.1s ease-out;
      `;
      btn.addEventListener('click', () => this._selectQuality(name));
      btn.addEventListener('keydown', e => this._onQualityKey(e));
      qualityGroup.appendChild(btn);
      return btn;
    });
    const qualityDesc = document.createElement('div');
    qualityDesc.id = QUALITY_DESC_ID;
    qualityDesc.setAttribute('aria-live', 'polite');
    qualityDesc.style.cssText = `
      font-family: 'Courier New', monospace;
      font-size: 10px;
      text-align: center;
      color: #888;
      min-height: 14px;
      margin-top: 6px;
    `;
    qualitySection.appendChild(qualityLabel);
    qualitySection.appendChild(qualityGroup);
    qualitySection.appendChild(qualityDesc);
    panel.appendChild(qualitySection);

    const perfRow = document.createElement('label');
    perfRow.style.cssText = `
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 18px;
      cursor: pointer;
    `;
    const perfText = document.createElement('span');
    perfText.textContent = 'Show perf overlay';
    perfText.style.cssText = `
      font-family: 'Courier New', monospace;
      font-size: 11px;
      letter-spacing: 2px;
      text-transform: uppercase;
      color: #cccccc;
    `;
    const perfToggle = document.createElement('input');
    perfToggle.type = 'checkbox';
    perfToggle.id = PERF_TOGGLE_ID;
    perfToggle.checked = false;
    perfToggle.style.cssText = `
      position: absolute;
      opacity: 0;
      width: 1px;
      height: 1px;
      pointer-events: none;
    `;
    const perfSwitch = document.createElement('span');
    perfSwitch.classList.add('nickname-perf-switch');
    perfSwitch.setAttribute('aria-hidden', 'true');
    perfSwitch.style.cssText = `
      position: relative;
      display: block;
      flex: 0 0 auto;
      width: 36px;
      height: 20px;
    `;
    const perfKnob = document.createElement('span');
    perfKnob.classList.add('nickname-perf-knob');
    perfKnob.style.cssText = `
      position: absolute;
      top: 2px;
      left: 2px;
      width: 14px;
      height: 14px;
    `;
    perfSwitch.appendChild(perfKnob);
    perfRow.appendChild(perfText);
    perfRow.appendChild(perfToggle);
    perfRow.appendChild(perfSwitch);
    panel.appendChild(perfRow);

    // A real button, so it is reachable with Tab and reacts to Enter and Space.
    const submitBtn = document.createElement('button');
    submitBtn.id = 'nickname-submit';
    submitBtn.type = 'button';
    submitBtn.style.cssText = `
      display: block;
      width: 100%;
      box-sizing: border-box;
      font-family: 'Orbitron', 'Segoe UI', sans-serif;
      font-size: 15px;
      font-weight: 900;
      letter-spacing: 2px;
      text-transform: uppercase;
      text-align: center;
      color: #ffcc66;
      background: rgba(20,15,5,0.85);
      border: 2px solid #ffaa44;
      box-shadow: 0 0 8px rgba(255,170,68,0.4);
      border-radius: 6px;
      padding: 10px;
      cursor: pointer;
      user-select: none;
    `;
    submitBtn.textContent = 'Join Battle';
    submitBtn.addEventListener('click', () => this._trySubmit());
    panel.appendChild(submitBtn);

    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') this._trySubmit();
    });
    // Cap by whole characters instead of `maxlength` (UTF-16 units), so 12 emoji fit.
    // Skipped during IME composition, where rewriting the value would break the
    // composition; the `compositionend` pass and the submit cleanup catch it after.
    const limitInput = e => {
      // Typing again clears a previous "Please enter a name" error.
      if (this._hintIsError) this._setHint(false);
      if (e.isComposing) return;
      const limited = limitNicknameInput(input.value);
      if (limited !== input.value) input.value = limited;
    };
    input.addEventListener('input', limitInput);
    input.addEventListener('compositionend', limitInput);

    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);
    return { backdrop, input, hint, qualityButtons, qualityDesc, perfToggle, submitBtn };
  }

  /** Sets the chosen preset: the buttons, the description line and the stored field. */
  _selectQuality(name) {
    const quality = normalizeQuality(name);
    this._quality = quality;
    for (let i = 0; i < this.qualityButtons.length; i++) {
      const on = PRESET_ORDER[i] === quality;
      this.qualityButtons[i].setAttribute('aria-checked', on ? 'true' : 'false');
      this.qualityButtons[i].tabIndex = on ? 0 : -1;
    }
    this.qualityDesc.textContent = presetDescription(quality);
  }

  // Arrow keys move between the presets (the radiogroup pattern: one Tab stop).
  _onQualityKey(e) {
    const index = PRESET_ORDER.indexOf(this._quality);
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = Math.min(index + 1, PRESET_ORDER.length - 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = Math.max(index - 1, 0);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = PRESET_ORDER.length - 1;
    else return;
    e.preventDefault();
    this._selectQuality(PRESET_ORDER[next]);
    this.qualityButtons[next].focus();
  }

  /** Shows the length hint, or the empty-name error, and marks the input to match. */
  _setHint(isError) {
    this._hintIsError = isError;
    this.hint.textContent = isError ? HINT_EMPTY_TEXT : HINT_TEXT;
    this.hint.style.color = isError ? HINT_ERROR_COLOR : HINT_COLOR;
    if (isError) this.input.setAttribute('aria-invalid', 'true');
    else this.input.removeAttribute('aria-invalid');
  }

  _trySubmit() {
    // The button can keep focus while the modal fades out; a Space press (dash) must not submit twice.
    if (!this.isOpen) return;
    const raw = this.input.value;
    // Strip control characters and surrounding whitespace, cap the length.
    const cleaned = cleanNickname(raw);

    if (cleaned.length === 0) {
      this.input.classList.remove('shake');
      // force reflow so the animation can retrigger
      void this.input.offsetWidth;
      this.input.classList.add('shake');
      this._setHint(true);
      this.input.focus();
      return;
    }

    try {
      localStorage.setItem(STORAGE_KEY, cleaned);
    } catch {
      // localStorage unavailable (private browsing, etc.) - not critical.
    }

    const quality = normalizeQuality(this._quality);
    const perf = this.perfToggle.checked === true;

    if (this.audio) this.audio.playUiClick();
    this.close();
    if (this._onSubmit) this._onSubmit({ name: cleaned, quality, perf });
  }

  /**
   * Shows the modal and invokes onSubmit({ name, quality, perf }) once a
   * valid name is confirmed. The modal cannot be dismissed without submitting.
   */
  show(onSubmit) {
    this._onSubmit = onSubmit;
    this._setHint(false);

    let suggested = null;
    try {
      suggested = localStorage.getItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    // A stored name is cleaned like a typed one, so a hand-edited value cannot prefill an over-long name.
    this.input.value = cleanNickname(suggested) || randomNickname();
    // Pre-join parameters start from the URL's ?quality=/?perf=1 switches.
    this._selectQuality(qualityName(currentSearch()));
    this.perfToggle.checked = perfEnabled(currentSearch());

    // A second show() while open must not lose the first release function.
    this._releaseBackground();
    this.isOpen = true;
    // The page behind (canvas, HUD, help button) is out of reach of Tab and a screen reader while open.
    this._releaseBackground = inertBackground(this.backdrop);
    this._fade.show();

    // Select the suggested text so typing immediately replaces it.
    requestAnimationFrame(() => {
      this.input.focus();
      this.input.select();
    });
  }

  close() {
    this.isOpen = false;
    this._releaseBackground();
    // Drop focus, so game keys (Space, Enter) no longer reach the dialog controls.
    this.input.blur();
    for (const btn of this.qualityButtons) btn.blur();
    this.perfToggle.blur();
    this.submitBtn.blur();
    this._fade.hide();
  }

  destroy() {
    this._releaseFocusTrap();
    this._releaseBackground();
    this._fade.cancel();
    if (this.backdrop && this.backdrop.parentNode) this.backdrop.parentNode.removeChild(this.backdrop);
  }
}
