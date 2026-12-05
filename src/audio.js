// Tout le son est synthétisé en direct (aucun fichier audio) :
// nappe de synthé façon années 80, pluie, réacteur, arpèges qui montent avec le combat, bruitages.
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

  /** Ronronnement du réacteur, dont le filtre et la hauteur suivent la vitesse. */
  setEngine(level) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (!this.engine) {
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o2.type = 'square';
      o2.detune.value = 7;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = 4;
      const g = ctx.createGain();
      g.gain.value = 0;
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      n.loop = true;
      const nf = ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.Q.value = 0.8;
      const ng = ctx.createGain();
      ng.gain.value = 0;
      o1.connect(f);
      o2.connect(f);
      f.connect(g).connect(this.sfx);
      n.connect(nf).connect(ng).connect(this.sfx);
      o1.start();
      o2.start();
      n.start();
      this.engine = { o1, o2, f, g, nf, ng };
    }
    const e = this.engine;
    e.o1.frequency.setTargetAtTime(42 + level * 38, t, 0.1);
    e.o2.frequency.setTargetAtTime(84 + level * 70, t, 0.1);
    e.f.frequency.setTargetAtTime(180 + level * 700, t, 0.1);
    e.g.gain.setTargetAtTime(level > 0 ? 0.05 + level * 0.05 : 0, t, 0.15);
    e.nf.frequency.setTargetAtTime(600 + level * 1800, t, 0.1);
    e.ng.gain.setTargetAtTime(level > 0 ? level * 0.06 : 0, t, 0.15);
  }

  setIntensity(v) {
    this.flow += (v - this.flow) * 0.05;
  }

  play(name, arg = {}) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    switch (name) {
      case 'shoot':
        if (t - (this.lastShot || 0) < 0.07) return;
        this.lastShot = t;
        this.tone(t, 0.07, 1400 + Math.random() * 200, 500, 0.025, 'square');
        break;
      case 'eshoot':
        if (t - (this.lastEShot || 0) < 0.06) return;
        this.lastEShot = t;
        this.tone(t, arg.big ? 0.18 : 0.1, arg.big ? 500 : 900, arg.big ? 150 : 300, 0.035, 'sawtooth');
        break;
      case 'boost':
        this.noiseHit(t, 0.5, 400, 0.7, 0.25, 'bandpass', 3500);
        this.tone(t, 0.4, 120, 380, 0.08, 'sawtooth');
        break;
      case 'flip':
        this.noiseHit(t, 0.45, 2500, 0.8, 0.15, 'bandpass', 500);
        break;
      case 'graze':
        this.noiseHit(t, 0.25, 5000, 3, 0.08, 'bandpass', 1500);
        break;
      case 'wall':
        this.tone(t, 0.25, 110, 40, 0.3);
        this.noiseHit(t, 0.25, 600, 0.8, 0.3, 'bandpass', 150);
        break;
      case 'hurt':
        this.tone(t, 0.15, 300, 120, 0.12, 'square');
        this.noiseHit(t, 0.15, 3000, 1, 0.12);
        break;
      case 'missiles':
        for (let i = 0; i < 6; i++) this.noiseHit(t + i * 0.05, 0.4, 900, 1, 0.1, 'bandpass', 3000);
        break;
      case 'explode': {
        const sz = arg.size || 1;
        this.noiseHit(t, 0.5 + sz * 0.4, 1200, 0.5, 0.18 + sz * 0.08, 'lowpass', 80);
        this.tone(t, 0.4 + sz * 0.2, 90, 30, 0.15 + sz * 0.08);
        break;
      }
      case 'mine': this.tone(t, 0.12, 1800, 1800, 0.04, 'square'); this.tone(t + 0.14, 0.12, 1800, 1800, 0.04, 'square'); break;
      case 'ringshot': this.tone(t, 0.5, 200, 900, 0.06, 'sawtooth'); break;
      case 'warn': [0, 0.25, 0.5].forEach((d) => this.tone(t + d, 0.18, 660, 440, 0.07, 'square')); break;
      case 'siren':
        // Sirène de police à deux tons
        for (let i = 0; i < 4; i++) this.tone(t + i * 0.28, 0.26, i % 2 ? 620 : 860, i % 2 ? 640 : 840, 0.045, 'square');
        break;
      case 'snipe':
        this.tone(t, 0.12, 2400, 300, 0.07, 'sawtooth');
        this.noiseHit(t, 0.2, 6000, 2, 0.12, 'bandpass', 2000);
        break;
      case 'checkpoint': [0, 7, 12].forEach((s, i) => this.tone(t + i * 0.06, 0.35, NOTE(79 + s), null, 0.06, 'triangle', this.music)); break;
      case 'count': this.tone(t, 0.18, arg.go ? 880 : 440, null, 0.12, 'square'); break;
      case 'fail':
        this.tone(t, 0.6, 300, 50, 0.2, 'sawtooth');
        this.noiseHit(t, 0.5, 2000, 0.5, 0.2, 'bandpass', 200);
        break;
      case 'finish': {
        const chord = this.chord || [50, 57, 62, 65, 69];
        chord.forEach((n, i) => this.tone(t + i * 0.07, 1.4, NOTE(n + 12), null, 0.06, 'triangle', this.music));
        break;
      }
      case 'medal': [0, 4, 7, 12].forEach((sm, i) => this.tone(t + i * 0.09, 0.5, NOTE(72 + sm), null, 0.07, 'square', this.music)); break;
      case 'click': this.tone(t, 0.05, 1200, 900, 0.05, 'square'); break;
      case 'thunder': this.noiseHit(t + 0.3, 2.5, 120, 0.5, 0.5, 'lowpass', 40); break;
    }
  }
}
