// Déroulement d'un niveau, sans affichage : vaisseau, script des vagues, obstacles,
// bonus, score et fin de niveau. Utilisé tel quel par le jeu et par le bot de test.
import { Corridor, HW } from './corridor.js';
import { Ship, HIT_U, HIT_Z } from './ship.js';
import { Combat } from './combat.js';
import { buildStage, survivalPlan, Survival, SPAWN, START_Y } from './stage.js';
import { upgradeStats } from './upgrades.js';

const SPECIAL_GAIN = { drone: 6, fighter: 12, turret: 9, mine: 2, gunship: 0, boss: 0, cop: 12, kamikaze: 5, shield: 9, sniper: 12, hauler: 20, micro: 2 };
// NéoBits lâchés par les ennemis abattus
const COIN_DROP = { drone: 1, fighter: 3, turret: 2, mine: 0, gunship: 30, boss: 80, cop: 3, kamikaze: 1, shield: 2, sniper: 3, hauler: 12, micro: 0 };
export const METERS_PER_UNIT = 1.93; // 92 unités/s ≈ 640 km/h

export class Mission {
  constructor(D, mi, emit = null, opts = {}) {
    this.D = D;
    this.mi = mi;
    this.L = D.level;
    this.survival = mi === 'survival';
    this.stats = opts.stats || upgradeStats(null);
    this.plan = this.survival ? survivalPlan(D) : buildStage(D, mi);
    this.attract = !!opts.attract;
    if (opts.attract) this.plan.events = [];
    const seed = this.survival ? (opts.seed || (Date.now() & 0xffff)) : D.seed * 3 + mi * 101;
    this.cor = new Corridor(D, seed);
    if (this.survival) {
      this.gen = new Survival(D, seed);
      this.L = 0;
      this.heat = 1;
    }
    this.ship = new Ship();
    this.ship.reset(START_Y, this.stats);
    this.combat = new Combat(this);
    this.combat.reset(this.L);
    this.emitFn = emit;
    this.score = 0;
    this.mult = 1;
    this.chain = 0;
    this.chainT = 0;
    this.maxChain = 0;
    this.grazes = 0;
    this.hits = 0;
    this.t = 0;
    this.evI = 0;
    this.obstacles = [];
    this.pickups = [];
    this.coins = [];
    this.coinsRun = 0;
    this.particles = [];
    this.boss = null;
    this.done = false;
    this.active = false; // pas d'apparitions avant le « GO »
    this.firing = true;
    this.cor.update(START_Y - 150, START_Y + 1150, 0, START_Y - 46);
  }

  emit(type, d = {}) {
    if (this.emitFn) this.emitFn(type, d);
  }

  update(dt, inp) {
    const S = this.ship;
    this.t += dt;
    S.update(dt, inp, this);
    if (this.active) {
      const ev = this.plan.events;
      if (this.survival) this.updateSurvival(dt);
      while (this.evI < ev.length && ev[this.evI].y - SPAWN <= S.y) this.spawn(ev[this.evI++]);
    }
    this.updateCoins(dt);
    this.combat.update(dt, inp);
    if (this.active) this.collide();
    this.cor.update(S.y - 140, S.y + 1150, dt, S.y - 46);
    this.updateParticles(dt);
    if (this.chainT > 0) {
      this.chainT -= dt;
      if (this.chainT <= 0) {
        if (this.mult > 1) this.emit('chainEnd', { chain: this.chain });
        this.chain = 0;
        this.mult = 1;
      }
    }
    const B = this.boss;
    if (B && !B.dead && !B.entering) S.special = Math.min(100, S.special + 2.4 * dt * this.stats.specialMul);
    if (!this.done && !S.dead && this.active && !this.survival) {
      if (this.plan.type === 'raid') {
        if (S.y > this.plan.length + 120 && !this.combat.enemies.some((e) => e.type !== 'mine' && e.type !== 'turret' && e.y > S.y - 5 && e.y < S.y + 450)) this.finish();
      } else if (B && B.dead) this.finish();
    }
  }

