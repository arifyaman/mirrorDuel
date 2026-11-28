import { Color, Entity, StandardMaterial, Vec3, BLEND_NORMAL } from 'playcanvas';
import { cssWidth, cssHeight } from './css-size.js';
import { playerPalette } from './palette.js';
import { toColor } from './physics/to-color.js';
import { NO_SHADOW } from './no-shadow.js';
import { HUD_SKILLS } from './skills.js';
import { MAX_HEALTH, shieldActiveRemaining } from './game-constants.js';
import {
  COOLDOWN_BARS, COOLDOWN_BAR_WIDTH, COOLDOWN_BAR_THICKNESS, COOLDOWN_BAR_OPACITY,
  cooldownBarFill, cooldownBarOffsetX,
} from './cooldown-bars.js';
import { prefersReducedMotion } from './reduced-motion.js';
import { nameLabelTransform } from './name-label.js';
import { keepsShownResult } from './round-result.js';

// Height of the name tag above the player's position, in world units.
const NAME_LABEL_HEIGHT = 1.6;

// Health bar fill colour bands: green above 60%, yellow above 30%, red below.
const HEALTH_BAND_HIGH = 0.6;
const HEALTH_BAND_MID = 0.3;
const HEALTH_BAND_COLORS = [
  { diffuse: new Color(0.0, 0.85, 0.1), emissive: new Color(0.0, 0.8, 0.1) },
  { diffuse: new Color(0.85, 0.7, 0.0), emissive: new Color(0.8, 0.6, 0.0) },
  { diffuse: new Color(0.9, 0.1, 0.0), emissive: new Color(0.9, 0.0, 0.0) }
];

// Cooldown-ready cue: the HUD icon pops and glows in its skill colour once, the
// moment its cooldown reaches zero. Purely cosmetic, driven by the same cooldown
// values the ring already shows.
const READY_PULSE_MS = 380;
const READY_PULSE_SCALE = 1.22;
// A skill icon is drawn dimmed while its cooldown runs, so ready and not-ready
// read at a glance and not only through the ring.
const ICON_OPACITY_READY = '1';
const ICON_OPACITY_COOLING = '0.35';
// While the shield is up, its HUD ring turns into a countdown of the active second:
// a thicker, brighter ring that drains from full, with the icon kept at full
// brightness. When the shield drops, the ring goes back to showing the cooldown.
const HUD_SHIELD_SLOT = 2;
const RING_STROKE_WIDTH = '4';
const RING_STROKE_WIDTH_ACTIVE = '7';
const RING_ACTIVE_COLOR = '#cfe4ff';
// End-of-round banner colours: red for the loser, green for the winner.
const BANNER_LOSE_COLOR = '#ff2244';
const BANNER_WIN_COLOR = '#00ff88';
// Banner text scales with the viewport so it stays on one line on a phone.
const BANNER_FONT_SIZE = 'clamp(32px, 10vw, 72px)';
// The banner pops in slightly oversized and settles while it fades in.
const BANNER_START_SCALE = 1.15;
const BANNER_TRANSITION = 'opacity 0.3s ease-in, transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)';
// On a new round the banner fades out instead of vanishing in one frame.
const BANNER_CLEAR_TRANSITION = 'opacity 0.2s ease-out';
// Letter spacing and glow radii in em, so they shrink with the font on small
// screens (equal to 4px, 20px and 40px at the 72px desktop size).
const BANNER_LETTER_SPACING = '0.056em';
const BANNER_GLOW_INNER = '0.28em';
const BANNER_GLOW_OUTER = '0.56em';
// Hit flash: a red full-screen tint that appears at once and fades out.
const HIT_FLASH_COLOR = 'rgba(255,0,0,0.35)';
const HIT_FLASH_FADE_MS = 250;
const HIT_FLASH_FADE = 'opacity ' + HIT_FLASH_FADE_MS / 1000 + 's ease-out';
const HIT_FLASH_FADE_TIMING = { duration: HIT_FLASH_FADE_MS, easing: 'ease-out' };
const ICON_DIM_TRANSITION = 'opacity 0.12s ease-out';
// Low-health vignette: red edge glow on the local player's screen once their health
// drops into the red health-bar band. It deepens as health falls and breathes slowly.
// Purely cosmetic, driven by the health value the snapshot already carries.
const LOW_HEALTH_MAX_OPACITY = 0.85;
const LOW_HEALTH_MIN_OPACITY = 0.35;
const LOW_HEALTH_PULSE_MS = 1100;
const LOW_HEALTH_STEPS = 20;

