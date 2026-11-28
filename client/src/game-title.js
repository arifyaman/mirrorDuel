import { prefersReducedMotion } from './reduced-motion.js';

// Subtitle hop when the local player uses a skill.
export const TITLE_JUMP_MS = 500;
const TITLE_JUMP_SCALE = 0.12; // peak extra scale at mid-jump
const TITLE_JUMP_HEIGHT = 6;   // peak upward hop in px
// Mouse parallax of the whole title block.
const PARALLAX_X_PX = 12;
const PARALLAX_Y_PX = 6;
const PARALLAX_TILT_X_DEG = -2;
const PARALLAX_TILT_Y_DEG = 3;

const NO_JUMP = Object.freeze({ scale: 1, y: 0 });

// Scale and vertical offset of the jump `elapsedMs` after it started:
// one half sine, back at rest (the shared NO_JUMP object) outside 0..TITLE_JUMP_MS.
export function titleJump(elapsedMs, out) {
  if (!(elapsedMs > 0 && elapsedMs < TITLE_JUMP_MS)) return NO_JUMP;
  const arc = Math.sin((elapsedMs / TITLE_JUMP_MS) * Math.PI);
  out.scale = 1 + arc * TITLE_JUMP_SCALE;
  out.y = -arc * TITLE_JUMP_HEIGHT;
  return out;
}

export class GameTitle {
  constructor() {
    this.container = null;
    this.title = null;
    this.subtitle = null;
    this.mouseX = 0;
    this.mouseY = 0;
    this.jumping = false;
    this._still = false;
    this.jumpTime = 0;
    this._jump = { scale: 1, y: 0 };
    // The two transforms are only written when what they are built from has
    // changed: the mouse, the window size or the jump. An idle title costs no
    // string building and no style recalculation per frame.
    this._viewW = 0;
    this._viewH = 0;
    this._dirty = true;
    this._subtitleScale = -1; // last scale written to the subtitle, -1 = none yet
    this.createElements();
  }

  createElements() {
    this.container = document.createElement('div');
    this.container.style.cssText = `
      position: fixed;
      top: 36px;
      left: 50%;
      transform: translateX(-50%);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      pointer-events: none;
      z-index: 200;
      will-change: transform;
    `;

    // Main title
    this.title = document.createElement('div');
    this.title.style.cssText = `
      font-family: 'Orbitron', 'Segoe UI', sans-serif;
      font-size: 72px;
      font-weight: 900;
      color: #fff;
      text-transform: uppercase;
      letter-spacing: 14px;
      text-shadow:
        0 0 8px #f00,
        0 0 20px rgba(255,50,0,0.5),
        0 0 40px rgba(255,0,0,0.2);
      line-height: 1.2;
      background: linear-gradient(180deg, #fff 0%, #ff6644 50%, #ff2200 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
      filter: drop-shadow(0 0 8px rgba(255,50,0,0.4));
    `;
    this.title.textContent = 'MIRROR DUEL!';

    // Subtitle
    this.subtitle = document.createElement('div');
    this.subtitle.style.cssText = `
      font-family: 'Courier New', monospace;
      font-size: 24px;
      font-weight: bold;
      color: #ffaa44;
      letter-spacing: 2px;
      text-shadow:
        0 0 6px rgba(255,170,50,0.6),
        0 0 12px rgba(255,100,0,0.3);
      text-transform: uppercase;
      opacity: 0.85;
      text-align: center;
      max-width: 360px;
      line-height: 1.5;
      will-change: transform;
    `;
    this.subtitle.innerHTML = 'Using a spell gives 50% cooldown for your opponent!';

    this.container.appendChild(this.title);
    this.container.appendChild(this.subtitle);
    document.body.appendChild(this.container);

    window.addEventListener('mousemove', e => {
      if (e.clientX === this.mouseX && e.clientY === this.mouseY) return;
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      this._dirty = true;
    });
    // The window size is read here and on resize, not on every frame.
    this._readViewSize();
    window.addEventListener('resize', () => this._readViewSize());
  }

  _readViewSize() {
    this._viewW = window.innerWidth;
    this._viewH = window.innerHeight;
    this._dirty = true;
  }

  triggerJump() {
    // The hop is decoration only, so it is skipped under prefers-reduced-motion.
    if (this.jumping || prefersReducedMotion()) return;
    this.jumping = true;
    this.jumpTime = performance.now();
  }

  update() {
    // Under prefers-reduced-motion the title stays put: no parallax, no hop.
    if (prefersReducedMotion()) {
      this.jumping = false;
      if (!this._still) {
        this._still = true;
        this.container.style.transform = 'translateX(-50%)';
        this.subtitle.style.transform = 'none';
        // Whatever comes after the still pose has to be written again.
        this._dirty = true;
        this._subtitleScale = -1;
      }
      return;
    }
    this._still = false;

    let jump = NO_JUMP;
    if (this.jumping) {
      jump = titleJump(performance.now() - this.jumpTime, this._jump);
      // The frame that ends the jump still writes, to put the title back at rest.
      if (jump === NO_JUMP) this.jumping = false;
      this._dirty = true;
    }
    if (!this._dirty) return;
    this._dirty = false;

    // Mouse parallax offset
    const centerX = this._viewW / 2;
    const centerY = this._viewH / 2;
    const dx = (this.mouseX - centerX) / centerX;
    const dy = (this.mouseY - centerY) / centerY;

    this.container.style.transform = `
      translateX(calc(-50% + ${dx * PARALLAX_X_PX}px))
      translateY(${dy * PARALLAX_Y_PX + jump.y}px)
      rotateX(${dy * PARALLAX_TILT_X_DEG}deg)
      rotateY(${dx * PARALLAX_TILT_Y_DEG}deg)
    `;

    if (jump.scale !== this._subtitleScale) {
      this._subtitleScale = jump.scale;
      this.subtitle.style.transform = `scale(${jump.scale})`;
    }
  }

  destroy() {
    if (this.container && this.container.parentNode) {
      this.container.parentNode.removeChild(this.container);
    }
  }
}
