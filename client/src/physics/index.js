import { applyPlayersLogic, cleanupPlayerEntities } from './players.js';
import { applyProjectilesLogic, updateProjectiles } from './projectiles.js';
import { updateAllShields, destroyShield } from './shields.js';
import { createHurtBounce } from '../hurt-bounce.js';
import { createExplosion, spawnCrescentSlash, clearAllEffects, updateExplosions, updateDashTrails, updateSlashes, updateHurtBounces, updateFireTrail, updateFireSparks, updateFireImpacts } from './effects.js';

import { SimClock } from '../sim-clock.js';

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
    this._fireSparkPool = null; // built on first ember or impact burst, see effects.js
    this.app = app;
  }

  applySnapshot(players, projectiles) {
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

  updateFireTrail(dt) {
    updateFireTrail(this, dt);
  }

  updateFireSparks(dt) {
    updateFireSparks(this, dt);
  }

  updateFireImpacts(dt) {
    updateFireImpacts(this, dt);
  }

  updateExplosions(dt) {
    updateExplosions(this, dt);
  }

  updateDashTrails(dt) {
    updateDashTrails(this, dt);
  }

  updateSlashes(dt) {
    updateSlashes(this, dt);
  }

  updateHurtBounces(dt) {
    updateHurtBounces(this, dt);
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
    this._hurtBounces.set(id, createHurtBounce());
  }

  createExplosion(x, y, z, rgb) {
    createExplosion(this, x, y, z, rgb);
  }

  spawnCrescentSlash(playerId, x, z, angle) {
    spawnCrescentSlash(this, playerId, x, z, angle);
  }
}
