// Génération procédurale de la ville : immeubles, passerelles, accessoires,
// lasers, enseignes, sol, circulation aérienne, hologrammes et contrats.
import { RNG, Noise2 } from './rng.js';
import { makeCanvas } from './stack.js';
import { propModel, PROP_DIMS } from './models.js';
import { hex, mix, shade, rgb, clamp, lerp, smooth, hash3 } from './util.js';

class SpatialHash {
  constructor(size, cs) {
    this.cs = cs;
    this.n = Math.ceil(size / cs) + 1;
    this.cells = Array.from({ length: this.n * this.n }, () => []);
    this.stamp = 1;
    this.out = [];
  }
  idx(v) {
    return clamp(Math.floor(v / this.cs), 0, this.n - 1);
  }
  insert(o) {
    for (let j = this.idx(o.y0); j <= this.idx(o.y1); j++)
      for (let i = this.idx(o.x0); i <= this.idx(o.x1); i++) this.cells[j * this.n + i].push(o);
  }
  query(x0, y0, x1, y1) {
    const out = this.out;
    out.length = 0;
    const st = ++this.stamp;
    for (let j = this.idx(y0); j <= this.idx(y1); j++)
      for (let i = this.idx(x0); i <= this.idx(x1); i++) {
        const c = this.cells[j * this.n + i];
        for (let k = 0; k < c.length; k++) {
          const o = c[k];
          if (o._s !== st) {
            o._s = st;
            out.push(o);
          }
        }
      }
    return out;
  }
}

// Saut faisable : bord à bord jusqu'à 25, mais coin à coin seulement jusqu'à 14.
const jumpable = (a, b) => {
  const dx = Math.max(0, b.x0 - a.x1, a.x0 - b.x1), dy = Math.max(0, b.y0 - a.y1, a.y0 - b.y1);
  return dx > 0 && dy > 0 ? Math.hypot(dx, dy) <= 14 : Math.max(dx, dy) <= 25;
};
const rectGap = (a, b) =>
  Math.hypot(Math.max(0, b.x0 - a.x1, a.x0 - b.x1), Math.max(0, b.y0 - a.y1, a.y0 - b.y1));

export class City {
  constructor(D) {
    this.D = D;
    const rng = new RNG(D.seed);
    const noise = new Noise2(new RNG(D.seed * 7 + 3), 16);
    const G = D.grid, C = D.cell, OFF = C;
    this.G = G;
    this.C = C;
    this.OFF = OFF;
    this.size = (G + 2) * C;
    this.buildings = [];
    this.solids = [];
    this.catwalks = [];
    this.lasers = [];
    this.props = [];
    this.hash = new SpatialHash(this.size, 32);
    const cellB = new Array(G * G).fill(null);

    const addB = (x0, y0, x1, y1, h, tower, ring = false) => {
      x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1); h = Math.round(h);
      const b = {
        id: this.buildings.length, x0, y0, x1, y1, w: x1 - x0, d: y1 - y0,
        cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, h, tower, ring,
        variant: rng.int(0, 2), neon: rng.pick(D.neon), lit: rng.range(0.18, 0.55),
        band: rng.chance(tower ? 0.6 : 0.28), corner: rng.chance(tower ? 0.7 : 0.3),
        props: [], decor: [], lasers: [], glows: [],
      };
      b.rad = Math.hypot(b.w, b.d) / 2;
      if (tower) b.lit *= 0.6;
      b.neonRGB = hex(b.neon);
      this.buildings.push(b);
      const s = { x0, y0, x1, y1, z0: 0, z1: h, climb: !tower, kind: 'bld', b };
      b.solid = s;
      this.solids.push(s);
      return b;
    };

