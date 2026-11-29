// Ennemis, tirs, missiles, mines et explosions.
//  - drone       : drone de police, tourne autour du joueur et tire des rafales
//  - interceptor : spinner de police rapide qui tente de t'éperonner
//  - target      : spinner en fuite (mission Traque), largue des mines
//  - gunship     : croiseur boss avec tourelles, salves circulaires et escadrilles
import { enemyModel, propModel } from './models.js';
import { clamp, angDiff, hex, rgb, TAU } from './util.js';

let NEXT_ID = 1;

export class Combat {
  constructor(game) {
    this.g = game;
    this.reset(null, 0);
  }

  reset(city, level) {
    this.city = city;
    this.level = level;
    this.enemies = [];
    this.bullets = [];
    this.missiles = [];
    this.mines = [];
    this.rings = [];
    this.lock = null;
    this.fireT = 0;
    this.gunSide = 1;
    this.spawnT = 3;
    this.wanted = { drones: 0, interceptors: 0, every: 8 };
    this.kills = 0;
  }

  get alive() {
    return this.enemies.filter((e) => !e.dead);
  }

  // ------------------------------------------------------------- Apparitions
  base(type, x, y, a) {
    const c = this.city;
    const e = { id: NEXT_ID++, type, x, y, z: c.cruise + (type === 'gunship' ? 4 : 0), a, v: 70, bank: 0, hitT: 0, fireT: 1 + Math.random(), dead: false, burst: 0, orbit: Math.random() * TAU, jinkT: 0 };
    this.enemies.push(e);
    return e;
  }

  spawnDrone(x, y, a = 0) {
    const e = this.base('drone', x, y, a);
    Object.assign(e, { hp: 3, maxhp: 3, radius: 6, model: enemyModel('drone', 0), frames: [0, 1, 2].map((f) => enemyModel('drone', f)), v: 80 });
    return e;
  }

  spawnInterceptor(x, y, a = 0) {
    const e = this.base('interceptor', x, y, a);
    Object.assign(e, { hp: 6, maxhp: 6, radius: 8, model: propModel('car', 10), v: 90, recoil: 0 });
    return e;
  }

  spawnTarget(x, y, a, hp) {
    const e = this.base('target', x, y, a);
    Object.assign(e, { hp, maxhp: hp, radius: 9, model: propModel('car', 3), v: 78, wp: null, wpT: 0, evadeT: 0, evadeCd: 2, mineT: 3, escapeT: 0 });
    return e;
  }

  spawnGunship(x, y, hp, cx, cy) {
    const e = this.base('gunship', x, y, 0);
    Object.assign(e, {
      hp, maxhp: hp, radius: 24, model: enemyModel('gunship'), v: 34, cx, cy, orbitT: 0, ringT: 5, waveT: 8, phase: 1,
      turrets: [[10, -9], [10, 9], [-10, 0]].map(([ox, oy], i) => ({ ox, oy, aim: 0, fireT: 1 + i * 0.5, model: enemyModel('turret') })),
    });
    return e;
  }

  /** Apparition hors champ, plutôt derrière ou sur les côtés du joueur. */
  spawnAround(ship, kind) {
    const c = this.city;
    for (let tries = 0; tries < 12; tries++) {
      const a = ship.a + Math.PI + (Math.random() - 0.5) * 3.2;
      const r = 230 + Math.random() * 60;
      const x = ship.x + Math.cos(a) * r, y = ship.y + Math.sin(a) * r;
      if (!c.freeAt(x, y, 12)) continue;
      const head = Math.atan2(ship.y - y, ship.x - x);
      return kind === 'drone' ? this.spawnDrone(x, y, head) : this.spawnInterceptor(x, y, head);
    }
    return null;
  }

