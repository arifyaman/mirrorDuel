const STORAGE_MUTED_KEY = 'mirrorDuel_muted';
const STORAGE_VOLUME_KEY = 'mirrorDuel_volume';

// Cooldown-ready tick: one soft, short sine blip per HUD skill (fire, dash, shield),
// each at its own pitch so the skill can be told apart by ear. Kept well below the
// combat sounds so it never masks them. Slash has no tick (0.5s cooldown).
export const READY_TICK_FREQS = [1175, 880, 1319];
export const READY_TICK_GAIN = 0.07;
export const READY_TICK_DURATION = 0.09;
// Minimum gap between the starts of two ready ticks. Skills that become ready in
// the same snapshot (a room reset zeroes every cooldown) are spread out by this
// much, so they are heard as separate cues instead of one chord.
export const READY_TICK_STAGGER = 0.04;
// Time constant of the master gain glide on mute, unmute and volume changes. A
// hard jump of the gain cuts a playing waveform mid-cycle, which is heard as a
// click; with this constant the gain settles (95%) in about 20ms.
export const MASTER_GAIN_SMOOTHING = 0.007;
// Master volume used until the player has stored one.
export const DEFAULT_VOLUME = 0.6;

// Procedural sci-fi SFX synth. No audio files - everything is generated on the
// fly with oscillators + filtered noise + gain envelopes, reusing PlayCanvas's
// already-initialized (and autoplay-unlocked) AudioContext.
export class AudioEngine {
  constructor(app) {
    this.ctx = app && app.soundManager ? app.soundManager.context : null;
    // Audio-context time before which no further ready tick may start.
    this._readyTickFreeAt = 0;

    const storedVolume = parseFloat(localStorage.getItem(STORAGE_VOLUME_KEY));
    // A stale or tampered stored value must not push the master gain out of 0..1.
    this.volume = isNaN(storedVolume) ? DEFAULT_VOLUME : Math.max(0, Math.min(1, storedVolume));
    this.muted = localStorage.getItem(STORAGE_MUTED_KEY) === '1';

    if (this.ctx) {
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
      // Built up front (one second of samples) so the first whoosh or impact in a
      // fight does not pay for it.
      this._noiseBuffer = this._createNoiseBuffer();
    }
  }

  setMuted(muted) {
    this.muted = muted;
    localStorage.setItem(STORAGE_MUTED_KEY, muted ? '1' : '0');
    this._glideMasterGain(muted ? 0 : this.volume);
  }