    // --- Grille de pâtés de maisons
    for (let j = 0; j < G; j++) {
      for (let i = 0; i < G; i++) {
        const x = OFF + i * C, y = OFF + j * C;
        const l = rng.range(D.gapMin / 2, D.gapMax / 2), r = rng.range(D.gapMin / 2, D.gapMax / 2);
        const t = rng.range(D.gapMin / 2, D.gapMax / 2), bt = rng.range(D.gapMin / 2, D.gapMax / 2);
        const x0 = x + l, x1 = x + C - r, y0 = y + t, y1 = y + C - bt;
        const h = D.hMin + (D.hMax - D.hMin) * noise.at(i * 0.34, j * 0.34) + rng.range(-5, 5);
        const nearCenter = Math.abs(i - G / 2) < 1.5 && Math.abs(j - G / 2) < 1.5;
        if (!nearCenter && rng.chance(D.towerChance)) {
          // Tours qui dépassent l'altitude de vol : ce sont les obstacles du ciel
          const m = rng.range(3, 12);
          addB(x0 + m, y0 + m, x1 - m, y1 - m, rng.int(D.cruise + 18, D.cruise + 48), true);
          continue;
        }
        if (rng.chance(D.splitChance) && x1 - x0 > 40 && y1 - y0 > 40) {
          const g = rng.int(6, 13);
          const h2 = clamp(h + rng.int(-16, 16), D.hMin - 4, D.hMax + 10);
          if (rng.chance(0.5)) {
            const sx = lerp(x0, x1, rng.range(0.38, 0.62));
            addB(x0, y0, sx - g / 2, y1, h, false);
            addB(sx + g / 2, y0, x1, y1, h2, false);
          } else {
            const sy = lerp(y0, y1, rng.range(0.38, 0.62));
            addB(x0, y0, x1, sy - g / 2, h, false);
            addB(x0, sy + g / 2, x1, y1, h2, false);
          }
        } else {
          cellB[j * G + i] = addB(x0, y0, x1, y1, h, false);
        }
      }
    }
    // --- Couronne de tours infranchissables qui ferme la carte
    for (let j = -1; j <= G; j++) {
      for (let i = -1; i <= G; i++) {
        if (i >= 0 && j >= 0 && i < G && j < G) continue;
        const x = OFF + i * C, y = OFF + j * C, m = rng.range(5, 12);
        addB(x + m, y + m, x + C - m, y + C - m, rng.int(D.cruise + 40, D.cruise + 70), true, true);
      }
    }

    // --- Passerelles entre toits de hauteur voisine
    const tryCat = (A, B, horiz) => {
      if (!A || !B || A.tower || B.tower || Math.abs(A.h - B.h) > 8 || !rng.chance(D.catwalkChance)) return;
      const z1 = Math.min(A.h, B.h);
      if (horiz) {
        const gap = B.x0 - A.x1, o0 = Math.max(A.y0, B.y0), o1 = Math.min(A.y1, B.y1);
        if (gap < 11 || o1 - o0 < 14) return;
        const yc = Math.round(lerp(o0 + 5, o1 - 5, rng.next()));
        this.addCatwalk(A.x1, yc - 4, B.x0, yc + 4, z1, true);
      } else {
        const gap = B.y0 - A.y1, o0 = Math.max(A.x0, B.x0), o1 = Math.min(A.x1, B.x1);
        if (gap < 11 || o1 - o0 < 14) return;
        const xc = Math.round(lerp(o0 + 5, o1 - 5, rng.next()));
        this.addCatwalk(xc - 4, A.y1, xc + 4, B.y0, z1, false);
      }
    };
    for (let j = 0; j < G; j++)
      for (let i = 0; i < G; i++) {
        if (i + 1 < G) tryCat(cellB[j * G + i], cellB[j * G + i + 1], true);
        if (j + 1 < G) tryCat(cellB[j * G + i], cellB[(j + 1) * G + i], false);
      }

    for (const s of this.solids) this.hash.insert(s);

    // --- Points de passage dans le ciel : les carrefours (jamais dans un immeuble)
    this.cruise = D.cruise;
    this.spots = [];
    for (let j = 0; j <= G; j++)
      for (let i = 0; i <= G; i++) {
        const x = OFF + i * C, y = OFF + j * C;
        if (this.freeAt(x, y, 14)) this.spots.push({ x, y, i, j });
      }
    const inZone = () => false;

