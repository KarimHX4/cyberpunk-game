// Le spinner du joueur : vol à altitude fixe entre les tours, dérive en virage,
// boost (avec invulnérabilité), volte-face, bouclier qui se recharge, frôlements.
import { clamp, approach, angDiff } from './util.js';

export const BASE_SPEED = 74;
const BOOST_SPEED = 150;
const TURN_RATE = 4.2;
const RADIUS = 7;

export class Ship {
  constructor() {
    this.reset(0, 0, 90, 0);
  }

  reset(x, y, z, a) {
    Object.assign(this, {
      x, y, z, baseZ: z, a, ta: a, v: BASE_SPEED, vx: Math.cos(a) * BASE_SPEED, vy: Math.sin(a) * BASE_SPEED,
      bank: 0, spin: 0, shield: 100, energy: 100, special: 0, inv: 0, boostT: 0, boosting: false,
      flipT: 0, dead: false, shieldHit: 0, calmT: 0, grazeT: 0, grazeCd: 0, turnRate: 0, time: 0, radius: RADIUS,
    });
  }

  update(dt, inp, city, g) {
    if (this.dead) return;
    this.time += dt;
    // --- Pilotage : le doigt fixe un cap cible, le vaisseau le rejoint vite
    this.ta += inp.steer;
    const d = angDiff(this.a, this.ta);
    const rate = this.flipT > 0 ? 7.5 : TURN_RATE;
    const step = clamp(d, -rate * dt, rate * dt);
    this.a += step;
    if (Math.abs(angDiff(this.a, this.ta)) > Math.PI * 1.5) this.ta = this.a;
    this.turnRate = step / Math.max(dt, 1e-4);
    this.bank += (clamp(-this.turnRate * 0.32, -1.2, 1.2) - this.bank) * Math.min(1, dt * 7);

    // --- Boost
    if (inp.boost && this.energy >= 30 && this.boostT <= 0) {
      this.boostT = 0.6;
      this.energy -= 30;
      this.inv = Math.max(this.inv, 0.62);
      g.emit('boost');
    }
    // --- Volte-face
    if (inp.flip && this.flipT <= 0 && this.energy >= 20) {
      this.flipT = 0.45;
      this.energy -= 20;
      this.ta = this.a + Math.PI * (this.bank >= 0 ? -1 : 1);
      this.inv = Math.max(this.inv, 0.45);
      g.emit('flip');
    }
    this.boosting = this.boostT > 0;
    const target = this.boosting ? BOOST_SPEED : this.flipT > 0 ? 58 : BASE_SPEED;
    this.v = approach(this.v, target, (this.boosting ? 420 : 110) * dt);

    // --- Dérive : la vitesse rattrape le cap avec un temps de retard
    const k = 1 - Math.exp(-dt * (this.boosting ? 7 : 3.8));
    this.vx += (Math.cos(this.a) * this.v - this.vx) * k;
    this.vy += (Math.sin(this.a) * this.v - this.vy) * k;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z = this.baseZ + Math.sin(this.time * 2.1) * 1.2;

    // --- Collision avec les tours
    const hit = city.hitAt(this.x, this.y, RADIUS, this.baseZ);
    if (hit) {
      this.x += hit.nx * (hit.pen + 0.5);
      this.y += hit.ny * (hit.pen + 0.5);
      const vn = this.vx * hit.nx + this.vy * hit.ny;
      if (vn < 0) {
        this.vx -= 1.7 * vn * hit.nx;
        this.vy -= 1.7 * vn * hit.ny;
      }
      const impact = Math.abs(vn);
      this.v *= 0.55;
      this.a = Math.atan2(this.vy, this.vx);
      this.ta = this.a;
      if (impact > 25) {
        this.damage(5 + impact * 0.08, g, true);
        g.emit('crashwall', { x: this.x - hit.nx * RADIUS, y: this.y - hit.ny * RADIUS, impact });
      }
    } else {
      // --- Frôlement : passer très près d'une tour recharge boost et missiles
      const near = city.nearest(this.x, this.y, this.baseZ, 18);
      if (near < 12) {
        this.grazeT += dt;
        this.energy = Math.min(100, this.energy + 26 * dt);
        this.special = Math.min(100, this.special + 9 * dt);
        if (this.grazeT > 0.12 && this.grazeCd <= 0) {
          g.emit('graze');
          this.grazeCd = 1.4;
        }
      } else this.grazeT = 0;
    }

    // --- Recharges et minuteries
    this.boostT -= dt;
    this.flipT -= dt;
    this.inv -= dt;
    this.grazeCd -= dt;
    this.shieldHit = Math.max(0, this.shieldHit - dt * 3);
    this.calmT += dt;
    this.energy = Math.min(100, this.energy + 8 * dt);
    if (this.calmT > 3) this.shield = Math.min(100, this.shield + 7 * dt);
    this.spin *= 1 - Math.min(1, dt * 6);
  }

  damage(n, g, wall = false) {
    if (this.dead) return false;
    if (this.inv > 0 && !wall) return false;
    this.shield -= n;
    this.shieldHit = 1;
    this.calmT = 0;
    this.inv = Math.max(this.inv, 0.45);
    g.emit('hurt', { n });
    if (this.shield <= 0) {
      this.shield = 0;
      this.dead = true;
      g.emit('dead');
    }
    return true;
  }
}
