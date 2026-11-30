// Contrôles : un seul pouce suffit.
//  - glisser n'importe où : le vaisseau suit le doigt (déplacement relatif, gauche/droite/haut/bas)
//  - toucher bref : tonneau (invulnérable, renvoie les tirs)
//  - bouton MISSILES (ou deux doigts) quand la jauge est pleine
// Sur PC : flèches / ZQSD / WASD pour bouger, espace pour le tonneau, clic pour les missiles
// (cliquer-glisser déplace aussi le vaisseau).
export class Input {
  constructor(el) {
    this.el = el;
    this.sens = 0.3;
    this.pointers = new Map();
    this.du = 0;
    this.dz = 0;
    this.keys = new Set();
    this.events = { roll: false, missile: false };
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
    this.pointers.set(e.pointerId, { sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, t0: performance.now() });
    if (this.pointers.size === 2) {
      this.events.missile = true;
      if (this.onGesture) this.onGesture('missile');
    }
  }

  move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    // Seul le premier doigt pilote
    if (this.pointers.keys().next().value !== e.pointerId) return;
    this.du += e.clientX - p.lx;
    this.dz -= e.clientY - p.ly;
    p.lx = e.clientX;
    p.ly = e.clientY;
  }

  up(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    const dt = performance.now() - p.t0;
    const moved = Math.hypot(e.clientX - p.sx, e.clientY - p.sy);
    if (dt < 230 && moved < 14 && this.pointers.size === 0) {
      const kind = e.pointerType === 'mouse' ? 'missile' : 'roll';
      this.events[kind] = true;
      if (this.onGesture) this.onGesture(kind);
    }
  }

  key(e, isDown) {
    const k = e.key.toLowerCase();
    if (isDown) {
      if (this.keys.has(k)) return;
      this.keys.add(k);
      if (k === ' ' || k === 'enter') { this.events.roll = true; e.preventDefault(); }
      if (k.startsWith('arrow')) e.preventDefault();
    } else this.keys.delete(k);
  }

  /** Lit et remet à zéro les entrées de la frame (déplacements en unités monde). */
  read(dt) {
    let mu = this.du * this.sens, mz = this.dz * this.sens;
    this.du = this.dz = 0;
    const K = this.keys, sp = 75 * dt;
    if (K.has('arrowleft') || K.has('a') || K.has('q')) mu -= sp;
    if (K.has('arrowright') || K.has('d')) mu += sp;
    if (K.has('arrowup') || K.has('w') || K.has('z')) mz += sp;
    if (K.has('arrowdown') || K.has('s')) mz -= sp;
    const out = { mu, mz, roll: this.events.roll, missile: this.events.missile };
    this.events.roll = this.events.missile = false;
    if (!this.enabled) { out.mu = out.mz = 0; out.roll = out.missile = false; }
    return out;
  }

  clear() {
    this.du = this.dz = 0;
    this.events.roll = this.events.missile = false;
  }
}
