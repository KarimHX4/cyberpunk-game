// Le spinner du joueur : il avance seul dans l'avenue, le pouce le déplace
// latéralement et en altitude. Toucher = tonneau (invulnérable un instant).
import { clamp, lerp, approach, TAU } from './util.js';
import { PLAY_U, Z_MIN, Z_MAX } from './corridor.js';

export const SPEED = 92;
export const ROLL_TIME = 0.55;
export const ROLL_COST = 30;
export const HIT_U = 4.4; // demi-envergure pour les collisions
export const HIT_Z = 2.4;

export class Ship {
  constructor() {
    this.reset(0);
  }

  reset(y = 0, stats = null) {
    this.stats = stats || { hullMax: 100, regenMul: 1, rollCost: ROLL_COST, shield: 0, shieldCd: 0 };
    this.hullMax = this.stats.hullMax;
    this.shield = this.stats.shield ? 1 : 0;
    this.shieldT = 0;
    this.speedMul = 1;
    this.u = 0;
    this.z = 0;
    this.y = y;
    this.tu = 0;
    this.tz = 0;
    this.vu = 0;
    this.vz = 0;
    this.v = SPEED;
    this.hull = this.hullMax;
    this.energy = 100;
    this.special = 0;
    this.inv = 0;
    this.roll = 0;
    this.rollDir = 1;
    this.rolling = false;
    this.spin = 0;
    this.bank = 0;
    this.pitch = 0;
    this.dead = false;
    this.gone = false;
    this.deadT = 0;
  }

  update(dt, inp, M) {
    if (this.dead) {
      this.deadT += dt;
      this.v = approach(this.v, 50, 60 * dt);
      this.y += this.v * dt;
      this.z -= 26 * dt * Math.min(1, this.deadT * 2);
      this.spin += dt * 9;
      return;
    }
    this.tu = clamp(this.tu + inp.mu, -PLAY_U, PLAY_U);
    this.tz = clamp(this.tz + inp.mz, Z_MIN, Z_MAX);
    const k = 1 - Math.exp(-dt * 13);
    const max = 160 * dt;
    const du = clamp((this.tu - this.u) * k, -max, max);
    const dz = clamp((this.tz - this.z) * k, -max, max);
    this.u += du;
    this.z += dz;
    this.vu = dt > 0 ? du / dt : 0;
    this.vz = dt > 0 ? dz / dt : 0;
    // Inclinaison visuelle
    this.bank = lerp(this.bank, clamp(this.vu * 0.012, -0.85, 0.85), Math.min(1, dt * 10));
    this.pitch = lerp(this.pitch, clamp(this.vz * 0.01, -0.4, 0.4), Math.min(1, dt * 10));
    this.yawV = lerp(this.yawV || 0, clamp(this.vu * 0.003, -0.25, 0.25), Math.min(1, dt * 8));

    // Tonneau : esquive invulnérable
    const cost = this.stats.rollCost;
    if (inp.roll && this.roll <= 0 && this.energy >= cost) {
      this.energy -= cost;
      this.roll = ROLL_TIME;
      this.rollDir = this.vu < -5 ? -1 : 1;
      this.inv = Math.max(this.inv, ROLL_TIME);
      M.emit('roll');
    } else if (inp.roll && this.roll <= 0) M.emit('noenergy');
    if (this.roll > 0) {
      this.roll -= dt;
      this.spin = this.rollDir * TAU * (1 - Math.max(0, this.roll) / ROLL_TIME);
      if (this.roll <= 0) this.spin = 0;
    }
    this.rolling = this.roll > 0;
    this.energy = Math.min(100, this.energy + 9 * dt * this.stats.regenMul);
    // Bouclier : se recharge après avoir encaissé un coup
    if (this.stats.shield && !this.shield) {
      this.shieldT -= dt;
      if (this.shieldT <= 0) {
        this.shield = 1;
        M.emit('shieldUp');
      }
    }
    const base = SPEED * this.speedMul;
    this.v = approach(this.v, this.rolling ? base * 1.3 : base, 140 * dt);
    this.y += this.v * dt;
    this.inv = Math.max(0, this.inv - dt);
  }

  damage(n, M, kind = 'hit') {
    if (this.inv > 0 || this.dead) return false;
    if (this.shield) {
      this.shield = 0;
      this.shieldT = this.stats.shieldCd;
      this.inv = 0.75;
      M.emit('shieldHit', { kind });
      return false;
    }
    this.hull = Math.max(0, this.hull - n);
    this.inv = 0.75;
    M.onHurt(n, kind);
    if (this.hull <= 0) {
      this.dead = true;
      this.deadT = 0;
      M.emit('dead');
    }
    return true;
  }
}