// True when the snapshot holds a player with this id. A plain loop, so the
// per-snapshot clean-up scans build no closure and no Set.
function hasPlayerId(players, id) {
  for (let i = 0; i < players.length; i++) {
    if (players[i].id === id) return true;
  }
  return false;
}

export class UI {
  constructor(app, circumference, cameraComponent) {
    this.app = app;
    this.circumference = circumference;
    this.cameraComponent = cameraComponent;
    this.healthBarEntities = new Map();
    // Player id -> { el, visible, transform, text } for the DOM name tags.
    this.nameLabels = new Map();
    // Scratch vectors for projecting a label to the screen, reused every frame.
    this._labelWorldPos = new Vec3();
    this._labelScreenPos = new Vec3();
    // World-space cooldown bars, indexed like COOLDOWN_BARS; null until first used.
    this.cooldownBars = COOLDOWN_BARS.map(() => null);
    this.rings = [];
    this.texts = [];
    this.skillWrappers = [];
    this.skillIcons = [];
    // Last string written to each HUD cooldown label, so the DOM is only touched
    // when the displayed text actually changes.
    this._lastLabels = ['', '', ''];
    // Last cooldown value written to each HUD icon. -1 = nothing written yet, so the
    // first update always draws but never counts as "just became ready".
    this._lastCooldowns = [-1, -1, -1];
    // Whether each HUD ring is currently drawn in its "skill is active" style.
    this._ringActive = [false, false, false];
    // Optional hook: called with the HUD skill index (0 fire, 1 dash, 2 shield)
    // when that skill comes off cooldown, at the same moment as the ready pulse.
    this.onSkillReady = null;
    this.container = null;
    // Full-screen overlays, built by the two _create calls below.
    this.flashOverlay = null;
    this._hitFlash = null; // the running fade of the flash overlay, if any
    this.lowHealthVignette = null;
    this._lowHealthGlow = null;
    this._lowHealthPulse = null;
    this._lowHealthStep = 0;
    // End-of-round banner: the element is built on the first round end.
    this._banner = null;
    this._bannerShown = false;
    this._bannerIsMe = false;
    this._createCooldownElements();
    this._createFlashOverlay();
    this._createLowHealthVignette();
  }

  update(players, cooldowns, maxPerSkill, myPlayerId, names) {
    this._updateHealthBars(players);
    this._updateNameLabels(players, names);
    this._updateCooldownBars(players, myPlayerId);
    this._updateCooldowns(cooldowns, maxPerSkill);
    this._updateLowHealthVignette(players, myPlayerId);
  }