  /** Mode Poursuite : vagues générées à la volée, niveau de recherche qui monte. */
  updateSurvival(dt) {
    const S = this.ship;
    if (!S.dead) {
      this.runT = (this.runT || 0) + dt;
      const m0 = Math.floor(this.meters());
      this.score += Math.max(0, m0 - (this.lastM || 0));
      this.lastM = m0;
    }
    const heat = this.gen.heat(this.runT || 0);
    if (heat !== this.heat) {
      this.heat = heat;
      this.L = this.combat.L = Math.min(8, heat - 1);
      this.emit('heat', { heat });
    }
    S.speedMul = 1 + 0.04 * Math.min(8, this.heat - 1);
    const B = this.boss;
    const before = this.plan.events.length;
    this.gen.generate(S.y + SPAWN + 400, this.runT || 0, B && !B.dead, this.plan.events);
    if (this.plan.events.length !== before) this.plan.events.sort((a, b) => a.y - b.y);
    // On oublie les évènements déjà passés pour garder la liste courte
    if (this.evI > 200) {
      this.plan.events.splice(0, this.evI);
      this.evI = 0;
    }
  }

  meters() {
    return Math.max(0, this.ship.y) * METERS_PER_UNIT;
  }

  // ------------------------------------------------------------- NéoBits
  addCoin(u, y, z, value = 1, burst = 0) {
    const a = Math.random() * Math.PI * 2;
    this.coins.push({ u, y, z, value, vu: Math.cos(a) * burst, vz: Math.sin(a) * burst, vy: 0, ph: Math.random() * 6, mag: false });
  }

  updateCoins(dt) {
    const S = this.ship, R = this.stats.magnet;
    for (const c of this.coins) {
      c.ph += dt * 5;
      const du = S.u - c.u, dy = S.y - c.y, dz = S.z - c.z;
      const d = Math.hypot(du, dy * 0.6, dz);
      if (!S.dead && !c.mag && d < R) c.mag = true;
      if (c.mag) {
        // Aspiré vers le vaisseau
        const sp = 260;
        const k = Math.min(1, dt * 12);
        const n = Math.hypot(du, dy, dz) || 1;
        c.vu += ((du / n) * sp - c.vu) * k;
        c.vz += ((dz / n) * sp - c.vz) * k;
        c.vy += (S.v + (dy / n) * sp - c.vy) * k;
        if (n < 4) {
          c.taken = true;
          this.coinsRun += c.value;
          this.emit('coin', { c });
        }
      } else {
        const damp = Math.pow(0.05, dt);
        c.vu *= damp;
        c.vz *= damp;
      }
      c.u += c.vu * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
    }
    this.coins = this.coins.filter((c) => !c.taken && c.y > S.y - 30);
  }

  progress() {
    return Math.max(0, Math.min(1, this.ship.y / this.plan.length));
  }

  finish() {
    this.done = true;
    const S = this.ship;
    const hull = Math.round(S.hull) * 20;
    const perfect = this.hits === 0 ? 2500 : 0;
    this.bonus = { hull, perfect };
    this.score += hull + perfect;
    // Les ennemis restants explosent pour le final
    for (const e of this.combat.enemies) if (!e.dead && e.y > S.y) this.combat.kill(e, 'final');
    this.combat.ebullets.length = 0;
    this.combat.lasers.length = 0;
    this.emit('finish', this.bonus);
  }

