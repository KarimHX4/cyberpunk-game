// Physique du coureur : course automatique, sauts, glissades, escalade, chutes.
import { clamp, approach, lerp } from './util.js';

export const GRAV = 170;
export const JUMP_V = 56;
const STEP = 2.6;
const R = 2.2;
const BODY = 12;
const BODY_SLIDE = 5;
const BASE_SPEED = 54;
const FLOW_SPEED = 26;

export class Player {
  constructor() {
    this.tmp = [];
    this.reset(0, 0, 0, 0);
  }

  reset(x, y, z, heading, speed = 0) {
    Object.assign(this, {
      x, y, z, heading, v: speed, vz: 0, grounded: true, ground: null,
      state: 'run', stateT: 0, coyote: 0, jumpBuf: 0, slideBuf: 0, climbBuf: 0,
      slideT: 0, climb: null, peakZ: z, takeoff: null, dist: 0, animT: 0,
      flow: this.flow ? this.flow * 0.5 : 0, safe: [], safeT: 0, wallHit: false, lastWallDiff: 0, time: 0,
      prevX: x, prevY: y,
    });
  }

  bodyH() {
    return this.state === 'slide' || this.state === 'roll' ? BODY_SLIDE : BODY;
  }

  addFlow(k, ev, g) {
    this.flow = clamp(this.flow + k, 0, 1);
    if (k > 0 && ev) g.emit('flow', { k, label: ev });
  }