  _updateNameLabels(players, names) {
    if (!this.cameraComponent || !this.cameraComponent.camera) return;
    const camera = this.cameraComponent.camera;
    const canvas = this.app.graphicsDevice.canvas;
    // Labels are DOM elements, so they are placed in CSS pixels.
    const screenW = cssWidth(canvas);
    const screenH = cssHeight(canvas);
    const worldPos = this._labelWorldPos;
    const screenPos = this._labelScreenPos;

    for (const p of players) {
      let label = this.nameLabels.get(p.id);
      if (!label) {
        const el = document.createElement('div');
        el.style.cssText = `
          position: fixed;
          left: 0;
          top: 0;
          display: none;
          will-change: transform;
          font-family: 'Courier New', monospace;
          font-size: 13px;
          font-weight: bold;
          text-shadow: 0 0 4px rgba(0,0,0,0.9), 0 0 8px rgba(0,0,0,0.7);
          pointer-events: none;
          z-index: 140;
          white-space: nowrap;
        `;
        el.style.color = playerPalette(p.id).hex;
        document.body.appendChild(el);
        // Last values written to the element, so each style is only touched on change.
        label = { el, visible: false, pixelX: NaN, pixelY: NaN, transform: '', text: '' };
        this.nameLabels.set(p.id, label);
      }

      const visible = p.health > 0;
      if (visible !== label.visible) {
        label.visible = visible;
        label.el.style.display = visible ? 'block' : 'none';
      }
      if (!visible) continue;

      worldPos.set(p.x, p.y + NAME_LABEL_HEIGHT, p.z);
      camera.worldToScreen(worldPos, screenW, screenH, screenPos);
      // The transform string is only built when the label moved a whole pixel:
      // a standing player under a resting camera costs no string per snapshot.
      const pixelX = Math.round(screenPos.x);
      const pixelY = Math.round(screenPos.y);
      if (pixelX !== label.pixelX || pixelY !== label.pixelY) {
        label.pixelX = pixelX;
        label.pixelY = pixelY;
        const transform = nameLabelTransform(pixelX, pixelY);
        if (transform !== label.transform) {
          label.transform = transform;
          label.el.style.transform = transform;
        }
      }
      const text = (names && names[p.id]) || ('P' + p.id);
      if (text !== label.text) {
        label.text = text;
        label.el.textContent = text;
      }
    }

    // Drop the labels of players that left. At most two labels exist, so a scan of
    // the snapshot is cheaper than building a Set of ids every frame.
    for (const [id, label] of this.nameLabels) {
      if (!hasPlayerId(players, id)) {
        label.el.remove();
        this.nameLabels.delete(id);
      }
    }
  }

  _updateHealthBars(players) {
    for (const p of players) {
      let bar = this.healthBarEntities.get(p.id);
      if (!bar) {
        bar = this._createHealthBar(p.id);
        this.healthBarEntities.set(p.id, bar);
      }
      const dead = p.health <= 0;
      bar.bg.enabled = !dead;
      bar.fill.enabled = !dead;
      if (dead) continue;
      const ratio = Math.max(0, Math.min(1, p.health / MAX_HEALTH));
      const fullWidth = 1.6;
      // A transform write makes the engine rebuild the entity's world matrix and
      // the bar's bounding box on the next frame, so a bar is only moved or
      // resized when the snapshot actually differs from what it already shows.
      const resized = ratio !== bar.ratio;
      const moved = p.x !== bar.x || p.y !== bar.y || p.z !== bar.z;
      if (resized) {
        bar.ratio = ratio;
        bar.fill.setLocalScale(fullWidth * ratio, 0.08, 0.08);
      }
      if (moved) {
        bar.x = p.x;
        bar.y = p.y;
        bar.z = p.z;
        bar.bg.setPosition(p.x, p.y + 1.4, p.z);
      }
      if (moved || resized) {
        bar.fill.setPosition(p.x + (ratio - 1) * fullWidth * 0.5, p.y + 1.4, p.z);
      }
      // Only touch the material when the colour band actually changes;
      // material.update() per snapshot is wasted work at 60Hz.
      const band = ratio > HEALTH_BAND_HIGH ? 0 : ratio > HEALTH_BAND_MID ? 1 : 2;
      if (band !== bar.band) {
        bar.band = band;
        const colors = HEALTH_BAND_COLORS[band];
        const fillMat = bar.fill.render.material;
        fillMat.diffuse.copy(colors.diffuse);
        fillMat.emissive.copy(colors.emissive);
        fillMat.update();
      }
    }
    // At most two bars exist, so a scan of the snapshot is cheaper than building
    // a Set of ids on every snapshot.
    for (const [id, bar] of this.healthBarEntities) {
      if (!hasPlayerId(players, id)) {
        this._destroyHealthBar(bar);
        this.healthBarEntities.delete(id);
      }
    }
  }

