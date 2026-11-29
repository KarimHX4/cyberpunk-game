// Boucle de jeu et machine à états : menu (caméra d'ambiance), intro, décompte,
// mission, destruction, victoire, résultats.
import { DISTRICTS } from './districts.js';
import { City } from './city.js';
import { Ship, BASE_SPEED } from './ship.js';
import { Combat } from './combat.js';
import { Renderer } from './render.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';
import { SHIPS, shipModel } from './models.js';
import { RNG } from './rng.js';
import { loadSave, writeSave, totalStars } from './save.js';
import { clamp, lerp, angDiff, hex, rgb, fmtTime, TAU } from './util.js';

/** Temps des médailles [or, argent, bronze] par mission, réglés avec le bot de test. */
export function medalTimes(type, level, info) {
  let gold;
  if (type === 'hunt') gold = info.hp / 9 + 3 + level * 2;
  else if (type === 'escape') gold = info.len / 105 + 2;
  else gold = info.hp / 3.2 + 10;
  gold = Math.round(gold * 2) / 2;
  return [gold, Math.round(gold * 1.3 * 2) / 2, Math.round(gold * 1.75 * 2) / 2];
}

/** Prépare une mission (départ, objectifs, temps des médailles) de façon déterministe. */
export function planMission(city, D, mi) {
  const M = D.missions[mi];
  const rng = new RNG(D.seed * 31 + mi * 977);
  const spots = city.spots;
  const ctr = city.OFF + (city.G * city.C) / 2;
  const ring = spots.filter((s) => {
    const d = Math.hypot(s.x - ctr, s.y - ctr);
    return d > city.G * city.C * 0.18 && d < city.G * city.C * 0.4;
  });
  const start = ring[rng.int(0, ring.length - 1)] || spots[0];
  const heading = Math.atan2(ctr - start.y, ctr - start.x);
  const plan = { D, M, type: M.type, level: D.level, start, heading, name: M.name, brief: M.brief, mi };
  if (M.type === 'hunt') {
    plan.hp = 150 + D.level * 50;
  } else if (M.type === 'escape') {
    const cps = [];
    let prev = start, prevA = heading, len = 0;
    for (let k = 0; k < M.checkpoints; k++) {
      let best = null, bs = Infinity;
      for (const s of spots) {
        const d = Math.hypot(s.x - prev.x, s.y - prev.y);
        if (d < 360 || d > 520 || cps.includes(s) || s === start) continue;
        const turn = Math.abs(angDiff(prevA, Math.atan2(s.y - prev.y, s.x - prev.x)));
        const sc = turn * 60 + Math.abs(d - 430) * 0.3 + rng.next() * 40;
        if (sc < bs) { bs = sc; best = s; }
      }
      if (!best) break;
      len += Math.hypot(best.x - prev.x, best.y - prev.y);
      prevA = Math.atan2(best.y - prev.y, best.x - prev.x);
      cps.push(best);
      prev = best;
    }
    plan.checkpoints = cps;
    plan.len = len;
  } else {
    plan.hp = 130 + D.level * 55;
    plan.arena = spots.reduce((a, s) => (Math.hypot(s.x - ctr, s.y - ctr) < Math.hypot(a.x - ctr, a.y - ctr) ? s : a), spots[0]);
  }
  plan.medals = medalTimes(M.type, D.level, plan);
  return plan;
}