  update(dt, inp, city, g) {
    this.time += dt;
    this.prevX = this.x;
    this.prevY = this.y;
    const canSteer = this.state !== 'stun';
    if (canSteer) this.heading += inp.steer;
    if (inp.jump) this.jumpBuf = 0.16;
    if (inp.slide) this.slideBuf = 0.22;
    if (inp.climb) this.climbBuf = 0.4;
    this.jumpBuf -= dt;
    this.slideBuf -= dt;
    this.climbBuf -= dt;
    this.coyote -= dt;
    this.stateT -= dt;
    this.flow = clamp(this.flow - dt * 0.035, 0, 1);

    // --- Escalade en cours : animation scriptée
    if (this.state === 'climb') {
      const c = this.climb;
      c.t += dt;
      const k = clamp(c.t / c.dur, 0, 1);
      this.z = lerp(c.z0, c.z1 + 0.4, 1 - (1 - k) * (1 - k));
      if (k >= 1) {
        const fx = Math.cos(this.heading), fy = Math.sin(this.heading);
        this.x += fx * (R + 2.5);
        this.y += fy * (R + 2.5);
        const s = city.surfaceBelow(this.x, this.y, this.z + 0.5);
        if (s && s.z1 >= c.z1 - 0.5) {
          this.z = s.z1;
          this.grounded = true;
          this.ground = s;
          this.state = 'run';
          this.peakZ = this.z;
        } else {
          this.grounded = false;
          this.vz = 0;
          this.state = 'air';
          this.peakZ = this.z;
        }
        g.emit('land', { h: 0, soft: true });
      }
      return;
    }

    // --- Vitesse cible
    const vmax = BASE_SPEED + FLOW_SPEED * this.flow;
    if (this.state === 'stun') {
      this.v = approach(this.v, 0, 200 * dt);
      if (this.stateT <= 0) this.state = 'run';
    } else if (this.grounded) {
      const acc = this.state === 'stumble' ? 30 : this.v < 30 ? 70 : 38;
      if (this.state === 'slide') this.v = approach(this.v, vmax * 0.92, (this.v < 25 ? 45 : 10) * dt);
      else this.v = approach(this.v, vmax, acc * dt);
      if (this.state === 'stumble' && this.stateT <= 0) this.state = 'run';
      if (this.state === 'roll' && this.stateT <= 0) this.state = 'run';
    }

    // --- Saut (avec temps de grâce après avoir quitté un bord)
    if (this.jumpBuf > 0 && (this.grounded || this.coyote > 0) && this.state !== 'stun') {
      this.vz = JUMP_V;
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuf = 0;
      this.takeoff = this.ground;
      this.peakZ = this.z;
      if (this.state === 'slide') this.v += 4;
      this.state = 'air';
      g.emit('jump');
    }
    // --- Glissade
    if (this.slideBuf > 0 && this.grounded && (this.state === 'run' || this.state === 'stumble')) {
      this.state = 'slide';
      this.slideT = 0.62;
      this.slideBuf = 0;
      this.v = Math.min(this.v + 9, vmax + 10);
      g.emit('slide');
    }
    if (this.state === 'slide') {
      this.slideT -= dt;
      if (this.slideT <= 0) {
        // On ne se relève pas sous un obstacle bas
        const over = city.blockers(this.x, this.y, R, this.z, this.z + BODY, STEP, this.tmp);
        if (over.length === 0) this.state = this.grounded ? 'run' : 'air';
        else this.slideT = 0.05;
      }
    }

    // --- Déplacement horizontal par sous-pas (collisions murales)
    this.wallHit = false;
    const fx = Math.cos(this.heading), fy = Math.sin(this.heading);
    const dist = this.v * dt;
    const steps = Math.max(1, Math.ceil(dist / 1.4));
    for (let i = 0; i < steps && this.state !== 'climb'; i++) {
      this.moveAxis(fx * (dist / steps), 0, city, g);
      if (this.state === 'climb') break;
      this.moveAxis(0, fy * (dist / steps), city, g);
    }
    this.dist += dist;
    if (this.state === 'climb') return;

    // --- Vertical
    if (!this.grounded) {
      const prevZ = this.z;
      this.vz -= GRAV * dt;
      this.z += this.vz * dt;
      this.peakZ = Math.max(this.peakZ, this.z);
      if (this.vz <= 0) {
        const s = city.surfaceBelow(this.x, this.y, prevZ + 0.6);
        if (s && this.z <= s.z1) this.land(s, g);
      }
    } else {
      const s = city.surfaceBelow(this.x, this.y, this.z + STEP);
      if (!s || s.z1 < this.z - 0.6) {
        this.grounded = false;
        this.coyote = 0.13;
        this.vz = 0;
        this.peakZ = this.z;
        this.takeoff = this.ground;
        if (this.state !== 'slide') this.state = 'air';
      } else {
        this.z = s.z1;
        this.ground = s;
      }
    }

    // --- Lasers
    for (const L of city.lasers) {
      if (Math.abs(L.b.cx - this.x) > L.b.w / 2 + 6 || Math.abs(L.b.cy - this.y) > L.b.d / 2 + 6) continue;
      const vert = L.ax === L.bx;
      const a = vert ? this.prevX - L.ax : this.prevY - L.ay;
      const b = vert ? this.x - L.ax : this.y - L.ay;
      if (a === 0 || Math.sign(a) === Math.sign(b)) continue;
      const along = vert ? this.y : this.x;
      const lo = vert ? Math.min(L.ay, L.by) : Math.min(L.ax, L.bx), hi = vert ? Math.max(L.ay, L.by) : Math.max(L.ax, L.bx);
      if (along < lo || along > hi) continue;
      const head = this.z + this.bodyH();
      if (head > L.z && this.z < L.z + 1.2) {
        this.state = 'stumble';
        this.stateT = 0.45;
        this.v *= 0.25;
        this.addFlow(-0.35, null, g);
        g.emit('zap', { x: this.x, y: this.y, z: L.z });
      } else if (Math.abs(this.z - L.b.h) < 14) {
        this.addFlow(0.09, this.state === 'slide' ? 'GLISSADE' : 'SAUT LASER', g);
        g.emit('dodge');
      }
    }

    // --- Points de réapparition sûrs
    this.safeT -= dt;
    if (this.grounded && this.ground && this.ground.kind === 'bld' && this.safeT <= 0) {
      if (city.edgeDist(this.ground, this.x, this.y) > 5) {
        this.safe.push({ x: this.x, y: this.y, z: this.z, h: this.heading, t: this.time });
        if (this.safe.length > 24) this.safe.shift();
      }
      this.safeT = 0.2;
    }

    // --- Animation
    this.animT += dt;
  }