  toggleMuted() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    localStorage.setItem(STORAGE_VOLUME_KEY, String(this.volume));
    if (!this.muted) this._glideMasterGain(this.volume);
  }

  // Moves the master gain to `target` smoothly instead of stepping it.
  _glideMasterGain(target) {
    if (!this.masterGain) return;
    const gain = this.masterGain.gain;
    const now = this._now();
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(target, now, MASTER_GAIN_SMOOTHING);
  }

  _now() {
    return this.ctx.currentTime;
  }

  // True when nothing would be heard: no audio context, or muted. Sounds are then
  // not scheduled at all, instead of building nodes that play into a zero gain.
  _silent() {
    return !this.ctx || this.muted;
  }

  // 1s of white noise, looped and filtered for whoosh/impact texture.
  _createNoiseBuffer() {
    const ctx = this.ctx;
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _noiseSource() {
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = true;
    return src;
  }

  // ---- Low-level building blocks ----

  _tone(freqStart, freqEnd, duration, { type = 'sine', gain = 0.3, attack = 0.005, filterFreq = null, filterQ = 1, delay = 0 } = {}) {
    if (this._silent()) return;
    const ctx = this.ctx;
    const t0 = this._now() + delay;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 1), t0 + duration);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    let node = osc;
    if (filterFreq) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = filterFreq;
      filter.Q.value = filterQ;
      node.connect(filter);
      node = filter;
    }
    node.connect(g);
    g.connect(this.masterGain);

    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
    osc.onended = () => { osc.disconnect(); g.disconnect(); };
  }

  _noiseBurst(duration, { gain = 0.3, attack = 0.005, filterType = 'bandpass', freqStart = 1000, freqEnd = 1000, q = 1, delay = 0 } = {}) {
    if (this._silent()) return;
    const ctx = this.ctx;
    const t0 = this._now() + delay;

    const src = this._noiseSource();
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 10), t0 + duration);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);

    src.start(t0);
    src.stop(t0 + duration + 0.02);
    src.onended = () => { src.disconnect(); filter.disconnect(); g.disconnect(); };
  }

  // ---- Sound effects ----

  playFire(pitchMult = 1) {
    if (!this.ctx) return;
    this._tone(950 * pitchMult, 260 * pitchMult, 0.14, { type: 'sawtooth', gain: 0.28, filterFreq: 1400 * pitchMult, filterQ: 4 });
    this._noiseBurst(0.08, { gain: 0.08, freqStart: 3000, freqEnd: 1200, q: 0.7 });
  }

  playDash(pitchMult = 1) {
    if (!this.ctx) return;
    this._noiseBurst(0.18, { gain: 0.32, freqStart: 500 * pitchMult, freqEnd: 2600 * pitchMult, q: 0.8, attack: 0.01 });
  }

  playShieldActivate(pitchMult = 1) {
    if (!this.ctx) return;
    this._tone(420 * pitchMult, 640 * pitchMult, 0.14, { type: 'triangle', gain: 0.22, attack: 0.01 });
    this._tone(640 * pitchMult, 640 * pitchMult, 0.18, { type: 'sine', gain: 0.12, attack: 0.02, delay: 0.06 });
  }

  playShieldBlock(pitchMult = 1) {
    if (!this.ctx) return;
    this._tone(1250 * pitchMult, 900 * pitchMult, 0.07, { type: 'square', gain: 0.22, attack: 0.002, filterFreq: 1800 * pitchMult, filterQ: 6 });
    this._tone(1380 * pitchMult, 1000 * pitchMult, 0.06, { type: 'triangle', gain: 0.14, attack: 0.002 });
    this._noiseBurst(0.05, { gain: 0.15, freqStart: 4000, freqEnd: 2000, q: 1 });
  }

  playPerfectBlock(pitchMult = 1) {
    if (!this.ctx) return;
    // Note: the base "clink" is played separately via playShieldBlock() since
    // the server also emits EVENT_SHIELD_BLOCK alongside EVENT_PERFECT_BLOCK.
    const notes = [880, 1108, 1318];
    notes.forEach((f, i) => {
      this._tone(f * pitchMult, f * pitchMult, 0.11, { type: 'triangle', gain: 0.16, attack: 0.004, delay: i * 0.045 });
    });
  }

  playSlash(pitchMult = 1) {
    if (!this.ctx) return;
    this._noiseBurst(0.1, { gain: 0.26, freqStart: 3600 * pitchMult, freqEnd: 1000 * pitchMult, q: 0.9, attack: 0.004 });
  }

  playHit(isMe) {
    if (!this.ctx) return;
    const base = isMe ? 190 : 150;
    this._tone(base, base * 0.6, 0.14, { type: 'triangle', gain: isMe ? 0.32 : 0.22, attack: 0.002 });
    this._noiseBurst(0.06, { gain: 0.12, freqStart: 1200, freqEnd: 300, q: 1 });
    if (isMe) {
      this._tone(520, 420, 0.08, { type: 'sine', gain: 0.14, attack: 0.002, delay: 0.01 });
    }
  }

  playDeath() {
    if (!this.ctx) return;
    this._tone(220, 40, 0.7, { type: 'sine', gain: 0.35, attack: 0.005 });
    this._noiseBurst(0.6, { gain: 0.28, filterType: 'lowpass', freqStart: 900, freqEnd: 80, q: 0.7, attack: 0.01 });
  }

  // Soft tick when one of the local player's HUD skills comes off cooldown.
  playSkillReady(skillIndex) {
    if (this._silent()) return;
    const freq = READY_TICK_FREQS[skillIndex];
    if (!freq) return;
    const now = this._now();
    const delay = Math.max(0, this._readyTickFreeAt - now);
    this._readyTickFreeAt = now + delay + READY_TICK_STAGGER;
    this._tone(freq, freq * 1.06, READY_TICK_DURATION, { type: 'sine', gain: READY_TICK_GAIN, attack: 0.004, delay });
  }

  playUiClick() {
    if (!this.ctx) return;
    this._tone(620, 560, 0.045, { type: 'sine', gain: 0.14, attack: 0.002 });
  }
}
