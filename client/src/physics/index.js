import { applyPlayersLogic, cleanupPlayerEntities } from './players.js';
import { applyProjectilesLogic, updateProjectiles } from './projectiles.js';
import { updateAllShields } from './shields.js';
import { createHurtBounce, restartHurtBounce } from '../hurt-bounce.js';
import { createExplosion, spawnCrescentSlash, clearAllEffects, updateEffects } from './effects.js';

import { warmUpEffectShaders } from './warm-up.js';
import { SimClock } from '../sim-clock.js';
import { framesStalled } from '../frame-stall.js';
import { QUALITY_PRESETS, DEFAULT_QUALITY } from '../quality.js';

export class Physics {
  constructor(app) {
    this.clock = new SimClock();
    this.playerEntities = new Map();
    this.indicatorEntities = new Map();
    this.projectileEntities = new Map();
    this._explosions = [];
    this._playerFlash = new Map();
    this._playerPerfectFlash = new Map();
    this._dashTrails = [];
    this._prevPlayerPos = new Map();
    this._playerShields = new Map();
    this._slashes = [];
    this._hurtBounces = new Map();
    this._fireTrails = [];
    this._fireSparks = [];
    this._fireImpacts = [];
    this._fireTrailPool = null; // built on first trail puff, see effects.js
    this._dashGhostPool = null; // built on first dash ghost, see effects.js
    this._fireSparkPool = null; // built on first ember or impact burst, see effects.js
    this._fireballPool = null; // idle fireball rigs, built on the first shot, see projectiles.js
    this._slashPool = null; // idle slash crescents, built on the first slash, see slash-rigs.js
    this._crescentMesh = null; // shared slash mesh, built on first slash, see slash-rigs.js
    this._particleSphereMesh = null; // shared low-polygon particle sphere, built on first particle, see effects.js
    this._shieldMesh = null; // shared shield wedge mesh, built with the first shield, see shields.js
    this._crescentMaterial = null; // shared slash material, built on first slash, see slash-rigs.js
    this._fireParticleMaterial = null; // shared by every trail puff and spark, built on first use, see effects.js
    this._dashGhostMaterial = null; // shared by every dash ghost, built on first use, see effects.js
    // Snapshots applied since the last rendered frame, see frame-stall.js.
    this._snapshotsSinceFrame = 0;
    this.app = app;
    // Preset from quality.js; game.js replaces it with the ?quality= choice.
    this.quality = QUALITY_PRESETS[DEFAULT_QUALITY];
  }

  // True while snapshots arrive but no frame is drawn (a hidden tab). The
  // effects that snapshots spawn are skipped then: nobody sees them, and they
  // only age in rendered frames, so they would pile up until the tab is back.
  get framesStalled() {
    return framesStalled(this._snapshotsSinceFrame);
  }

  applySnapshot(players, projectiles) {
    this._snapshotsSinceFrame++;
    applyPlayersLogic(this, players);
    applyProjectilesLogic(this, projectiles);
  }

  cleanupPlayerEntities() {
    cleanupPlayerEntities(this);
    clearAllEffects(this);
    // Nothing stamped in the old room's ticks is left, so the next room starts clean.
    this.clock.reset();
  }

  updateProjectiles() {
    updateProjectiles(this);
  }

  // Called once per rendered frame.
  updateEffects(dt) {
    this._snapshotsSinceFrame = 0;
    updateEffects(this, dt);
  }

  updateAllShields(dt) {
    updateAllShields(this, dt);
  }

  flashPlayer(id) {
    this._playerFlash.set(id, performance.now());
  }

  perfectBlockFlash(id) {
    this._playerPerfectFlash.set(id, performance.now());
  }

  bouncePlayer(id) {
    const airborne = this._hurtBounces.get(id);
    if (airborne) restartHurtBounce(airborne);
    else this._hurtBounces.set(id, createHurtBounce());
  }

  createExplosion(x, y, z, rgb) {
    if (this.framesStalled) return;
    createExplosion(this, x, y, z, rgb);
  }

  // See warm-up.js. Returns the function to call after the next rendered frame.
  warmUpShaders() {
    return warmUpEffectShaders(this);
  }

  spawnCrescentSlash(playerId, x, z, angle) {
    if (this.framesStalled) return;
    spawnCrescentSlash(this, playerId, x, z, angle);
  }
}
