import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const { AudioEngine, READY_TICK_FREQS, READY_TICK_GAIN, READY_TICK_STAGGER } = await import('../src/audio.js');

// Minimal Web Audio stub that records what gets scheduled.
function fakeApp() {
  const log = { oscillators: [], gains: [] };
  const param = () => {
    const p = { value: 0, ramps: [] };
    p.setValueAtTime = (v) => { p.ramps.push(v); };
    p.linearRampToValueAtTime = (v) => { p.ramps.push(v); };
    p.exponentialRampToValueAtTime = (v) => { p.ramps.push(v); };
    return p;
  };
  const node = (extra) => ({ connect() {}, disconnect() {}, ...extra });
  const context = {
    currentTime: 0,
    destination: node({}),
    createGain() { const g = node({ gain: param() }); log.gains.push(g); return g; },
    createOscillator() {
      const o = node({ type: 'sine', frequency: param(), start(t) { o.startedAt = t; }, stop() {} });
      log.oscillators.push(o);
      return o;
    }
  };
  return { app: { soundManager: { context } }, log, context };
}

test('each HUD skill has its own ready tick pitch', () => {
  assert.equal(READY_TICK_FREQS.length, 3);
  assert.equal(new Set(READY_TICK_FREQS).size, 3);
});

test('playSkillReady schedules one quiet tone at the skill pitch', () => {
  for (let i = 0; i < READY_TICK_FREQS.length; i++) {
    const { app, log } = fakeApp();
    const audio = new AudioEngine(app);
    audio.playSkillReady(i);
    assert.equal(log.oscillators.length, 1);
    assert.equal(log.oscillators[0].frequency.ramps[0], READY_TICK_FREQS[i]);
    // gains[0] is the master gain; gains[1] is the tick envelope.
    const peak = Math.max(...log.gains[1].gain.ramps);
    assert.equal(peak, READY_TICK_GAIN);
    assert.ok(peak < 0.12, 'tick must stay quieter than every combat sound');
  }
});

test('playSkillReady ignores unknown skills and a missing audio context', () => {
  const { app, log } = fakeApp();
  const audio = new AudioEngine(app);
  audio.playSkillReady(3);
  audio.playSkillReady(-1);
  assert.equal(log.oscillators.length, 0);
  assert.doesNotThrow(() => new AudioEngine(null).playSkillReady(0));
});

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('ready ticks fired in the same snapshot are staggered, in order', () => {
  const { app, log, context } = fakeApp();
  context.currentTime = 5;
  const audio = new AudioEngine(app);
  audio.playSkillReady(0);
  audio.playSkillReady(1);
  audio.playSkillReady(2);
  const starts = log.oscillators.map((o) => o.startedAt);
  assert.ok(near(starts[0], 5), 'the first tick is never delayed');
  assert.ok(near(starts[1], 5 + READY_TICK_STAGGER));
  assert.ok(near(starts[2], 5 + 2 * READY_TICK_STAGGER));
  assert.deepEqual(log.oscillators.map((o) => o.frequency.ramps[0]), READY_TICK_FREQS);
});

test('a ready tick is not delayed once the stagger gap has passed', () => {
  const { app, log, context } = fakeApp();
  context.currentTime = 1;
  const audio = new AudioEngine(app);
  audio.playSkillReady(0);
  context.currentTime = 1 + READY_TICK_STAGGER / 2;
  audio.playSkillReady(1);
  context.currentTime = 3;
  audio.playSkillReady(2);
  const starts = log.oscillators.map((o) => o.startedAt);
  assert.ok(near(starts[1], 1 + READY_TICK_STAGGER), 'a tick inside the gap waits only for the rest of it');
  assert.ok(near(starts[2], 3), 'a later tick plays at once');
});
