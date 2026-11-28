import {
  Application,
  FILLMODE_FILL_WINDOW,
  RESOLUTION_AUTO
} from 'playcanvas';
import { NetworkClient } from './network/webtransport.js';
import {
  EVENT_SLASH,
  EVENT_PERFECT_BLOCK,
  EVENT_SHIELD_BLOCK,
  INPUT_FLAG_FIRE,
  INPUT_FLAG_DASH,
  INPUT_FLAG_SHIELD,
  INPUT_FLAG_SLASH
} from './network/protocol.js';
import { Scene } from './scene.js';
import { Network } from './network.js';
import { Physics } from './physics/index.js';
import { Input } from './input.js';
import { PingReadout } from './ping-display.js';
import { UI } from './ui.js';
import { GameTitle } from './game-title.js';
import { HelpModal } from './help-modal.js';
import { NicknameModal } from './nickname-modal.js';
import { AudioEngine } from './audio.js';
import { AudioButton } from './audio-button.js';
import { playerPalette } from './palette.js';
import { HUD_COOLDOWN_MAX } from './game-constants.js';
import { hitShakeStrength } from './camera-shake.js';
import { hitFlashStrength } from './hit-flash.js';
import { shouldPlayDeathSound } from './round-result.js';
import { forgetAbsentPlayers, deadPlayerLeft } from './snapshot-memory.js';
import { OPPONENT_UNKNOWN, hasOpponent, nextOpponentState, opponentJustLeft, opponentPingVisible, statusLine } from './room-status.js';
import { perfEnabled } from './perf-stats.js';
import { QUALITY_PRESETS, DEFAULT_QUALITY, qualitySettings } from './quality.js';
import { PIXEL_BUDGET, budgetPixelRatio } from './pixel-budget.js';
import { GRAPHICS_DEVICE_OPTIONS } from './device-options.js';
import { trackCssSize } from './css-size.js';

const COOLDOWN_CIRCUMFERENCE = 2 * Math.PI * 32;
const PITCH_BY_PLAYER = { 1: 1.0, 2: 0.92 };

export class Game {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.addEventListener('webglcontextlost', e => e.preventDefault());
    document.body.appendChild(this.canvas);
    // Aiming and the name labels need the canvas's CSS size and position on
    // every frame; measure them on resize only, not with a layout read each time.
    trackCssSize(this.canvas, window);

    // Load cool font
    const link = document.createElement('link');
    link.href = 'https://fonts.googleapis.com/css2?family=Orbitron:wght@700;900&display=swap';
    link.rel = 'stylesheet';
    document.head.appendChild(link);

    this.app = new Application(this.canvas, {
      graphicsDeviceOptions: GRAPHICS_DEVICE_OPTIONS
    });
    this.quality = qualitySettings(window.location.search);
    // The perf overlay flag comes from the URL until the pre-join modal sets it.
    this._perfOverlay = perfEnabled(window.location.search);
    // Before the canvas is sized: the cap only takes effect on the next resize.
    this.app.graphicsDevice.maxPixelRatio = this.quality.maxPixelRatio;
    // The presets below the default also cap the pixels they render, which
    // lowers the ratio further in a large window (pixel-budget.js).
    this._applyPixelBudget();
    this.app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
    this.app.setCanvasResolution(RESOLUTION_AUTO);
    window.addEventListener('resize', () => {
      // First, so the canvas is resized with the ratio of the new window size.
      this._applyPixelBudget();
      this.app.resizeCanvas();
      if (this.scene) this.scene.refreshBloomlessBrightness();
    });
    this.app.automaticallyManageScenes = false;

