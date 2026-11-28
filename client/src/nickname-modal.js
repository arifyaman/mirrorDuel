import { REDUCED_MOTION_QUERY } from './reduced-motion.js';
import { trapFocus } from './focus-trap.js';
import { inertBackground } from './background-inert.js';
import { cleanNickname, limitNicknameInput, MAX_NICKNAME_LENGTH } from './nickname.js';

const STYLE_ID = 'nickname-modal-styles';
const STORAGE_KEY = 'mirrorDuel.nickname';
const HEADING_ID = 'nickname-heading';
const HINT_ID = 'nickname-hint';
const HINT_TEXT = `Max ${MAX_NICKNAME_LENGTH} characters`;
const HINT_EMPTY_TEXT = 'Please enter a name';
const HINT_COLOR = '#888';
const HINT_ERROR_COLOR = '#ff6666';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #nickname-backdrop {
      opacity: 0;
      transition: opacity 0.2s ease-out;
    }
    #nickname-backdrop.visible {
      opacity: 1;
    }
    #nickname-panel {
      transform: scale(0.92);
      transition: transform 0.2s ease-out;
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
    const { backdrop, input, hint, submitBtn } = this._createModal();
    this.backdrop = backdrop;
    this.input = input;
    this.hint = hint;
    this.submitBtn = submitBtn;
    this._hintIsError = false;
    this._setHint(false);
    // Tab and Shift+Tab wrap between the name field and the button instead of reaching the page behind.
    this._releaseFocusTrap = trapFocus([this.input, this.submitBtn], () => this.isOpen);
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
      margin-bottom: 18px;
      min-height: 14px;
    `;
    panel.appendChild(hint);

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
    return { backdrop, input, hint, submitBtn };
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
    } catch (e) {
      // localStorage unavailable (private browsing, etc.) — not critical.
    }

    if (this.audio) this.audio.playUiClick();
    this.close();
    if (this._onSubmit) this._onSubmit(cleaned);
  }

  /**
   * Shows the modal and invokes onSubmit(name) once a valid name is
   * confirmed. The modal cannot be dismissed without submitting.
   */
  show(onSubmit) {
    this._onSubmit = onSubmit;
    this._setHint(false);

    let suggested = null;
    try {
      suggested = localStorage.getItem(STORAGE_KEY);
    } catch (e) {
      // ignore
    }
    // A stored name is cleaned like a typed one, so a hand-edited value cannot prefill an over-long name.
    this.input.value = cleanNickname(suggested) || randomNickname();

    // A second show() while open must not lose the first release function.
    this._releaseBackground();
    this.isOpen = true;
    // The page behind (canvas, HUD, help button) is out of reach of Tab and a screen reader while open.
    this._releaseBackground = inertBackground(this.backdrop);
    this.backdrop.style.display = 'flex';
    void this.backdrop.offsetHeight;
    this.backdrop.classList.add('visible');

    // Select the suggested text so typing immediately replaces it.
    requestAnimationFrame(() => {
      this.input.focus();
      this.input.select();
    });
  }

  close() {
    this.isOpen = false;
    this._releaseBackground();
    // Drop focus, so game keys (Space, Enter) no longer reach the input or the button.
    this.input.blur();
    this.submitBtn.blur();
    this.backdrop.classList.remove('visible');
    setTimeout(() => {
      if (!this.isOpen) this.backdrop.style.display = 'none';
    }, 200);
  }

  destroy() {
    this._releaseFocusTrap();
    this._releaseBackground();
    if (this.backdrop && this.backdrop.parentNode) this.backdrop.parentNode.removeChild(this.backdrop);
  }
}
