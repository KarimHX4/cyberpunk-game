// Boucle de jeu et machine à états : menu (vol d'ambiance), intro, décompte,
// niveau, destruction, victoire, résultats.
import { DISTRICTS } from './districts.js';
import { Mission } from './mission.js';
import { Renderer } from './render.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';
import { SHIPS, shipModel, shipSpan, enemyModel, propModel } from './models.js';
import { buildStage } from './stage.js';
import { SPEED } from './ship.js';
import { loadSave, writeSave, totalStars, addRun } from './save.js';
import { upgradeStats } from './upgrades.js';
import { clamp, lerp, hex, smooth } from './util.js';

const NO_INPUT = { mu: 0, mz: 0, roll: false, missile: false };
// Ordinateur avec souris (pas d'écran tactile) : consignes adaptées
const PC = matchMedia('(pointer: fine)').matches && !matchMedia('(pointer: coarse)').matches;
const CAM_BACK = 46;
const CAM_UP = 26;
const PITCH = 0.14;

class Game {
  constructor() {
    this.save = loadSave();
    this.canvas = document.getElementById('game');
    this.renderer = new Renderer(this.canvas);
    this.input = new Input(this.canvas);
    this.audio = new Audio();
    this.models = {
      drone: enemyModel('drone', 0),
      fighter: enemyModel('fighter'),
      turret: enemyModel('turret'),
      mine: enemyModel('mine'),
      gunship: enemyModel('gunship'),
      carrier0: enemyModel('carrier', 0),
      carrier1: enemyModel('carrier', 1),
      carrier2: enemyModel('carrier', 2),
      pickup: enemyModel('pickup'),
      cop: enemyModel('cop'),
      kamikaze: enemyModel('kamikaze'),
      shield: enemyModel('shield'),
      sniper: enemyModel('sniper'),
      hauler: enemyModel('hauler'),
      micro: enemyModel('micro'),
    };
    this.droneFrames = [0, 1, 2, 3].map((f) => enemyModel('drone', f));
    this.carModels = {};
    this.trails = [{ pts: [], col: [5, 217, 232], alpha: 0.7, w: 1 }, { pts: [], col: [5, 217, 232], alpha: 0.7, w: 1 }];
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
    this.mode = 'campaign';
    this.grazeCool = 0;

    const S = this.save.settings;
    this.audio.enabled = S.sound;
    this.audio.musicOn = S.music;
    this.renderer.quality.bloom = S.bloom;
    this.renderer.quality.rain = S.rain;
    this.input.sens = 0.3 * S.sens;
    this.input.onGesture = (k) => this.onGesture(k);

    this.ui = new UI(this);
    this.setShip(this.save.ship);
    this.startAttract(0);
    this.ui.show('title');

    window.addEventListener('resize', () => this.renderer.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && ['run', 'count', 'intro'].includes(this.state)) this.pause();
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
    this.shipSpan = shipSpan(sk);
    const trail = sk.trail === 'rainbow' ? [255, 255, 255] : hex(sk.trail);
    this.shipCol = { engine: hex(sk.engine), trail: sk.trail, trailRGB: trail, police: !!sk.police };
    for (const t of this.trails) {
      t.col = trail;
      t.rainbow = sk.trail === 'rainbow';
    }
  }

  carModel(c) {
    const k = c.variant;
    if (!this.carModels[k]) this.carModels[k] = propModel('car', k);
    return this.carModels[k];
  }