    this.audio = new AudioEngine(this.app);
    this.scene = new Scene(this.app, this.quality);
    this.scene.pixelRatioCap = this.app.graphicsDevice.maxPixelRatio;
    const serverUrl = import.meta.env.VITE_SERVER_URL || 'localhost:4433';
    this.networkClient = new NetworkClient(serverUrl);
    this.network = new Network(this.networkClient, this);
    this.physics = new Physics(this.app);
    this.physics.quality = this.quality;
    this.input = new Input(this.canvas, this.network);
    this.input.setCamera(this.scene.cameraComponent);
    this.input.init();
    this.myCooldown = 0;
    this.myDashCooldown = 0;
    this.myShieldCooldown = 0;
    this._prevCooldowns = {};
    this._prevHealth = {};
    this._myPlayerPos = { x: 0, z: 0 };
    this._cameraTarget = { x: 0, z: 0 };
    // Reused every snapshot when calling ui.update() (no per-snapshot allocation).
    this._hudCooldowns = [0, 0, 0];
    this._names = {};
    this._connectionState = 'disconnected';
    this._opponentState = OPPONENT_UNKNOWN;
    this._statusEl = document.getElementById('status');
    this._pingReadout = new PingReadout(document.getElementById('ping'));
    this._oppPingReadout = new PingReadout(document.getElementById('opponent-ping'), 'opp: ', '');
    this.gameTitle = new GameTitle();
    this.helpModal = new HelpModal(this.audio);
    this.nicknameModal = new NicknameModal(this.audio);
    this.myNickname = null;
    this.audioButton = new AudioButton(this.audio);
    this.ui = this._createUI();
  }

  // Sets the render pixel ratio cap for the current window size: the preset's
  // own, lowered where the window would otherwise go over the preset's pixel
  // budget. The canvas fills the window, so the window size is its CSS size.
  // On the default preset this is always the preset's ratio.
  _applyPixelBudget() {
    const ratio = budgetPixelRatio(
      this.quality.maxPixelRatio, PIXEL_BUDGET[this.quality.name],
      window.innerWidth, window.innerHeight
    );
    this.app.graphicsDevice.maxPixelRatio = ratio;
    // The scene works out the bloom stand-in brightness from the render size.
    if (this.scene) this.scene.pixelRatioCap = ratio;
  }

  // Applies a preset picked in the pre-join modal. The scene was built with the
  // URL-default preset, so its shadow settings are re-applied here; the
  // post-processing is rebuilt when the app starts, from the new preset.
  _applyQuality(name) {
    const quality = QUALITY_PRESETS[name] || QUALITY_PRESETS[DEFAULT_QUALITY];
    this.quality = quality;
    this.physics.quality = quality;
    if (this.scene) this.scene.applyQuality(quality);
    this._applyPixelBudget();
  }

  start() {
    this.app.on('start', () => this._onAppStarted());
    this.networkClient.onStatus(state => this.onStatus(state));
    this.networkClient.onDisconnect(() => this.network.onDisconnect());
    this.networkClient.onJoin((roomId, myPlayerId, opponentName, obstacleGrid, gridWidth, gridHeight) => {
      this.network.onJoin(myPlayerId, opponentName);
      // Always pass the grid on: a room without one must clear the cubes of a
      // previous room (createObstacles treats a null grid as an empty arena,
      // and does nothing when the map is the one already on screen).
      this.scene.createObstacles(obstacleGrid, gridWidth, gridHeight);
    });
    this.networkClient.onSnap((tick, players, projectiles, events) => this.onSnap(tick, players, projectiles, events));

    this.app.on('update', (dt) => this.update(dt));

    this.nicknameModal.show(({ name, quality, perf }) => {
      this.myNickname = name;
      this._perfOverlay = perf;
      this._applyQuality(quality);
      this.app.start();
      this.networkClient.connect(name);
    });
  }

  _onAppStarted() {
    this.scene.applyPostProcessing();
    // After the post-processing is set up, so the effect shaders are built
    // for the real render passes; the first rendered frame compiles them.
    this.app.once('frameend', this.physics.warmUpShaders());
    // Only when the pre-join modal (or the ?perf=1 URL switch) asks for it:
    // the overlay code is a separate chunk that a normal session never downloads or runs.
    if (this._perfOverlay) {
      import('./perf-overlay.js').then((m) => m.attachPerfOverlay(this.app, this.networkClient));
    }
  }

  onStatus(state) {
    this._connectionState = state;
    this._showStatus();
  }

  // Writes the status line from the connection state and, while connected, from
  // whether an opponent is in the room. Called only when one of the two changes.
  _showStatus() {
    const line = statusLine(this._connectionState, this._opponentState);
    this._statusEl.textContent = line.text;
    this._statusEl.style.color = line.color;
  }

  onSnap(tick, players, projectiles, events) {
    this.physics.clock.sync(tick);

    const myId = this.network.myPlayerId;
    let myPlayer = null;
    for (const p of players) {
      if (p.id === myId) { myPlayer = p; break; }
    }
    if (myPlayer) {
      this.myCooldown = Math.max(0, myPlayer.cooldown);
      this.myDashCooldown = Math.max(0, myPlayer.dashCooldown);
      this.myShieldCooldown = Math.max(0, myPlayer.shieldCooldown);
      this._myPlayerPos.x = myPlayer.x;
      this._myPlayerPos.z = myPlayer.z;
    }

    const opponentState = nextOpponentState(this._opponentState, hasOpponent(players, myId));
    if (opponentState !== this._opponentState) {
      if (opponentJustLeft(this._opponentState, opponentState)) this.network.forgetOpponent();
      this._opponentState = opponentState;
      this._showStatus();
    }

    // A player who left the room is forgotten, so a replacement with the same id is
    // seeded fresh below. If the one who left was the dead loser of the round, the
    // result banner goes with them (their revival can no longer clear it), unless
    // the local player is dead too and the banner is showing their own result.
    if (deadPlayerLeft(this._prevHealth, players) && !(this._prevHealth[myId] <= 0)) {
      this.ui.clearDeathLabels();
    }
    forgetAbsentPlayers(this._prevCooldowns, players);
    forgetAbsentPlayers(this._prevHealth, players);

    // Detect skill activations: cooldown jumps from 0 to >0, for every player
    for (const p of players) {
      // One record per player id, mutated in place (no per-snapshot allocation).
      // A player seen for the first time is seeded from its current cooldowns, so
      // joining a room mid-cooldown does not play a skill sound that never happened.
      let prev = this._prevCooldowns[p.id];
      if (!prev) {
        this._prevCooldowns[p.id] = { fire: p.cooldown, dash: p.dashCooldown, shield: p.shieldCooldown };
        continue;
      }
      const pitchMult = PITCH_BY_PLAYER[p.id] || 1;
      if (prev.fire <= 0 && p.cooldown > 0) {
        this.audio.playFire(pitchMult);
        if (p.id === this.network.myPlayerId && this.gameTitle) this.gameTitle.triggerJump();
      }
      if (prev.dash <= 0 && p.dashCooldown > 0) {
        this.audio.playDash(pitchMult);
      }
      if (prev.shield <= 0 && p.shieldCooldown > 0) {
        this.audio.playShieldActivate(pitchMult);
      }
      prev.fire = p.cooldown;
      prev.dash = p.dashCooldown;
      prev.shield = p.shieldCooldown;
    }

    // Detect hits: health drop on any player
    let deaths = 0;
    for (const p of players) {
      const prev = this._prevHealth[p.id];
      if (prev !== undefined && p.health < prev) {
        const isMe = p.id === this.network.myPlayerId;
        this.physics.flashPlayer(p.id);
        this.physics.bouncePlayer(p.id);
        this.audio.playHit(isMe);
        const died = p.health <= 0 && prev > 0;
        if (isMe) this.ui.showHitIndicator(hitFlashStrength(prev - p.health, died));
        this.scene.addCameraShake(hitShakeStrength(prev - p.health, isMe, died));
        if (died) {
          this.physics.createExplosion(p.x, p.y, p.z, playerPalette(p.id).explosion);
          this.ui.showDeathLabel(isMe);
          if (shouldPlayDeathSound(deaths)) this.audio.playDeath();
          deaths++;
        }
      }
      // Clear death labels if a dead player is alive again (room reset)
      if (prev !== undefined && prev <= 0 && p.health > 0) {
        this.ui.clearDeathLabels();
      }
      this._prevHealth[p.id] = p.health;
    }

    // Camera target: midpoint between players if 2+, else single player
    if (players.length >= 2) {
      let cx = 0, cz = 0;
      for (const p of players) {
        cx += p.x;
        cz += p.z;
      }
      this._cameraTarget.x = cx / players.length;
      this._cameraTarget.z = cz / players.length;
    } else {
      this._cameraTarget.x = this._myPlayerPos.x;
      this._cameraTarget.z = this._myPlayerPos.z;
    }

    // Pass player positions to scene for zoom calculation. The scene only reads
    // x/z, and the snapshot array is freshly decoded, so it can be handed over as is.
    this.scene.setPlayerPositions(players);

    this.physics.applySnapshot(players, projectiles);
    // Slots 1 and 2 are the only player ids; an unset slot falls back to 'P<id>' in the UI.
    const names = this._names;
    names[1] = undefined;
    names[2] = undefined;
    if (myId) {
      names[myId] = this.myNickname || 'You';
      if (this.network.opponentName) names[myId === 1 ? 2 : 1] = this.network.opponentName;
    }
    const hudCooldowns = this._hudCooldowns;
    hudCooldowns[0] = this.myCooldown;
    hudCooldowns[1] = this.myDashCooldown;
    hudCooldowns[2] = this.myShieldCooldown;
    this.ui.update(players, hudCooldowns, HUD_COOLDOWN_MAX, myId, names);

    // Process game events from snapshot
    if (events) {
      for (const evt of events) {
        if (evt.type === EVENT_SLASH) {
          this.onSlashEvent(evt.playerId, evt.x, evt.z, evt.angle);
        } else if (evt.type === EVENT_PERFECT_BLOCK) {
          this.onPerfectBlockEvent(evt.playerId, evt.x, evt.z);
        } else if (evt.type === EVENT_SHIELD_BLOCK) {
          this.onShieldBlockEvent(evt.playerId);
        }
      }
    }
  }

  // Forget everything remembered from earlier snapshots. Called whenever the room
  // changes (join / disconnect) so health and cooldown values from the previous room
  // cannot trigger a false hit flash, death explosion or skill sound in the next one,
  // or leave the local player stuck in the "dead" input lock.
  resetSnapshotTracking() {
    for (const id in this._prevCooldowns) delete this._prevCooldowns[id];
    for (const id in this._prevHealth) delete this._prevHealth[id];
    this.myCooldown = 0;
    this.myDashCooldown = 0;
    this.myShieldCooldown = 0;
    if (this._opponentState !== OPPONENT_UNKNOWN) {
      this._opponentState = OPPONENT_UNKNOWN;
      this._showStatus();
    }
  }

  _createUI() {
    const ui = new UI(this.app, COOLDOWN_CIRCUMFERENCE, this.scene.cameraComponent);
    // Soft tick when one of my skills comes off cooldown (same moment as the HUD pulse).
    ui.onSkillReady = (skillIndex) => this.audio.playSkillReady(skillIndex);
    return ui;
  }

  recreateHUD() {
    this.ui.destroy();
    this.ui = this._createUI();
  }

  onSlashEvent(playerId, x, z, angle) {
    this.physics.spawnCrescentSlash(playerId, x, z, angle);
    this.audio.playSlash(PITCH_BY_PLAYER[playerId] || 1);
  }

  onPerfectBlockEvent(playerId, x, z) {
    this.physics.perfectBlockFlash(playerId, x, z);
    this.audio.playPerfectBlock(PITCH_BY_PLAYER[playerId] || 1);
  }

  onShieldBlockEvent(playerId) {
    this.audio.playShieldBlock(PITCH_BY_PLAYER[playerId] || 1);
  }

  update(dt) {
    this.physics.clock.advance(dt);
    this.physics.updateEffects(dt);
    if (this.gameTitle) this.gameTitle.update();
    // Before the camera moves or shakes this frame: the camera is at the rest
    // pose the player is looking at, so the aim matches the cursor on screen.
    this.input.refreshAim();
    if (this.scene) {
      this.scene.cameraTargetMid.x = this._cameraTarget.x;
      this.scene.cameraTargetMid.z = this._cameraTarget.z;
      this.scene.updateCamera(dt);
    }
    this.physics.updateAllShields(dt);
    this.physics.updateProjectiles();
    if (this.myCooldown > 0) {
      this.myCooldown = Math.max(0, this.myCooldown - dt);
    }
    if (this.myDashCooldown > 0) {
      this.myDashCooldown = Math.max(0, this.myDashCooldown - dt);
    }
    if (this.myShieldCooldown > 0) {
      this.myShieldCooldown = Math.max(0, this.myShieldCooldown - dt);
    }
    const myId = this.network.myPlayerId;
    const dead = this._prevHealth[myId] !== undefined && this._prevHealth[myId] <= 0;
    const paused = (this.helpModal && this.helpModal.isOpen) || (this.nicknameModal && this.nicknameModal.isOpen);
    const moveX = dead || paused ? 0 : (this.input.keys['d'] ? 1 : 0) - (this.input.keys['a'] ? 1 : 0);
    const moveZ = dead || paused ? 0 : (this.input.keys['w'] ? 1 : 0) - (this.input.keys['s'] ? 1 : 0);
    let flags = 0;
    if (!dead && !paused) {
      if (this.input.fire) flags |= INPUT_FLAG_FIRE;
      if (this.input.dash) flags |= INPUT_FLAG_DASH;
      if (this.input.shield) flags |= INPUT_FLAG_SHIELD;
      if (this.input.inputSlash) flags |= INPUT_FLAG_SLASH;
    }
    this.networkClient.update(dt, moveX, moveZ, this.input.mouseX, this.input.mouseY, flags);
    this.updatePingDisplay();
  }

  updatePingDisplay() {
    const connected = this.networkClient.state === 'connected';
    this._pingReadout.set(this.networkClient.ping, connected);
    this._oppPingReadout.set(this.networkClient.opponentPing, opponentPingVisible(this.networkClient.state, this._opponentState));
  }
}