  // ------------------------------------------------------------- IA commune
  /** Oriente l'ennemi vers un point en contournant les tours. */
  steer(e, tx, ty, turn, dt) {
    let want = Math.atan2(ty - e.y, tx - e.x);
    const c = this.city;
    const probe = (ang, d) => c.freeAt(e.x + Math.cos(ang) * d, e.y + Math.sin(ang) * d, 9);
    if (!probe(e.a, 22) || !probe(e.a, 42)) {
      let best = null;
      for (const o of [0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4]) {
        const ang = e.a + o;
        if (probe(ang, 22) && probe(ang, 40)) {
          if (!best || Math.abs(angDiff(ang, want)) < Math.abs(angDiff(best, want))) best = ang;
        }
      }
      if (best !== null) want = best;
    }
    const d = clamp(angDiff(e.a, want), -turn * dt, turn * dt);
    e.a += d;
    e.bank += (clamp(-d / Math.max(dt, 1e-4) * 0.3, -1, 1) - e.bank) * Math.min(1, dt * 6);
  }

  move(e, dt) {
    e.x += Math.cos(e.a) * e.v * dt;
    e.y += Math.sin(e.a) * e.v * dt;
    if (e.type === 'gunship') return;
    const hit = this.city.hitAt(e.x, e.y, e.radius, e.z);
    if (hit) {
      e.x += hit.nx * (hit.pen + 0.5);
      e.y += hit.ny * (hit.pen + 0.5);
      e.a = Math.atan2(Math.sin(e.a) + hit.ny * 1.5, Math.cos(e.a) + hit.nx * 1.5);
    }
  }

  shoot(x, y, z, ang, speed, dmg, col, enemy, life = 2) {
    this.bullets.push({ x, y, z, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, dmg, life, enemy, col, css: rgb(col, enemy ? 0.95 : 0.9), grazed: false });
  }

  aimAt(e, ship, speed) {
    const dx = ship.x - e.x, dy = ship.y - e.y;
    const t = Math.hypot(dx, dy) / speed;
    return Math.atan2(dy + ship.vy * t * 0.8, dx + ship.vx * t * 0.8);
  }