  // Each bar's material goes in with its render component, so the box is built
  // with it instead of with the default material that is then swapped out.
  _createHealthBar(id) {
    const bg = new Entity('hpBg' + id);
    const bgMat = new StandardMaterial();
    bgMat.diffuse = new Color(0.15, 0.15, 0.15);
    bgMat.emissive = new Color(0.1, 0.1, 0.1);
    bgMat.opacity = 0.7;
    bgMat.blendType = BLEND_NORMAL;
    bgMat.alphaWrite = false;
    bgMat.update();
    bg.addComponent('render', { type: 'box', material: bgMat, ...NO_SHADOW });
    bg.setLocalScale(1.6, 0.08, 0.08);
    this.app.root.addChild(bg);

    const fill = new Entity('hpFill' + id);
    const fillMat = new StandardMaterial();
    fillMat.emissiveIntensity = 1.8;
    fillMat.roughness = 0.2;
    fillMat.metalness = 0.8;
    fillMat.update();
    fill.addComponent('render', { type: 'box', material: fillMat, ...NO_SHADOW });
    fill.setLocalScale(1.6, 0.08, 0.08);
    this.app.root.addChild(fill);

    // What the bar currently shows; NaN until its first snapshot, so that one
    // always writes.
    return { bg, fill, band: -1, ratio: NaN, x: NaN, y: NaN, z: NaN };
  }

  _destroyHealthBar(bar) {
    for (const entity of [bar.bg, bar.fill]) {
      // Entity.destroy() does not free the per-bar material, so do it here.
      const mat = entity.render.material;
      entity.destroy();
      mat.destroy();
    }
  }

  _createCooldownBar(def) {
    const bar = new Entity(def.name);
    const mat = new StandardMaterial();
    mat.diffuse = new Color(0, 0, 0);
    mat.emissive = toColor(def.color);
    mat.opacity = COOLDOWN_BAR_OPACITY;
    mat.blendType = BLEND_NORMAL;
    mat.alphaWrite = false;
    mat.update();
    bar.addComponent('render', { type: 'box', material: mat, ...NO_SHADOW });
    bar.setLocalScale(COOLDOWN_BAR_WIDTH, COOLDOWN_BAR_THICKNESS, COOLDOWN_BAR_THICKNESS);
    bar.enabled = false;
    this.app.root.addChild(bar);
    return bar;
  }

  // One bar per skill above the local player, created the first time it is needed.
  _updateCooldownBars(players, myPlayerId) {
    let me = null;
    for (let i = 0; i < players.length; i++) {
      if (players[i].id === myPlayerId) { me = players[i]; break; }
    }
    const alive = me !== null && me.health > 0;
    for (let i = 0; i < COOLDOWN_BARS.length; i++) {
      const def = COOLDOWN_BARS[i];
      let bar = this.cooldownBars[i];
      const fill = alive ? cooldownBarFill(me[def.field], def.max) : -1;
      if (fill < 0) {
        if (bar) bar.enabled = false;
        continue;
      }
      if (!bar) bar = this.cooldownBars[i] = this._createCooldownBar(def);
      bar.enabled = true;
      bar.setLocalScale(COOLDOWN_BAR_WIDTH * fill, COOLDOWN_BAR_THICKNESS, COOLDOWN_BAR_THICKNESS);
      bar.setPosition(me.x + cooldownBarOffsetX(fill), me.y + def.height, me.z);
    }
  }