  land(s, g) {
    const fall = this.peakZ - s.z1;
    this.z = s.z1;
    this.vz = 0;
    this.grounded = true;
    this.ground = s;
    const wasSlide = this.state === 'slide';
    if (fall > 90) {
      this.state = 'stun';
      this.stateT = 0.55;
      this.v *= 0.2;
      this.addFlow(-0.3, null, g);
      g.emit('hardland', { h: fall });
    } else if (fall > 28) {
      const perfect = this.slideBuf > 0 || wasSlide;
      this.state = 'roll';
      this.stateT = 0.34;
      if (perfect) this.addFlow(0.1, 'ROULADE PARFAITE', g);
      else this.v *= 0.86;
      this.slideBuf = 0;
      g.emit('roll', { h: fall, perfect });
    } else {
      this.state = wasSlide && this.slideT > 0 ? 'slide' : 'run';
      g.emit('land', { h: fall });
    }
    const tb = this.takeoff && (this.takeoff.b || this.takeoff);
    const nb = s.b || s;
    if (tb && nb && tb !== nb && s.kind !== 'prop') this.addFlow(0.08, 'SAUT', g);
    this.takeoff = null;
    if (this.jumpBuf > 0 && this.state !== 'stun') {
      // Saut enchaîné à la réception
      this.vz = JUMP_V;
      this.grounded = false;
      this.jumpBuf = 0;
      this.takeoff = s;
      this.peakZ = this.z;
      this.state = 'air';
      g.emit('jump');
    }
  }

  moveAxis(dx, dy, city, g) {
    const nx = this.x + dx, ny = this.y + dy;
    const step = this.grounded ? STEP : 1.2;
    const bl = city.blockers(nx, ny, R, this.z, this.z + this.bodyH(), step, this.tmp);
    if (bl.length === 0) {
      this.x = nx;
      this.y = ny;
      return;
    }
    // Petite marche franchissable en l'air : on se hisse
    let worst = bl[0];
    for (const s of bl) if (s.z1 > worst.z1) worst = s;
    if (!this.grounded && worst.z1 - this.z <= STEP && this.vz < 30 && worst.z0 <= this.z + 1 && worst.climb) {
      // Rebord juste sous les pieds : on se hisse dessus
      this.startClimb(worst, worst.z1 - this.z, g, true);
      return;
    }
    if (!this.wallHit) this.hitWall(worst, dx, dy, g);
    this.wallHit = true;
  }

  hitWall(s, dx, dy, g) {
    const diff = s.z1 - this.z;
    this.lastWallDiff = diff;
    const climbable = s.climb && s.z0 <= this.z + 1;
    if (this.grounded) {
      if (climbable && diff <= 10 && this.state !== 'slide') {
        // Franchissement automatique des obstacles bas, façon parkour
        return this.startClimb(s, diff, g, true);
      }
      if (climbable && diff <= 26 && (this.climbBuf > 0 || this.jumpBuf > 0)) return this.startClimb(s, diff, g);
      if (this.v > 22) {
        this.state = 'stumble';
        this.stateT = 0.32;
        this.addFlow(-0.25, null, g);
        g.emit('bump', { diff, climbable: climbable && diff <= 26 });
      } else g.emit('blocked', { diff, climbable: climbable && diff <= 26 });
      this.v = Math.min(this.v * 0.15, 6);
      return;
    }
    // En l'air : on s'agrippe au rebord s'il est à portée
    if (climbable && diff <= 24 && diff > 0) return this.startClimb(s, diff, g);
    this.v *= 0.3;
    this.x -= Math.sign(dx) * 0.6;
    this.y -= Math.sign(dy) * 0.6;
    g.emit('bump', { diff, air: true });
  }

  startClimb(s, diff, g, vault = false) {
    this.state = 'climb';
    this.climb = { t: 0, dur: vault ? 0.09 + diff * 0.012 : 0.16 + diff * 0.013, z0: this.z, z1: s.z1, vault };
    this.v = vault ? this.v * 0.96 : Math.max(this.v * 0.75, 26);
    this.grounded = false;
    this.vz = 0;
    this.climbBuf = 0;
    if (!vault) this.jumpBuf = 0;
    this.takeoff = null;
    if (vault) {
      this.addFlow(0.04, 'VAULT', g);
      g.emit('vault');
    } else {
      this.addFlow(0.1, 'ESCALADE', g);
      g.emit('climb', { diff });
    }
  }

  /** Clé d'animation pour le rendu. */
  pose() {
    if (this.state === 'slide' || this.state === 'roll') return 'slide';
    if (this.state === 'climb') return this.climb && this.climb.vault ? 'air' : 'climb';
    if (!this.grounded) return 'air';
    if (this.v < 3) return 'idle';
    return 'run';
  }
}