class Game {
  constructor() {
    this.save = loadSave();
    this.canvas = document.getElementById('game');
    this.renderer = new Renderer(this.canvas);
    this.input = new Input(this.canvas);
    this.audio = new Audio();
    this.ship = new Ship();
    this.combat = new Combat(this);
    this.cities = [];
    this.particles = [];
    this.trails = [{ pts: [], col: [5, 217, 232], alpha: 0.7, w: 1.6 }, { pts: [], col: [5, 217, 232], alpha: 0.7, w: 1.6 }];
    this.state = 'menu';
    this.time = 0;
    this.shake = 0;
    this.glitch = 0;
    this.flash = 0;
    this.hurt = 0;
    this.timeScale = 1;
    this.slowT = 0;
    this.lightningT = 8;
    this.di = 0;
    this.mi = 0;

    const S = this.save.settings;
    this.audio.enabled = S.sound;
    this.audio.musicOn = S.music;
    this.renderer.quality.bloom = S.bloom;
    this.renderer.quality.rain = S.rain;
    this.input.sens = 0.012 * S.sens;
    this.input.onGesture = (k) => this.onGesture(k);

    this.ui = new UI(this);
    this.setShip(this.save.ship);
    this.loadDistrict(0);
    this.menuCam = { t: 0 };
    this.ui.show('title');

    window.addEventListener('resize', () => this.renderer.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && (this.state === 'run' || this.state === 'count')) this.pause();
    });
    window.addEventListener('pointerdown', () => this.audio.init(), { once: true });

    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  persist() {
    writeSave(this.save);
  }

  setShip(id) {
    const sk = SHIPS.find((s) => s.id === id) || SHIPS[0];
    this.shipSkin = sk;
    this.shipModel = shipModel(sk);
    const trail = sk.trail === 'rainbow' ? [255, 255, 255] : hex(sk.trail);
    this.shipCol = { engine: hex(sk.engine), trail: sk.trail, trailRGB: trail, police: !!sk.police };
    for (const t of this.trails) {
      t.col = trail;
      t.rainbow = sk.trail === 'rainbow';
    }
  }

  loadDistrict(di) {
    this.di = di;
    if (!this.cities[di]) {
      this.cities = [];
      this.cities[di] = new City(DISTRICTS[di]);
    }
    this.city = this.cities[di];
    this.D = DISTRICTS[di];
    this.renderer.setDistrict(this.D);
    this.renderer.cam.z = this.city.cruise;
    this.combat.reset(this.city, this.D.level);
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

  // ------------------------------------------------------------- Flux des missions
  selectMission(di, mi) {
    const needLoad = !this.cities[di];
    if (needLoad) this.ui.loading(true);
    this.state = 'menu';
    this.ui.setHud(false);
    this.beacon = null;
    setTimeout(() => {
      this.loadDistrict(di);
      this.mi = mi;
      this.plan = planMission(this.city, this.D, mi);
      this.ui.loading(false);
      this.ui.showBrief(this.plan);
      this.menuCam.focus = { x: this.plan.start.x, y: this.plan.start.y };
    }, needLoad ? 30 : 0);
  }

  startMission() {
    const P = (this.plan = planMission(this.city, this.D, this.mi));
    const city = this.city, combat = this.combat;
    this.ui.hideAll();
    this.ui.setHud(true);
    this.ui.hideHint();
    this.ui.bigMsg('');
    combat.reset(city, P.level);
    this.ship.reset(P.start.x, P.start.y, city.cruise, P.heading);
    this.particles.length = 0;
    for (const t of this.trails) t.pts.length = 0;
    this.runTime = 0;
    this.timeScale = 1;
    this.slowT = 0;
    this.glitch = 0;
    this.hurt = 0;
    this.hintsShown = {};
    this.tutorial = !this.save.tutorial && this.di === 0 && this.mi === 0;
    this.cp = 0;
    this.beacon = null;
    this.objective = null;
    const L = P.level;
    const fx = Math.cos(P.heading), fy = Math.sin(P.heading);
    if (P.type === 'hunt') {
      let tx = P.start.x + fx * 170, ty = P.start.y + fy * 170;
      for (let r = 170; r < 340 && !city.freeAt(tx, ty, 12); r += 15) { tx = P.start.x + fx * r; ty = P.start.y + fy * r; }
      this.objective = combat.spawnTarget(tx, ty, P.heading, P.hp);
      combat.wanted = { drones: 1 + L, interceptors: L >= 2 ? 1 : 0, every: 9 - L * 2 };
      combat.spawnT = 6;
    } else if (P.type === 'escape') {
      combat.wanted = { drones: 1 + L, interceptors: L, every: 6 - L * 0.8 };
      combat.spawnT = 2;
      this.setBeacon();
    } else {
      const a = P.arena;
      this.objective = combat.spawnGunship(a.x + 60, a.y, P.hp, a.x, a.y);
      combat.wanted = { drones: 0, interceptors: 0, every: 7 };
    }
    const focus = this.objective || this.beacon || P.start;
    this.intro = { t: 0, dur: 2.4, from: { x: focus.x, y: focus.y } };
    this.renderer.cam.a = P.heading;
    this.state = 'intro';
    this.input.enabled = false;
    this.input.clear();
    this.audio.init();
    this.audio.setProgression(this.D.music);
    this.audio.setWeather(this.D.weather);
    this.ui.setMission(P);
  }

  setBeacon() {
    const P = this.plan;
    const s = P.checkpoints[this.cp];
    this.beacon = s ? { x: s.x, y: s.y, z: this.city.cruise, r: 20, col: hex(this.D.neon[1] || '#05d9e8') } : null;
  }

  nextMission() {
    let di = this.di, mi = this.mi + 1;
    if (mi >= 3) { di++; mi = 0; }
    if (di >= DISTRICTS.length || totalStars(this.save) < DISTRICTS[di].stars) return this.toMenu('map');
    this.selectMission(di, mi);
  }

  toMenu(screen = 'title') {
    this.state = 'menu';
    this.ui.setHud(false);
    this.ui.show(screen);
    this.input.enabled = true;
    this.timeScale = 1;
    this.beacon = null;
    this.combat.reset(this.city, 0);
    this.audio.setIntensity(0);
    this.audio.setEngine(0);
  }

  pause() {
    if (!['run', 'intro', 'count'].includes(this.state)) return;
    this.pausedFrom = this.state;
    this.state = 'paused';
    this.ui.show('pause');
    this.audio.setEngine(0);
  }

  resume() {
    this.ui.hideAll();
    this.state = this.pausedFrom || 'run';
    this.input.clear();
    this.last = performance.now();
  }

  complete() {
    const P = this.plan, t = this.runTime, save = this.save;
    const id = `${P.D.id}-${this.mi}`;
    const prevStars = totalStars(save);
    const prevBest = save.best[id] || Infinity;
    const record = t < prevBest;
    const [g, s, b] = P.medals;
    const medal = t <= g ? 3 : t <= s ? 2 : t <= b ? 1 : 0;
    if (record) save.best[id] = t;
    save.medals[id] = Math.max(save.medals[id] || 0, medal);
    if (this.tutorial) save.tutorial = true;
    const stars = totalStars(save);
    const unlocks = [];
    for (const D of DISTRICTS) if (prevStars < D.stars && stars >= D.stars) unlocks.push(`QUARTIER DÉBLOQUÉ : ${D.name}`);
    for (const sk of SHIPS) if (prevStars < sk.stars && stars >= sk.stars) unlocks.push(`VAISSEAU DÉBLOQUÉ : ${sk.name}`);
    this.persist();
    const hasNext = this.mi < 2 || (this.di + 1 < DISTRICTS.length && stars >= DISTRICTS[this.di + 1].stars);
    this.results = { P, time: t, medal, record, best: Math.min(prevBest, t), unlocks, hasNext, kills: this.combat.kills, failed: false };
    if (medal > 0) setTimeout(() => this.audio.play('medal'), 600);
  }

  failMission(reason) {
    if (this.state !== 'run') return;
    this.state = 'dead';
    this.deadT = 0;
    this.results = { P: this.plan, failed: true, reason, time: this.runTime, kills: this.combat.kills, unlocks: [], hasNext: false };
    this.ui.bigMsg(reason === 'escape' ? 'ÉCHAPPÉ' : 'ABATTU', '', reason === 'escape' ? 'La cible a disparu dans la ville' : 'Ton spinner est en flammes');
    this.ui.hideHint();
    this.audio.setEngine(0);
    this.audio.play('fail');
  }

  // ------------------------------------------------------------- Évènements
  emit(type, d = {}) {
    const sh = this.ship;
    switch (type) {
      case 'boost':
        this.audio.play('boost');
        this.haptic(12);
        this.shake = Math.max(this.shake, 0.25);
        this.ringAt(sh.x, sh.y, sh.z, [255, 255, 255], 18, 0.3);
        break;
      case 'flip':
        this.audio.play('flip');
        this.haptic([8, 30, 8]);
        this.ui.callout('VOLTE-FACE');
        break;
      case 'graze':
        this.audio.play('graze');
        this.haptic(6);
        this.ui.callout('FRÔLEMENT', '#ffb347');
        break;
      case 'crashwall':
        this.audio.play('wall');
        this.shake = 0.8;
        this.sparks(d.x, d.y, sh.z + 2, 14, [255, 200, 120]);
        this.haptic(40);
        break;
      case 'hurt':
        this.hurt = Math.min(1, this.hurt + 0.5);
        this.shake = Math.max(this.shake, 0.45);
        this.audio.play('hurt');
        this.haptic(25);
        break;
      case 'dead':
        this.combat.explode(sh.x, sh.y, sh.z, 2, [255, 120, 60]);
        this.shake = 1.4;
        this.glitch = 0.6;
        this.haptic([60, 40, 120]);
        this.failMission('dead');
        break;
      case 'dodge':
        this.ui.callout('ESQUIVE', '#05d9e8');
        sh.special = Math.min(100, sh.special + 4);
        break;
      case 'ram':
        this.audio.play('wall');
        this.shake = 0.7;
        break;
      case 'shoot':
        this.audio.play('shoot');
        break;
      case 'eshoot':
        if (d.e && d.e.dist < 220) this.audio.play('eshoot', { big: d.big });
        break;
      case 'missiles':
        this.audio.play('missiles');
        this.haptic([10, 20, 10, 20, 10]);
        this.ui.callout('MISSILES', '#ffb347');
        break;
      case 'kill': {
        const e = d.e;
        if (this.state === 'run' && (e.type === 'drone' || e.type === 'interceptor')) {
          this.ui.callout(e.type === 'drone' ? 'DRONE ABATTU' : 'INTERCEPTEUR ABATTU', '#ff2a6d');
          this.haptic(15);
        }
        break;
      }
      case 'explode':
        this.audio.play('explode', { size: d.size });
        if (Math.hypot(d.x - sh.x, d.y - sh.y) < 200) this.shake = Math.max(this.shake, 0.3 * d.size);
        if (d.size >= 2) this.flash = Math.max(this.flash, 0.6);
        break;
      case 'mine':
        this.audio.play('mine');
        break;
      case 'ringshot':
        this.audio.play('ringshot');
        break;
      case 'wave':
        this.ui.callout('ESCADRILLE EN APPROCHE', '#ff2a6d');
        this.audio.play('warn');
        break;
    }
  }

  onGesture(kind) {
    if (this.state === 'run' && this.tutorial && this.waitFor === kind) {
      this.slowT = 0;
      this.waitFor = null;
    }
  }

  hintOnce(kind) {
    if (this.hintsShown[kind] || this.hintCool > 0) return;
    if (!this.tutorial && this.save.tutorial && kind !== 'missile') return;
    this.hintsShown[kind] = true;
    this.hintCool = 3;
    const H = {
      steer: ['⇆', 'Glisse ← → pour piloter'],
      boost: ['●', 'Touche : boost, invincible pendant le boost'],
      missile: ['↑', 'Jauge pleine : glisse ↑ pour les missiles'],
      flip: ['↓', 'Glisse ↓ pour faire volte-face'],
      graze: ['≋', 'Frôle les tours pour recharger le boost'],
    }[kind];
    this.ui.showHint(H[0], H[1]);
    if (this.tutorial && kind !== 'steer' && kind !== 'graze') {
      this.slowT = 1.4;
      this.waitFor = kind;
    }
  }

  ringAt(x, y, z, col, r1, max) {
    this.combat.rings.push({ x, y, z, r0: 4, r1, t: 0, max, col });
  }
  sparks(x, y, z, n, col) {
    const css = rgb(col);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, s = 20 + Math.random() * 50;
      this.particles.push({ x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: (Math.random() - 0.5) * 30, g: 30, life: 0.35, max: 0.35, size: 1, css });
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
    const city = this.city;
    this.hintCool = (this.hintCool || 0) - rdt;
    this.shake = Math.max(0, this.shake - rdt * 2.5);
    this.glitch = Math.max(0, this.glitch - rdt * 1.4);
    this.flash = Math.max(0, this.flash - rdt * 3);
    this.hurt = Math.max(0, this.hurt - rdt * 2);
    if (this.slowT > 0) {
      this.slowT -= rdt;
      this.timeScale = lerp(this.timeScale, 0.3, Math.min(1, rdt * 10));
    } else if (this.state !== 'finish') this.timeScale = lerp(this.timeScale, 1, Math.min(1, rdt * 6));
    const dt = this.state === 'paused' ? 0 : rdt * this.timeScale;
    this.time += dt;

    if (this.state !== 'paused') {
      city.updateTraffic(dt);
      city.updateHolos(dt);
      if (this.D.lightning) {
        this.lightningT -= rdt;
        if (this.lightningT <= 0) {
          this.flash = 1;
          this.audio.play('thunder');
          this.lightningT = 10 + Math.random() * 16;
        }
      }
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0 || p.z < 0) { this.particles.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vz -= p.g * dt;
        const k = p.debris ? 0.99 : 0.95;
        p.vx *= k; p.vy *= k;
      }
    }

    const c = this.combat;
    const view = {
      city, ship: this.ship, showShip: false, shipModel: this.shipModel, shipCol: this.shipCol,
      enemies: c.enemies, bullets: c.bullets, missiles: c.missiles, mines: c.mines, rings: c.rings,
      particles: this.particles, trails: null, beacon: this.beacon, lock: null,
      shake: this.shake, glitch: this.glitch, flash: this.flash, hurt: this.hurt, speedFx: 0, forward: 0, camSpin: 0,
    };

    if (this.state === 'menu') {
      this.updateMenuCam(rdt);
      if (this.ui.current === 'hangar') this.ui.tickPreviews(performance.now() / 1000);
    } else if (this.state === 'intro') {
      this.updateIntro(rdt);
      view.showShip = true;
    } else if (this.state === 'count') {
      this.updateCount(rdt);
      view.showShip = true;
    } else if (['run', 'dead', 'finish'].includes(this.state)) {
      this.updateRun(dt, rdt, view);
    } else if (this.state === 'paused') {
      view.showShip = true;
      view.trails = this.trails;
    } else if (this.state === 'results') {
      this.updateMenuCam(rdt, true);
    }
    if (!['run', 'dead', 'finish', 'count'].includes(this.state)) this.input.read(rdt);
    this.renderer.render(view, this.state === 'paused' ? 0 : rdt);
  }

  updateMenuCam(dt, orbitShip = false) {
    const cam = this.renderer.cam, m = this.menuCam, city = this.city;
    m.t += dt;
    const f = orbitShip ? this.ship : m.focus || { x: city.size / 2, y: city.size / 2 };
    cam.a += dt * 0.1;
    cam.x = lerp(cam.x, f.x + Math.cos(cam.a) * 25, Math.min(1, dt * 1.5));
    cam.y = lerp(cam.y, f.y + Math.sin(cam.a) * 25, Math.min(1, dt * 1.5));
    cam.z = lerp(cam.z, city.cruise, Math.min(1, dt * 1.5));
    cam.zoom = lerp(cam.zoom, 0.8, Math.min(1, dt * 2));
    this.renderer.anchorY = lerp(this.renderer.anchorY, 0.5, Math.min(1, dt * 2));
  }

  updateIntro(dt) {
    const I = this.intro, cam = this.renderer.cam, sh = this.ship;
    I.t += dt;
    const k = clamp(I.t / I.dur, 0, 1);
    const e = k < 0.4 ? 0 : (k - 0.4) / 0.6;
    const s = e * e * (3 - 2 * e);
    const fx = Math.cos(sh.a), fy = Math.sin(sh.a);
    cam.x = lerp(I.from.x, sh.x + fx * 28, s);
    cam.y = lerp(I.from.y, sh.y + fy * 28, s);
    cam.z = this.city.cruise;
    cam.zoom = lerp(0.62, 0.92, s);
    cam.a = sh.a + (1 - s) * 0.7;
    this.renderer.anchorY = lerp(0.5, 0.62, s);
    if (k < 0.4) this.ui.bigMsg(this.plan.name.toUpperCase(), '', this.plan.type === 'hunt' ? 'TA CIBLE' : this.plan.type === 'escape' ? 'PREMIÈRE BALISE' : 'LE CROISEUR');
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
    const inp = this.input.read(dt);
    this.ship.ta += inp.steer;
    this.ship.a += angDiff(this.ship.a, this.ship.ta) * Math.min(1, dt * 8);
    this.followCam(dt, true);
    this.ui.updateHud(this);
    if (this.countT <= 0) {
      this.state = 'run';
      this.ui.bigMsg('GO', 'go');
      this.audio.play('count', { go: true });
      setTimeout(() => { if (this.ui.big.textContent === 'GO') this.ui.bigMsg(''); }, 600);
      if (this.tutorial) this.hintOnce('steer');
    }
  }

  followCam(dt, snap = false) {
    const cam = this.renderer.cam, sh = this.ship;
    const prevA = cam.a;
    cam.a += angDiff(cam.a, sh.a) * (snap ? 1 : Math.min(1, dt * 4.5));
    this.camSpin = dt > 0 ? angDiff(prevA, cam.a) / dt : 0;
    // La caméra regarde devant le vaisseau
    const look = 26 + (sh.v - BASE_SPEED) * 0.25;
    const tx = sh.x + Math.cos(sh.a) * look, ty = sh.y + Math.sin(sh.a) * look;
    const k = snap ? 1 : Math.min(1, dt * 6);
    cam.x = lerp(cam.x, tx, k);
    cam.y = lerp(cam.y, ty, k);
    cam.z = lerp(cam.z, this.city.cruise, k);
    const zt = 0.92 - 0.12 * clamp((sh.v - BASE_SPEED) / 70, 0, 1);
    cam.zoom = lerp(cam.zoom, zt, Math.min(1, dt * 2.5));
    this.renderer.anchorY = lerp(this.renderer.anchorY, 0.62, Math.min(1, dt * 3));
  }

  updateRun(dt, rdt, view) {
    const sh = this.ship, P = this.plan, c = this.combat;
    const raw = this.input.read(rdt);
    const inp = this.state === 'run' ? raw : { steer: 0, boost: false, flip: false, missile: false };
    if (this.state === 'run') this.runTime += dt;
    sh.update(dt, inp, this.city, this);
    c.update(dt, sh, inp);
    this.audio.setEngine(sh.dead ? 0 : 0.4 + 0.6 * clamp(sh.v / 150, 0, 1));
    this.audio.setIntensity(clamp(c.alive.filter((e) => e.dist < 220).length / 3, 0, 1));

    if (this.state === 'run') {
      this.ui.setGoal(P.medals, this.runTime);
      this.missionLogic();
      if (this.state === 'run') this.tutorialLogic();
    } else if (this.state === 'dead') {
      this.deadT += rdt;
      if (this.deadT > 2) {
        this.state = 'results';
        this.ui.setHud(false);
        this.ui.bigMsg('');
        this.ui.showResults(this.results);
      }
    } else if (this.state === 'finish') {
      this.finishT += rdt;
      this.timeScale = lerp(this.timeScale, 0.3, Math.min(1, rdt * 4));
      if (this.finishT > 1.8) {
        this.state = 'results';
        this.ui.setHud(false);
        this.ui.bigMsg('');
        this.timeScale = 1;
        this.audio.setEngine(0);
        this.ui.showResults(this.results);
      }
    }

    // Traînées lumineuses des deux nacelles arrière
    this.trailT = (this.trailT || 0) + dt;
    if (this.trailT > 0.02 && !sh.dead) {
      this.trailT = 0;
      const fx = Math.cos(sh.a), fy = Math.sin(sh.a);
      this.trails.forEach((t, i) => {
        const side = i ? 6 : -6;
        t.pts.push({ x: sh.x - fx * 9 - fy * side, y: sh.y - fy * 9 + fx * side, z: sh.z + 1 });
        if (t.pts.length > 34) t.pts.shift();
        t.alpha = sh.boosting ? 1 : 0.55;
        t.w = sh.boosting ? 3 : 1.6;
      });
    }
    if (!sh.dead) this.followCam(dt);
    view.showShip = true;
    view.trails = this.trails;
    view.lock = c.lock;
    view.speedFx = clamp((sh.v - BASE_SPEED - 10) / 50, 0, 1);
    view.forward = sh.v * 1.4;
    view.camSpin = this.camSpin || 0;
    view.beacon = this.beacon;
    if (this.state !== 'results') this.ui.updateHud(this);
  }

  missionLogic() {
    const P = this.plan, sh = this.ship;
    let done = false;
    if (P.type === 'hunt') {
      const t = this.objective;
      if (t.dead) done = true;
      else if (t.escapeT > 7) return this.failMission('escape');
    } else if (P.type === 'escape') {
      const b = this.beacon;
      if (b && Math.hypot(sh.x - b.x, sh.y - b.y) < b.r + 6) {
        this.cp++;
        this.audio.play('checkpoint');
        this.haptic([15, 30, 15]);
        this.ringAt(b.x, b.y, b.z, b.col, 50, 0.6);
        sh.energy = 100;
        if (this.cp >= P.checkpoints.length) done = true;
        else {
          this.ui.callout(`BALISE ${this.cp}/${P.checkpoints.length}`, '#05d9e8');
          this.setBeacon();
        }
      }
    } else {
      const gsh = this.objective;
      if (gsh.dead) done = true;
      else if (gsh.phase >= 2) this.combat.wanted = { drones: 1 + P.level, interceptors: 0, every: 8 };
    }
    if (done) {
      this.state = 'finish';
      this.finishT = 0;
      this.beacon = null;
      this.complete();
      this.audio.play('finish');
      this.haptic([30, 60, 30, 60, 80]);
      this.ui.bigMsg(P.type === 'escape' ? 'EXTRACTION !' : 'CIBLE DÉTRUITE', 'go', fmtTime(this.runTime));
      this.ui.hideHint();
      // Les poursuivants restants explosent pour le final
      for (const e of this.combat.enemies) if (!e.dead) this.combat.hit(e, 999, sh);
    }
  }

  tutorialLogic() {
    const sh = this.ship, c = this.combat;
    if (sh.special >= 100 && c.alive.length) this.hintOnce('missile');
    if (!this.tutorial) return;
    const t = this.runTime;
    if (t > 4 && c.bullets.some((b) => b.enemy && Math.hypot(b.x - sh.x, b.y - sh.y) < 60)) this.hintOnce('boost');
    if (t > 9) this.hintOnce('graze');
    if (t > 18) this.hintOnce('flip');
  }
}

if (!window.__NO_BOOT__) window.game = new Game();
