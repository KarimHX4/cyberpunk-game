// Boucle de jeu et machine à états : menu (caméra d'ambiance), intro, course, chute, arrivée.
import { DISTRICTS } from './districts.js';
import { City } from './city.js';
import { Player } from './player.js';
import { Renderer } from './render.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';
import { SKINS, runnerModel } from './models.js';
import { loadSave, writeSave, totalStars } from './save.js';
import { clamp, lerp, angDiff, hex, rgb, fmtTime, TAU } from './util.js';

const POSE_CODE = { run: 0, air: 1, slide: 2, climb: 3, idle: 4 };
const POSE_NAME = ['run', 'air', 'slide', 'climb', 'idle'];
const GHOST_DT = 1 / 20;

class Ghost {
  constructor(samples) {
    this.s = samples;
    this.visible = false;
    this.x = this.y = this.z = this.heading = this.dist = 0;
    this.p = 0;
    this.state = 'run';
    this.stateT = 0;
  }
  at(t) {
    const s = this.s;
    const f = t / GHOST_DT;
    const i = Math.floor(f);
    if (i >= s.length - 1) {
      this.visible = false;
      return;
    }
    this.visible = true;
    const a = s[i], b = s[i + 1], k = f - i;
    this.x = lerp(a[0], b[0], k);
    this.y = lerp(a[1], b[1], k);
    this.z = lerp(a[2], b[2], k);
    this.heading = a[3] + angDiff(a[3], b[3]) * k;
    this.p = a[4];
    this.dist = lerp(a[5], b[5], k);
  }
  pose() {
    return POSE_NAME[this.p] || 'run';
  }
}

