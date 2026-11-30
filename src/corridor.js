// Le couloir : une avenue sans fin entre deux murs de tours, générée par tronçons.
// Tout est exprimé en coordonnées « couloir » : u = décalage latéral par rapport à
// l'axe de l'avenue, y = distance parcourue, z = altitude. Le rendu courbe l'axe
// (center(y)) pour donner des virages sans compliquer la physique.
import { RNG } from './rng.js';
import { makeCanvas } from './stack.js';
import { hex, shade, mix, rgb, hash3 } from './util.js';

export const HW = 90; // demi-largeur jusqu'aux façades
export const PLAY_U = 48; // débattement latéral du vaisseau
export const Z_MIN = -26;
export const Z_MAX = 30;
export const STREET = -240; // niveau de la rue, tout en bas du canyon
export const TEX = 1.5; // unités monde par texel de façade
export const TEX_W = 192;
export const TEX_H = 420;

export class Corridor {
  constructor(D, seed) {
    this.D = D;
    this.seed = seed;
    const r = new RNG(seed);
    // Deux sinusoïdes lentes pour les virages de l'avenue
    this.a1 = 70 + r.range(0, 40);
    this.l1 = 700 + r.range(0, 300);
    this.p1 = r.range(0, 6);
    this.a2 = 25 + r.range(0, 20);
    this.l2 = 260 + r.range(0, 120);
    this.p2 = r.range(0, 6);
    this.tex = makeFacades(D, new RNG(seed ^ 0x5eed));
    this.buildings = [];
    this.sides = [
      { s: -1, y: -300, rng: new RNG(seed * 7 + 1) },
      { s: 1, y: -300, rng: new RNG(seed * 7 + 2) },
    ];
    this.cars = [];
    this.carRng = new RNG(seed * 13 + 5);
    this.cables = [];
    this.cableRng = new RNG(seed * 17 + 3);
    this.cableY = 0;
  }

  center(y) {
    return this.a1 * Math.sin(y / this.l1 + this.p1) + this.a2 * Math.sin(y / this.l2 + this.p2);
  }
  slope(y) {
    return (this.a1 / this.l1) * Math.cos(y / this.l1 + this.p1) + (this.a2 / this.l2) * Math.cos(y / this.l2 + this.p2);
  }

  /** Génère les tours jusqu'à yMax et oublie celles qui sont loin derrière. */
  update(yMin, yMax, dt, camY) {
    for (const S of this.sides) {
      while (S.y < yMax) this.addBuilding(S);
    }
    if (this.buildings.length && this.buildings[0].y1 < yMin) this.buildings = this.buildings.filter((b) => b.y1 >= yMin);
    // Câbles et passerelles décoratives très haut / très bas (hors zone de vol)
    while (this.cableY < yMax) {
      const R = this.cableRng;
      this.cableY += R.range(90, 260);
      const up = R.chance(0.5);
      this.cables.push({ y: this.cableY, z: up ? R.range(55, 140) : R.range(-200, -60), sag: R.range(4, 16), col: R.pick(this.D.neon), lit: R.chance(0.35) });
    }
    if (this.cables.length && this.cables[0].y < yMin) this.cables = this.cables.filter((c) => c.y >= yMin);
    this.updateCars(dt, camY);
  }

  addBuilding(S) {
    const R = S.rng, D = this.D;
    const len = R.range(50, 170);
    const low = R.chance(0.24);
    const b = {
      side: S.s,
      y0: S.y,
      y1: S.y + len,
      uIn: HW + R.range(0, 12),
      depth: 140,
      zTop: low ? R.range(-150, 5) : R.range(55, 280),
      tex: R.int(0, this.tex.length - 1),
      texU: 0,
      roof: hex(D.roof),
      trim: hex(R.pick(D.neon)),
      low,
    };
    b.texU = R.range(0, Math.max(0, TEX_W - len / TEX - 1));
    b.frontU = R.range(0, Math.max(0, TEX_W - b.depth / TEX - 1));
    this.buildings.push(b);
    let gap = 0;
    if (R.chance(0.35)) gap = R.range(18, 45);
    if (R.chance(0.1)) gap = R.range(70, 110); // grande rue transversale
    S.y += len + gap;
  }

  updateCars(dt, camY) {
    const R = this.carRng, D = this.D;
    const want = 22;
    for (const c of this.cars) c.y += c.v * dt;
    this.cars = this.cars.filter((c) => c.y > camY - 30 && c.y < camY + 1100);
    while (this.cars.length < want) {
      const lane = R.int(0, 5);
      const z = [-185, -130, -80, 62, 92, 124][lane];
      const dir = R.chance(0.5) ? 1 : -1;
      const u = (R.range(10, 58)) * (dir > 0 ? 1 : -1) * (R.chance(0.5) ? 1 : -1);
      this.cars.push({
        u, z,
        y: camY + R.range(this.cars.length < 8 ? 60 : 500, 1050),
        v: dir * R.range(30, 80) + (dir > 0 ? 0 : 0),
        dir,
        variant: R.chance(0.12) ? 10 : R.int(0, 4),
        neon: hex(R.pick(D.neon)),
      });
    }
  }
}