    // --- Accessoires, enseignes, art des façades
    for (const b of this.buildings) {
      if (b.tower) continue;
      // Accessoires
      const n = Math.floor(((b.w * b.d) / 650) * D.propDensity + rng.next());
      for (let k = 0; k < n; k++) {
        const type = rng.weighted({ ac: 4, vent: 3, tank: 1, antenna: 0.9, dish: 1, crates: 2.2, sign: 0.9 });
        const [fw0, fd0] = PROP_DIMS[type];
        const rot = rng.int(0, 3);
        const fw = rot % 2 ? fd0 : fw0, fd = rot % 2 ? fw0 : fd0;
        if (fw > b.w - 4 || fd > b.d - 4) continue;
        let px, py;
        if (type === 'sign' && b.props.some((q) => q.type === 'sign')) continue;
        if (type === 'sign') {
          // Les panneaux se posent au bord du toit
          const side = rot % 2;
          if (side === 0) {
            if (fw > b.w - 16) continue;
            px = rng.range(b.x0 + 8 + fw / 2, b.x1 - 8 - fw / 2);
            py = rng.chance(0.5) ? b.y0 + 1 + fd / 2 : b.y1 - 1 - fd / 2;
          } else {
            if (fd > b.d - 16) continue;
            py = rng.range(b.y0 + 8 + fd / 2, b.y1 - 8 - fd / 2);
            px = rng.chance(0.5) ? b.x0 + 1 + fw / 2 : b.x1 - 1 - fw / 2;
          }
        } else {
          px = rng.range(b.x0 + 2 + fw / 2, b.x1 - 2 - fw / 2);
          py = rng.range(b.y0 + 2 + fd / 2, b.y1 - 2 - fd / 2);
        }
        px = Math.round(px);
        py = Math.round(py);
        const x0 = px - fw / 2, y0 = py - fd / 2, x1 = px + fw / 2, y1 = py + fd / 2;
        if (inZone(x0, y0, x1, y1)) continue;
        if (b.props.some((p) => !(x1 + 4 < p.x0 || x0 - 4 > p.x1 || y1 + 4 < p.y0 || y0 - 4 > p.y1))) continue;
        const variant = type === 'crates' ? rng.int(0, 1) : type === 'sign' ? rng.int(0, 5) : 0;
        this.addProp(b, type, px, py, rot, false, variant, rng.pick(D.neon));
      }
    }
    this.makeShadeLUT();
    for (const b of this.buildings) {
      if (b.h >= 36) {
        const count = b.tower ? rng.int(1, 3) : rng.chance(0.45) ? 1 : 0;
        for (let k = 0; k < count; k++) this.addFacadeSign(b, rng);
      }
      this.makeBuildingArt(b, rng);
    }