  // ------------------------------------------------------------- Évènements du script
  spawn(ev) {
    const C = this.combat;
    switch (ev.kind) {
      case 'line':
        for (let i = 0; i < ev.n; i++) C.drone(-ev.w + (2 * ev.w * i) / (ev.n - 1), ev.y, ev.z, { amp: 5, f: 1.3, ph: i * 0.6 });
        break;
      case 'vee':
        for (let i = 0; i < ev.n; i++) {
          const k = i - (ev.n - 1) / 2;
          C.drone(ev.u + k * 9, ev.y + Math.abs(k) * 24, ev.z + Math.abs(k) * 2, { amp: 3, f: 1, ph: 0 });
        }
        break;
      case 'column':
        for (let i = 0; i < ev.n; i++) C.drone(ev.u, ev.y + i * 32, ev.z, { amp: ev.amp, f: 1.6, ph: i * 0.75, zamp: 6 });
        break;
      case 'grid':
        for (let r = 0; r < ev.rows; r++)
          for (let c = 0; c < ev.cols; c++) C.drone(ev.u + (c - (ev.cols - 1) / 2) * 14, ev.y + r * 40, ev.z + (r ? 10 : -6), { amp: 4, f: 2, ph: r });
        break;
      case 'fighters':
        for (let i = 0; i < ev.n; i++) C.fighter(i % 2 ? 1 : -1, i >> 1);
        this.emit('fighters');
        break;
      case 'turrets':
        for (let i = 0; i < ev.n; i++) {
          const side = ev.alt ? (i % 2 ? -ev.side : ev.side) : ev.side;
          C.turret(side, ev.y + i * 75, -14 + ((i * 13) % 30));
        }
        break;
      case 'mines': {
        let s = ev.seed;
        const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
        for (let r = 0; r < ev.rows; r++) {
          const z = -18 + rnd() * 38;
          const gap = Math.floor(rnd() * 6);
          for (let c = 0; c < 6; c++) if (c !== gap) C.mine(-42.5 + c * 17, ev.y + r * 55, z);
        }
        break;
      }
      case 'cops':
        for (let i = 0; i < ev.n; i++) C.cop(i % 2 ? 1 : -1, i >> 1);
        this.emit('cops');
        break;
      case 'roadblock':
        for (let i = 0; i < ev.n; i++) if (i !== ev.gap) C.blockCop(-42 + (84 * i) / (ev.n - 1), ev.y, ev.z + (i % 2 ? 3 : -3));
        this.emit('roadblock', { y: ev.y });
        break;
      case 'kamikaze':
        for (let i = 0; i < ev.n; i++) C.kamikaze(ev.u + (Math.random() - 0.5) * 50, ev.y + i * 45, ev.z + (Math.random() - 0.5) * 20);
        break;
      case 'shields':
        for (let i = 0; i < ev.n; i++) C.shieldDrone(ev.u + (i - (ev.n - 1) / 2) * 22, ev.y + i * 20, ev.z);
        break;
      case 'snipers':
        for (let i = 0; i < ev.n; i++) C.sniper(i % 2 ? 1 : -1);
        break;
      case 'hauler':
        C.hauler();
        this.emit('hauler');
        break;
      case 'swarm':
        C.swarm(ev.u, ev.y, ev.z, ev.n);
        break;
      case 'bridge':
        this.obstacles.push({ kind: 'bridge', u0: -HW - 12, u1: HW + 12, y0: ev.y, y1: ev.y + 14, z0: ev.z0, z1: ev.z1 });
        break;
      case 'sign': {
        const a = ev.side < 0 ? -HW - 4 : -ev.reach, b = ev.side < 0 ? ev.reach : HW + 4;
        this.obstacles.push({ kind: 'sign', u0: a, u1: b, y0: ev.y, y1: ev.y + 3, z0: ev.z0, z1: ev.z1, variant: ev.variant });
        break;
      }
      case 'pipes':
        for (const z of ev.zs) this.obstacles.push({ kind: 'pipe', u0: -HW - 8, u1: HW + 8, y0: ev.y, y1: ev.y + 4, z0: z - 2.2, z1: z + 2.2 });
        break;
      case 'pickup':
        this.pickups.push({ u: ev.u, y: ev.y, z: ev.z });
        break;
      case 'coins':
        for (let i = 0; i < ev.n; i++) {
          let u = ev.u, z = ev.z;
          if (ev.shape === 'wave') u += Math.sin(i * 0.7) * 18;
          else if (ev.shape === 'spiral') { u += Math.cos(i * 0.8) * 9; z += Math.sin(i * 0.8) * 7; }
          this.addCoin(u, ev.y + i * 16, z, 1);
        }
        break;
      case 'gunship':
        this.boss = C.gunship();
        this.emit('bossIn', { e: this.boss });
        break;
      case 'boss':
        this.boss = C.boss(ev.variant === undefined ? this.D.level : ev.variant);
        this.emit('bossIn', { e: this.boss });
        break;
    }
  }

