import { test } from 'node:test';
import assert from 'node:assert/strict';

const stored = {};
globalThis.localStorage = { getItem: (k) => (k in stored ? stored[k] : null), setItem: () => {} };
const { DEFAULT_VOLUME, AudioEngine, READY_TICK_FREQS, READY_TICK_GAIN, READY_TICK_STAGGER, MASTER_GAIN_SMOOTHING } = await import('../src/audio.js');

// Minimal Web Audio stub that records what gets scheduled.
function fakeApp() {
  const log = { oscillators: [], gains: [], sources: [], buffers: [], disconnects: 0 };
  const param = () => {
    const p = { value: 0, ramps: [], targets: [], cancels: [] };
    p.cancelScheduledValues = (t) => { p.cancels.push(t); };
    p.setTargetAtTime = (v, t, tc) => { p.targets.push({ v, t, tc }); };
    p.setValueAtTime = (v) => { p.ramps.push(v); };
    p.linearRampToValueAtTime = (v) => { p.ramps.push(v); };
    p.exponentialRampToValueAtTime = (v) => { p.ramps.push(v); };
    return p;
  };
  const node = (extra) => ({ connect() {}, disconnect() { log.disconnects++; }, ...extra });
  const context = {
    currentTime: 0,
    sampleRate: 8,
    createBuffer(channels, length) { const data = new Float32Array(length); const b = { getChannelData: () => data }; log.buffers.push(b); return b; },
    createBufferSource() { const src = node({ start() {}, stop() {} }); log.sources.push(src); return src; },
    createBiquadFilter() { return node({ type: '', frequency: param(), Q: param() }); },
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

const COMBAT_SOUNDS = ['playFire', 'playDash', 'playShieldActivate', 'playShieldBlock', 'playPerfectBlock', 'playSlash', 'playHit', 'playDeath', 'playUiClick'];

test('every sound schedules at least one source while unmuted', () => {
  for (const name of COMBAT_SOUNDS) {
    const { app, log } = fakeApp();
    new AudioEngine(app)[name]();
    assert.ok(log.oscillators.length + log.sources.length > 0, name);
  }
});

test('no audio node is created while muted', () => {
  const { app, log } = fakeApp();
  const audio = new AudioEngine(app);
  audio.setMuted(true);
  for (const name of COMBAT_SOUNDS) audio[name]();
  audio.playSkillReady(0);
  assert.equal(log.oscillators.length, 0);
  assert.equal(log.sources.length, 0);
  assert.equal(log.gains.length, 1, 'only the master gain exists');
});

test('a ready tick skipped while muted does not delay the next one after unmuting', () => {
  const { app, log, context } = fakeApp();
  context.currentTime = 2;
  const audio = new AudioEngine(app);
  audio.setMuted(true);
  audio.playSkillReady(0);
  audio.playSkillReady(1);
  audio.setMuted(false);
  audio.playSkillReady(2);
  assert.equal(log.oscillators.length, 1);
  assert.ok(near(log.oscillators[0].startedAt, 2));
});

test('a finished tone and noise burst disconnect all of their nodes', () => {
  const { app, log } = fakeApp();
  const audio = new AudioEngine(app);
  audio.playUiClick();
  log.oscillators[0].onended();
  assert.equal(log.disconnects, 2, 'oscillator and envelope gain');
  log.disconnects = 0;
  audio.playSlash();
  log.sources[0].onended();
  assert.equal(log.disconnects, 3, 'source, filter and envelope gain');
});

test('mute, unmute and volume changes glide the master gain instead of stepping it', () => {
  const { app, log, context } = fakeApp();
  context.currentTime = 2;
  const audio = new AudioEngine(app);
  const master = log.gains[0].gain;
  const initial = master.value;
  audio.setMuted(true);
  audio.setMuted(false);
  audio.setVolume(0.25);
  assert.equal(master.value, initial, 'the gain value is never written directly');
  assert.deepEqual(master.targets, [
    { v: 0, t: 2, tc: MASTER_GAIN_SMOOTHING },
    { v: initial, t: 2, tc: MASTER_GAIN_SMOOTHING },
    { v: 0.25, t: 2, tc: MASTER_GAIN_SMOOTHING }
  ]);
  assert.equal(master.cancels.length, 3, 'each change drops the glide it replaces');
  assert.ok(MASTER_GAIN_SMOOTHING * 3 <= 0.03, 'the glide must settle within about 20-30ms');
});

test('a volume change while muted is stored but leaves the master gain silent', () => {
  const { app, log } = fakeApp();
  const audio = new AudioEngine(app);
  const master = log.gains[0].gain;
  audio.setMuted(true);
  audio.setVolume(0.9);
  assert.equal(audio.volume, 0.9);
  assert.equal(master.targets.length, 1);
  audio.setMuted(false);
  assert.equal(master.targets[1].v, 0.9);
  assert.doesNotThrow(() => { const a = new AudioEngine(null); a.setMuted(true); a.setVolume(0.5); });
});

test('the noise buffer is built once at construction and shared by every noise sound', () => {
  const { app, log } = fakeApp();
  const audio = new AudioEngine(app);
  assert.equal(log.buffers.length, 1, 'built before any sound plays');
  const data = log.buffers[0].getChannelData(0);
  assert.ok(data.some((v) => v !== 0), 'filled with noise');
  assert.ok(data.every((v) => v >= -1 && v <= 1));
  audio.playDash();
  audio.playDash();
  audio.playDeath();
  assert.equal(log.buffers.length, 1, 'no sound builds another buffer');
  assert.ok(log.sources.length > 0);
  assert.ok(log.sources.every((s) => s.buffer === log.buffers[0]));
  assert.doesNotThrow(() => new AudioEngine(null));
});

test('the stored volume is clamped to 0..1 on load', () => {
  const load = (value) => {
    if (value === null) delete stored.mirrorDuel_volume;
    else stored.mirrorDuel_volume = value;
    const { app, log } = fakeApp();
    const audio = new AudioEngine(app);
    delete stored.mirrorDuel_volume;
    return { volume: audio.volume, gain: log.gains[0].gain.value };
  };
  assert.deepEqual(load('0.25'), { volume: 0.25, gain: 0.25 });
  assert.deepEqual(load('7'), { volume: 1, gain: 1 });
  assert.deepEqual(load('-3'), { volume: 0, gain: 0 });
  assert.deepEqual(load('abc'), { volume: DEFAULT_VOLUME, gain: DEFAULT_VOLUME });
  assert.deepEqual(load(null), { volume: DEFAULT_VOLUME, gain: DEFAULT_VOLUME });
});
