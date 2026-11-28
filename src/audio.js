// Tout le son est synthétisé en direct (aucun fichier audio) :
// nappe de synthé façon années 80, pluie, arpèges qui montent avec le flow, bruitages.
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

const PROGS = [
  // Kabuki : mineur mélancolique
  [[50, 57, 62, 65, 69], [46, 53, 58, 62, 65], [43, 50, 55, 58, 62], [45, 52, 57, 60, 64]],
  // Ambre : modal, chaud
  [[48, 55, 60, 63, 67], [44, 51, 56, 60, 63], [41, 48, 53, 56, 60], [43, 50, 55, 58, 62]],
  // Spire : froid, suspendu
  [[52, 59, 64, 66, 71], [48, 55, 60, 64, 67], [45, 52, 57, 59, 64], [47, 54, 59, 62, 66]],
];

export class Audio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.musicOn = true;
    this.flow = 0;
    this.prog = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.enabled ? 0.9 : 0;
    this.master.connect(ctx.destination);
    // Réverbération synthétique
    this.verb = ctx.createConvolver();
    this.verb.buffer = this.impulse(3.2);
    this.verbGain = ctx.createGain();
    this.verbGain.gain.value = 0.55;
    this.verb.connect(this.verbGain).connect(this.master);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.7;
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = this.musicOn ? 0.5 : 0;
    this.music.connect(this.master);
    this.music.connect(this.verb);
    this.noise = this.noiseBuffer();
    this.startRain();
    this.startPad();
  }

  impulse(sec) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    return buf;
  }

  noiseBuffer() {
    const ctx = this.ctx, len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.05);
  }
  setMusic(on) {
    this.musicOn = on;
    if (this.music) this.music.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.2);
  }

  startRain() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 900;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7000;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0.05;
    src.connect(hp).connect(lp).connect(this.rainGain).connect(this.master);
    src.start();
    // Grondement lointain de la ville
    const hum = ctx.createBufferSource();
    hum.buffer = this.noise;
    hum.loop = true;
    const hlp = ctx.createBiquadFilter();
    hlp.type = 'lowpass';
    hlp.frequency.value = 160;
    const hg = ctx.createGain();
    hg.gain.value = 0.12;
    hum.connect(hlp).connect(hg).connect(this.master);
    hum.start();
  }

  setWeather(kind) {
    if (!this.rainGain) return;
    this.rainGain.gain.setTargetAtTime(kind === 'rain' ? 0.05 : 0.015, this.ctx.currentTime, 0.5);
  }

  startPad() {
    const ctx = this.ctx;
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 700;
    this.padFilter.Q.value = 2;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 300;
    lfo.connect(lfoG).connect(this.padFilter.frequency);
    lfo.start();
    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0.16;
    this.padFilter.connect(this.padGain).connect(this.music);
    this.voices = [];
    for (let i = 0; i < 5; i++) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.padFilter);
      const oscs = [-8, 8].map((det) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.detune.value = det;
        o.connect(g);
        o.start();
        return o;
      });
      this.voices.push({ g, oscs });
    }
    // Basse
    this.bass = ctx.createOscillator();
    this.bass.type = 'triangle';
    this.bassG = ctx.createGain();
    this.bassG.gain.value = 0.22;
    this.bass.connect(this.bassG).connect(this.music);
    this.bass.start();
    this.chordIdx = 0;
    this.nextChord = ctx.currentTime + 0.1;
    this.nextArp = ctx.currentTime + 0.5;
    this.arpStep = 0;
    this.tick();
  }

  setProgression(i) {
    this.prog = i % PROGS.length;
  }

  tick() {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const prog = PROGS[this.prog];
    if (now >= this.nextChord - 0.05) {
      const chord = prog[this.chordIdx % prog.length];
      this.chord = chord;
      const t = Math.max(now, this.nextChord);
      chord.forEach((n, i) => {
        const v = this.voices[i];
        v.oscs.forEach((o) => o.frequency.setTargetAtTime(NOTE(n), t, 0.6));
        v.g.gain.setTargetAtTime(0.06 / (1 + i * 0.25), t, 1.2);
      });
      this.bass.frequency.setTargetAtTime(NOTE(chord[0] - 12), t, 0.3);
      this.chordIdx++;
      this.nextChord = t + 6.4;
    }
    // Arpège pincé, plus présent quand le coureur est « dans le flow »
    while (this.nextArp < now + 0.15) {
      const t = this.nextArp;
      const chord = this.chord || prog[0];
      const pattern = [0, 2, 4, 2, 3, 4, 1, 4];
      const n = chord[pattern[this.arpStep % 8]] + 12;
      const vol = 0.015 + this.flow * 0.06;
      this.pluck(NOTE(n), t, vol);
      this.arpStep++;
      this.nextArp += 0.15;
    }
    this.padFilter.Q.value = 2 + this.flow * 4;
    setTimeout(() => this.tick(), 60);
  }

  setFlow(f) {
    this.flow = f;
  }

  pluck(freq, t, vol) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(3000, t);
    f.frequency.exponentialRampToValueAtTime(400, t + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(f).connect(g).connect(this.music);
    o.start(t);
    o.stop(t + 0.32);
  }

  // ------------------------------------------------------------- Bruitages
  noiseHit(t, dur, freq, q, vol, type = 'bandpass', sweep = null) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.02);
  }

  tone(t, dur, f0, f1, vol, type = 'sine', dest = null) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest || this.sfx);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  play(name, arg = {}) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    switch (name) {
      case 'step': this.noiseHit(t, 0.05, 1800 + Math.random() * 800, 1.2, 0.08); break;
      case 'jump': this.noiseHit(t, 0.18, 600, 0.8, 0.12, 'bandpass', 2400); this.tone(t, 0.12, 180, 320, 0.05, 'triangle'); break;
      case 'land': this.noiseHit(t, 0.12, 400, 0.9, 0.12 + Math.min(0.2, (arg.h || 0) * 0.004)); this.tone(t, 0.1, 110, 60, 0.12); break;
      case 'roll': this.noiseHit(t, 0.3, 300, 0.7, 0.15, 'bandpass', 900); break;
      case 'hardland': this.tone(t, 0.3, 90, 40, 0.3); this.noiseHit(t, 0.3, 250, 0.6, 0.3); break;
      case 'slide': this.noiseHit(t, 0.45, 2500, 0.6, 0.12, 'bandpass', 700); break;
      case 'vault': this.noiseHit(t, 0.12, 900, 1, 0.1, 'bandpass', 1600); break;
      case 'climb':
        this.noiseHit(t, 0.06, 700, 1, 0.14);
        this.noiseHit(t + 0.09, 0.06, 800, 1, 0.12);
        break;
      case 'bump': this.tone(t, 0.18, 120, 50, 0.25); this.noiseHit(t, 0.15, 300, 1, 0.2); break;
      case 'zap':
        this.tone(t, 0.25, 900, 120, 0.12, 'sawtooth');
        this.noiseHit(t, 0.2, 4000, 2, 0.15);
        break;
      case 'flow': this.tone(t, 0.25, NOTE(76 + (arg.n || 0)), null, 0.04, 'sine', this.music); break;
      case 'count': this.tone(t, 0.18, arg.go ? 880 : 440, null, 0.12, 'square'); break;
      case 'fail':
        this.tone(t, 0.5, 300, 60, 0.2, 'sawtooth');
        this.noiseHit(t, 0.4, 2000, 0.5, 0.2, 'bandpass', 200);
        break;
      case 'finish': {
        const chord = this.chord || [50, 57, 62, 65, 69];
        chord.forEach((n, i) => this.tone(t + i * 0.07, 1.4, NOTE(n + 12), null, 0.06, 'triangle', this.music));
        this.tone(t, 0.6, 220, 880, 0.06, 'sine');
        break;
      }
      case 'medal': [0, 4, 7, 12].forEach((s, i) => this.tone(t + i * 0.09, 0.5, NOTE(72 + s), null, 0.07, 'square', this.music)); break;
      case 'click': this.tone(t, 0.05, 1200, 900, 0.05, 'square'); break;
      case 'thunder':
        this.noiseHit(t + 0.3, 2.5, 120, 0.5, 0.5, 'lowpass', 40);
        break;
    }
  }
}