  _createCooldownElements() {
    const ringSize = 52;
    const halfSide = 48;
    const triHeight = Math.round(halfSide * Math.sqrt(3));

    this.container = document.createElement('div');
    this.container.style.cssText = 'position:fixed;bottom:30px;right:20px;pointer-events:none;z-index:100;width:' + (halfSide * 2 + ringSize) + 'px;height:' + (triHeight + ringSize) + 'px;';

    for (let i = 0; i < HUD_SKILLS.length; i++) {
      const wrapper = document.createElement('div');
      wrapper.style.cssText = 'position:absolute;width:' + ringSize + 'px;height:' + ringSize + 'px;';

      if (i === 0) {
        wrapper.style.cssText += 'left:0;bottom:0;';
      } else if (i === 1) {
        wrapper.style.cssText += 'left:' + halfSide + 'px;bottom:' + triHeight + 'px;';
      } else {
        wrapper.style.cssText += 'right:0;bottom:0;';
      }

      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 80 80');
      svg.setAttribute('width', '80');
      svg.setAttribute('height', '80');
      svg.style.cssText = 'width:100%;height:100%;';

      const bg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      bg.setAttribute('cx', '40'); bg.setAttribute('cy', '40'); bg.setAttribute('r', '32');
      bg.setAttribute('fill', 'rgba(0,0,0,0.5)');
      bg.setAttribute('stroke', 'rgba(255,255,255,0.15)');
      bg.setAttribute('stroke-width', '4');
      svg.appendChild(bg);

      const ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      ring.setAttribute('cx', '40'); ring.setAttribute('cy', '40');
      ring.setAttribute('r', '32');
      ring.setAttribute('fill', 'none');
      ring.setAttribute('stroke', HUD_SKILLS[i].color);
      ring.setAttribute('stroke-width', RING_STROKE_WIDTH);
      ring.setAttribute('stroke-linecap', 'round');
      ring.setAttribute('stroke-dasharray', this.circumference);
      ring.setAttribute('stroke-dashoffset', this.circumference);
      ring.setAttribute('transform', 'rotate(-90 40 40)');
      svg.appendChild(ring);

      const iconSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      iconSvg.setAttribute('viewBox', '0 0 80 80');
      iconSvg.style.cssText = 'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);transition:' + ICON_DIM_TRANSITION + ';width:' + ringSize + 'px;height:' + ringSize + 'px;';

      const iconGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      iconGroup.setAttribute('transform', 'translate(40,40)');
      iconGroup.setAttribute('opacity', '0.85');

      const iconColor = HUD_SKILLS[i].color;
      iconGroup.setAttribute('stroke', iconColor);
      iconGroup.setAttribute('stroke-width', '2.8');
      iconGroup.setAttribute('stroke-linecap', 'round');
      iconGroup.setAttribute('stroke-linejoin', 'round');
      iconGroup.setAttribute('fill', 'none');

      if (i === 0) {
        const crosshair = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        crosshair.setAttribute('stroke', iconColor);
        crosshair.setAttribute('stroke-width', '2.5');

        const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('cx', '0'); circle.setAttribute('cy', '0'); circle.setAttribute('r', '11');
        circle.setAttribute('fill', 'none');
        crosshair.appendChild(circle);

        const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        dot.setAttribute('cx', '0'); dot.setAttribute('cy', '0'); dot.setAttribute('r', '1.5');
        dot.setAttribute('fill', iconColor);
        dot.setAttribute('stroke', 'none');
        crosshair.appendChild(dot);

        const topLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        topLine.setAttribute('x1', '0'); topLine.setAttribute('y1', '-16'); topLine.setAttribute('x2', '0'); topLine.setAttribute('y2', '-13');
        crosshair.appendChild(topLine);

        const bottomLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        bottomLine.setAttribute('x1', '0'); bottomLine.setAttribute('y1', '13'); bottomLine.setAttribute('x2', '0'); bottomLine.setAttribute('y2', '16');
        crosshair.appendChild(bottomLine);

        const leftLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        leftLine.setAttribute('x1', '-16'); leftLine.setAttribute('y1', '0'); leftLine.setAttribute('x2', '-13'); leftLine.setAttribute('y2', '0');
        crosshair.appendChild(leftLine);

        const rightLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        rightLine.setAttribute('x1', '13'); rightLine.setAttribute('y1', '0'); rightLine.setAttribute('x2', '16'); rightLine.setAttribute('y2', '0');
        crosshair.appendChild(rightLine);

        iconGroup.appendChild(crosshair);
      } else if (i === 1) {
        const bolt = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        bolt.setAttribute('points', '2,-16 -7,-1 0,-1 -3,16 9,-1 2,-1');
        bolt.setAttribute('fill', iconColor);
        bolt.setAttribute('stroke', iconColor);
        bolt.setAttribute('stroke-width', '1.5');
        iconGroup.appendChild(bolt);
      } else {
        const shield = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        shield.setAttribute('d', 'M0,-16 L14,-10 L14,3 C14,12 8,17 0,21 C-8,17 -14,12 -14,3 L-14,-10 Z');
        shield.setAttribute('fill', iconColor + '40');
        shield.setAttribute('stroke', iconColor);
        shield.setAttribute('stroke-width', '2.5');
        iconGroup.appendChild(shield);

        const innerLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        innerLine.setAttribute('x1', '0'); innerLine.setAttribute('y1', '-7');
        innerLine.setAttribute('x2', '0'); innerLine.setAttribute('y2', '12');
        innerLine.setAttribute('stroke', iconColor);
        innerLine.setAttribute('stroke-width', '2');
        iconGroup.appendChild(innerLine);

        const hLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        hLine.setAttribute('x1', '-7'); hLine.setAttribute('y1', '3');
        hLine.setAttribute('x2', '7'); hLine.setAttribute('y2', '3');
        hLine.setAttribute('stroke', iconColor);
        hLine.setAttribute('stroke-width', '2');
        iconGroup.appendChild(hLine);
      }

      iconSvg.appendChild(iconGroup);

      const keyLabel = document.createElement('div');
      keyLabel.style.cssText = 'position:absolute;top:-16px;left:50%;transform:translateX(-50%);color:rgba(255,255,255,0.6);font-family:monospace;font-size:10px;font-weight:bold;white-space:nowrap;';
      keyLabel.textContent = HUD_SKILLS[i].key;

      const label = document.createElement('div');
      label.style.cssText = 'position:absolute;bottom:-18px;left:50%;transform:translateX(-50%);color:rgba(255,255,255,0.5);font-family:monospace;font-size:10px;white-space:nowrap;';
      label.textContent = HUD_SKILLS[i].name;

      wrapper.appendChild(svg);
      wrapper.appendChild(iconSvg);
      wrapper.appendChild(keyLabel);
      wrapper.appendChild(label);
      this.container.appendChild(wrapper);

      this.rings.push(ring);
      this.texts.push(label);
      this.skillWrappers.push(wrapper);
      this.skillIcons.push(iconSvg);
      this._lastLabels[i] = label.textContent;
    }

    document.body.appendChild(this.container);
  }