  startAttract(di) {
    this.di = di;
    this.D = DISTRICTS[di];
    this.mission = new Mission(this.D, 0, null, { attract: true });
    this.renderer.setDistrict(this.D, this.mission.cor);
    this.attractT = 0;
    this.renderer.cam.y = this.mission.ship.y - CAM_BACK;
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

  // ------------------------------------------------------------- Flux des niveaux
  selectMission(di, mi) {
    if (di !== this.di || this.state !== 'menu') {
      this.state = 'menu';
      this.startAttract(di);
    }
    this.mi = mi;
    this.plan = buildStage(this.D, mi);
    this.ui.setHud(false);
    this.ui.showBrief(this.plan);
  }

  startMission() {
    this.mode = 'campaign';
    this.launch(this.mi);
  }

  /** Mode Poursuite dans le quartier choisi. */
  startSurvival(di) {
    this.mode = 'survival';
    this.di = di;
    this.save.survivalDistrict = di;
    this.launch('survival');
  }

  previewDistrict(di) {
    if (this.state === 'menu' && di !== this.di) this.startAttract(di);
  }

  launch(mi) {
    this.D = DISTRICTS[this.di];
    const M = (this.mission = new Mission(this.D, mi, (t, d) => this.emit(t, d), { stats: upgradeStats(this.save) }));
    this.plan = M.plan;
    this.renderer.setDistrict(this.D, M.cor);
    this.ui.hideAll();
    this.ui.setHud(true);
    this.ui.hideHint();
    this.ui.bigMsg('');
    for (const t of this.trails) t.pts.length = 0;
    this.timeScale = 1;
    this.slowT = 0;
    this.glitch = 0;
    this.hurt = 0;
    this.hintsShown = {};
    this.tutorial = this.mode === 'campaign' && !this.save.tutorial && this.di === 0 && this.mi === 0;
    this.bossClearT = 0;
    this.introT = 0;
    this.state = 'intro';
    this.input.enabled = false;
    this.input.clear();
    this.audio.init();
    this.audio.setProgression(this.D.music);
    this.audio.setWeather(this.D.weather);
    this.ui.setMission(this.plan);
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
    if (!this.mission || !this.mission.attract) this.startAttract(this.di);
    this.mission.attract = true;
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
    const M = this.mission, P = this.plan, save = this.save;
    const id = `${P.D.id}-${this.mi}`;
    const score = M.score;
    const prevStars = totalStars(save);
    const prevBest = save.best[id] || 0;
    const record = score > prevBest;
    const [g, s, b] = P.medals;
    const medal = score >= g ? 3 : score >= s ? 2 : score >= b ? 1 : 0;
    if (record) save.best[id] = score;
    save.medals[id] = Math.max(save.medals[id] || 0, medal);
    if (this.tutorial) save.tutorial = true;
    save.coins += M.coinsRun;
    const stars = totalStars(save);
    const unlocks = [];
    for (const D of DISTRICTS) if (prevStars < D.stars && stars >= D.stars) unlocks.push(`QUARTIER DÉBLOQUÉ : ${D.name}`);
    for (const sk of SHIPS) if (prevStars < sk.stars && stars >= sk.stars) unlocks.push(`VAISSEAU DÉBLOQUÉ : ${sk.name}`);
    this.persist();
    const hasNext = this.mi < 2 || (this.di + 1 < DISTRICTS.length && stars >= DISTRICTS[this.di + 1].stars);
    this.results = {
      P, score, medal, record, best: Math.max(prevBest, score), unlocks, hasNext, failed: false,
      kills: M.combat.kills, maxChain: M.maxChain, grazes: M.grazes, bonus: M.bonus, hull: Math.round((M.ship.hull / M.ship.hullMax) * 100), coins: M.coinsRun,
    };
    if (medal > 0) setTimeout(() => this.audio.play('medal'), 600);
  }

  /** Fin d'une course en Poursuite : NéoBits gardés et course ajoutée au classement. */
  endSurvival() {
    const M = this.mission, save = this.save;
    const run = {
      score: Math.round(M.score), meters: Math.round(M.meters()), time: Math.round(M.runT || 0), heat: M.heat,
      kills: M.combat.kills, coins: M.coinsRun, district: this.D.id, ship: this.shipSkin.id, date: Date.now(),
    };
    save.coins += M.coinsRun;
    const rank = run.time > 3 || run.score > 0 ? addRun(save, run) : 0;
    this.persist();
    this.lastRun = run;
    return { mode: 'survival', ...run, rank, P: this.plan, unlocks: [] };
  }

  /** Abandon depuis la pause : on garde les NéoBits ramassés. */
  quitRun() {
    const M = this.mission;
    if (this.mode === 'survival' && M && !M.attract && M.active) {
      this.endSurvival();
      this.toMenu('survival');
      this.ui.buildSurvival(this.lastRun);
      return;
    }
    if (M && !M.attract && !M.done) {
      this.save.coins += M.coinsRun;
      this.persist();
    }
    this.toMenu('map');
  }

  failMission() {
    if (this.state !== 'run') return;
    const M = this.mission;
    this.state = 'dead';
    this.deadT = 0;
    if (this.mode === 'survival') {
      this.results = this.endSurvival();
      this.ui.bigMsg('ABATTU', '', `${Math.round(M.meters()).toLocaleString('fr-FR')} m parcourus`);
      this.ui.hideHint();
      this.audio.setEngine(0);
      this.audio.play('fail');
      return;
    }
    this.save.coins += M.coinsRun;
    this.persist();
    this.results = { P: this.plan, failed: true, score: M.score, kills: M.combat.kills, progress: M.progress(), unlocks: [], hasNext: false, coins: M.coinsRun };
    this.ui.bigMsg('ABATTU', '', 'Ton spinner est en flammes');
    this.ui.hideHint();
    this.audio.setEngine(0);
    this.audio.play('fail');
  }

  // ------------------------------------------------------------- Évènements du niveau
  emit(type, d = {}) {
    const M = this.mission, sh = M.ship, R = this.renderer;
    switch (type) {
      case 'roll':
        this.audio.play('boost');
        this.haptic(12);
        this.shake = Math.max(this.shake, 0.2);
        break;
      case 'noenergy':
        this.ui.callout('ÉNERGIE VIDE', '#888');
        break;
      case 'shoot':
        this.audio.play('shoot');
        break;
      case 'eshoot':
        if (d.d < 420) this.audio.play('eshoot', { big: d.big });
        break;
      case 'ringshot':
        this.audio.play('ringshot');
        break;
      case 'laser':
        this.audio.play('warn');
        this.ui.callout('LASER !', '#ff2a6d');
        break;
      case 'explode':
        this.audio.play('explode', { size: d.size });
        if (d.y - sh.y < 160) this.shake = Math.max(this.shake, 0.18 * d.size);
        if (d.size >= 3) this.flash = Math.max(this.flash, 0.7);
        break;
      case 'kill': {
        const e = d.e;
        R.addPopup(e.u, e.y, e.z + (e.big ? 10 : 3), `+${d.pts}`, M.mult > 1 ? '#ff9e00' : '#ffd25a', e.big);
        this.haptic(e.big ? [40, 30, 80] : 8);
        break;
      }
      case 'mult':
        this.ui.callout(`MULTIPLICATEUR ×${d.mult}`, '#ff9e00');
        this.audio.play('checkpoint');
        if (this.tutorial) this.hintOnce('mult');
        break;
      case 'chainEnd':
        if (d.broken) this.ui.callout('CHAÎNE BRISÉE', '#ff4060');
        break;
      case 'hurt':
        this.hurt = Math.min(1, this.hurt + 0.55);
        this.shake = Math.max(this.shake, d.kind === 'crash' ? 0.9 : 0.45);
        if (d.kind === 'crash') this.glitch = 0.25;
        this.audio.play('hurt');
        this.haptic(d.kind === 'crash' ? 50 : 25);
        break;
      case 'crash':
        this.audio.play('wall');
        break;
      case 'dead':
        M.combat.explodeFx(sh.u, sh.y, sh.z, 2.2, [255, 120, 60], sh.v);
        sh.gone = true;
        this.shake = 1.4;
        this.glitch = 0.6;
        this.haptic([60, 40, 120]);
        this.failMission();
        break;
      case 'graze':
        if (this.grazeCool <= 0) {
          this.audio.play('graze');
          R.addPopup(sh.u, sh.y + 8, sh.z + 5, 'FRÔLÉ', '#9be7ff');
          this.grazeCool = 0.35;
        }
        break;
      case 'deflect':
        this.audio.play('flip');
        R.addPopup(sh.u, sh.y + 8, sh.z + 5, 'RENVOYÉ', '#9be7ff');
        break;
      case 'missiles':
        this.audio.play('missiles');
        this.haptic([10, 20, 10, 20, 10]);
        this.ui.callout('MISSILES', '#ffb347');
        break;
      case 'pickup':
        this.audio.play('checkpoint');
        this.ui.callout('RÉPARATION +30', '#39ff88');
        this.haptic([10, 30, 10]);
        break;
      case 'fighters':
        this.audio.play('warn');
        this.ui.callout('CHASSEURS DANS TON DOS', '#ff9e00');
        break;
      case 'bossIn':
        this.audio.play('warn');
        this.ui.showBoss(this.plan.bossName);
        this.ui.bigMsg('ALERTE', 'warn', this.plan.bossName);
        setTimeout(() => { if (this.ui.big.textContent.startsWith('ALERTE')) this.ui.bigMsg(''); }, 1800);
        break;
      case 'phase':
        this.flash = Math.max(this.flash, 0.5);
        this.shake = Math.max(this.shake, 0.6);
        this.ui.callout(`PHASE ${d.phase + 1}/3`, '#ff2a6d');
        this.audio.play('warn');
        break;
      case 'finish':
        break;
      case 'cops':
        this.audio.play('siren');
        this.ui.callout('POLICE !', '#5aa0ff');
        break;
      case 'roadblock':
        this.audio.play('siren');
        this.ui.callout('BARRAGE DE POLICE', '#5aa0ff');
        break;
      case 'copRam':
        if ((this.ramCool || 0) <= 0) {
          this.ui.callout('ÇA VA PERCUTER !', '#ff3b5c');
          this.ramCool = 3;
        }
        this.audio.play('siren');
        break;
      case 'kamikaze':
        if ((this.kamiCool || 0) <= 0) {
          this.audio.play('warn');
          this.kamiCool = 2;
        }
        break;
      case 'snipe':
        this.audio.play('snipe');
        break;
      case 'hauler':
        this.ui.callout('TRANSPORTEUR BLINDÉ', '#ffb347');
        this.audio.play('warn');
        break;
      case 'coin':
        if ((this.coinCool || 0) <= 0) {
          this.audio.play('graze');
          this.coinCool = 0.06;
        }
        break;
      case 'heat':
        this.ui.callout(d.heat <= 5 ? `RECHERCHE ${'★'.repeat(d.heat)}` : `RECHERCHE MAX +${d.heat - 5}`, '#ff3b5c');
        this.ui.bigMsg(`NIVEAU ${d.heat}`, 'warn', 'La police envoie des renforts');
        setTimeout(() => { if (this.ui.big.textContent.startsWith('NIVEAU')) this.ui.bigMsg(''); }, 1600);
        this.audio.play('warn');
        this.haptic([30, 40, 30]);
        break;
      case 'shieldHit':
        this.ui.callout('BOUCLIER', '#7ae6ff');
        this.audio.play('flip');
        this.shake = Math.max(this.shake, 0.3);
        break;
      case 'shieldUp':
        this.ui.callout('BOUCLIER PRÊT', '#7ae6ff');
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
    if (!this.tutorial && kind !== 'missile') return;
    this.hintsShown[kind] = true;
    this.hintCool = 3;
    const H = {
      move: PC ? ['✥', 'Flèches ou ZQSD : déplacer le vaisseau'] : ['✥', 'Glisse le doigt : le vaisseau suit'],
      roll: PC ? ['●', 'Espace : tonneau, tu es invulnérable'] : ['●', 'Touche l’écran : tonneau, tu es invulnérable'],
      missile: PC ? ['◆', 'Jauge pleine : clic pour les missiles'] : ['◆', 'Jauge pleine : bouton MISSILES ou 2 doigts'],
      mult: ['×', 'Enchaîne les destructions pour le multiplicateur'],
      obstacle: ['▤', 'Passe au-dessus ou en dessous des passerelles'],
    }[kind];
    this.ui.showHint(H[0], H[1]);
    if (this.tutorial && kind === 'roll') {
      this.slowT = 1.6;
      this.waitFor = 'roll';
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

  /** Baisse la résolution interne si l'appareil n'arrive pas à suivre. */
  adaptQuality(rdt) {
    if (this.state !== 'run') return;
    const q = (this.perf = this.perf || { t: 0, n: 0, sum: 0 });
    q.t += rdt;
    q.n++;
    q.sum += rdt;
    if (q.t < 1.5) return;
    const avg = q.sum / q.n;
    q.t = q.n = q.sum = 0;
    const R = this.renderer;
    // Sous ~48 images/s, on réduit la résolution interne par paliers
    if (avg > 0.021 && R.target > 220) {
      R.target -= 40;
      R.resize();
    }
  }

  update(rdt) {
    this.adaptQuality(rdt);
    this.hintCool = (this.hintCool || 0) - rdt;
    this.coinCool = (this.coinCool || 0) - rdt;
    this.ramCool = (this.ramCool || 0) - rdt;
    this.kamiCool = (this.kamiCool || 0) - rdt;
    this.grazeCool -= rdt;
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
    const M = this.mission;
    this.models.drone = this.droneFrames[Math.floor(this.time * 14) % 4];

    if (this.D.lightning && this.state !== 'paused') {
      this.lightningT -= rdt;
      if (this.lightningT <= 0) {
        this.flash = 1;
        this.audio.play('thunder');
        this.lightningT = 10 + Math.random() * 16;
      }
    }

    let inp = NO_INPUT;
    const st = this.state;
    if (st === 'menu' || st === 'results') {
      this.input.read(rdt);
      inp = this.autopilot(dt);
      M.update(dt, inp);
      this.attractCam(rdt);
      if (this.ui.current === 'hangar') this.ui.tickPreviews(performance.now() / 1000);
    } else if (st === 'intro') {
      this.input.read(rdt);
      M.update(dt, NO_INPUT);
      this.updateIntro(rdt);
    } else if (st === 'count') {
      inp = this.input.read(rdt);
      M.update(dt, { ...inp, roll: false, missile: false });
      this.updateCount(rdt);
      this.followCam(dt);
      this.ui.updateHud(this);
    } else if (st === 'run' || st === 'dead' || st === 'finish') {
      inp = this.input.read(rdt);
      if (st !== 'run') inp = NO_INPUT;
      M.update(dt, inp);
      this.updateRun(dt, rdt);
    }
    this.updateTrails(dt);
    this.renderer.render(this.view(), st === 'paused' ? 0 : rdt);
  }

  view() {
    const M = this.mission, C = M.combat, sh = M.ship;
    for (const c of M.cor.cars) if (!c.model) c.model = this.carModel(c);
    return {
      ship: sh, showShip: true, shipModel: this.shipModel, shipCol: this.shipCol, models: this.models,
      obstacles: M.obstacles, enemies: C.enemies, coins: M.coins, pickups: M.pickups.map((p) => ((p.model = this.models.pickup), p)),
      bullets: C.bullets, ebullets: C.ebullets, missiles: C.missiles, lasers: C.lasers, rings: C.rings, particles: M.particles,
      trails: this.trails, lock: this.state === 'run' ? C.lock : null,
      shake: this.shake, glitch: this.glitch, flash: this.flash, hurt: this.hurt,
      speedFx: sh.rolling ? 0.8 : 0, forward: sh.v,
    };
  }

  autopilot(dt) {
    const S = this.mission.ship;
    this.attractT += dt;
    const t = this.attractT;
    const tu = Math.sin(t * 0.31) * 26, tz = Math.sin(t * 0.23) * 12 + 2;
    return { mu: (tu - S.tu) * Math.min(1, dt * 1.5), mz: (tz - S.tz) * Math.min(1, dt * 1.5), roll: false, missile: false };
  }

  attractCam(dt) {
    const c = this.renderer.cam, S = this.mission.ship;
    const t = this.attractT;
    const phi = 0.22 + Math.sin(t * 0.11) * 0.22;
    const R = 50;
    const k = Math.min(1, dt * 2);
    c.yaw = lerp(c.yaw, phi, k);
    c.u = lerp(c.u, S.u - Math.sin(c.yaw) * R, k);
    c.y = S.y - Math.cos(c.yaw) * R;
    c.z = lerp(c.z, S.z + 18, k);
    c.pitch = lerp(c.pitch, 0.1, k);
  }

  updateIntro(dt) {
    const c = this.renderer.cam, S = this.mission.ship;
    this.introT += dt;
    const dur = 2.6;
    const k = clamp(this.introT / dur, 0, 1);
    const s = smooth(k);
    const phi = lerp(-0.5, 0, s);
    const R = lerp(110, CAM_BACK, s);
    c.yaw = phi * 0.6;
    c.u = S.u - Math.sin(phi) * R;
    c.y = S.y - Math.cos(phi) * R;
    c.z = S.z + lerp(95, CAM_UP, s);
    c.pitch = lerp(0.62, PITCH, s);
    if (k < 0.55) this.ui.bigMsg(this.plan.name.toUpperCase(), '', this.D.name);
    else this.ui.bigMsg('');
    if (k >= 1) {
      this.state = 'count';
      this.countT = 2.4;
      this.lastCount = 4;
      this.input.enabled = true;
      this.input.clear();
      if (this.tutorial) this.hintOnce('move');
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
    if (this.countT <= 0) {
      this.state = 'run';
      this.mission.active = true;
      this.ui.bigMsg('GO', 'go');
      this.audio.play('count', { go: true });
      setTimeout(() => { if (this.ui.big.textContent === 'GO') this.ui.bigMsg(''); }, 600);
    }
  }

  followCam(dt, snap = false) {
    const c = this.renderer.cam, S = this.mission.ship;
    const k = snap ? 1 : 1 - Math.exp(-dt * 7);
    c.u = lerp(c.u, S.u * 0.82, k);
    c.z = lerp(c.z, S.z * 0.72 + CAM_UP, k);
    c.y = S.y - CAM_BACK - (S.v - SPEED) * 0.3;
    c.yaw = lerp(c.yaw, 0, k);
    c.pitch = lerp(c.pitch, PITCH, k);
  }

  updateTrails(dt) {
    const S = this.mission.ship;
    this.trailT = (this.trailT || 0) + dt;
    if (this.trailT < 0.025) return;
    this.trailT = 0;
    const cb = Math.cos(S.bank + S.spin), sb = Math.sin(S.bank + S.spin);
    this.trails.forEach((t, i) => {
      const side = i ? 1 : -1;
      const sp = this.shipSpan || 4.4;
      if (!S.gone) t.pts.push({ u: S.u + side * sp * cb, y: S.y - 1.5, z: S.z - side * sp * sb + 0.4 });
      if (t.pts.length > 34 || (S.gone && t.pts.length)) t.pts.shift();
      t.alpha = S.rolling ? 0.95 : 0.6;
      t.w = S.rolling ? 2 : 1;
    });
  }

  updateRun(dt, rdt) {
    const M = this.mission, S = M.ship;
    if (!S.dead) this.followCam(dt);
    else {
      const c = this.renderer.cam;
      c.y += SPEED * 0.5 * dt;
    }
    this.audio.setEngine(S.dead ? 0 : 0.45 + (S.rolling ? 0.4 : 0));
    const C = M.combat;
    this.audio.setIntensity(clamp(C.enemies.filter((e) => e.y - S.y < 400).length / 6 + (M.boss && !M.boss.dead ? 0.5 : 0), 0, 1));

    if (this.mode === 'survival' && M.boss && M.boss.dead) {
      this.bossClearT += rdt;
      if (this.bossClearT > 2) {
        this.bossClearT = 0;
        M.boss = null;
        this.ui.hideBoss();
      }
    }
    if (this.state === 'run') {
      if (M.done) {
        this.state = 'finish';
        this.finishT = 0;
        this.complete();
        this.audio.play('finish');
        this.haptic([30, 60, 30, 60, 80]);
        this.ui.bigMsg(this.plan.type === 'raid' ? 'AVENUE NETTOYÉE' : 'CIBLE DÉTRUITE', 'go', `${M.score.toLocaleString('fr-FR')} pts`);
        this.ui.hideHint();
      } else this.tutorialLogic();
    } else if (this.state === 'dead') {
      this.deadT += rdt;
      if (this.deadT > 2) {
        this.state = 'results';
        this.ui.setHud(false);
        this.ui.bigMsg('');
        this.ui.showResults(this.results);
        this.startAttract(this.di);
      }
    } else if (this.state === 'finish') {
      this.finishT += rdt;
      this.timeScale = lerp(this.timeScale, 0.35, Math.min(1, rdt * 4));
      if (this.finishT > 2.2) {
        this.state = 'results';
        this.ui.setHud(false);
        this.ui.bigMsg('');
        this.timeScale = 1;
        this.audio.setEngine(0);
        this.ui.showResults(this.results);
        this.mission.attract = true;
        this.mission.active = false;
        this.mission.firing = false;
        this.mission.emitFn = null;
        this.attractT = 0;
      }
    }
    if (this.state !== 'results') this.ui.updateHud(this);
  }

  tutorialLogic() {
    const M = this.mission, S = M.ship, C = M.combat;
    if (S.special >= 100 && C.enemies.length) this.hintOnce('missile');
    if (!this.tutorial) return;
    if (C.ebullets.some((b) => b.y - S.y < 90 && b.y > S.y)) this.hintOnce('roll');
    if (M.obstacles.some((o) => o.y0 - S.y < 260 && o.y0 > S.y)) this.hintOnce('obstacle');
  }
}

if (!window.__NO_BOOT__) window.game = new Game();