// ------------------------------------------------------------- Textures de façade
function makeFacades(D, R) {
  const out = [];
  const walls = D.walls.map(hex), neons = D.neon.map(hex), wins = D.window.map(hex), holos = D.holo.map(hex);
  for (let v = 0; v < 6; v++) {
    const c = makeCanvas(TEX_W, TEX_H);
    const x = c.getContext('2d');
    const base = walls[v % walls.length];
    x.fillStyle = rgb(shade(base, 0.9));
    x.fillRect(0, 0, TEX_W, TEX_H);
    // Panneaux verticaux
    for (let px = 0; px < TEX_W; px += 16 + (v % 3) * 4) {
      x.fillStyle = rgb(shade(base, 1.25));
      x.fillRect(px, 0, 1, TEX_H);
    }
    // Fenêtres
    const rowH = 4 + (v % 2), colW = 3 + (v % 3 === 2 ? 1 : 0);
    const litP = 0.22 + R.range(0, 0.2);
    const glass = shade(base, 0.55);
    for (let ry = 6; ry < TEX_H - 4; ry += rowH) {
      const darkFloor = R.chance(0.12);
      const floorCol = R.pick(wins);
      for (let rx = 2; rx < TEX_W - 2; rx += colW) {
        if ((rx % (16 + (v % 3) * 4)) < 1) continue;
        let col = glass;
        if (!darkFloor && R.chance(litP)) col = R.chance(0.7) ? floorCol : R.pick(wins);
        x.fillStyle = rgb(col);
        x.fillRect(rx, ry, colW - 1, rowH - 2);
      }
    }
    // Bandes néon horizontales
    if (v % 3 === 0) {
      const n = neons[v % neons.length];
      for (let ry = 30 + R.int(0, 20); ry < TEX_H; ry += 46 + R.int(0, 30)) {
        x.fillStyle = rgb(n);
        x.fillRect(0, ry, TEX_W, 1);
        x.fillStyle = rgb(shade(n, 0.35));
        x.fillRect(0, ry + 1, TEX_W, 1);
      }
    }
    // Panneaux publicitaires holographiques
    const ads = 1 + (v % 2);
    for (let k = 0; k < ads; k++) {
      const w = R.int(36, 70), h = R.int(24, 44);
      const ax = R.int(4, TEX_W - w - 4), ay = R.int(20, 200);
      const hc = R.pick(holos);
      const g = x.createLinearGradient(ax, ay, ax, ay + h);
      g.addColorStop(0, rgb(shade(hc, 1.1)));
      g.addColorStop(1, rgb(shade(hc, 0.35)));
      x.fillStyle = rgb(shade(base, 0.3));
      x.fillRect(ax - 1, ay - 1, w + 2, h + 2);
      x.fillStyle = g;
      x.fillRect(ax, ay, w, h);
      x.fillStyle = 'rgba(255,255,255,0.85)';
      const motif = R.int(0, 2);
      if (motif === 0) {
        x.beginPath();
        x.arc(ax + w * 0.3, ay + h * 0.5, h * 0.3, 0, Math.PI * 2);
        x.fill();
        x.fillRect(ax + w * 0.55, ay + h * 0.3, w * 0.35, 2);
        x.fillRect(ax + w * 0.55, ay + h * 0.55, w * 0.25, 2);
      } else if (motif === 1) {
        for (let k2 = 0; k2 < 4; k2++) x.fillRect(ax + 3 + k2 * (w / 4), ay + h - 4 - (k2 * 3 + 4), w / 4 - 3, k2 * 3 + 4);
      } else {
        for (let gy = 0; gy < 3; gy++) for (let gx = 0; gx < 4; gx++) if (hash3(gx, gy, v * 10 + k) > 0.4) x.fillRect(ax + 4 + gx * (w / 4.4), ay + 4 + gy * (h / 3.2), w / 6, h / 5);
      }
    }
    // Enseignes verticales façon kanji
    const signs = 1 + R.int(0, 2);
    for (let k = 0; k < signs; k++) {
      const sw = 8, sh = R.int(48, 96);
      const sx = R.int(4, TEX_W - sw - 4), sy = R.int(10, 260);
      const n = R.pick(neons);
      x.fillStyle = rgb(shade(n, 0.18));
      x.fillRect(sx, sy, sw, sh);
      x.fillStyle = rgb(n);
      x.fillRect(sx, sy, sw, 1);
      x.fillRect(sx, sy + sh - 1, sw, 1);
      for (let gy = sy + 3; gy < sy + sh - 6; gy += 8) {
        for (let py = 0; py < 6; py++) for (let px = 0; px < 6; px++) {
          if (hash3(px + sx, py + gy, v) > 0.52) {
            x.fillStyle = rgb(mix(n, [255, 255, 255], 0.35));
            x.fillRect(sx + 1 + px, gy + py, 1, 1);
          }
        }
      }
    }
    // Corniche et liseré du toit
    x.fillStyle = rgb(shade(base, 1.5));
    x.fillRect(0, 0, TEX_W, 3);
    x.fillStyle = rgb(neons[(v + 1) % neons.length]);
    x.fillRect(0, 3, TEX_W, 1);
    out.push(c);
  }
  return out;
}
