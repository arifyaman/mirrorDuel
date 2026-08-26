import { applyPlayersLogic, destroyPlayerEntity, cleanupPlayerEntities } from './players.js';
import { applyProjectilesLogic, updateProjectiles, cleanupProjectiles } from './projectiles.js';
import { updateAllShields, destroyShield } from './shields.js';
import { createExplosion, spawnCrescentSlash, updateExplosions, updateDashTrails, updateSlashes, updateHurtBounces, updateFireTrail, updateFireSparks, updateFireImpacts } from './effects.js';

export class Physics {
  constructor(app) {
    this.simTime = 0;
    this.playerEntities = new Map();
    this.indicatorEntities = new Map();
    this.playerLights = new Map();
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
    this.app = app;
  }

  applySnapshot(players, projectiles) {
    applyPlayersLogic(this, players);
    applyProjectilesLogic(this, projectiles);
  }

  destroyPlayerEntity(id) {
    destroyPlayerEntity(this, id);
  }

  cleanupPlayerEntities() {
    cleanupPlayerEntities(this);
  }

  updateProjectiles(cameraPos) {
    updateProjectiles(this, cameraPos);
  }

  updateFireTrail() {
    updateFireTrail(this);
  }

  updateFireSparks() {
    updateFireSparks(this);
  }

  updateFireImpacts() {
    updateFireImpacts(this);
  }

  updateExplosions() {
    updateExplosions(this);
  }

  updateDashTrails() {
    updateDashTrails(this);
  }

  updateSlashes(dt) {
    updateSlashes(this, dt);
  }

  updateHurtBounces(dt) {
    updateHurtBounces(this, dt);
  }

  updateAllShields(dt, cameraPos) {
    updateAllShields(this, dt, cameraPos);
  }

  flashPlayer(id) {
    this._playerFlash.set(id, performance.now());
  }

  perfectBlockFlash(id) {
    this._playerPerfectFlash.set(id, performance.now());
  }

  bouncePlayer(id) {
    this._hurtBounces.set(id, { offset: 0, velocity: 4.0 });
  }

  createExplosion(x, y, z, hexColor) {
    createExplosion(this, x, y, z, hexColor);
  }

  spawnCrescentSlash(options) {
    spawnCrescentSlash(this, options);
  }
}
