// Combat : ennemis, tirs du joueur (automatiques, avec visée assistée), salves
// ennemies (visées, éventails, anneaux, spirales), lasers balayants, missiles.
import { SPEED, HIT_U, HIT_Z } from './ship.js';
import { HW, Z_MIN, Z_MAX } from './corridor.js';
import { POINTS } from './stage.js';
import { clamp, TAU, rgb } from './util.js';

const PINK = [255, 42, 109];
const ORANGE = [255, 150, 40];
const VIOLET = [190, 90, 255];
const BLUE = [90, 160, 255];
const SNIPE = [255, 80, 220];
// Dégâts de collision selon l'ennemi percuté
const RAM_DMG = { mine: 16, kamikaze: 24, micro: 8, cop: 20 };
const FIRE_DT = 0.1;
const BULLET_V = 470;

export class Combat {
  constructor(M) {
    this.M = M;
    this.reset(0);
  }

  reset(level) {
    this.L = level;
    this.enemies = [];
    this.bullets = [];
    this.ebullets = [];
    this.missiles = [];
    this.lasers = [];
    this.rings = [];
    this.lock = null;
    this.fireT = 0;
    this.kills = 0;
    this.shotN = 0;
  }

  get ship() {
    return this.M.ship;
  }

  // ------------------------------------------------------------- Apparitions
  add(o) {
    const e = Object.assign({ t: 0, flash: 0, fireT: 0.6 + Math.random() * 1.2, yaw: Math.PI, pitch: 0, roll: 0, vy: 0, vu: 0, vz: 0, dead: false, lzk: 1, ru: 5, rz: 4, ry: 4, shots: 0 }, o);
    e.maxhp = e.hp;
    e.pts = POINTS[e.type] || 0;
    this.enemies.push(e);
    return e;
  }

  drone(u, y, z, mv = {}) {
    return this.add({ type: 'drone', model: 'drone', vs: 0.95, hp: 3 + this.L, u, y, z, u0: u, z0: z, vy: -28, mv, ru: 6.2, rz: 4.8, maxShots: 1 + Math.min(3, this.L), fireT: 0.3 + Math.random() * 1.1 });
  }

  fighter(side, k) {
    const S = this.ship;
    return this.add({
      type: 'fighter', model: 'fighter', vs: 0.64, hp: 6 + 2 * this.L, u: side * (12 + k * 9), y: S.y - 60 - k * 18, z: Z_MIN - 14,
      tz: -10 + Math.random() * 28, state: 'enter', hold: 150 + Math.random() * 70, yaw: 0, ru: 6.2, rz: 3.8, side, holdT: 0, burst: 0,
    });
  }

  cop(side, k) {
    const S = this.ship, L = Math.min(this.L, 4);
    return this.add({
      type: 'cop', model: 'cop', vs: 0.64, hp: 8 + 2 * L, u: side * (14 + k * 10), y: S.y - 60 - k * 20, z: Z_MIN - 14,
      tz: -14 + Math.random() * 36, state: 'enter', hold: 130 + Math.random() * 60, yaw: 0, ru: 6.2, rz: 3.8, side, holdT: 0, burst: 0,
      ramT: 2.5 + Math.random() * 2.5, glow: [80, 140, 255],
    });
  }

  /** Spinner de police immobile d'un barrage, tourné vers le joueur. */
  blockCop(u, y, z) {
    return this.add({ type: 'cop', model: 'cop', vs: 0.64, hp: 6 + Math.min(this.L, 4), u, y, z, state: 'block', yaw: Math.PI, ru: 6.2, rz: 3.8, fireT: 0.6 + Math.random() * 1.6, glow: [80, 140, 255] });
  }

  kamikaze(u, y, z) {
    return this.add({ type: 'kamikaze', model: 'kamikaze', vs: 0.9, hp: 2 + Math.floor(this.L / 2), u, y, z, vy: -20, ru: 4.4, rz: 4.4, state: 'approach', glow: [255, 80, 30] });
  }

  shieldDrone(u, y, z) {
    return this.add({ type: 'shield', model: 'shield', vs: 0.9, hp: 6 + Math.min(this.L, 5), u, y, z, u0: u, vy: -16, ru: 5.8, rz: 4.2, shieldUp: true, shT: 2 + Math.random() * 1.2, glow: [60, 220, 255] });
  }

  sniper(side) {
    const S = this.ship;
    return this.add({
      type: 'sniper', model: 'sniper', vs: 0.8, hp: 5 + Math.min(this.L, 5), u: side * (10 + Math.random() * 26), y: S.y + 700, z: Math.random() * 24,
      state: 'enter', hold: 290 + Math.random() * 70, aimT: 0, cd: 1.2, ru: 6.5, rz: 3, glow: [220, 90, 255], side,
    });
  }