  // ------------------------------------------------------------- Boucle
  update(dt, ship, inp) {
    const g = this.g, L = this.level;
    // Police : renforts réguliers selon le niveau de recherche
    this.spawnT -= dt;
    if (this.spawnT <= 0 && !ship.dead) {
      this.spawnT = this.wanted.every;
      const drones = this.enemies.filter((e) => e.type === 'drone' && !e.dead).length;
      const inter = this.enemies.filter((e) => e.type === 'interceptor' && !e.dead).length;
      if (drones < this.wanted.drones) this.spawnAround(ship, 'drone');
      if (inter < this.wanted.interceptors) this.spawnAround(ship, 'interceptor');
    }

    for (const e of this.enemies) {
      if (e.dead) continue;
      e.hitT = Math.max(0, e.hitT - dt);
      const dx = ship.x - e.x, dy = ship.y - e.y, dist = Math.hypot(dx, dy);
      e.dist = dist;
      if (e.type === 'drone') {
        // Se place dans un créneau autour du joueur et tire par rafales
        e.orbit += dt * 0.4;
        const r = 58;
        const oa = ship.a + Math.PI + Math.sin(e.orbit) * 1.3;
        this.steer(e, ship.x + Math.cos(oa) * r, ship.y + Math.sin(oa) * r, 3.4, dt);
        e.v = dist > 150 ? 108 : dist > 70 ? 86 : 70;
        this.move(e, dt);
        e.model = e.frames[Math.floor(g.time * 30 + e.id) % 3];
        e.fireT -= dt;
        if (e.fireT <= 0 && dist < 175 && !ship.dead) {
          e.burst = 3;
          e.fireT = 2.1 - L * 0.35 + Math.random() * 0.6;
        }
        if (e.burst > 0) {
          e.burstT = (e.burstT || 0) - dt;
          if (e.burstT <= 0) {
            e.burstT = 0.13;
            e.burst--;
            this.shoot(e.x, e.y, e.z, this.aimAt(e, ship, 150) + (Math.random() - 0.5) * 0.12, 150, 5 + L, [255, 40, 80], true);
            g.emit('eshoot', { e });
          }
        }
      } else if (e.type === 'interceptor') {
        e.recoil -= dt;
        const lead = 0.5;
        if (e.recoil > 0) this.steer(e, e.x - dx, e.y - dy, 2.4, dt);
        else this.steer(e, ship.x + ship.vx * lead, ship.y + ship.vy * lead, 2.3 + L * 0.3, dt);
        e.v = 96 + L * 10;
        this.move(e, dt);
        e.fireT -= dt;
        if (e.fireT <= 0 && dist < 160 && Math.abs(angDiff(e.a, Math.atan2(dy, dx))) < 0.3) {
          e.fireT = 1.3 - L * 0.2;
          this.shoot(e.x, e.y, e.z, this.aimAt(e, ship, 170), 170, 6 + L, [255, 60, 60], true);
          g.emit('eshoot', { e });
        }
        if (dist < e.radius + ship.radius && e.recoil <= 0) {
          e.recoil = 1.2;
          if (ship.damage(10 + L * 2, g)) g.emit('ram', { x: e.x, y: e.y });
          this.hit(e, 2, ship);
          ship.vx += Math.cos(e.a) * 60;
          ship.vy += Math.sin(e.a) * 60;
        }
      } else if (e.type === 'target') {
        this.updateTarget(e, ship, dt, dist);
      } else if (e.type === 'gunship') {
        this.updateGunship(e, ship, dt, dist);
      }
      // Collision générique (drones)
      if (e.type === 'drone' && dist < e.radius + ship.radius) {
        if (ship.damage(9 + L * 2, g)) g.emit('ram', { x: e.x, y: e.y });
        this.hit(e, 99, ship);
      }
    }

    // --- Tir automatique du joueur sur la cible dans son cône
    this.lock = null;
    if (!ship.dead) {
      let best = null, bestScore = Infinity;
      const fx = Math.cos(ship.a), fy = Math.sin(ship.a);
      for (const e of this.enemies) {
        if (e.dead) continue;
        const dx = e.x - ship.x, dy = e.y - ship.y, d = Math.hypot(dx, dy);
        const range = e.type === 'gunship' ? 200 : 170;
        if (d > range + e.radius) continue;
        const ang = Math.abs(angDiff(ship.a, Math.atan2(dy, dx)));
        const cone = 0.42 + Math.atan2(e.radius, d);
        if (ang > cone) continue;
        const sc = ang * 90 + d * 0.35 - (e.type === 'target' ? 30 : 0);
        if (sc < bestScore) { bestScore = sc; best = e; }
      }
      this.lock = best;
      this.fireT -= dt;
      if (best && this.fireT <= 0) {
        this.fireT = 0.095;
        this.gunSide *= -1;
        const t = best.dist / 330;
        let aim = Math.atan2(best.y + Math.sin(best.a) * best.v * t - ship.y, best.x + Math.cos(best.a) * best.v * t - ship.x);
        aim = ship.a + clamp(angDiff(ship.a, aim), -0.3, 0.3);
        const ox = -fy * 4.5 * this.gunSide, oy = fx * 4.5 * this.gunSide;
        this.shoot(ship.x + ox + fx * 8, ship.y + oy + fy * 8, ship.z + 3, aim, 330, 1, g.shipCol.trail === 'rainbow' ? [255, 255, 255] : g.shipCol.trailRGB, false, 0.62);
        g.emit('shoot');
      }
      // --- Missiles à tête chercheuse
      if (inp.missile && ship.special >= 100) {
        ship.special = 0;
        const targets = this.enemies.filter((e) => !e.dead).sort((a, b) => a.dist - b.dist).slice(0, 6);
        for (let i = 0; i < 6; i++) {
          const side = i % 2 ? 1 : -1;
          const a = ship.a + side * (0.6 + Math.floor(i / 2) * 0.35);
          this.missiles.push({ x: ship.x, y: ship.y, z: ship.z + 2, a, v: 120, t: 0, target: targets.length ? targets[i % targets.length] : null });
        }
        g.emit('missiles');
      }
    }

    // --- Projectiles
    const c = this.city;
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      let gone = b.life <= 0;
      if (!gone && c.hitAt(b.x, b.y, 0.5, b.z)) {
        gone = true;
        g.sparks(b.x, b.y, b.z, 3, b.col);
      }
      if (!gone && b.enemy) {
        const d = Math.hypot(b.x - ship.x, b.y - ship.y);
        if (d < ship.radius && !ship.dead) {
          if (ship.damage(b.dmg, g)) {
            gone = true;
            g.sparks(b.x, b.y, b.z, 6, [255, 80, 120]);
          } else if (!b.grazed) {
            b.grazed = true;
            g.emit('dodge');
          }
        }
      } else if (!gone) {
        for (const e of this.enemies) {
          if (e.dead) continue;
          if (Math.hypot(b.x - e.x, b.y - e.y) < e.radius) {
            this.hit(e, b.dmg, ship);
            g.sparks(b.x, b.y, b.z, 3, [255, 230, 180]);
            gone = true;
            break;
          }
        }
        if (!gone) for (const m of this.mines) {
          if (!m.dead && Math.hypot(b.x - m.x, b.y - m.y) < 5) { this.blowMine(m, ship, false); gone = true; break; }
        }
      }
      if (gone) this.bullets.splice(i, 1);
    }
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.t += dt;
      m.v = Math.min(240, m.v + 300 * dt);
      if (m.target && m.target.dead) m.target = this.enemies.find((e) => !e.dead) || null;
      if (m.target && m.t > 0.15) {
        const want = Math.atan2(m.target.y - m.y, m.target.x - m.x);
        m.a += clamp(angDiff(m.a, want), -6 * dt, 6 * dt);
      }
      m.x += Math.cos(m.a) * m.v * dt;
      m.y += Math.sin(m.a) * m.v * dt;
      if (Math.random() < 0.8) g.particles.push({ x: m.x, y: m.y, z: m.z, vx: 0, vy: 0, vz: 0, g: 0, life: 0.35, max: 0.35, size: 1.2, css: 'rgba(255,170,90,0.7)' });
      let boom = m.t > 3 || c.hitAt(m.x, m.y, 1, m.z);
      for (const e of this.enemies) {
        if (!e.dead && Math.hypot(m.x - e.x, m.y - e.y) < e.radius + 2) {
          this.hit(e, e.type === 'gunship' || e.type === 'target' ? 5 : 6, ship);
          boom = true;
          break;
        }
      }
      if (boom) {
        this.explode(m.x, m.y, m.z, 0.6, [255, 170, 80]);
        this.missiles.splice(i, 1);
      }
    }
    // --- Mines
    for (const m of this.mines) {
      if (m.dead) continue;
      m.life -= dt;
      m.arm -= dt;
      if (m.life <= 0) { this.blowMine(m, ship, false); continue; }
      if (m.arm <= 0 && Math.hypot(m.x - ship.x, m.y - ship.y) < 12) this.blowMine(m, ship, true);
    }
    this.mines = this.mines.filter((m) => !m.dead);
    // --- Anneaux d'onde de choc
    for (let i = this.rings.length - 1; i >= 0; i--) {
      this.rings[i].t += dt;
      if (this.rings[i].t >= this.rings[i].max) this.rings.splice(i, 1);
    }
    this.enemies = this.enemies.filter((e) => !e.dead || e.keep);
  }

  updateTarget(e, ship, dt, dist) {
    const c = this.city, g = this.g, L = this.level;
    // Choisit une destination loin du joueur
    e.wpT -= dt;
    if (!e.wp || e.wpT <= 0 || Math.hypot(e.wp.x - e.x, e.wp.y - e.y) < 40) {
      let best = null, bs = -Infinity;
      for (let k = 0; k < 10; k++) {
        const s = c.spots[Math.floor(Math.random() * c.spots.length)];
        const dS = Math.hypot(s.x - ship.x, s.y - ship.y), dE = Math.hypot(s.x - e.x, s.y - e.y);
        if (dE < 90) continue;
        const toward = Math.cos(angDiff(Math.atan2(s.y - e.y, s.x - e.x), Math.atan2(e.y - ship.y, e.x - ship.x)));
        const sc = dS * 0.6 + toward * 120 - dE * 0.2;
        if (sc > bs) { bs = sc; best = s; }
      }
      e.wp = best || e.wp;
      e.wpT = 4 + Math.random() * 2;
    }
    // Esquives : coups d'accélérateur et zigzags quand on le colle
    e.evadeCd -= dt;
    e.evadeT -= dt;
    if (dist < 75 && e.evadeCd <= 0) {
      e.evadeT = 1.1;
      e.evadeCd = 4.5 - L * 0.8;
      e.jink = (Math.random() < 0.5 ? -1 : 1) * 0.9;
    }
    let tx = e.wp ? e.wp.x : e.x + Math.cos(e.a) * 100, ty = e.wp ? e.wp.y : e.y + Math.sin(e.a) * 100;
    if (e.evadeT > 0) {
      const a = e.a + e.jink;
      tx = e.x + Math.cos(a) * 80;
      ty = e.y + Math.sin(a) * 80;
    }
    this.steer(e, tx, ty, 2.6 + L * 0.3, dt);
    const base = 80 + L * 5;
    // Élastique : plus lent quand il est loin, pour que la poursuite reste tendue
    const rubber = dist > 260 ? -14 : dist > 160 ? -6 : 0;
    e.v += ((e.evadeT > 0 ? 118 + L * 8 : base + rubber) - e.v) * Math.min(1, dt * 2.5);
    this.move(e, dt);
    // Mines larguées derrière lui
    e.mineT -= dt;
    if (e.mineT <= 0 && dist < 150) {
      e.mineT = 3.6 - L * 0.8;
      this.mines.push({ id: NEXT_ID++, x: e.x - Math.cos(e.a) * 12, y: e.y - Math.sin(e.a) * 12, z: e.z, life: 9, arm: 0.6, model: enemyModel('mine'), dead: false });
      g.emit('mine');
    }
    // Il s'échappe si on le laisse trop distancer
    if (dist > 420) e.escapeT += dt;
    else e.escapeT = Math.max(0, e.escapeT - dt * 2);
  }

  updateGunship(e, ship, dt, dist) {
    const g = this.g, L = this.level;
    e.phase = e.hp > e.maxhp * 0.66 ? 1 : e.hp > e.maxhp * 0.33 ? 2 : 3;
    // Orbite lente autour du centre de l'arène
    e.orbitT += dt * 0.09;
    const R = 120;
    const tx = e.cx + Math.cos(e.orbitT) * R, ty = e.cy + Math.sin(e.orbitT) * R;
    const want = Math.atan2(ty - e.y, tx - e.x);
    e.a += clamp(angDiff(e.a, want), -0.5 * dt, 0.5 * dt);
    e.v = 30 + e.phase * 4;
    this.move(e, dt);
    const ca = Math.cos(e.a), sa = Math.sin(e.a);
    // Tourelles
    for (const t of e.turrets) {
      const tx2 = e.x + t.ox * ca - t.oy * sa, ty2 = e.y + t.ox * sa + t.oy * ca;
      const aim = Math.atan2(ship.y - ty2, ship.x - tx2);
      t.aim += clamp(angDiff(t.aim, aim), -2.5 * dt, 2.5 * dt);
      t.fireT -= dt;
      if (t.fireT <= 0 && dist < 260 && !ship.dead) {
        t.fireT = (e.phase === 3 ? 1.5 : 2.1) - L * 0.15 + Math.random() * 0.4;
        for (let k = -1; k <= 1; k++) this.shoot(tx2 + Math.cos(t.aim) * 9, ty2 + Math.sin(t.aim) * 9, e.z + 14, t.aim + k * 0.22, 120, 5 + L, [255, 90, 40], true, 2.6);
        g.emit('eshoot', { e, big: true });
      }
    }
    // Salves circulaires
    if (e.phase >= 2) {
      e.ringT -= dt;
      if (e.ringT <= 0) {
        e.ringT = 4.2 - L * 0.5;
        const n = 14 + L * 4, off = Math.random() * TAU;
        for (let i = 0; i < n; i++) this.shoot(e.x, e.y, e.z + 8, off + (i / n) * TAU, 100, 5 + L, [255, 42, 160], true, 3.5);
        this.rings.push({ x: e.x, y: e.y, z: e.z + 8, r0: 10, r1: 60, t: 0, max: 0.5, col: [255, 42, 160] });
        g.emit('ringshot');
      }
    }
    // Escadrilles
    if (e.phase === 3) {
      e.waveT -= dt;
      if (e.waveT <= 0) {
        e.waveT = 9 - L;
        for (let i = 0; i < 2 + L; i++) this.spawnDrone(e.x + (Math.random() - 0.5) * 30, e.y + (Math.random() - 0.5) * 30, e.a + (Math.random() - 0.5) * 2);
        g.emit('wave');
      }
    }
    if (dist < e.radius + ship.radius) {
      if (ship.damage(14, g)) {
        g.emit('ram', { x: e.x, y: e.y });
        ship.inv = Math.max(ship.inv, 1);
      }
      // Rebond franc pour ne pas rester collé à la coque
      const n = Math.atan2(ship.y - e.y, ship.x - e.x);
      ship.x = e.x + Math.cos(n) * (e.radius + ship.radius + 2);
      ship.y = e.y + Math.sin(n) * (e.radius + ship.radius + 2);
      ship.vx = Math.cos(n) * 130;
      ship.vy = Math.sin(n) * 130;
      ship.a = ship.ta = n;
    }
  }

  hit(e, dmg, ship) {
    if (e.dead) return;
    e.hp -= dmg;
    e.hitT = 0.12;
    if (e.type === 'target' || e.type === 'gunship') ship.special = Math.min(100, ship.special + dmg * 0.9);
    if (e.hp <= 0) {
      e.dead = true;
      this.kills++;
      ship.special = Math.min(100, ship.special + (e.type === 'drone' ? 18 : 25));
      const big = e.type === 'gunship' ? 3 : e.type === 'target' ? 1.6 : 1;
      this.explode(e.x, e.y, e.z, big, e.type === 'drone' ? [255, 80, 120] : [255, 160, 60]);
      this.g.emit('kill', { e });
    }
  }

  blowMine(m, ship, hurt) {
    m.dead = true;
    this.explode(m.x, m.y, m.z, 0.8, [255, 90, 40]);
    if (hurt) ship.damage(13 + this.level * 2, this.g);
    else if (Math.hypot(m.x - ship.x, m.y - ship.y) < 16) ship.damage(8, this.g);
  }

  explode(x, y, z, size, col) {
    const g = this.g;
    const n = Math.round(22 * size);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, s = (30 + Math.random() * 90) * Math.sqrt(size);
      g.particles.push({ x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: (Math.random() - 0.3) * 60, g: 40, life: 0.6, max: 0.6, size: 1.4, css: rgb(col) });
    }
    // Débris qui tombent vers la rue (la perspective les fait rapetisser)
    for (let i = 0; i < Math.round(8 * size); i++) {
      const a = Math.random() * TAU, s = 20 + Math.random() * 50;
      g.particles.push({ x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 10 + Math.random() * 30, g: 140, life: 1.6, max: 1.6, size: 1.6, css: 'rgba(120,110,130,0.9)', debris: true });
    }
    this.rings.push({ x, y, z, r0: 4, r1: 26 * size, t: 0, max: 0.4 + size * 0.1, col });
    this.rings.push({ x, y, z, r0: 2, r1: 12 * size, t: 0, max: 0.25, col: [255, 255, 255] });
    g.emit('explode', { x, y, size });
  }
}

export { hex };