  _updateCooldowns(cooldowns, maxPerSkill) {
    if (!this.rings.length) return;
    for (let i = 0; i < HUD_SKILLS.length; i++) {
      const ring = this.rings[i];
      const label = this.texts[i];
      if (!ring || !label) continue;
      const cd = cooldowns[i] || 0;
      const max = maxPerSkill[i];
      const last = this._lastCooldowns[i];
      this._lastCooldowns[i] = cd <= 0 ? 0 : cd;
      if (cd <= 0) {
        // Already drawn as ready: nothing to rewrite while the skill stays available.
        if (last === 0) continue;
        this._setRingActive(i, false);
        ring.setAttribute('stroke-dashoffset', 0);
        this._setSkillLabel(i, HUD_SKILLS[i].name);
        this.skillIcons[i].style.opacity = ICON_OPACITY_READY;
        if (last > 0) {
          this._pulseSkillReady(i);
          if (this.onSkillReady) this.onSkillReady(i);
        }
      } else {
        const activeLeft = i === HUD_SHIELD_SLOT ? shieldActiveRemaining(cd) : 0;
        const active = activeLeft > 0;
        const ratio = active ? activeLeft : 1 - (cd / max);
        ring.setAttribute('stroke-dashoffset', this.circumference * (1 - ratio));
        // Restyle only on a change: when the cooldown starts (last is 0 = ready or
        // -1 = never drawn) and when the skill's active phase begins or ends.
        if (last <= 0 || active !== this._ringActive[i]) {
          this._setRingActive(i, active);
          this.skillIcons[i].style.opacity = active ? ICON_OPACITY_READY : ICON_OPACITY_COOLING;
        }
        this._setSkillLabel(i, cd > 1
          ? Math.ceil(cd) + 's'
          : (cd > 0.02 ? cd.toFixed(2) + 's' : HUD_SKILLS[i].name));
      }
    }
  }

  _setRingActive(i, active) {
    if (this._ringActive[i] === active) return;
    this._ringActive[i] = active;
    const ring = this.rings[i];
    ring.setAttribute('stroke', active ? RING_ACTIVE_COLOR : HUD_SKILLS[i].color);
    ring.setAttribute('stroke-width', active ? RING_STROKE_WIDTH_ACTIVE : RING_STROKE_WIDTH);
  }

  _setSkillLabel(i, text) {
    if (this._lastLabels[i] === text) return;
    this._lastLabels[i] = text;
    this.texts[i].textContent = text;
  }

