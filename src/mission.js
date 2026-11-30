// Déroulement d'un niveau, sans affichage : vaisseau, script des vagues, obstacles,
// bonus, score et fin de niveau. Utilisé tel quel par le jeu et par le bot de test.
import { Corridor, HW } from './corridor.js';
import { Ship, HIT_U, HIT_Z } from './ship.js';
import { Combat } from './combat.js';
import { buildStage, SPAWN, START_Y } from './stage.js';

const SPECIAL_GAIN = { drone: 6, fighter: 12, turret: 9, mine: 2, gunship: 0, boss: 0 };

export class Mission {
  constructor(D, mi, emit = null, opts = {}) {
    this.D = D;
    this.mi = mi;
    this.L = D.level;
    this.plan = buildStage(D, mi);
    this.attract = !!opts.attract;
    if (opts.attract) this.plan.events = [];
    this.cor = new Corridor(D, D.seed * 3 + mi * 101);
    this.ship = new Ship();
    this.ship.reset(START_Y);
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
      while (this.evI < ev.length && ev[this.evI].y - SPAWN <= S.y) this.spawn(ev[this.evI++]);
    }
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
    if (B && !B.dead && !B.entering) S.special = Math.min(100, S.special + 2.4 * dt);
    if (!this.done && !S.dead && this.active) {
      if (this.plan.type === 'raid') {
        if (S.y > this.plan.length + 120 && !this.combat.enemies.some((e) => e.type !== 'mine' && e.type !== 'turret' && e.y > S.y - 5 && e.y < S.y + 450)) this.finish();
      } else if (B && B.dead) this.finish();
    }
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
      case 'gunship':
        this.boss = C.gunship();
        this.emit('bossIn', { e: this.boss });
        break;
      case 'boss':
        this.boss = C.boss(ev.variant);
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
    S.special = Math.min(100, S.special + (SPECIAL_GAIN[e.type] || 0));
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