class Game {
  constructor() {
    this.save = loadSave();
    this.canvas = document.getElementById('game');
    this.renderer = new Renderer(this.canvas);
    this.input = new Input(this.canvas);
    this.audio = new Audio();
    this.player = new Player();
    this.cities = [];
    this.particles = [];
    this.trail = [];
    this.state = 'menu';
    this.shake = 0;
    this.glitch = 0;
    this.flash = 0;
    this.timeScale = 1;
    this.slowT = 0;
    this.lightningT = 8;
    this.di = 0;
    this.ci = 0;

    const S = this.save.settings;
    this.audio.enabled = S.sound;
    this.audio.musicOn = S.music;
    this.renderer.quality.bloom = S.bloom;
    this.renderer.quality.rain = S.rain;
    this.input.sens = 0.0105 * S.sens;
    this.input.onGesture = (k) => this.onGesture(k);

    this.ui = new UI(this);
    this.setSkin(this.save.skin);
    this.loadDistrict(0);
    this.menuCam = { t: 0 };
    this.ui.show('title');

    window.addEventListener('resize', () => this.renderer.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'run') this.pause();
    });
    // Le premier contact débloque l'audio (règle des navigateurs mobiles)
    window.addEventListener('pointerdown', () => this.audio.init(), { once: true });

    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  persist() {
    writeSave(this.save);
  }

  setSkin(id) {
    const sk = SKINS.find((s) => s.id === id) || SKINS[0];
    this.skin = sk;
    this.playerModel = runnerModel(sk);
    this.ghostModel = runnerModel(sk, [80, 220, 255]);
    this.skinCol = {
      visor: hex(sk.visor),
      pack: hex(sk.pack),
      trail: sk.trail === 'rainbow' ? [255, 255, 255] : hex(sk.trail),
      rainbow: sk.trail === 'rainbow',
    };
  }

  loadDistrict(di) {
    this.di = di;
    if (!this.cities[di]) {
      // Un seul quartier en mémoire à la fois (la génération est déterministe)
      this.cities = [];
      this.cities[di] = new City(DISTRICTS[di]);
    }
    this.city = this.cities[di];
    this.D = DISTRICTS[di];
    this.renderer.setDistrict(this.D);
    if (this.audio.ctx) {
      this.audio.setProgression(this.D.music);
      this.audio.setWeather(this.D.weather);
    } else this.audio.prog = this.D.music;
  }

  goFullscreen() {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen && matchMedia('(pointer: coarse)').matches) {
      el.requestFullscreen({ navigationUI: 'hide' }).then(() => {
        if (screen.orientation && screen.orientation.lock) screen.orientation.lock('portrait').catch(() => {});
      }).catch(() => {});
    }
  }

  haptic(p) {
    if (this.save.settings.haptics && navigator.vibrate) navigator.vibrate(p);
  }

  // ------------------------------------------------------------- Flux de jeu
  selectContract(di, ci) {
    const needLoad = !this.cities[di];
    if (needLoad) this.ui.loading(true);
    this.state = 'menu';
    this.ui.setHud(false);
    this.beacon = null;
    this.ghost = null;
    setTimeout(() => {
      this.loadDistrict(di);
      this.ci = ci;
      this.contract = this.city.contracts[ci];
      this.ui.loading(false);
      this.ui.showBrief(this.D, this.contract);
      // Le menu montre la zone du contrat
      this.menuCam.focus = { x: this.contract.sx, y: this.contract.sy, z: this.contract.sz };
    }, needLoad ? 30 : 0);
  }

  startContract() {
    const C = (this.contract = this.city.contracts[this.ci]);
    this.ui.hideAll();
    this.ui.setHud(true);
    this.ui.hideHint();
    this.player.flow = 0;
    this.player.reset(C.sx, C.sy, C.sz, C.heading, 0);
    this.player.state = 'run';
    this.runTime = 0;
    this.falls = 0;
    this.recording = [];
    this.recT = 0;
    this.particles.length = 0;
    this.trail.length = 0;
    this.timeScale = 1;
    this.slowT = 0;
    this.glitch = 0;
    this.hintsShown = {};
    this.tutorial = !this.save.tutorial && C.id === 'kabuki-0';
    const gs = this.save.ghosts[C.id];
    this.ghost = gs && gs.length > 4 ? new Ghost(gs) : null;
    this.ui.ghostTag(!!this.ghost);
    this.ui.goalM = -1;
    this.ui.setGoal(C, 0);
    this.beacon = { x: C.dx, y: C.dy, z: C.dz, col: hex(this.D.neon[1] || '#05d9e8') };
    // Intro : la caméra part de la destination et revient au coureur
    const cam = this.renderer.cam;
    this.intro = { t: 0, dur: 2.2, from: { x: C.dx, y: C.dy, z: C.dz }, a0: C.heading };
    cam.a = C.heading;
    this.state = 'intro';
    this.input.enabled = false;
    this.input.clear();
    this.ui.bigMsg('');
    this.audio.init();
    this.audio.setProgression(this.D.music);
    this.audio.setWeather(this.D.weather);
  }

  nextContract() {
    let di = this.di, ci = this.ci + 1;
    if (ci >= 3) {
      di++;
      ci = 0;
    }
    if (di >= DISTRICTS.length || totalStars(this.save) < DISTRICTS[di].stars) return this.toMenu('map');
    this.selectContract(di, ci);
  }

  toMenu(screen = 'title') {
    this.state = 'menu';
    this.ui.setHud(false);
    this.ui.show(screen);
    this.input.enabled = true;
    this.timeScale = 1;
    this.ghost = null;
    this.beacon = null;
  }

  pause() {
    if (this.state !== 'run' && this.state !== 'intro' && this.state !== 'count') return;
    this.pausedFrom = this.state;
    this.state = 'paused';
    this.ui.show('pause');
  }

  resume() {
    this.ui.hideAll();
    this.state = this.pausedFrom || 'run';
    this.input.clear();
    this.last = performance.now();
  }

  finish() {
    const C = this.contract;
    const t = this.runTime;
    const save = this.save;
    const prevStars = totalStars(save);
    const prevBest = save.best[C.id] || Infinity;
    const record = t < prevBest;
    const medal = t <= C.gold ? 3 : t <= C.silver ? 2 : t <= C.bronze ? 1 : 0;
    if (record) {
      save.best[C.id] = t;
      save.ghosts[C.id] = this.recording;
    }
    save.medals[C.id] = Math.max(save.medals[C.id] || 0, medal);
    if (this.tutorial) save.tutorial = true;
    const stars = totalStars(save);
    const unlocks = [];
    for (const D of DISTRICTS) if (prevStars < D.stars && stars >= D.stars) unlocks.push(`QUARTIER DÉBLOQUÉ : ${D.name}`);
    for (const sk of SKINS) if (prevStars < sk.stars && stars >= sk.stars) unlocks.push(`TENUE DÉBLOQUÉE : ${sk.name}`);
    this.persist();
    let hasNext = this.ci < 2 || (this.di + 1 < DISTRICTS.length && stars >= DISTRICTS[this.di + 1].stars);
    this.results = { C, time: t, medal, record, best: Math.min(prevBest, t), unlocks, hasNext, falls: this.falls };
    if (medal > 0) setTimeout(() => this.audio.play('medal'), 500);
  }

  // ------------------------------------------------------------- Évènements gameplay
  emit(type, d = {}) {
    const p = this.player;
    switch (type) {
      case 'jump':
        this.audio.play('jump');
        this.dust(p.x, p.y, p.z, 5, [200, 210, 255]);
        this.haptic(6);
        break;
      case 'land':
        if (!d.soft) {
          this.audio.play('land', d);
          this.dust(p.x, p.y, p.z, 6 + Math.min(10, d.h / 4), [190, 200, 240]);
          if (d.h > 12) this.haptic(12);
        }
        break;
      case 'roll':
        this.audio.play('roll');
        this.dust(p.x, p.y, p.z, 14, [190, 200, 240]);
        this.haptic(18);
        break;
      case 'hardland':
        this.audio.play('hardland');
        this.shake = 0.9;
        this.dust(p.x, p.y, p.z, 24, [200, 200, 230]);
        this.haptic(50);
        this.ui.callout('RÉCEPTION DURE', '#ff6b81');
        break;
      case 'slide':
        this.audio.play('slide');
        this.sparks(p.x, p.y, p.z + 0.5, 6, [255, 200, 120]);
        break;
      case 'vault':
        this.audio.play('vault');
        this.haptic(8);
        break;
      case 'climb':
        this.audio.play('climb');
        this.haptic([8, 40, 8]);
        break;
      case 'bump':
        this.audio.play('bump');
        this.shake = 0.5;
        this.haptic(30);
        if (d.climbable) this.hintOnce('climb', true);
        break;
      case 'blocked':
        if (d.climbable) this.hintOnce('climb', true);
        break;
      case 'zap':
        this.audio.play('zap');
        this.shake = 0.6;
        this.glitch = Math.max(this.glitch, 0.35);
        this.sparks(d.x, d.y, d.z, 18, [255, 60, 110]);
        this.haptic([20, 30, 20]);
        this.ui.callout('ZAP !', '#ff2a6d');
        break;
      case 'flow': {
        this.flowCombo = (this.flowCombo || 0) + 1;
        this.audio.play('flow', { n: [0, 3, 5, 7, 10, 12][Math.min(5, this.flowCombo - 1)] });
        this.ui.callout(d.label);
        clearTimeout(this.comboTO);
        this.comboTO = setTimeout(() => (this.flowCombo = 0), 2500);
        if (this.tutorial) this.clearSlow();
        break;
      }
    }
  }

  onGesture(kind) {
    if (this.state !== 'run' || !this.tutorial) return;
    if (this.waitFor === kind) this.clearSlow();
  }

  clearSlow() {
    this.slowT = 0;
    this.waitFor = null;
  }

  hintOnce(kind, force = false) {
    const max = this.tutorial ? 3 : 1;
    const n = this.hintsShown[kind] || 0;
    if (n >= max) return;
    if (!this.tutorial && !force && this.save.tutorial) return;
    if (this.hintCool > 0) return;
    this.hintsShown[kind] = n + 1;
    this.hintCool = 2.5;
    const H = {
      steer: ['⇆', 'Glisse ← → pour tourner'],
      jump: ['●', 'Touche l’écran pour sauter'],
      slide: ['↓', 'Glisse ↓ pour passer sous le laser'],
      climb: ['↑', 'Glisse ↑ pour escalader'],
    }[kind];
    this.ui.showHint(H[0], H[1]);
    if (this.tutorial && n === 0 && kind !== 'steer') {
      // Ralenti le temps de comprendre le geste
      this.slowT = 1.3;
      this.waitFor = kind;
    }
  }

  dust(x, y, z, n, col) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, s = 6 + Math.random() * 14;
      this.particles.push({ x, y, z: z + 0.5, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 4 + Math.random() * 8, g: 30, life: 0.45, max: 0.45, size: 1, css: rgb(col, 0.8) });
    }
  }
  sparks(x, y, z, n, col) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, s = 20 + Math.random() * 40;
      this.particles.push({ x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 10 + Math.random() * 30, g: 120, life: 0.5, max: 0.5, size: 1, css: rgb(col) });
    }
  }

  // ------------------------------------------------------------- Boucle
  frame(now) {
    let dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (dt <= 0) dt = 1 / 60;
    try {
      this.update(dt);
    } catch (e) {
      console.error(e);
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  update(rdt) {
    const cam = this.renderer.cam;
    const city = this.city;
    this.hintCool = (this.hintCool || 0) - rdt;
    this.shake = Math.max(0, this.shake - rdt * 2.5);
    this.glitch = Math.max(0, this.glitch - rdt * 1.6);
    this.flash = Math.max(0, this.flash - rdt * 3);
    // Ralenti (tutoriel / arrivée)
    if (this.slowT > 0) {
      this.slowT -= rdt;
      this.timeScale = lerp(this.timeScale, 0.3, Math.min(1, rdt * 10));
    } else if (this.state !== 'finish') this.timeScale = lerp(this.timeScale, 1, Math.min(1, rdt * 6));
    const dt = rdt * this.timeScale;

    if (this.state !== 'paused') {
      city.updateTraffic(dt);
      city.updateHolos(dt);
      // Éclairs
      if (this.D.lightning) {
        this.lightningT -= rdt;
        if (this.lightningT <= 0) {
          this.flash = 1;
          this.audio.play('thunder');
          this.lightningT = 9 + Math.random() * 16;
          setTimeout(() => (this.flash = 0.7), 120);
        }
      }
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) { this.particles.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vz -= p.g * dt;
        p.vx *= 0.96; p.vy *= 0.96;
      }
    }

    const view = {
      city, player: this.player, ghost: this.ghost, showPlayer: false, playerModel: this.playerModel,
      ghostModel: this.ghostModel, skinCol: this.skinCol, particles: this.particles, trail: null,
      beacon: this.beacon, shake: this.shake, glitch: this.glitch, flash: this.flash, speedFx: 0, forward: 0, camSpin: 0, trailAlpha: 0,
    };

    if (this.state === 'menu') {
      this.updateMenuCam(rdt);
      if (this.ui.current === 'wardrobe') this.ui.tickPreviews(performance.now() / 1000);
    } else if (this.state === 'intro') {
      this.updateIntro(rdt);
      view.showPlayer = true;
    } else if (this.state === 'count') {
      this.updateCount(rdt);
      view.showPlayer = true;
    } else if (this.state === 'run' || this.state === 'fail' || this.state === 'finish') {
      this.updateRun(dt, rdt, view);
      view.showPlayer = true;
    } else if (this.state === 'paused') {
      view.showPlayer = true;
    } else if (this.state === 'results') {
      this.updateMenuCam(rdt, true);
      view.showPlayer = true;
    }
    if (this.state !== 'run' && this.state !== 'finish' && this.state !== 'fail') this.input.read(rdt);
    this.renderer.render(view, this.state === 'paused' ? 0 : rdt);
  }

  updateMenuCam(dt, orbitPlayer = false) {
    const cam = this.renderer.cam;
    const m = this.menuCam;
    m.t += dt;
    const city = this.city;
    const f = orbitPlayer ? this.player : m.focus || { x: city.size / 2, y: city.size / 2, z: city.D.hMax };
    const tx = f.x, ty = f.y;
    cam.a += dt * 0.12;
    cam.x = lerp(cam.x, tx + Math.cos(cam.a) * 30, Math.min(1, dt * 1.5));
    cam.y = lerp(cam.y, ty + Math.sin(cam.a) * 30, Math.min(1, dt * 1.5));
    cam.z = lerp(cam.z, f.z + 10, Math.min(1, dt * 1.5));
    cam.zoom = lerp(cam.zoom, orbitPlayer ? 0.95 : 0.8, Math.min(1, dt * 2));
    this.renderer.anchorY = lerp(this.renderer.anchorY, 0.58, Math.min(1, dt * 2));
  }

  updateIntro(dt) {
    const I = this.intro, cam = this.renderer.cam, p = this.player;
    I.t += dt;
    const k = clamp(I.t / I.dur, 0, 1);
    const e = k < 0.35 ? 0 : (k - 0.35) / 0.65;
    const s = e * e * (3 - 2 * e);
    cam.x = lerp(I.from.x, p.x, s);
    cam.y = lerp(I.from.y, p.y, s);
    cam.z = lerp(I.from.z + 20, p.z, s);
    cam.zoom = lerp(0.62, 1, s);
    cam.a = I.a0 + (1 - s) * 0.6;
    this.renderer.anchorY = lerp(0.5, 0.68, s);
    if (k < 0.35) this.ui.bigMsg(this.contract.name.toUpperCase(), '', 'LIVRAISON ICI');
    else this.ui.bigMsg('');
    if (k >= 1) {
      this.state = 'count';
      this.countT = 2.4;
      this.lastCount = 4;
      this.input.enabled = true;
      this.input.clear();
    }
  }

  updateCount(dt) {
    this.countT -= dt;
    const n = Math.ceil(this.countT / 0.8);
    if (n !== this.lastCount && n > 0) {
      this.lastCount = n;
      this.ui.bigMsg(String(n));
      this.audio.play('count');
    }
    // On peut déjà orienter le coureur pendant le décompte
    const inp = this.input.read(dt);
    this.player.heading += inp.steer;
    this.followCam(dt, 1);
    this.ui.updateHud(this);
    if (this.countT <= 0) {
      this.state = 'run';
      this.ui.bigMsg('GO', 'go');
      this.audio.play('count', { go: true });
      setTimeout(() => { if (this.ui.big.textContent === 'GO') this.ui.bigMsg(''); }, 600);
      if (this.tutorial) this.hintOnce('steer');
    }
  }

  followCam(dt, snap = 0) {
    const cam = this.renderer.cam, p = this.player;
    const k = snap ? 1 : Math.min(1, dt * 7);
    const prevA = cam.a;
    cam.a += angDiff(cam.a, p.heading) * k;
    this.camSpin = dt > 0 ? angDiff(prevA, cam.a) / dt : 0;
    cam.x = lerp(cam.x, p.x, snap ? 1 : Math.min(1, dt * 12));
    cam.y = lerp(cam.y, p.y, snap ? 1 : Math.min(1, dt * 12));
    const tz = p.grounded || p.state === 'climb' ? p.z : Math.max(p.z, (p.peakZ + p.z) / 2 - 6);
    cam.z = lerp(cam.z, tz, snap ? 1 : Math.min(1, dt * 5));
    const zt = 1 - 0.11 * clamp((p.v - 54) / 26, 0, 1);
    cam.zoom = lerp(cam.zoom, zt, Math.min(1, dt * 2));
    this.renderer.anchorY = lerp(this.renderer.anchorY, 0.68, Math.min(1, dt * 3));
  }

  updateRun(dt, rdt, view) {
    const p = this.player, C = this.contract, city = this.city;
    const inp = this.input.read(rdt);
    if (this.state === 'run') {
      this.runTime += dt;
      p.update(dt, inp, city, this);
      this.ui.setGoal(C, this.runTime);
      // Pas
      if (p.grounded && p.state === 'run' && p.v > 10) {
        const step = Math.floor(p.dist / 6.2);
        if (step !== this.lastStep) { this.lastStep = step; this.audio.play('step'); }
      }
      // Enregistrement du fantôme
      this.recT += dt;
      while (this.recT >= GHOST_DT) {
        this.recT -= GHOST_DT;
        this.recording.push([+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1), +p.heading.toFixed(2), POSE_CODE[p.pose()] ?? 0, +p.dist.toFixed(1)]);
      }
      // Indices contextuels
      this.scanHints();
      // Chute dans la rue
      if (!p.grounded && p.state !== 'climb' && p.z < 1.5) this.fail();
      // Arrivée
      if (p.grounded && Math.hypot(p.x - C.dx, p.y - C.dy) < 11 && Math.abs(p.z - C.dz) < 3) {
        this.state = 'finish';
        this.finishT = 0;
        this.finish();
        this.audio.play('finish');
        this.haptic([30, 60, 30, 60, 80]);
        this.ui.bigMsg('LIVRÉ !', 'go', fmtTime(this.runTime));
        this.sparks(C.dx, C.dy, C.dz + 2, 40, this.beacon.col);
        this.ui.hideHint();
      }
    } else if (this.state === 'fail') {
      this.failT -= rdt;
      this.glitch = Math.max(this.glitch, 0.6);
      if (this.failT <= 0) this.respawn();
    } else if (this.state === 'finish') {
      this.finishT += rdt;
      this.timeScale = lerp(this.timeScale, 0.25, Math.min(1, rdt * 5));
      p.v *= 1 - rdt * 3;
      p.update(dt, { steer: 0, jump: false, slide: false, climb: false }, city, this);
      if (this.finishT > 1.6) {
        this.state = 'results';
        this.ui.setHud(false);
        this.ui.bigMsg('');
        this.timeScale = 1;
        this.ui.showResults(this.results);
      }
    }
    if (this.ghost) this.ghost.at(this.runTime);
    this.audio.setFlow(p.flow);

    // Traînée lumineuse
    this.trailT = (this.trailT || 0) + rdt;
    if (this.trailT > 0.025) {
      this.trailT = 0;
      this.trail.push({ x: p.x, y: p.y, z: p.z - (p.pose() === 'slide' ? 5 : 0) });
      if (this.trail.length > 28) this.trail.shift();
    }
    this.followCam(dt);
    view.trail = this.trail;
    view.trailAlpha = 0.18 + 0.75 * p.flow;
    view.speedFx = clamp((p.v - 60) / 22, 0, 1);
    view.forward = p.v * 2.2;
    view.camSpin = this.camSpin || 0;
    view.shake = this.shake;
    view.glitch = this.glitch;
    if (this.state !== 'results') this.ui.updateHud(this);
  }

  scanHints() {
    const p = this.player, city = this.city;
    this.scanT = (this.scanT || 0) - 1 / 60;
    if (this.scanT > 0) return;
    this.scanT = 0.1;
    if (!p.grounded) return;
    const fx = Math.cos(p.heading), fy = Math.sin(p.heading);
    // Vide devant ?
    for (const d of [7, 12]) {
      const s = city.surfaceBelow(p.x + fx * d, p.y + fy * d, p.z + 2.6);
      if (!s || s.z1 < p.z - 8) {
        if (this.tutorial) this.hintOnce('jump');
        break;
      }
    }
    // Laser devant ?
    for (const L of city.lasers) {
      if (L.b !== (p.ground && p.ground.b)) continue;
      const vert = L.ax === L.bx;
      const ahead = vert ? (L.ax - p.x) * Math.sign(fx || 1) : (L.ay - p.y) * Math.sign(fy || 1);
      const along = vert ? Math.abs(fx) : Math.abs(fy);
      if (ahead > 0 && ahead < 16 && along > 0.35) this.hintOnce('slide', !this.save.tutorial);
    }
  }

  fail() {
    this.state = 'fail';
    this.failT = 0.75;
    this.falls++;
    this.audio.play('fail');
    this.haptic([40, 40, 80]);
    this.runTime += 1.5;
    this.ui.callout('+1.5 s', '#ff6b81');
    this.player.flow *= 0.4;
  }

  respawn() {
    const p = this.player;
    const now = p.time;
    let pick = null;
    for (let i = p.safe.length - 1; i >= 0; i--) {
      if (now - p.safe[i].t > 1.1) { pick = p.safe[i]; break; }
    }
    if (!pick) pick = p.safe[0] || { x: this.contract.sx, y: this.contract.sy, z: this.contract.sz, h: p.heading };
    const flow = p.flow;
    const safe = p.safe.filter((s) => s.t <= pick.t);
    p.reset(pick.x, pick.y, pick.z, pick.h, 40);
    p.flow = flow;
    p.safe = safe;
    p.time = now;
    const cam = this.renderer.cam;
    cam.x = p.x; cam.y = p.y; cam.z = p.z; cam.a = p.heading;
    this.trail.length = 0;
    this.state = 'run';
    this.glitch = 0.4;
    this.input.clear();
  }
}

window.game = new Game();