  hauler() {
    const S = this.ship;
    return this.add({
      type: 'hauler', model: 'hauler', vs: 0.95, lzk: 1.25, hp: 60 + 15 * Math.min(this.L, 6), u: -20 + Math.random() * 40, y: S.y + 720, z: -8 + Math.random() * 20,
      yaw: 0, state: 'enter', hold: 240, holdT: 0, ru: 19, rz: 7, ry: 20, mineT: 1.5, fireT: 1.8, glow: [255, 150, 40], heavy: true,
    });
  }

  swarm(u, y, z, n) {
    for (let i = 0; i < n; i++) {
      this.add({
        type: 'micro', model: 'micro', vs: 0.75, hp: 1, u: u + (Math.random() - 0.5) * 20, y: y + Math.random() * 50, z: z + (Math.random() - 0.5) * 14,
        cu: u, cz: z, vy: -34, ru: 3.4, rz: 3.2, ph: Math.random() * 6, glow: [255, 210, 40],
      });
    }
  }

  turret(side, y, z) {
    return this.add({ type: 'turret', model: 'turret', vs: 1.05, lzk: 1.4, hp: 5 + this.L, u: side * (HW - 4), y, z, side, ru: 5.5, rz: 4.5, fireT: 0.4 + Math.random() });
  }

  mine(u, y, z) {
    return this.add({ type: 'mine', model: 'mine', vs: 1.15, hp: 1, u, y, z, z0: z, ru: 4.2, rz: 4.2, glow: [255, 90, 40], ph: Math.random() * TAU });
  }

  gunship() {
    const S = this.ship;
    return this.add({
      type: 'gunship', model: 'gunship', vs: 1.05, lzk: 1.25, hp: 190 + 60 * this.L, u: 0, y: S.y + 700, z: 6, yaw: 0, big: true,
      hold: 195, entering: true, ru: 26, rz: 8, ry: 18, swayU: 22, swayZ: 6, zc: -2, timers: { fan: 1.2, ring: 3.5, drones: 5 },
    });
  }

  boss(variant) {
    const S = this.ship;
    return this.add({
      type: 'boss', model: 'carrier' + variant, vs: 1.3, lzk: 1.2, hp: 520 + 160 * this.L, u: 0, y: S.y + 820, z: 8, yaw: 0, big: true,
      hold: 250, entering: true, ru: 40, rz: 11, ry: 30, swayU: 18, swayZ: 5, zc: -6, phase: 0, spin: 0,
      timers: { fan: 1.4, ring: 3.2, laser: 3, drones: 4, spiral: 0, side: 0 },
    });
  }

