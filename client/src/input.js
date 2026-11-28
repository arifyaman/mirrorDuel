import { Vec3 } from 'playcanvas';
import { cssWidth, cssHeight, cssLeft, cssTop } from './css-size.js';

// Height of the floor surface the cursor is projected onto (see AGENTS.md).
const GROUND_PLANE_Y = -0.5;

export class Input {
  constructor(canvas, network) {
    this.keys = {};
    this.mouseX = 0;
    this.mouseY = 0;
    this.fire = false;
    this.dash = false;
    this.shield = false;
    this.inputSlash = false;
    this._rayOrigin = new Vec3();
    this._rayDir = new Vec3();
    this._cam = null;
    this._canvas = canvas;
    // Last cursor position in canvas CSS pixels; unknown until the first mouse move.
    this._screenX = 0;
    this._screenY = 0;
    this._hasPointer = false;
  }

  setCamera(cameraComponent) {
    this._cam = cameraComponent.camera;
  }

  init() {
    window.addEventListener('keydown', e => this.onKeyDown(e));
    window.addEventListener('keyup', e => this.onKeyUp(e));

    this._canvas.addEventListener('mousemove', e => this.onMouseMove(e));
    this._canvas.addEventListener('mousedown', e => {
      if (e.button === 0) {
        this.inputSlash = true;
      }
    });
    // Listen on the window, not the canvas: a button released over a HUD
    // element or outside the page must still end the slash.
    window.addEventListener('mouseup', e => {
      if (e.button === 0) {
        this.inputSlash = false;
      }
    });

    // No keyup/mouseup arrives for a key or button released while the window
    // is unfocused or the tab is hidden (alt-tab, a browser shortcut, a
    // dialog), which would leave the player walking or casting on their own.
    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.releaseAll();
    });
  }

  onKeyDown(e) {
    const key = e.key.toLowerCase();
    this.keys[key] = true;
    if (key === 'r') this.fire = true;
    if (key === ' ') this.dash = true;
    if (key === 'f') this.shield = true;
  }

  onKeyUp(e) {
    const key = e.key.toLowerCase();
    this.keys[key] = false;
    if (key === 'r') this.fire = false;
    if (key === ' ') this.dash = false;
    if (key === 'f') this.shield = false;
  }

  // Drop every held key and skill button. The aim point is kept: the cursor
  // has not moved, only the focus has.
  releaseAll() {
    for (const key in this.keys) this.keys[key] = false;
    this.fire = false;
    this.dash = false;
    this.shield = false;
    this.inputSlash = false;
  }

  onMouseMove(e) {
    // Screen coordinates stay in plain CSS pixels and refreshAim() projects
    // them against the CSS size of the canvas, so aiming is independent of
    // the render pixel ratio (HiDPI displays, browser zoom, ?quality=low).
    // The canvas position comes from css-size.js, which does not ask the
    // layout for it on every mouse event.
    this._screenX = e.clientX - cssLeft(this._canvas);
    this._screenY = e.clientY - cssTop(this._canvas);
    this._hasPointer = true;
    this.refreshAim();
  }

  // Re-project the last known cursor position onto the ground plane. Called on
  // every mouse move and once per frame, so the aim point keeps tracking the
  // cursor when the camera follows the players while the mouse sits still.
  // Must run while the camera is at its unshaken rest position (start of the
  // frame), or a hit shake would wobble the aim.
  refreshAim() {
    const cam = this._cam;
    if (!cam || !this._hasPointer) return;

    const canvasW = cssWidth(this._canvas);
    const canvasH = cssHeight(this._canvas);
    const from = this._rayOrigin;
    const to = this._rayDir;
    cam.screenToWorld(this._screenX, this._screenY, cam.nearClip, canvasW, canvasH, from);
    cam.screenToWorld(this._screenX, this._screenY, cam.farClip, canvasW, canvasH, to);

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;

    if (Math.abs(dy) > 0.001) {
      const t = (GROUND_PLANE_Y - from.y) / dy;
      this.mouseX = from.x + dx * t;
      this.mouseY = from.z + dz * t;
    }
  }
}
