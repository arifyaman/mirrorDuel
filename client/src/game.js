import {
  Application,
  FILLMODE_FILL_WINDOW,
  RESOLUTION_AUTO,
  Vec3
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

const COOLDOWN_CIRCUMFERENCE = 2 * Math.PI * 32;
const COOLDOWN_MAX = 3;
// HUD ring maxima for fire, dash and shield (display only, mirrors the server cooldowns).
const HUD_COOLDOWN_MAX = [3, 7, 7];
const PITCH_BY_PLAYER = { 1: 1.0, 2: 0.92 };
// Scratch position for slash VFX spawns (setPosition copies it).
const SLASH_SPAWN_POS = new Vec3();
// Crescent slash colours per player: bright core, darker shade of the same hue
// for the inner edge. Shared (never mutated) so a slash allocates no colour arrays.
const SLASH_COLORS_BY_PLAYER = {
  1: { core: [1, 0.2, 0.2], edge: [0.47, 0.1, 0.05] },
  2: { core: [0.2, 0.2, 1], edge: [0.05, 0.2, 0.47] }
};
// Camera shake strength per hit (cosmetic only, see Scene.addCameraShake)
const SHAKE_HIT_TAKEN = 1;
const SHAKE_HIT_DEALT = 0.4;
const SHAKE_DEATH = 2;

export class Game {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.addEventListener('webglcontextlost', e => e.preventDefault());
    document.body.appendChild(this.canvas);

    // Load cool font
    const link = document.createElement('link');
    link.href = 'https://fonts.googleapis.com/css2?family=Orbitron:wght@700;900&display=swap';
    link.rel = 'stylesheet';
    document.head.appendChild(link);

    this.app = new Application(this.canvas, {
      graphicsDeviceOptions: { antialias: false }
    });
    this.app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
    this.app.setCanvasResolution(RESOLUTION_AUTO);
    window.addEventListener('resize', () => this.app.resizeCanvas());
    this.app.automaticallyManageScenes = false;

    this.audio = new AudioEngine(this.app);
    this.scene = new Scene(this.app);
    const serverUrl = import.meta.env.VITE_SERVER_URL || 'localhost:4433';
    this.networkClient = new NetworkClient(serverUrl);
    this.network = new Network(this.networkClient, this);
    this.physics = new Physics(this.app);
    this.input = new Input(this.canvas, this.network);
    this.input.setCamera(this.scene.cameraComponent);
    this.input.init();
    this.myCooldown = 0;
    this.myDashCooldown = 0;
    this.myShieldCooldown = 0;
    this._prevCooldowns = {};
    this._prevHealth = {};
    this._myPlayerPos = { x: 0, z: 0 };
    this._myPlayerAngle = 0;
    this._cameraTarget = { x: 0, z: 0 };
    // Reused every snapshot when calling ui.update() (no per-snapshot allocation).
    this._hudCooldowns = [0, 0, 0];
    this._names = {};
    this._pingReadout = new PingReadout(document.getElementById('ping'));
    this._oppPingReadout = new PingReadout(document.getElementById('opponent-ping'), 'opp: ', '');
    this.gameTitle = new GameTitle();
    this.helpModal = new HelpModal(this.audio);
    this.nicknameModal = new NicknameModal(this.audio);
    this.myNickname = null;
    this.audioButton = new AudioButton(this.audio);
    this.ui = new UI(this.app, COOLDOWN_CIRCUMFERENCE, COOLDOWN_MAX, this.scene.cameraComponent);
  }

  start() {
    this.app.on('start', () => this._onAppStarted());
    this.networkClient.onStatus(state => this.onStatus(state));
    this.networkClient.onDisconnect(() => this.network.onDisconnect());
    this.networkClient.onJoin((roomId, myPlayerId, opponentName, obstacleGrid, gridWidth, gridHeight) => {
      this.network.onJoin(myPlayerId, opponentName);
      if (obstacleGrid) {
        this.scene.createObstacles(obstacleGrid, gridWidth, gridHeight);
      }
    });
    this.networkClient.onSnap((tick, players, projectiles, events) => this.onSnap(tick, players, projectiles, events));

    this.app.on('update', (dt) => this.update(dt));
    this.app.start();

    this.nicknameModal.show((name) => {
      this.myNickname = name;
      this.networkClient.connect(name);
    });
  }

  _onAppStarted() {
    this.scene.applyPostProcessing();
  }

  onStatus(state) {
    const statusEl = document.getElementById('status');
    const labels = { disconnected: 'Disconnected', connecting: 'Connecting...', connected: 'Connected', reconnecting: 'Reconnecting...' };
    statusEl.textContent = labels[state] || state;
    statusEl.style.color = state === 'connected' ? '#0f0' : state === 'connecting' || state === 'reconnecting' ? '#ff0' : '#f00';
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
      this._myPlayerAngle = myPlayer.angle;
    }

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
    for (const p of players) {
      const prev = this._prevHealth[p.id];
      if (prev !== undefined && p.health < prev) {
        const isMe = p.id === this.network.myPlayerId;
        this.physics.flashPlayer(p.id);
        this.physics.bouncePlayer(p.id);
        this.audio.playHit(isMe);
        if (isMe) this.ui.showHitIndicator();
        const died = p.health <= 0 && prev > 0;
        this.scene.addCameraShake(died ? SHAKE_DEATH : isMe ? SHAKE_HIT_TAKEN : SHAKE_HIT_DEALT);
        if (died) {
          const explosionColor = p.id === 1 ? '#ff4444' : '#4488ff';
          this.physics.createExplosion(p.x, p.y, p.z, explosionColor);
          this.ui.showDeathLabel(isMe);
          this.audio.playDeath();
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
  }

  recreateHUD() {
    this.ui.destroy();
    this.ui = new UI(this.app, COOLDOWN_CIRCUMFERENCE, COOLDOWN_MAX, this.scene.cameraComponent);
  }

  onSlashEvent(playerId, x, z, angle) {
    const spawnDist = 0.3;
    const px = x + Math.sin(angle) * spawnDist;
    const pz = z + Math.cos(angle) * spawnDist;
    const slashColors = SLASH_COLORS_BY_PLAYER[playerId] || SLASH_COLORS_BY_PLAYER[2];
    this.physics.spawnCrescentSlash({
      position: SLASH_SPAWN_POS.set(px, -0.25, pz),
      facingAngle: angle,
      coreColor: slashColors.core,
      edgeColor: slashColors.edge
    });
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
    this.physics.updateExplosions(dt);
    this.physics.updateDashTrails(dt);
    this.physics.updateSlashes(dt);
    this.physics.updateHurtBounces(dt);
    this.physics.updateFireTrail(dt);
    this.physics.updateFireSparks(dt);
    this.physics.updateFireImpacts(dt);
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
    this._oppPingReadout.set(this.networkClient.opponentPing, connected);
  }
}
