import { Vec3 } from 'playcanvas';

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
    window.addEventListener('keydown', e => {
      this.keys[e.key.toLowerCase()] = true;
      if (e.key.toLowerCase() === 'r') this.fire = true;
      if (e.key === ' ') this.dash = true;
      if (e.key.toLowerCase() === 'f') this.shield = true;
    });
    window.addEventListener('keyup', e => {
      this.keys[e.key.toLowerCase()] = false;
      if (e.key.toLowerCase() === 'r') this.fire = false;
      if (e.key === ' ') this.dash = false;
      if (e.key.toLowerCase() === 'f') this.shield = false;
    });

    this._canvas.addEventListener('mousemove', e => this.onMouseMove(e));
    this._canvas.addEventListener('mousedown', e => {
      if (e.button === 0) {
        this.inputSlash = true;
      }
    });
    this._canvas.addEventListener('mouseup', e => {
      if (e.button === 0) {
        this.inputSlash = false;
      }
    });
  }

  onMouseMove(e) {
    const rect = this._canvas.getBoundingClientRect();
    // canvas.width/height always track CSS pixel size in this app (PlayCanvas
    // clamps its internal pixel ratio to 1 since maxPixelRatio is never set),
    // so screen coordinates must stay in plain CSS pixels too - no
    // devicePixelRatio scaling here, or aiming breaks on HiDPI displays
    // (e.g. Mac Retina) and at non-100% browser zoom.
    this._screenX = e.clientX - rect.left;
    this._screenY = e.clientY - rect.top;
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

    const canvasW = this._canvas.width;
    const canvasH = this._canvas.height;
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
