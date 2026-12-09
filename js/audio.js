// Papertrail Quest — procedural audio. Web Audio API only: no imports, no files, no network.
// Usage: const sfx = new Sfx();  call sfx.unlock() from a click/keydown, then sfx.swing(), sfx.hit(), ...

const MASTER = 0.5;                     // master gain (also the un-muted level)
const MUSIC = 0.25;                     // music bus level, relative to the SFX bus
const BPM = 84;
const BEAT = 60 / BPM;                  // seconds per quarter note
const LOOKAHEAD = 0.35;                 // how far ahead the music is scheduled (s)
const TICK_MS = 100;                    // scheduler interval
const PENTA = [0, 2, 4, 7, 9];          // C major pentatonic, in semitones
const ROOTS = [60, 57, 53, 55];         // pad roots (MIDI): C, Am, F, G

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);          // MIDI note -> Hz
const penta = (i) => 12 * Math.floor(i / 5) + PENTA[i % 5];     // scale index -> semitones above C

export class Sfx {
  constructor(seed = 20260113) {        // optional seed: same seed -> same melody
    this.ctx = null;                    // AudioContext, created lazily in unlock()
    this.master = this.sfxBus = this.musicBus = this.noise = null;
    this._muted = false;
    this._musicOn = true;
    this._wake = 0;                     // time of the last unlock() (ms)
    this._timer = null;                 // scheduler interval id
    this._nextTime = 0;                 // audio time of the next beat to schedule
    this._padEnd = 0;                   // audio time at which the current pad has fully faded
    this._beat = 0;                     // beat counter
    this._note = 5;                     // melody position on the pentatonic scale
    this._seed = seed >>> 0;            // LCG state, so the tune is the same every run
  }

  /** Call from a click/keydown: creates or resumes the context, starts the music if it is on. */
  unlock() {
    try {
      this._wake = Date.now();
      if (!this.ctx) this._init();
      if (!this.ctx) return;
      if (this.ctx.state !== 'running') {
        const p = this.ctx.resume();
        if (p && p.catch) p.catch(() => {});
      }
      if (this._musicOn) this._startMusic();
    } catch (e) { /* audio is best-effort */ }
  }