  // ------------------------------------------------------------- Tirs ennemis
  shoot(src, o = {}) {
    const S = this.ship;
    const ox = o.du || 0, oz = o.dz || 0;
    const dy = src.y - S.y;
    if (dy < 30 || S.dead) return;
    const s = o.s || 122 + this.L * 12;
    const T = dy / s;
    const lead = o.lead === undefined ? 0.45 : o.lead;
    const tu = S.u + S.vu * T * lead, tz = S.z + S.vz * T * lead;
    const n = o.n || 1, spread = o.spread || 7;
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * spread;
      const offZ = o.vert ? off : 0;
      this.ebullets.push({
        u: src.u + ox, y: src.y - 2, z: src.z + oz,
        vu: (tu + (o.vert ? 0 : off) - src.u - ox) / T, vz: (tz + offZ - src.z - oz) / T, vy: SPEED - s,
        r: o.r || 2.1, col: o.col || PINK, life: 7,
      });
    }
    this.M.emit('eshoot', { big: !!o.big, d: dy });
  }

  ring(src, o = {}) {
    const S = this.ship;
    const n = o.n || 12, rs = o.rs || 18, s = o.s || 82, ph = o.ph || 0;
    for (let i = 0; i < n; i++) {
      const a = ph + (i / n) * TAU;
      this.ebullets.push({ u: src.u + (o.du || 0), y: src.y - 4, z: src.z, vu: Math.cos(a) * rs, vz: Math.sin(a) * rs * 0.75, vy: SPEED - s, r: o.r || 2.3, col: o.col || VIOLET, life: 8 });
    }
    this.M.emit('ringshot', { d: src.y - S.y });
  }

  laser(src, kind) {
    const S = this.ship;
    const dir = S.u > src.u ? -1 : 1;
    if (kind === 'h') this.lasers.push({ src, kind, u: S.u - dir * 34, z: S.z, vu: dir * (38 + this.L * 6), vz: 0, t: 0, tele: 0.85, dur: 1.6, col: PINK, y: src.y });
    else this.lasers.push({ src, kind, u: S.u, z: S.z > 2 ? Z_MIN - 4 : Z_MAX + 4, vu: 0, vz: (S.z > 2 ? 1 : -1) * (32 + this.L * 5), t: 0, tele: 0.85, dur: 1.7, col: ORANGE, y: src.y });
    this.M.emit('laser');
  }

  // ------------------------------------------------------------- Mise à jour
  update(dt, inp) {
    const S = this.ship, M = this.M;
    for (const e of this.enemies) if (!e.dead) this.behave(e, dt);

    // Tir automatique avec visée assistée
    this.updateLock();
    if (M.active && M.firing && !S.dead) {
      this.fireT -= dt;
      while (this.fireT <= 0) {
        this.fireT += M.stats ? M.stats.fireDt : FIRE_DT;
        this.fire();
      }
    }
    if (inp.missile && S.special >= 100 && !S.dead && M.active) this.fireMissiles();

    this.updateBullets(dt);
    this.updateEnemyBullets(dt);
    this.updateLasers(dt);
    this.updateMissiles(dt);
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      r.y += (r.vy || 0) * dt;
      if (r.t >= r.max) this.rings.splice(i, 1);
    }
    // Ménage
    this.enemies = this.enemies.filter((e) => !e.dead && e.y > S.y - 45 && e.y < S.y + 1400);
    if (this.lock && (this.lock.dead || !this.enemies.includes(this.lock))) this.lock = null;
  }

  updateLock() {
    const S = this.ship;
    let best = null, bs = Infinity;
    for (const e of this.enemies) {
      if (e.dead || e.entering) continue;
      const dy = e.y - S.y;
      if (dy < 18 || dy > (e.big ? 520 : 400)) continue;
      const du = Math.abs(e.u - S.u), dz = Math.abs(e.z - S.z);
      if (du > e.ru + 9 + dy * 0.1 || dz > e.rz + 8 + dy * 0.08) continue;
      const sc = dy * 0.5 + du * 4 + dz * 4 - (e.big ? 200 : 0);
      if (sc < bs) { bs = sc; best = e; }
    }
    this.lock = best;
  }

  fire() {
    const S = this.ship, e = this.lock;
    this.shotN++;
    const sides = this.M.stats && this.M.stats.triple ? [-1, 0, 1] : [-1, 1];
    for (const side of sides) {
      const b = { u: S.u + side * 2.6, y: S.y + 5 + (side === 0 ? 2 : 0), z: S.z - 0.2 + (side === 0 ? 0.8 : 0), vu: 0, vz: 0, vy: S.v + BULLET_V, col: side === 0 ? [255, 220, 120] : [120, 240, 255], py: S.y + 5 };
      if (e) {
        const rel = b.vy - e.vy;
        const T = Math.max(0.02, (e.y - b.y) / rel);
        const tu = e.u + (e.vu || 0) * T + (e.big ? side * 4 : 0), tz = e.z + (e.vz || 0) * T;
        b.vu = clamp((tu - b.u) / T, -260, 260);
        b.vz = clamp((tz - b.z) / T, -200, 200);
      }
      this.bullets.push(b);
    }
    if (this.shotN % 2 === 0) this.M.emit('shoot');
  }

  fireMissiles() {
    const S = this.ship;
    const targets = this.enemies.filter((e) => !e.dead && !e.entering && e.y - S.y > 15 && e.y - S.y < 700).sort((a, b) => (b.big ? 1 : 0) - (a.big ? 1 : 0) || a.y - b.y);
    if (!targets.length) return;
    S.special = 0;
    const nm = this.M.stats ? this.M.stats.missiles : 8;
    for (let i = 0; i < nm; i++) {
      const t = targets[i % targets.length];
      const a = (i / nm) * TAU;
      this.missiles.push({ u: S.u, y: S.y, z: S.z, vu: Math.cos(a) * 70, vz: Math.sin(a) * 50 + 20, vy: S.v + 60, target: t, life: 3.5, trail: [], tt: 0, delay: i * (0.32 / nm) });
    }
    this.M.emit('missiles');
  }

  behave(e, dt) {
    const S = this.ship, L = this.L;
    e.t += dt;
    e.flash = Math.max(0, e.flash - dt);
    const pu = e.u, pz = e.z, py0 = e.y;
    const dy = e.y - S.y;
    const live = this.M.active && !S.dead;
    switch (e.type) {
      case 'drone': {
        e.y += e.vy * dt;
        const mv = e.mv;
        if (mv.amp) e.u = e.u0 + Math.sin(e.t * (mv.f || 1.4) + (mv.ph || 0)) * mv.amp;
        if (mv.zamp) e.z = e.z0 + Math.sin(e.t * (mv.f || 1.4) * 0.7 + (mv.ph || 0)) * mv.zamp;
        e.yaw = Math.PI + Math.sin(e.t * 2 + e.u0) * 0.2;
        e.roll = Math.sin(e.t * (mv.f || 1.4) + (mv.ph || 0)) * 0.3;
        if (live && dy > 130 && dy < 470 && e.shots < e.maxShots) {
          e.fireT -= dt;
          if (e.fireT <= 0) {
            e.fireT = Math.max(0.45, 1.1 + Math.random() * 1.2 - L * 0.2);
            if (Math.random() < 0.7 + L * 0.1) {
              this.shoot(e, { col: PINK });
              e.shots++;
            }
          }
        }
        break;
      }
      case 'fighter': {
        if (e.state === 'enter') {
          e.y += (S.v + 115) * dt;
          e.z += (e.tz - e.z) * Math.min(1, dt * 1.6);
          e.pitch = 0.25;
          if (dy > e.hold) { e.state = 'hold'; e.pitch = 0; }
        } else if (e.state === 'hold') {
          e.holdT += dt;
          e.y += (S.v + (S.y + e.hold - e.y) * 1.5) * dt;
          e.u += (Math.sin(e.t * 0.9 + e.side) * 30 - e.u) * Math.min(1, dt * 1.2);
          e.z += (e.tz + Math.sin(e.t * 1.3) * 6 - e.z) * Math.min(1, dt * 1.2);
          if (live) {
            e.fireT -= dt;
            if (e.fireT <= 0) {
              this.shoot(e, { col: ORANGE, s: 130 + L * 12 });
              e.burst++;
              if (e.burst >= 2 + Math.min(L, 3)) { e.burst = 0; e.fireT = Math.max(0.8, 2.1 - L * 0.25) + Math.random() * 0.6; } else e.fireT = 0.14;
            }
          }
          if (e.holdT > 8 + L) e.state = 'leave';
        } else {
          e.y += (S.v + 160) * dt;
          e.z += 25 * dt;
        }
        e.roll = clamp(-(e.u - pu) / Math.max(dt, 1e-3) * 0.02, -0.8, 0.8);
        break;
      }
      case 'cop':
        this.copBehave(e, dt, live, dy);
        break;
      case 'kamikaze': {
        if (e.state === 'approach') {
          e.y += e.vy * dt;
          e.yaw += dt * 3;
          if (dy < 300 && live) {
            e.state = 'dive';
            this.M.emit('kamikaze', { e });
          }
        } else {
          // Fonce sur le vaisseau en corrigeant sa trajectoire
          e.y += -70 * dt;
          const sp = (40 + Math.min(L, 6) * 5) * dt;
          e.u += clamp(S.u - e.u, -sp, sp);
          e.z += clamp(S.z - e.z, -sp, sp);
          e.yaw += dt * 12;
        }
        break;
      }
      case 'shield': {
        e.y += e.vy * dt;
        e.u = e.u0 + Math.sin(e.t * 0.9) * 8;
        e.shT -= dt;
        if (e.shT <= 0) {
          e.shieldUp = !e.shieldUp;
          e.shT = e.shieldUp ? 2.3 + Math.random() * 0.6 : 1.3;
          // Champ coupé : il riposte
          if (!e.shieldUp && live && dy > 90 && dy < 520) this.shoot(e, { col: [60, 220, 255], n: 2, spread: 5, s: 115 + L * 10 });
        }
        break;
      }
      case 'sniper': {
        if (e.state === 'enter') {
          e.y += (S.v - 85) * dt;
          if (dy <= e.hold) e.state = 'hold';
        } else {
          e.y += (S.v + (S.y + e.hold - e.y) * 1.2) * dt;
          e.u += (e.side * 22 + Math.sin(e.t * 0.5) * 14 - e.u) * Math.min(1, dt * 0.8);
          if (live) {
            if (e.aimT > 0) {
              e.aimT -= dt;
              // Le laser de visée suit le vaisseau puis se fige juste avant le tir
              if (e.aimT > 0.35) {
                e.aimU = S.u;
                e.aimZ = S.z;
              }
              if (e.aimT <= 0) {
                const s2 = 330 + Math.min(L, 6) * 20, T = Math.max(0.1, (e.y - S.y) / s2);
                this.ebullets.push({ u: e.u, y: e.y - 4, z: e.z, vu: (e.aimU - e.u) / T, vz: (e.aimZ - e.z) / T, vy: SPEED - s2, r: 2, col: SNIPE, life: 4, fast: true });
                e.cd = Math.max(1.4, 2.8 - L * 0.2) + Math.random() * 0.6;
                this.M.emit('snipe', { e });
              }
            } else {
              e.cd -= dt;
              if (e.cd <= 0 && dy > 120) {
                e.aimT = 1.35;
                e.aimU = S.u;
                e.aimZ = S.z;
              }
            }
          }
        }
        e.yaw = Math.PI + Math.atan2(S.u - e.u, e.y - S.y) * -0.6;
        break;
      }
      case 'hauler': {
        if (e.state === 'enter') {
          e.y += (S.v - 75) * dt;
          if (dy <= e.hold) e.state = 'hold';
        } else if (e.state === 'hold') {
          e.holdT += dt;
          e.y += (S.v + (S.y + e.hold - e.y) * 1.2) * dt;
          e.u += (Math.sin(e.t * 0.35) * 26 - e.u) * Math.min(1, dt * 0.7);
          if (live) {
            e.mineT -= dt;
            if (e.mineT <= 0) {
              e.mineT = Math.max(0.5, 1.1 - L * 0.08);
              this.mine(e.u + (Math.random() - 0.5) * 16, e.y - 24, e.z + (Math.random() - 0.5) * 10);
            }
            e.fireT -= dt;
            if (e.fireT <= 0) {
              e.fireT = Math.max(0.8, 1.7 - L * 0.12);
              e.side = -(e.side || 1);
              this.shoot(e, { du: e.side * 15, dz: 4, col: ORANGE, s: 115 + L * 10 });
            }
          }
          if (e.holdT > 16) e.state = 'leave';
        } else e.y += (S.v + 120) * dt;
        e.roll = Math.cos(e.t * 0.35) * -0.12;
        break;
      }
      case 'micro': {
        e.y += e.vy * dt;
        e.u = e.cu + Math.sin(e.t * 2.3 + e.ph) * 8 + Math.sin(e.t * 0.7) * 12;
        e.z = e.cz + Math.cos(e.t * 1.9 + e.ph) * 6;
        e.yaw = e.t * 4;
        if (live && dy > 150 && dy < 420 && Math.random() < dt * 0.06) this.shoot(e, { col: [255, 210, 40], r: 1.6 });
        break;
      }
      case 'turret': {
        e.yaw = Math.atan2(S.u - e.u, S.y - e.y);
        if (live && dy > 90 && dy < 520) {
          e.fireT -= dt;
          if (e.fireT <= 0) {
            e.fireT = Math.max(0.5, 1.4 - L * 0.2) + Math.random() * 0.5;
            this.shoot(e, { col: ORANGE, n: L >= 1 ? 2 : 1, spread: 6, s: 125 + L * 12, lead: 0.3 });
          }
        }
        break;
      }
      case 'mine':
        e.z = e.z0 + Math.sin(e.t * 2 + e.ph) * 1.5;
        e.yaw = e.t * 1.5;
        break;
      case 'gunship':
        this.holder(e, dt);
        if (!e.entering && live) this.gunshipAttack(e, dt);
        break;
      case 'boss':
        this.holder(e, dt);
        if (!e.entering && live) this.bossAttack(e, dt);
        break;
    }
    if (dt > 0) {
      e.vu = (e.u - pu) / dt;
      e.vz = (e.z - pz) / dt;
      e.vy = (e.y - py0) / dt;
    }

    // Collision avec le vaisseau
    if (!e.big && !e.heavy && !S.dead && Math.abs(e.y - S.y) < e.ry + 2 && Math.abs(e.u - S.u) < e.ru * 0.8 + HIT_U * 0.7 && Math.abs(e.z - S.z) < e.rz * 0.8 + HIT_Z) {
      if (S.rolling) {
        this.kill(e, 'ram');
      } else {
        const hurt = S.damage(RAM_DMG[e.type] || 18, this.M, 'ram');
        if (hurt || S.inv > 0) this.kill(e, hurt ? 'crash' : 'ram');
      }
    }
  }

  copBehave(e, dt, live, dy) {
    const S = this.ship, L = Math.min(this.L, 5);
    if (e.state === 'block') {
      // Barrage : immobile, tire sur le vaisseau
      e.yaw = Math.PI + Math.atan2(S.u - e.u, e.y - S.y) * -0.5;
      if (live && dy > 60 && dy < 480) {
        e.fireT -= dt;
        if (e.fireT <= 0) {
          e.fireT = Math.max(0.9, 1.8 - L * 0.15) + Math.random() * 0.8;
          this.shoot(e, { col: BLUE, s: 120 + L * 10, lead: 0.2 });
        }
      }
      return;
    }
    if (e.state === 'enter') {
      e.y += (S.v + 125) * dt;
      e.z += (e.tz - e.z) * Math.min(1, dt * 1.8);
      e.pitch = 0.25;
      if (dy > e.hold) { e.state = 'hold'; e.pitch = 0; }
    } else if (e.state === 'hold') {
      e.holdT += dt;
      e.y += (S.v + (S.y + e.hold - e.y) * 1.5) * dt;
      // Colle au joueur pour lui barrer la route
      e.u += (S.u + Math.sin(e.t * 1.1 + e.side) * 16 - e.u) * Math.min(1, dt * 1.1);
      e.z += (S.z + 4 + Math.sin(e.t * 1.4) * 5 - e.z) * Math.min(1, dt * 1.1);
      if (live) {
        e.fireT -= dt;
        if (e.fireT <= 0) {
          this.shoot(e, { col: BLUE, s: 125 + L * 10 });
          e.burst++;
          if (e.burst >= 2) { e.burst = 0; e.fireT = Math.max(0.9, 2 - L * 0.2) + Math.random() * 0.6; } else e.fireT = 0.16;
        }
        e.ramT -= dt;
        if (e.ramT <= 0) {
          // Annonce (gyrophares affolés) puis fonce en marche arrière sur le joueur
          e.state = 'warn';
          e.warnT = 0.7;
          this.M.emit('copRam', { e });
        }
      }
      if (e.holdT > 11 + L) e.state = 'leave';
    } else if (e.state === 'warn') {
      e.warnT -= dt;
      e.y += (S.v + (S.y + e.hold - e.y) * 1.5) * dt;
      if (e.warnT <= 0) {
        e.state = 'ram';
        e.ru0 = S.u;
        e.rz0 = S.z;
      }
    } else if (e.state === 'ram') {
      e.y += (S.v - 120 - L * 10) * dt;
      e.u += (e.ru0 - e.u) * Math.min(1, dt * 2.5);
      e.z += (e.rz0 - e.z) * Math.min(1, dt * 2.5);
      if (dy < -25) {
        // Raté : il repasse par en dessous et revient à la charge
        e.state = 'enter';
        e.z = Z_MIN - 12;
        e.holdT = 0;
        e.ramT = 3 + Math.random() * 3;
        e.tz = -14 + Math.random() * 36;
      }
    } else {
      e.y += (S.v + 160) * dt;
      e.z += 25 * dt;
    }
    e.roll = clamp(-(e.vu || 0) * 0.015, -0.7, 0.7);
  }

  holder(e, dt) {
    const S = this.ship;
    if (e.entering) {
      e.vy = S.v - 70;
      if (e.y - S.y <= e.hold) {
        e.entering = false;
        this.M.emit('bossReady', { e });
      }
    } else e.vy = S.v + (S.y + e.hold - e.y) * 1.2;
    e.y += e.vy * dt;
    e.u += (Math.sin(e.t * 0.42) * e.swayU - e.u) * Math.min(1, dt * 1.5);
    e.z += (e.zc + Math.sin(e.t * 0.7) * e.swayZ - e.z) * Math.min(1, dt * 1.5);
    e.roll = clamp(-(Math.cos(e.t * 0.42) * e.swayU * 0.42) * 0.02, -0.3, 0.3);
  }

  gunshipAttack(e, dt) {
    const T = e.timers, L = this.L, low = e.hp < e.maxhp * 0.5;
    T.fan -= dt;
    T.ring -= dt;
    T.drones -= dt;
    if (T.fan <= 0) {
      T.fan = Math.max(0.7, 1.5 - L * 0.15 - (low ? 0.25 : 0));
      e.side = -(e.side || 1);
      this.shoot(e, { du: e.side * 11, dz: 2, n: 3 + Math.min(L, 4), spread: 7, col: ORANGE, s: 118 + L * 10, big: true });
    }
    if ((L >= 1 || low) && T.ring <= 0) {
      T.ring = Math.max(1.6, 4.5 - L * 0.5);
      this.ring(e, { n: 10 + 2 * L, rs: 17, s: 80, ph: e.t });
    }
    if (low && T.drones <= 0) {
      T.drones = Math.max(2.5, 6.5 - L);
      for (const s of [-1, 1]) this.drone(e.u + s * 14, e.y - 10, e.z, { amp: 10, f: 1.5, ph: s });
    }
  }

  bossAttack(e, dt) {
    const T = e.timers, L = this.L;
    const frac = e.hp / e.maxhp;
    const phase = frac > 0.66 ? 0 : frac > 0.33 ? 1 : 2;
    if (phase !== e.phase) {
      e.phase = phase;
      e.flash = 0.4;
      this.M.emit('phase', { e, phase });
      T.fan = 1.5;
      T.ring = 2.5;
      T.laser = 1.5;
      T.drones = 2.5;
    }
    for (const k in T) T[k] -= dt;
    if (T.fan <= 0) {
      T.fan = Math.max(0.7, [1.35, 1.7, 2.2][phase] - L * 0.12);
      T.side = T.side > 0 ? -1 : 1;
      this.shoot(e, { du: T.side * 18, dz: 3, n: 5 + Math.min(L, 4) + (phase === 1 ? 2 : 0), spread: 6, col: PINK, s: 115 + L * 10, big: true });
    }
    if (phase === 0 && T.ring <= 0) {
      T.ring = Math.max(1.5, 3.8 - L * 0.4);
      this.ring(e, { n: 12 + 2 * L, rs: 18, s: 80, ph: e.t * 0.7 });
    }
    if (phase >= 1 && T.laser <= 0) {
      T.laser = Math.max(2.2, phase === 1 ? 5.2 - L * 0.4 : 6.5 - L * 0.5);
      this.laser(e, phase === 2 && L >= 1 && Math.random() < 0.5 ? 'v' : 'h');
    }
    if (phase >= 1 && T.drones <= 0) {
      T.drones = Math.max(3, 7.5 - L);
      for (let i = 0; i < 3; i++) this.drone(e.u + (i - 1) * 16, e.y - 12, e.z + (i === 1 ? 6 : -2), { amp: 12, f: 1.3, ph: i });
    }
    if (phase === 2 && T.spiral <= 0) {
      T.spiral = Math.max(0.07, 0.16 - L * 0.015);
      e.spin += 0.42;
      const n = 2 + (L >= 2 ? 1 : 0) + (L >= 5 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const a = e.spin + (i / n) * TAU;
        this.ebullets.push({ u: e.u, y: e.y - 6, z: e.z + 2, vu: Math.cos(a) * 20, vz: Math.sin(a) * 15, vy: SPEED - 78, r: 2.1, col: VIOLET, life: 8 });
      }
    }
  }

  // ------------------------------------------------------------- Projectiles
  updateBullets(dt) {
    const S = this.ship;
    const list = this.bullets;
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      const py = b.y;
      b.u += b.vu * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      let hit = false;
      for (const e of this.enemies) {
        if (e.dead || e.entering) continue;
        const ey = e.y;
        if (py - e.ry > ey || b.y + e.ry < ey) continue;
        if (Math.abs(b.u - e.u) < e.ru && Math.abs(b.z - e.z) < e.rz) {
          if (e.shieldUp) {
            // Champ de force : la balle ricoche
            this.M.spark(b.u, e.y - 5, b.z, e.vy, [120, 240, 255]);
            hit = true;
            break;
          }
          this.hit(e, 1);
          this.M.spark(b.u, e.y - (e.big ? e.ry * 0.5 : 0), b.z, e.vy, e.big ? [255, 220, 150] : [180, 240, 255]);
          hit = true;
          break;
        }
      }
      if (hit || b.y > S.y + 440) list.splice(i, 1);
    }
  }

  updateEnemyBullets(dt) {
    const S = this.ship, M = this.M, L = this.L;
    const list = this.ebullets;
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      const rel0 = b.y - S.y;
      b.u += b.vu * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.life -= dt;
      const rel1 = b.y - S.y;
      let gone = b.life <= 0 || rel1 < -30;
      if (!b.passed && rel0 > 0 && rel1 <= 0 && !S.dead) {
        b.passed = true;
        // Position au moment du croisement
        const k = rel0 / (rel0 - rel1);
        const bu = b.u - b.vu * dt * (1 - k), bz = b.z - b.vz * dt * (1 - k);
        const du = Math.abs(bu - S.u), dz = Math.abs(bz - S.z);
        if (du < HIT_U * 0.72 + b.r * 0.6 && dz < HIT_Z + b.r * 0.6) {
          if (S.rolling) M.onDeflect(b);
          else S.damage(9 + L * 2, M, 'shot');
          gone = true;
          M.spark(S.u, S.y + 2, S.z, S.v, S.rolling ? [150, 240, 255] : [255, 120, 100]);
        } else if (Math.hypot(du / 1.3, dz) < 9) M.onGraze(b);
      }
      if (gone) list.splice(i, 1);
    }
  }

  updateLasers(dt) {
    const S = this.ship;
    for (let i = this.lasers.length - 1; i >= 0; i--) {
      const l = this.lasers[i];
      l.t += dt;
      l.y = l.src.y - 8;
      if (l.t >= l.tele) {
        l.u += l.vu * dt;
        l.z += l.vz * dt;
        if (!S.dead && !S.rolling && Math.abs(S.u - l.u) < 3.8 && Math.abs(S.z - l.z) < 3.2) S.damage(15 + this.L * 2, this.M, 'laser');
      }
      if (l.t > l.tele + l.dur || l.src.dead) this.lasers.splice(i, 1);
    }
  }

  updateMissiles(dt) {
    const S = this.ship;
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= dt;
      if (m.delay > 0) {
        m.delay -= dt;
        m.u = S.u;
        m.y = S.y;
        m.z = S.z;
        continue;
      }
      let t = m.target;
      if (!t || t.dead) {
        t = m.target = this.enemies.find((e) => !e.dead && !e.entering && e.y > m.y);
      }
      if (t) {
        const du = t.u - m.u, dy = t.y - m.y, dz = t.z - m.z;
        const d = Math.hypot(du, dy, dz) || 1;
        const sp = 300;
        const k = Math.min(1, dt * 5);
        m.vu += ((du / d) * sp - m.vu) * k;
        m.vz += ((dz / d) * sp - m.vz) * k;
        m.vy += (t.vy + (dy / d) * sp - m.vy) * k;
        if (d < Math.max(5, t.ru * 0.7)) {
          this.hit(t, 8);
          this.explodeFx(m.u, m.y, m.z, 1, [255, 170, 80], t.vy);
          this.missiles.splice(i, 1);
          continue;
        }
      } else m.vy += 200 * dt;
      m.u += m.vu * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;
      m.tt += dt;
      if (m.tt > 0.03) {
        m.tt = 0;
        m.trail.push({ u: m.u, y: m.y, z: m.z });
        if (m.trail.length > 6) m.trail.shift();
      }
      if (m.life <= 0) this.missiles.splice(i, 1);
    }
  }

  // ------------------------------------------------------------- Dégâts
  hit(e, dmg) {
    if (e.dead) return;
    e.hp -= dmg;
    e.flash = 0.07;
    if (e.hp <= 0) this.kill(e, 'shot');
    else if (e.big) this.M.emit('bighit', { e });
  }

  kill(e, how) {
    if (e.dead) return;
    e.dead = true;
    this.kills++;
    const size = e.type === 'boss' ? 4 : e.type === 'gunship' ? 3 : e.type === 'hauler' ? 2.4 : e.type === 'kamikaze' ? 1.8 : e.type === 'micro' ? 0.5 : e.type === 'fighter' || e.type === 'cop' ? 1.4 : 1;
    this.explodeFx(e.u, e.y, e.z, size, e.type === 'mine' ? [255, 120, 40] : [255, 140, 70], e.vy);
    this.M.onKill(e, how);
  }

  explodeFx(u, y, z, size, col, vy = 0) {
    const M = this.M;
    const css = rgb(col);
    M.particles.push({ u, y, z, vu: 0, vy, vz: 0, g: 0, life: 0.35 + size * 0.1, max: 0.35 + size * 0.1, size: 7 * size, glow: true, grow: 1.2, col: [255, 240, 200] });
    M.particles.push({ u, y, z, vu: 0, vy, vz: 0, g: 0, life: 0.6 + size * 0.15, max: 0.6 + size * 0.15, size: 10 * size, glow: true, grow: 0.8, col });
    const n = Math.round(10 * size);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, b = (Math.random() - 0.5) * Math.PI;
      const s = (25 + Math.random() * 45) * Math.sqrt(size);
      M.particles.push({
        u, y, z, vu: Math.cos(a) * Math.cos(b) * s, vy: vy + Math.sin(a) * Math.cos(b) * s, vz: Math.sin(b) * s, g: 30,
        life: 0.5 + Math.random() * 0.6, max: 1.1, size: 0.5 + Math.random() * 0.6, css: Math.random() < 0.5 ? css : '#fff2c8', debris: true,
      });
    }
    for (let i = 0; i < Math.round(3 * size); i++) {
      const a = Math.random() * TAU, s = 10 + Math.random() * 20;
      M.particles.push({ u, y, z, vu: Math.cos(a) * s, vy: vy + (Math.random() - 0.5) * 20, vz: Math.sin(a) * s, g: 0, life: 0.5, max: 0.5, size: 3 * size, glow: true, col });
    }
    this.rings.push({ u, y, z, r0: 2, r1: 16 * size, t: 0, max: 0.45, col, vy });
    M.emit('explode', { size, u, y, z });
  }
}