    this.ground = this.makeGround(rng);
    this.makeTraffic(rng);
    this.makeHolos(rng);
  }

  addCatwalk(x0, y0, x1, y1, z1, horiz) {
    const s = { x0, y0, x1, y1, z0: z1 - 2, z1, climb: true, kind: 'cat', b: null, horiz };
    s.cx = (x0 + x1) / 2;
    s.cy = (y0 + y1) / 2;
    s.w = x1 - x0;
    s.d = y1 - y0;
    this.catwalks.push(s);
    this.solids.push(s);
  }

  addProp(b, type, px, py, rot, small, variant = 0, neon = '#ff2a6d') {
    const [fw0, fd0, ph] = PROP_DIMS[type];
    const fw = rot % 2 ? fd0 : fw0, fd = rot % 2 ? fw0 : fd0;
    const p = {
      type, x: px, y: py, z: b.h, rot: (rot * Math.PI) / 2, b,
      x0: px - fw / 2, y0: py - fd / 2, x1: px + fw / 2, y1: py + fd / 2,
      model: propModel(type, variant, neon), neon: hex(neon), phase: Math.random() * 6,
    };
    b.props.push(p);
    this.props.push(p);
    const add = (s) => {
      this.solids.push(s);
      this.hash.insert(s);
    };
    if (type === 'sign') {
      // Deux pieds + un panneau suspendu (z0 > 0) sous lequel on peut glisser.
      const horiz = rot % 2 === 0;
      const e = 8.5;
      for (const sgn of [-1, 1]) {
        const cx = horiz ? px + sgn * e : px, cy = horiz ? py : py + sgn * e;
        add({ x0: cx - 1, y0: cy - 1, x1: cx + 1, y1: cy + 1, z0: b.h, z1: b.h + 7, climb: false, kind: 'prop', b });
      }
      add({ x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1, z0: b.h + 7, z1: b.h + ph, climb: false, kind: 'prop', b });
    } else if (type === 'antenna') {
      add({ x0: px - 1, y0: py - 1, x1: px + 1, y1: py + 1, z0: b.h, z1: b.h + ph, climb: false, kind: 'prop', b });
    } else {
      add({ x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1, z0: b.h, z1: b.h + ph, climb: type !== 'post', kind: 'prop', b });
    }
    return p;
  }

  addFacadeSign(b, rng) {
    const side = rng.int(0, 3);
    const out = 4.5;
    let x, y, rot;
    if (side === 0) { x = b.x1 + out; y = rng.range(b.y0 + 3, b.y1 - 3); rot = 0; }
    else if (side === 1) { x = rng.range(b.x0 + 3, b.x1 - 3); y = b.y1 + out; rot = Math.PI / 2; }
    else if (side === 2) { x = b.x0 - out; y = rng.range(b.y0 + 3, b.y1 - 3); rot = Math.PI; }
    else { x = rng.range(b.x0 + 3, b.x1 - 3); y = b.y0 - out; rot = -Math.PI / 2; }
    const top = b.h - rng.int(3, 12);
    const z0 = Math.max(4, top - 34);
    // Pas d'enseigne qui rentre dans le voisin
    const px = x + Math.cos(rot) * 5, py = y + Math.sin(rot) * 5;
    const near = this.hash.query(px - 1, py - 1, px + 1, py + 1);
    if (near.some((s) => s.b !== b && px >= s.x0 && px <= s.x1 && py >= s.y0 && py <= s.y1)) return;
    const neon = rng.pick(this.D.neon);
    b.decor.push({ x, y, z: z0, rot, model: propModel('facade', rng.int(0, 9), neon), neon: hex(neon), phase: rng.next() * 6 });
  }

  // ---------------------------------------------------------------- Rendu pré-calculé
  makeShadeLUT() {
    const D = this.D;
    const fog = hex(D.fog), street = hex(D.street);
    this.wallRGB = D.walls.map((w) => {
      const W = hex(w);
      const arr = [];
      for (let z = 0; z <= 260; z++) {
        const t = clamp(z / 62, 0, 1);
        const low = mix(fog, street, 0.22 * (1 - t) * (1 - t));
        arr.push(mix(low, W, 0.28 + 0.72 * smooth(t)));
      }
      return arr;
    });
    this.wallLUT = this.wallRGB.map((a) => a.map((c) => rgb(c)));
    this.winAlpha = [];
    for (let z = 0; z <= 260; z++) this.winAlpha.push(0.3 + 0.7 * clamp(z / 46, 0, 1));
    this.catLUT = this.wallLUT[0];
  }

  makeBuildingArt(b, rng) {
    const D = this.D;
    const W = b.w, H = b.d;
    const winCols = D.window.map(hex);
    const glass = shade(hex(D.walls[b.variant]), 1.6);
    const base = this.wallRGB[b.variant];
    const stripe = b.tower ? rng.int(11, 19) : 0;
    const fh = b.tower ? 4 : 5;
    const seed = rng.int(1, 1e6);
    const N = b.neonRGB;
    // Façades : une texture par face (u = position le long du mur, ligne = hauteur).
    // C'est exactement ce que dessineraient les tranches empilées vues de côté,
    // mais en un seul appel de dessin par face.
    const edges = [
      [b.x0, b.y0, b.x1, b.y0, 0, -1],
      [b.x1, b.y0, b.x1, b.y1, 1, 0],
      [b.x1, b.y1, b.x0, b.y1, 0, 1],
      [b.x0, b.y1, b.x0, b.y0, -1, 0],
    ];
    let pOff = 0;
    b.faces = edges.map(([ax, ay, bx, by, nx, ny], fi) => {
      const L = Math.round(Math.hypot(bx - ax, by - ay));
      const c = makeCanvas(L, b.h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(L, b.h);
      const px = img.data;
      for (let z = 0; z < b.h; z++) {
        const row = b.h - 1 - z;
        const bc = base[Math.min(z, 260)];
        const wa = this.winAlpha[Math.min(z, 260)];
        const fz = z % fh, floor = Math.floor(z / fh);
        const band = b.band && z >= b.h - 4 && z < b.h - 2;
        for (let u = 0; u < L; u++) {
          const p = pOff + u;
          let col = bc;
          if (band) col = N;
          else if (b.corner && (u === 0 || u === L - 1)) col = N;
          else if (stripe && p % stripe === 0) col = N;
          else if (fz >= 1 && fz <= 3) {
            const m = b.tower ? p % 3 : p % 4;
            if (m === 1 || m === 2) {
              const r = hash3(seed + floor * 7, Math.floor(p / (b.tower ? 3 : 4)), fi);
              if (r < b.lit) {
                const wc = winCols[Math.floor(hash3(seed, p, floor) * winCols.length)];
                col = mix(bc, shade(wc, 0.7 + 0.35 * hash3(p, floor, seed)), wa);
              } else col = mix(bc, glass, 0.35 * wa);
            }
          }
          const i = (row * L + u) * 4;
          px[i] = col[0]; px[i + 1] = col[1]; px[i + 2] = col[2]; px[i + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      pOff += L;
      return { c, ax, ay, bx, by, nx, ny, L };
    });
    b.neonStr = rgb(b.neonRGB);

    // Toit
    const r = makeCanvas(W, H);
    const ctx = r.getContext('2d');
    const roofC = hex(D.roof);
    const img = ctx.createImageData(W, H);
    const px = img.data;
    const rim = mix(shade(roofC, 1.5), b.neonRGB, 0.35);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        let col = shade(roofC, b.tower ? 0.7 : 0.9 + rng.next() * 0.2);
        const e = Math.min(x, y, W - 1 - x, H - 1 - y);
        if (e === 0) col = rim;
        else if (e === 1) col = shade(roofC, 0.62);
        px[i] = col[0]; px[i + 1] = col[1]; px[i + 2] = col[2]; px[i + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    // Flaques qui reflètent les néons
    const puddles = b.tower ? 0 : rng.int(1, 4);
    for (let k = 0; k < puddles; k++) {
      const pxp = rng.range(4, W - 4), pyp = rng.range(4, H - 4);
      const rr = rng.range(2.5, 6);
      const col = mix(shade(roofC, 1.4), hex(rng.pick(D.neon)), 0.35);
      ctx.fillStyle = rgb(col, 0.55);
      ctx.beginPath();
      ctx.ellipse(pxp, pyp, rr, rr * rng.range(0.5, 1), rng.next() * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgb([255, 255, 255], 0.18);
      ctx.fillRect(Math.round(pxp - rr / 2), Math.round(pyp), 2, 1);
    }
    // Trappes, joints, héliport
    if (!b.tower) {
      for (let k = 0; k < rng.int(0, 3); k++) {
        const hx = Math.round(rng.range(3, W - 7)), hy = Math.round(rng.range(3, H - 7));
        ctx.fillStyle = rgb(shade(roofC, 0.55));
        ctx.fillRect(hx, hy, 4, 4);
        ctx.fillStyle = rgb(shade(roofC, 1.3));
        ctx.fillRect(hx, hy, 4, 1);
      }
      ctx.fillStyle = rgb(shade(roofC, 0.75), 0.6);
      if (W > 24) ctx.fillRect(Math.round(W / 2), 2, 1, H - 4);
      if (W > 40 && H > 40 && rng.chance(0.3)) {
        ctx.strokeStyle = 'rgba(255,214,90,0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(W / 2, H / 2, Math.min(W, H) / 2 - 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,214,90,0.35)';
        ctx.fillRect(Math.round(W / 2 - 4), Math.round(H / 2 - 4), 2, 9);
        ctx.fillRect(Math.round(W / 2 + 2), Math.round(H / 2 - 4), 2, 9);
        ctx.fillRect(Math.round(W / 2 - 2), Math.round(H / 2), 4, 1);
      }
    } else {
      b.glows.push({ x: b.x0 + 2, y: b.y0 + 2, col: [255, 50, 50], r: 10, blink: 1.3 });
      b.glows.push({ x: b.x1 - 2, y: b.y1 - 2, col: [255, 50, 50], r: 10, blink: 1.3 });
    }
    b.roof = r;
  }

  makeGround(rng) {
    const D = this.D, S = this.size;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = D.ground;
    ctx.fillRect(0, 0, S, S);
    const street = hex(D.street);
    // Reflets néon sur l'asphalte mouillé
    for (let k = 0; k < 140; k++) {
      const onX = rng.chance(0.5);
      const lane = this.OFF + rng.int(0, this.G) * this.C;
      const t = rng.range(this.OFF - 20, this.OFF + this.G * this.C + 20);
      const x = onX ? lane + rng.range(-8, 8) : t, y = onX ? t : lane + rng.range(-8, 8);
      const col = hex(rng.pick(D.neon));
      const r = rng.range(8, 30);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rgb(col, 0.28));
      g.addColorStop(1, rgb(col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Marquages de voies
    ctx.fillStyle = rgb(street, 0.22);
    for (let i = 0; i <= this.G; i++) {
      const p = this.OFF + i * this.C;
      for (let t = 0; t < S; t += 10) {
        ctx.fillRect(p - 0.5, t, 1, 5);
        ctx.fillRect(t, p - 0.5, 5, 1);
      }
    }
    // Lampadaires
    for (let k = 0; k < 180; k++) {
      const onX = rng.chance(0.5);
      const lane = this.OFF + rng.int(0, this.G) * this.C + rng.pick([-6, 6]);
      const t = rng.range(0, S);
      const x = onX ? lane : t, y = onX ? t : lane;
      ctx.fillStyle = rgb(mix([255, 230, 180], street, 0.3), 0.9);
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
    return c;
  }

  makeTraffic(rng) {
    const D = this.D;
    this.cars = [];
    const lo = this.OFF - this.C * 0.5, hi = this.OFF + this.G * this.C + this.C * 0.5;
    this.trafficRange = [lo, hi];
    for (let i = 0; i <= this.G; i++) {
      for (const axis of ['x', 'y']) {
        const n = rng.int(1, 3);
        for (let k = 0; k < n; k++) {
          const police = rng.chance(0.12);
          const dir = rng.chance(0.5) ? 1 : -1;
          this.cars.push({
            axis, dir, police,
            lane: this.OFF + i * this.C + dir * 4,
            pos: rng.range(lo, hi),
            speed: rng.range(38, 85) * (police ? 1.3 : 1),
            z: rng.range(6, Math.max(8, D.hMin - 9)),
            model: propModel('car', police ? 10 : rng.int(0, 4)),
            x: 0, y: 0, a: 0,
          });
        }
      }
    }
    this.updateTraffic(0);
  }

  updateTraffic(dt) {
    const [lo, hi] = this.trafficRange;
    for (const c of this.cars) {
      c.pos += c.dir * c.speed * dt;
      if (c.pos > hi) c.pos = lo;
      if (c.pos < lo) c.pos = hi;
      if (c.axis === 'x') { c.x = c.pos; c.y = c.lane; c.a = c.dir > 0 ? 0 : Math.PI; }
      else { c.y = c.pos; c.x = c.lane; c.a = c.dir > 0 ? Math.PI / 2 : -Math.PI / 2; }
    }
  }

  makeHolos(rng) {
    const D = this.D;
    this.holos = [];
    const n = 3;
    for (let k = 0; k < n; k++) {
      const col = rng.pick(D.holo);
      this.holos.push({
        cx: this.OFF + rng.int(1, this.G - 1) * this.C,
        cy: this.OFF + rng.int(1, this.G - 1) * this.C,
        r: rng.range(22, 34),
        z: D.hMax + rng.range(18, 40),
        speed: rng.range(0.18, 0.3) * (rng.chance(0.5) ? 1 : -1),
        t: rng.range(0, 6),
        col: hex(col),
        model: propModel('koi', 0, col),
        x: 0, y: 0, a: 0,
      });
    }
  }

  updateHolos(dt) {
    for (const h of this.holos) {
      h.t += h.speed * dt;
      h.x = h.cx + Math.cos(h.t) * h.r;
      h.y = h.cy + Math.sin(h.t) * h.r;
      h.a = h.t + (h.speed > 0 ? Math.PI / 2 : -Math.PI / 2) + Math.sin(h.t * 9) * 0.12;
    }
  }

  // ---------------------------------------------------------------- Requêtes physiques
  /** Surface la plus haute sous (x, y) dont le dessus est <= zMax. */
  surfaceBelow(x, y, zMax) {
    const list = this.hash.query(x, y, x, y);
    let best = null;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (x < s.x0 || x > s.x1 || y < s.y0 || y > s.y1) continue;
      if (s.z1 > zMax) continue;
      if (!best || s.z1 > best.z1) best = s;
    }
    return best;
  }

  /** Solides qui bloqueraient un cercle de rayon r entre zFeet+step et zHead. */
  blockers(x, y, r, zFeet, zHead, step, out) {
    out.length = 0;
    const list = this.hash.query(x - r, y - r, x + r, y + r);
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (x + r <= s.x0 || x - r >= s.x1 || y + r <= s.y0 || y - r >= s.y1) continue;
      if (s.z1 <= zFeet + step || s.z0 >= zHead) continue;
      out.push(s);
    }
    return out;
  }

  edgeDist(s, x, y) {
    return Math.min(x - s.x0, s.x1 - x, y - s.y0, s.y1 - y);
  }

  /** Vrai si aucun obstacle n'atteint l'altitude de vol dans un rayon r. */
  freeAt(x, y, r, z = this.cruise) {
    const list = this.hash.query(x - r, y - r, x + r, y + r);
    for (const s of list) {
      if (s.z1 < z - 4) continue;
      const cx = clamp(x, s.x0, s.x1), cy = clamp(y, s.y0, s.y1);
      if (Math.hypot(cx - x, cy - y) < r) return false;
    }
    return x > this.OFF - 20 && y > this.OFF - 20 && x < this.OFF + this.G * this.C + 20 && y < this.OFF + this.G * this.C + 20;
  }

  /** Obstacle (tour) touché par un cercle à l'altitude z, avec la normale de sortie. */
  hitAt(x, y, r, z) {
    const list = this.hash.query(x - r, y - r, x + r, y + r);
    for (const s of list) {
      if (s.z1 < z - 3 || s.z0 > z + 3) continue;
      const cx = clamp(x, s.x0, s.x1), cy = clamp(y, s.y0, s.y1);
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
      if (d < r) {
        if (d < 1e-4) {
          // Centre à l'intérieur : on sort par le côté le plus proche
          const e = [x - s.x0, s.x1 - x, y - s.y0, s.y1 - y];
          const m = Math.min(...e), k = e.indexOf(m);
          const n = [[-1, 0], [1, 0], [0, -1], [0, 1]][k];
          return { s, nx: n[0], ny: n[1], pen: m + r };
        }
        return { s, nx: dx / d, ny: dy / d, pen: r - d };
      }
    }
    return null;
  }

  /** Distance au plus proche obstacle de l'altitude z (pour les frôlements). */
  nearest(x, y, z, range) {
    const list = this.hash.query(x - range, y - range, x + range, y + range);
    let best = Infinity;
    for (const s of list) {
      if (s.z1 < z - 3) continue;
      const cx = clamp(x, s.x0, s.x1), cy = clamp(y, s.y0, s.y1);
      best = Math.min(best, Math.hypot(cx - x, cy - y));
    }
    return best;
  }
}