  // One-shot pop + glow on a skill icon when it comes off cooldown.
  _pulseSkillReady(i) {
    const wrapper = this.skillWrappers[i];
    if (!wrapper || typeof wrapper.animate !== 'function') return;
    const glow = HUD_SKILLS[i].color;
    const still = prefersReducedMotion();
    const peakScale = still ? 1 : READY_PULSE_SCALE;
    wrapper.animate([
      { transform: 'scale(1)', filter: 'drop-shadow(0 0 0 ' + glow + ') brightness(1)' },
      { transform: 'scale(' + peakScale + ')', filter: 'drop-shadow(0 0 10px ' + glow + ') brightness(1.6)', offset: 0.3 },
      { transform: 'scale(1)', filter: 'drop-shadow(0 0 0 ' + glow + ') brightness(1)' }
    ], { duration: READY_PULSE_MS, easing: 'ease-out' });
  }

  _createFlashOverlay() {
    this.flashOverlay = document.createElement('div');
    // Decorative only, so it is kept out of the accessibility tree.
    this.flashOverlay.setAttribute('aria-hidden', 'true');
    this.flashOverlay.style.cssText = `position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:150;background:${HIT_FLASH_COLOR};opacity:0;`;
    document.body.appendChild(this.flashOverlay);
  }

  // Two layers: the outer one carries the strength (eased with a CSS transition), the
  // inner one carries the red edge gradient and the breathing loop, so the two never
  // fight over the same opacity. The centre stays fully transparent to keep the duel
  // readable.
  _createLowHealthVignette() {
    this.lowHealthVignette = document.createElement('div');
    this.lowHealthVignette.setAttribute('aria-hidden', 'true');
    this.lowHealthVignette.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:140;opacity:0;transition:opacity 0.4s ease-out;';
    const glow = document.createElement('div');
    glow.style.cssText = 'width:100%;height:100%;background:radial-gradient(ellipse at center, rgba(255,0,0,0) 55%, rgba(255,20,30,0.28) 80%, rgba(200,0,20,0.6) 100%);';
    this.lowHealthVignette.appendChild(glow);
    document.body.appendChild(this.lowHealthVignette);
    this._lowHealthGlow = glow;
  }