  collide() {
    const S = this.ship;
    if (S.dead) return;
    for (const o of this.obstacles) {
      if (o.hit || S.y + 3 < o.y0 || S.y - 3 > o.y1) continue;
      if (S.u + HIT_U * 0.8 > o.u0 && S.u - HIT_U * 0.8 < o.u1 && S.z + HIT_Z > o.z0 && S.z - HIT_Z < o.z1) {
        o.hit = true;
        S.damage(22, this, 'crash');
        // Le vaisseau est repoussé vers la sortie la plus proche
        const outs = [
          { d: o.z1 + HIT_Z + 1 - S.z, ax: 'z', v: o.z1 + HIT_Z + 1 },
          { d: S.z - (o.z0 - HIT_Z - 1), ax: 'z', v: o.z0 - HIT_Z - 1 },
          { d: o.u1 + HIT_U - S.u, ax: 'u', v: o.u1 + HIT_U },
          { d: S.u - (o.u0 - HIT_U), ax: 'u', v: o.u0 - HIT_U },
        ].filter((q) => (q.ax === 'z' ? q.v > -32 && q.v < 36 : Math.abs(q.v) < 46));
        outs.sort((a, b) => a.d - b.d);
        if (outs[0]) {
          if (outs[0].ax === 'z') S.z = S.tz = outs[0].v;
          else S.u = S.tu = outs[0].v;
        }
        this.emit('crash', { o });
      }
    }
    this.obstacles = this.obstacles.filter((o) => o.y1 > S.y - 80);
    for (const p of this.pickups) {
      if (p.taken) continue;
      if (Math.abs(p.y - S.y) < 6 && Math.hypot(p.u - S.u, p.z - S.z) < 9) {
        p.taken = true;
        S.hull = Math.min(100, S.hull + 30);
        S.energy = 100;
        this.emit('pickup', { p });
      }
    }
    this.pickups = this.pickups.filter((p) => !p.taken && p.y > S.y - 40);
  }

  updateParticles(dt) {
    const P = this.particles;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.life -= dt;
      if (p.life <= 0) { P.splice(i, 1); continue; }
      p.u += p.vu * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vz -= (p.g || 0) * dt;
      const k = Math.pow(0.2, dt);
      p.vu *= k;
      p.vz *= k;
    }
    if (P.length > 500) P.splice(0, P.length - 500);
  }

  spark(u, y, z, vy, col) {
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2, s = 20 + Math.random() * 30;
      this.particles.push({ u, y, z, vu: Math.cos(a) * s, vy: vy - 20, vz: Math.sin(a) * s, g: 0, life: 0.18, max: 0.18, size: 0.5, css: `rgb(${col[0]},${col[1]},${col[2]})` });
    }
    this.particles.push({ u, y, z, vu: 0, vy, vz: 0, g: 0, life: 0.12, max: 0.12, size: 2.2, glow: true, col });
  }

  // ------------------------------------------------------------- Score
  onKill(e, how) {
    const S = this.ship;
    if (how === 'crash' || how === 'final') return;
    this.chain++;
    this.chainT = 2.4;
    this.maxChain = Math.max(this.maxChain, this.chain);
    const m = Math.min(6, 1 + Math.floor(this.chain / 5));
    if (m > this.mult) this.emit('mult', { mult: m });
    this.mult = m;
    const pts = e.pts * this.mult;
    this.score += pts;
    S.special = Math.min(100, S.special + (SPECIAL_GAIN[e.type] || 0) * this.stats.specialMul);
    const drop = COIN_DROP[e.type] || 0;
    if (drop) {
      const big = drop >= 20;
      for (let i = 0; i < (big ? 10 : drop); i++) this.addCoin(e.u, e.y, e.z, big ? Math.round(drop / 10) : 1, big ? 40 : 14);
    }
    if (this.survival && e.big) {
      this.pickups.push({ u: e.u, y: e.y + 60, z: Math.max(-15, Math.min(20, e.z)) });
    }
    this.emit('kill', { e, pts });
  }

  onHurt(n, kind) {
    this.hits++;
    if (this.mult > 1) this.emit('chainEnd', { chain: this.chain, broken: true });
    this.chain = 0;
    this.chainT = 0;
    this.mult = 1;
    this.emit('hurt', { kind, n });
  }

  onGraze(b) {
    const S = this.ship;
    this.grazes++;
    const pts = 20 * this.mult;
    this.score += pts;
    S.energy = Math.min(100, S.energy + 5);
    S.special = Math.min(100, S.special + 2);
    if (this.chain > 0) this.chainT = Math.max(this.chainT, 1.2);
    this.emit('graze', { b, pts });
  }

  onDeflect(b) {
    this.score += 15 * this.mult;
    this.emit('deflect', { b });
  }
}
