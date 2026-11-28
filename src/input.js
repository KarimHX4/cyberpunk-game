// Contrôles : un seul pouce suffit.
//  - glisser à gauche / droite : tourner (relatif, comme un volant)
//  - toucher bref : sauter
//  - glisser vers le bas : glissade
//  - glisser vers le haut : escalade
// Clavier : flèches / ZQSD / WASD, espace pour sauter.
export class Input {
  constructor(el) {
    this.el = el;
    this.sens = 0.0105;
    this.pointers = new Map();
    this.steerPx = 0;
    this.keys = new Set();
    this.events = { jump: false, slide: false, climb: false };
    this.enabled = true;
    this.anyTouch = false;
    this.onGesture = null;

    el.addEventListener('pointerdown', (e) => this.down(e), { passive: false });
    el.addEventListener('pointermove', (e) => this.move(e), { passive: false });
    el.addEventListener('pointerup', (e) => this.up(e), { passive: false });
    el.addEventListener('pointercancel', (e) => this.pointers.delete(e.pointerId));
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
  }

  down(e) {
    e.preventDefault();
    if (e.pointerType === 'touch') this.anyTouch = true;
    try { this.el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    this.pointers.set(e.pointerId, { sx: e.clientX, sy: e.clientY, lx: e.clientX, t0: performance.now(), travel: 0, swiped: false });
  }

  move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    const dx = e.clientX - p.lx;
    p.travel += Math.abs(dx);
    p.lx = e.clientX;
    const vy = e.clientY - p.sy, vx = e.clientX - p.sx;
    // Un geste vertical franc déclenche une action, sinon on tourne
    if (!p.swiped && Math.abs(vy) > 26 && Math.abs(vy) > Math.abs(vx) * 1.25 && performance.now() - p.t0 < 420) {
      p.swiped = true;
      if (vy > 0) this.events.slide = true;
      else this.events.climb = true;
      if (this.onGesture) this.onGesture(vy > 0 ? 'slide' : 'climb');
      return;
    }
    if (!p.swiped || Math.abs(dx) > 0) this.steerPx += dx;
  }

  up(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    const dt = performance.now() - p.t0;
    const moved = Math.hypot(e.clientX - p.sx, e.clientY - p.sy);
    if (!p.swiped && dt < 260 && moved < 16) {
      this.events.jump = true;
      if (this.onGesture) this.onGesture('jump');
    }
  }

  key(e, isDown) {
    const k = e.key.toLowerCase();
    if (isDown) {
      if (this.keys.has(k)) return;
      this.keys.add(k);
      if (k === ' ' || k === 'enter') { this.events.jump = true; e.preventDefault(); }
      if (k === 'arrowdown' || k === 's') { this.events.slide = true; e.preventDefault(); }
      if (k === 'arrowup' || k === 'w' || k === 'z') { this.events.climb = true; e.preventDefault(); }
    } else this.keys.delete(k);
  }

  /** Lit et remet à zéro les entrées de la frame. */
  read(dt) {
    let steer = this.steerPx * this.sens;
    this.steerPx = 0;
    const left = this.keys.has('arrowleft') || this.keys.has('a') || this.keys.has('q');
    const right = this.keys.has('arrowright') || this.keys.has('d');
    if (left) steer -= 2.7 * dt;
    if (right) steer += 2.7 * dt;
    const out = { steer, jump: this.events.jump, slide: this.events.slide, climb: this.events.climb };
    this.events.jump = this.events.slide = this.events.climb = false;
    if (!this.enabled) { out.steer = 0; out.jump = out.slide = out.climb = false; }
    return out;
  }

  clear() {
    this.steerPx = 0;
    this.events.jump = this.events.slide = this.events.climb = false;
  }
}