  _updateLowHealthVignette(players, myPlayerId) {
    let health = MAX_HEALTH;
    for (const p of players) {
      if (p.id === myPlayerId) { health = p.health; break; }
    }
    // 0 when healthy or dead (the death label takes over), rising to 1 near zero
    // health. Quantised so the DOM is only written when the look actually changes.
    const ratio = health / MAX_HEALTH;
    const danger = ratio > 0 && ratio < HEALTH_BAND_MID ? 1 - ratio / HEALTH_BAND_MID : 0;
    const step = danger > 0 ? Math.max(1, Math.round(danger * LOW_HEALTH_STEPS)) : 0;
    if (step === this._lowHealthStep) return;
    const wasActive = this._lowHealthStep > 0;
    this._lowHealthStep = step;
    this.lowHealthVignette.style.opacity = step === 0
      ? '0'
      : String(LOW_HEALTH_MIN_OPACITY + (LOW_HEALTH_MAX_OPACITY - LOW_HEALTH_MIN_OPACITY) * (step / LOW_HEALTH_STEPS));

    const active = step > 0;
    if (active === wasActive) return;
    if (!active) {
      if (this._lowHealthPulse) this._lowHealthPulse.cancel();
      this._lowHealthPulse = null;
      return;
    }
    const still = prefersReducedMotion();
    if (still || typeof this._lowHealthGlow.animate !== 'function') return;
    this._lowHealthPulse = this._lowHealthGlow.animate(
      [{ opacity: 1 }, { opacity: 0.55 }],
      { duration: LOW_HEALTH_PULSE_MS, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' }
    );
  }

  // `strength` (0..1) is the starting opacity of the tint, see hit-flash.js.
  // The fade is a Web Animation from `strength` to the overlay's resting
  // opacity of 0: the same curve as a CSS transition, but restarting it needs
  // no style write and no forced layout in the middle of a snapshot (a
  // transition only restarts after the start state is committed by a layout
  // read, on the very frame the health bar, HUD and labels were just written).
  showHitIndicator(strength = 1) {
    const overlay = this.flashOverlay;
    if (typeof overlay.animate === 'function') {
      // A hit during the fade of the last one starts over from its own strength.
      if (this._hitFlash) this._hitFlash.cancel();
      this._hitFlash = overlay.animate([{ opacity: strength }, { opacity: 0 }], HIT_FLASH_FADE_TIMING);
      return;
    }
    overlay.style.transition = 'none';
    overlay.style.opacity = String(strength);
    void overlay.offsetHeight;
    overlay.style.transition = HIT_FLASH_FADE;
    overlay.style.opacity = '0';
  }

  // One reusable end-of-round banner: created on first use, then only restyled.
  showDeathLabel(isMe) {
    // Both players died: keep my own result on screen.
    if (keepsShownResult(this._bannerShown, this._bannerIsMe, isMe)) return;
    let label = this._banner;
    if (!label) {
      label = this._banner = document.createElement('div');
      label.className = 'death-label';
      // Announced once when shown; hidden from screen readers while faded out.
      label.setAttribute('role', 'status');
      label.style.cssText = `
        position:fixed;top:50%;left:50%;
        font-family:'Impact','Arial Black',sans-serif;font-size:${BANNER_FONT_SIZE};font-weight:900;white-space:nowrap;
        letter-spacing:${BANNER_LETTER_SPACING};text-transform:uppercase;pointer-events:none;z-index:200;
      `;
    }
    this._bannerIsMe = isMe;
    this._bannerShown = true;
    const color = isMe ? BANNER_LOSE_COLOR : BANNER_WIN_COLOR;
    label.textContent = isMe ? 'GOT SHIT ON!' : 'WINNER!';
    label.style.color = color;
    label.style.textShadow = `0 0 ${BANNER_GLOW_INNER} ${color}, 0 0 ${BANNER_GLOW_OUTER} ${color}`;
    // Start state without a transition, then ease to the resting state.
    label.style.transition = 'none';
    label.style.opacity = '0';
    // With reduced motion the banner only fades; it does not scale.
    const still = prefersReducedMotion();
    const startScale = still ? 1 : BANNER_START_SCALE;
    label.style.transform = `translate(-50%,-50%) scale(${startScale})`;
    label.setAttribute('aria-hidden', 'false');
    if (!label.parentNode) document.body.appendChild(label);
    void label.offsetWidth; // commit the start state so the transition runs
    label.style.transition = BANNER_TRANSITION;
    label.style.opacity = '1';
    label.style.transform = 'translate(-50%,-50%) scale(1)';
  }

  // Fades the banner out; the element stays in the page (transparent, no
  // pointer events) until the next round end or destroy().
  clearDeathLabels() {
    if (!this._bannerShown) return;
    this._bannerShown = false;
    const label = this._banner;
    label.style.transition = BANNER_CLEAR_TRANSITION;
    label.style.opacity = '0';
    label.setAttribute('aria-hidden', 'true');
  }

  destroy() {
    const banner = this._banner;
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    this._banner = null;
    this._bannerShown = false;
    for (const [, bar] of this.healthBarEntities) {
      this._destroyHealthBar(bar);
    }
    this.healthBarEntities.clear();
    for (const [, label] of this.nameLabels) {
      label.el.remove();
    }
    this.nameLabels.clear();
    for (let i = 0; i < this.cooldownBars.length; i++) {
      const bar = this.cooldownBars[i];
      if (!bar) continue;
      // Entity.destroy() does not free the per-bar material, so do it here.
      const mat = bar.render.material;
      bar.destroy();
      mat.destroy();
      this.cooldownBars[i] = null;
    }
    if (this.container && this.container.parentNode) {
      this.container.parentNode.removeChild(this.container);
    }
    if (this._hitFlash) this._hitFlash.cancel();
    this._hitFlash = null;
    if (this.flashOverlay && this.flashOverlay.parentNode) {
      this.flashOverlay.parentNode.removeChild(this.flashOverlay);
    }
    if (this._lowHealthPulse) this._lowHealthPulse.cancel();
    this._lowHealthPulse = null;
    if (this.lowHealthVignette && this.lowHealthVignette.parentNode) {
      this.lowHealthVignette.parentNode.removeChild(this.lowHealthVignette);
    }
  }
}
