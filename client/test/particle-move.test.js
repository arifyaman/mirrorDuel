// Particles are moved through their local position, not Entity.translate()
// (ROADMAP-FPS.md, item y). That is only the same thing while every particle
// hangs directly under an app root that sits untransformed at the origin, so
// this pins exactly that, on the engine's null device with the real effects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHeadlessGame, snapshotPlayer, FRAME_DT } from '../test-helpers/headless-game.js';
import {
  createExplosion, spawnFireTrailSegment, spawnFireSpark, spawnFireImpactBurst, createDashGhost,
} from '../src/physics/effects.js';
import { effectTick, lifeLeft } from '../src/effect-clock.js';

const EFFECTS_SRC = readFileSync(fileURLToPath(new URL('../src/physics/effects.js', import.meta.url)), 'utf8');
const PLAYERS = [snapshotPlayer(1, -2), snapshotPlayer(2, 2)];

// Every live particle entity of every moving effect.
function particleEntities(physics) {
  const list = [];
  for (const t of physics._fireTrails) list.push(t.entity);
  for (const s of physics._fireSparks) list.push(s.entity);
  for (const t of physics._dashTrails) list.push(t.entity);
  for (const burst of physics._fireImpacts) for (const p of burst.particles) list.push(p.entity);
  for (const exp of physics._explosions) for (const p of exp.particles) list.push(p.entity);
  return list;
}

function spawnOneOfEach(physics) {
  spawnFireTrailSegment(physics, 1, -3, -0.2, 1);
  spawnFireSpark(physics, 2, 3, -0.2, -1);
  spawnFireImpactBurst(physics, 1, 0, -0.2, 4, 1, 0);
  createDashGhost(physics, 2, 5, -0.2, -5, 0.7);
  createExplosion(physics, -6, -0.2, 6, [1, 0.3, 0.2]);
}

test('the app root is untransformed and every particle is its direct child', async () => {
  const game = await createHeadlessGame('high');
  spawnOneOfEach(game.physics);
  const entities = particleEntities(game.physics);
  assert.equal(entities.length, 1 + 1 + 9 + 1 + 24);
  const root = game.app.root;
  assert.deepEqual([...root.getWorldTransform().data], [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  for (const entity of entities) assert.equal(entity.parent, root, entity.name);
});

// Every live particle with the step its record says it makes in a frame of
// `step` seconds of travel, read after the frame (drag, gravity and kicks are
// applied to the velocity before the move).
function expectedSteps(physics, step) {
  const list = [];
  const drift = (t) => {
    const alpha = lifeLeft(t.elapsed, t.duration);
    list.push({ entity: t.entity, dx: t.driftX * alpha * step, dy: t.driftY * alpha * step, dz: t.driftZ * alpha * step });
  };
  const fly = (p) => list.push({ entity: p.entity, dx: p.vx * step, dy: p.vy * step, dz: p.vz * step });
  physics._fireTrails.forEach(drift);
  physics._dashTrails.forEach(drift);
  physics._fireSparks.forEach(fly);
  for (const burst of physics._fireImpacts) burst.particles.forEach(fly);
  for (const exp of physics._explosions) exp.particles.forEach(fly);
  return list;
}

test('a moved particle is where translate() would have put it, and is drawn there', async () => {
  const game = await createHeadlessGame('high');
  const pc = game.pc;
  spawnOneOfEach(game.physics);
  // A twin of every particle, moved with the engine's translate() by the step
  // the particle's own record asks for, frame by frame.
  const twins = new Map();
  for (const entity of particleEntities(game.physics)) {
    const twin = new pc.Entity('twin');
    game.app.root.addChild(twin);
    twin.setPosition(entity.getPosition());
    twins.set(entity, twin);
  }
  const step = effectTick(FRAME_DT).step;
  let checked = 0;
  for (let frame = 0; frame < 12; frame++) {
    game.frame(PLAYERS, []);
    for (const { entity, dx, dy, dz } of expectedSteps(game.physics, step)) {
      const twin = twins.get(entity);
      twin.translate(dx, dy, dz);
      assert.ok(Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 0, `${entity.name} has no step to check`);
      const world = entity.getPosition();
      assert.ok(world.distance(twin.getPosition()) < 1e-5, `${entity.name} is not where translate() puts it (frame ${frame})`);
      assert.ok(world.distance(entity.getLocalPosition()) < 1e-5, `${entity.name}: world and local position differ`);
      // The frame was rendered after the move: the box the renderer culls and
      // sorts the particle by is centred on the new position.
      const centre = entity.render.meshInstances[0].aabb.center;
      assert.ok(centre.distance(world) < 1e-4, `${entity.name} is drawn away from its position`);
      checked++;
    }
  }
  // All 36 particles are alive for the whole 0.2 seconds.
  assert.equal(checked, 36 * 12);
});

test('effects.js moves particles in one place and never through translate()', () => {
  assert.equal((EFFECTS_SRC.match(/\bentity\.translate\(/g) || []).length, 0);
  assert.equal((EFFECTS_SRC.match(/\.setLocalPosition\(/g) || []).length, 1);
  assert.equal((EFFECTS_SRC.match(/moveParticle\(/g) || []).length, 5); // the helper and 4 callers
});

test('the moved particles still finish and leave the effect lists', async () => {
  const game = await createHeadlessGame('high');
  spawnOneOfEach(game.physics);
  for (let i = 0; i < 120; i++) game.frame(PLAYERS, []);
  assert.equal(particleEntities(game.physics).length, 0);
});