  // Builds the graph: sfx bus + music bus -> gentle lowpass -> master gain -> output.
  _init() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = new AC();
    this.ctx = c;                                                 // set first, so a failure never leaks a second context
    const lp = c.createBiquadFilter(), master = c.createGain();
    const sfx = c.createGain(), music = c.createGain(), buf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;       // 1 s of white noise, shared
    lp.type = 'lowpass'; lp.frequency.value = 9000;
    master.gain.value = this._muted ? 0 : MASTER;
    music.gain.value = this._musicOn ? MUSIC : 0;
    sfx.connect(lp); music.connect(lp); lp.connect(master); master.connect(c.destination);
    this.ctx = c; this.master = master; this.sfxBus = sfx; this.musicBus = music; this.noise = buf;
  }

  /** Master mute with a short ramp. */
  setMuted(flag) {
    try {
      this._muted = !!flag;
      if (this.ctx) this._ramp(this.master.gain, this._muted ? 0 : MASTER);
    } catch (e) { /* ignore */ }
  }
  get muted() { return this._muted; }

  /** Turns the music on/off (independent of mute). Returns the new state. */
  toggleMusic() {
    try {
      this._musicOn = !this._musicOn;
      if (!this.ctx) return this._musicOn;
      this._ramp(this.musicBus.gain, this._musicOn ? MUSIC : 0, 0.1);
      if (this._musicOn) this._startMusic(); else this._stopMusic();
    } catch (e) { /* ignore */ }
    return this._musicOn;
  }
  get musicOn() { return this._musicOn; }

  // ---- SFX one-shots: short, soft, paper / wooden-toy flavoured ----
  swing() { this._sfx((t) => this._noise(t, 0.15, 0.16, 'bandpass', 700, 2600, 1.2)); }
  hit() { this._sfx((t) => { this._tone(170, t, 0.1, 0.3, 70); this._noise(t, 0.05, 0.14, 'highpass', 1800, 2600); }); }
  kill() { this._sfx((t) => {                                              // crumple: thump + two paper bursts
    this._tone(240, t, 0.14, 0.26, 90);
    this._noise(t, 0.12, 0.2, 'bandpass', 3200, 1500, 0.8);
    this._noise(t + 0.07, 0.18, 0.16, 'bandpass', 2400, 1100, 0.8);
  }); }
  hurt() { this._sfx((t) => { this._tone(120, t, 0.24, 0.36, 48); this._noise(t, 0.12, 0.16, 'lowpass', 500, 180); }); }
  dash() { this._sfx((t) => this._noise(t, 0.2, 0.13, 'bandpass', 500, 3000, 0.9)); }
  plane() { this._sfx((t) => { this._tone(420, t, 0.14, 0.09, 1500); this._noise(t, 0.11, 0.07, 'bandpass', 1800, 4200, 1.5); }); }
  pickup() { this._sfx((t) => { this._chime(784, t, 0.16, 0.1); this._chime(1047, t + 0.07, 0.22, 0.11); }); }
  lantern() { this._sfx((t) => [523, 659, 784].forEach((f, i) => this._chime(f, t + i * 0.07, 0.7, 0.09))); }
  wave() { this._sfx((t) => { this._chime(392, t, 0.3, 0.14, 'triangle'); this._chime(523, t + 0.16, 0.45, 0.15, 'triangle'); }); }
  boss() { this._sfx((t) => { this._chime(110, t, 0.7, 0.22, 'triangle'); this._chime(77.8, t + 0.3, 0.9, 0.24, 'triangle'); }); }
  win() { this._sfx((t) => [523, 659, 784, 1047, 1319].forEach((f, i) => this._chime(f, t + i * 0.11, 0.42, 0.11))); }
  lose() { this._sfx((t) => [392, 330, 262, 220].forEach((f, i) => this._chime(f, t + i * 0.17, 0.5, 0.12, 'triangle'))); }
  deny() { this._sfx((t) => this._tone(170, t, 0.06, 0.16, 110, 'triangle')); }

  // Runs fn(startTime) only when the sound can play; never throws.
  _sfx(fn) {
    try {
      const c = this.ctx;
      if (!c || !this.sfxBus || c.state === 'closed' || this._muted) return;
      if (c.state !== 'running' && Date.now() - this._wake > 500) return;    // don't queue on a suspended context
      fn(c.currentTime + 0.01);
    } catch (e) { /* ignore */ }
  }

  // ---- voice helpers (every voice ramps in and out, then stops and disconnects) ----

  // Short linear ramp on a gain param, from wherever it currently is.
  _ramp(param, value, time = 0.06) {
    const t = this.ctx.currentTime;
    param.cancelScheduledValues(t); param.setValueAtTime(param.value, t); param.linearRampToValueAtTime(value, t + time);
  }

  // One enveloped oscillator: `to` glides the pitch, `bus` picks SFX or music.
  _tone(freq, t, dur, peak, to = 0, type = 'sine', bus = this.sfxBus, attack = 0.006) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.01);
    o.connect(g); g.connect(bus);
    o.start(t); o.stop(t + dur + 0.02);
    o.onended = () => { o.disconnect(); g.disconnect(); };
  }

  // Filtered burst of the shared noise buffer, with the filter sweeping f0 -> f1.
  _noise(t, dur, peak, type, f0, f1, q = 1) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.01);
    s.connect(f); f.connect(g); g.connect(this.sfxBus);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
    s.onended = () => { s.disconnect(); f.disconnect(); g.disconnect(); };
  }

  // Soft chime: a tone plus a quieter octave above.
  _chime(freq, t, dur, peak, type = 'sine') {
    this._tone(freq, t, dur, peak, 0, type);
    this._tone(freq * 2, t, dur * 0.6, peak * 0.3);
  }

  // ---- generative music: C pentatonic kalimba over a warm pad, 84 BPM ----

  _startMusic() {
    if (this._timer || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now > this._padEnd) this._beat = Math.ceil(this._beat / 8) * 8;   // no pad sounding: begin on a chord change
    this._nextTime = now + 0.1;
    this._timer = setInterval(() => this._tick(), TICK_MS);
  }

  _stopMusic() { clearInterval(this._timer); this._timer = null; }

  // Lookahead scheduler: queues every beat that starts within the next LOOKAHEAD seconds.
  _tick() {
    try {
      if (!this.musicBus || !this._musicOn || document.hidden) return;   // pause while the tab is hidden
      const now = this.ctx.currentTime;
      if (this._nextTime < now) {                                  // woke up after a pause: rejoin the grid
        this._nextTime = now + 0.05;
        if (now > this._padEnd) this._beat = Math.ceil(this._beat / 8) * 8;   // pad is gone: start a fresh chord
      }
      while (this._nextTime < now + LOOKAHEAD) { this._beatAt(this._nextTime, this._beat++); this._nextTime += BEAT; }
    } catch (e) { /* ignore */ }
  }

  // One beat: chord change every 2 bars, plus a sparse random-walk melody.
  _beatAt(t, n) {
    const r = () => this._rand();
    if (n % 8 === 0) {                                         // new chord: pad + soft low root
      const root = ROOTS[(n / 8) % 4];
      this._pad(mtof(root), t, BEAT * 8);
      this._pluck(mtof(root + 12), t, 0.16);
    }
    if (n % 4 === 0 || r() < 0.55) {                           // melody step of -2..+2 scale degrees, kept in E4..A5
      this._note = Math.max(2, Math.min(9, this._note + Math.floor(r() * 5) - 2));
      this._pluck(mtof(60 + penta(this._note)), t, 0.2);
    }
    if (r() < 0.25) this._pluck(mtof(60 + penta(Math.min(9, this._note + 1))), t + BEAT / 2, 0.1);   // quiet off-beat echo
  }

  // Kalimba-like pluck: sine + quieter triangle an octave up, fast attack, exponential decay.
  _pluck(freq, t, peak) {
    this._tone(freq, t, 0.9, peak, 0, 'sine', this.musicBus, 0.004);
    this._tone(freq * 2, t, 0.6, peak * 0.35, 0, 'triangle', this.musicBus, 0.004);
  }

  // Pad chord: two detuned triangles (root + fifth) through a lowpass, slow attack and release.
  _pad(root, t, dur) {
    const c = this.ctx, f = c.createBiquadFilter(), g = c.createGain(), end = t + dur + 1.6;
    f.type = 'lowpass'; f.frequency.value = 800;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.11, t + 1.4);
    g.gain.setValueAtTime(0.11, t + dur);
    g.gain.linearRampToValueAtTime(0, end); this._padEnd = end;
    f.connect(g); g.connect(this.musicBus);
    const oscs = [root, root * 1.4983].map((hz, i) => {
      const o = c.createOscillator();
      o.type = 'triangle'; o.frequency.value = hz; o.detune.value = i ? 6 : -6;
      o.connect(f); o.start(t); o.stop(t + dur + 1.7);
      return o;
    });
    oscs[1].onended = () => { oscs.forEach((o) => o.disconnect()); f.disconnect(); g.disconnect(); };
  }

  // Small LCG: same seed -> same melody every run.
  _rand() { this._seed = (Math.imul(this._seed, 1664525) + 1013904223) >>> 0; return this._seed / 4294967296; }
}
