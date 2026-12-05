// Le couloir : une avenue sans fin entre deux murs de tours, générée par tronçons.
// Tout est exprimé en coordonnées « couloir » : u = décalage latéral par rapport à
// l'axe de l'avenue, y = distance parcourue, z = altitude. Le rendu courbe l'axe
// (center(y)) pour donner des virages sans compliquer la physique.
//
// Décor : tours de formes variées (blocs, tours à gradins, aiguilles, longues
// barres, immeubles bas), enseignes verticales en saillie, panneaux sur les toits,
// hologrammes géants dans la rue et au-dessus des toits, dirigeables publicitaires.
import { RNG } from './rng.js';
import { makeCanvas } from './stack.js';
import { hex, shade, mix, rgb, hash3 } from './util.js';

export const HW = 90; // demi-largeur jusqu'aux façades
export const PLAY_U = 48; // débattement latéral du vaisseau
export const Z_MIN = -26;
export const Z_MAX = 30;
export const STREET = -240; // niveau de la rue, tout en bas du canyon
export const TEX = 1; // unités monde par texel de façade
export const TEX_W = 256;
export const TEX_H = 640;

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
    const st = (this.st = D.style || {});
    const tr = new RNG(seed ^ 0x5eed);
    this.tex = makeFacades(D, tr, st.tex);
    this.storeTex = makeStorefront(D, st.ground);
    this.statueTex = st.ground === 'wasteland' ? makeStatues(D) : [];
    this.screenFrames = makeScreens(D);
    this.signTex = makeSigns(D, tr);
    this.boardTex = makeBoards(D, tr);
    this.holoTex = makeHolos(D);
    this.blimpTex = makeBlimp(D);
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
    this.holos = [];
    this.holoRng = new RNG(seed * 19 + 11);
    this.holoY = -100;
    this.blimps = [];
    this.blimpRng = new RNG(seed * 23 + 7);
    this.blimpY = 200;
    // Décor au sol (foule, étals, épaves, feux, statues, colonnes de lumière)
    this.ground = [];
    this.groundRng = new RNG(seed * 29 + 13);
    this.groundY = -250;
    this.trains = [];
    this.trainRng = new RNG(seed * 31 + 17);
    this.skybridges = [];
    this.skyRng = new RNG(seed * 37 + 19);
    this.skyY = 300;
    // Passerelles piétonnes basses et spinners de police à projecteurs
    this.walkways = [];
    this.walkRng = new RNG(seed * 41 + 23);
    this.walkY = 150;
    this.searchers = [];
    this.searchRng = new RNG(seed * 43 + 29);
    this.searchY = 200;
  }

  center(y) {
    return this.a1 * Math.sin(y / this.l1 + this.p1) + this.a2 * Math.sin(y / this.l2 + this.p2);
  }
  slope(y) {
    return (this.a1 / this.l1) * Math.cos(y / this.l1 + this.p1) + (this.a2 / this.l2) * Math.cos(y / this.l2 + this.p2);
  }

  /** Génère le décor jusqu'à yMax et oublie ce qui est loin derrière. */
  update(yMin, yMax, dt, camY) {
    for (const S of this.sides) {
      while (S.y < yMax) this.addBuilding(S);
    }
    if (this.buildings.length && this.buildings[0].y1 < yMin) this.buildings = this.buildings.filter((b) => b.y1 >= yMin);
    // Câbles décoratifs très haut / très bas (hors zone de vol)
    while (this.cableY < yMax) {
      const R = this.cableRng;
      this.cableY += R.range(90, 260);
      if (this.st.ground === 'market') {
        // Guirlandes de lanternes tendues entre les façades, sous la zone de vol
        this.cableY += R.range(-40, 20);
        this.cables.push({ y: this.cableY, z: R.range(-190, -60), sag: R.range(8, 22), col: R.pick(this.D.neon), lit: false, lanterns: true });
      } else {
        const up = R.chance(0.5);
        this.cables.push({ y: this.cableY, z: up ? R.range(55, 140) : R.range(-200, -60), sag: R.range(4, 16), col: R.pick(this.D.neon), lit: R.chance(this.st.broken ? 0.1 : 0.35) });
      }
    }
    if (this.cables.length && this.cables[0].y < yMin) this.cables = this.cables.filter((c) => c.y >= yMin);
    while (this.holoY < yMax + 300) this.addHolo();
    this.holos = this.holos.filter((h) => h.y > yMin - 40);
    while (this.groundY < yMax) this.addGround();
    if (this.ground.length && this.ground[0].y < yMin) this.ground = this.ground.filter((g) => g.y >= yMin);
    if (this.st.skybridges) {
      while (this.skyY < yMax) {
        const R = this.skyRng;
        this.skyY += R.range(280, 650);
        const z0 = R.range(60, 200);
        this.skybridges.push({ kind: 'sky', u0: -HW - 16, u1: HW + 16, y0: this.skyY, y1: this.skyY + 14, z0, z1: z0 + R.range(10, 16) });
      }
      if (this.skybridges.length && this.skybridges[0].y1 < yMin) this.skybridges = this.skybridges.filter((b) => b.y1 >= yMin);
    }
    if (this.st.ground === 'plaza') this.updateTrains(dt, camY);
    if (this.st.walkways) {
      while (this.walkY < yMax) {
        const R = this.walkRng;
        this.walkY += R.range(380, 760);
        const z0 = R.range(-175, -110);
        const people = [];
        for (let i = 0, n = R.int(3, 9); i < n; i++) people.push({ u0: R.range(-HW, HW), sp: R.range(3, 7) * (R.chance(0.5) ? 1 : -1), col: hex(R.pick(this.D.neon)) });
        this.walkways.push({ kind: 'walk', u0: -HW - 16, u1: HW + 16, y0: this.walkY, y1: this.walkY + 10, z0, z1: z0 + 9, people });
      }
      if (this.walkways.length && this.walkways[0].y1 < yMin) this.walkways = this.walkways.filter((b) => b.y1 >= yMin);
    }
    const sg = this.st.searchGap || [600, 1000];
    while (this.searchY < yMax + 200) {
      const R = this.searchRng;
      this.searchY += R.range(sg[0], sg[1]);
      const side = R.chance(0.5) ? -1 : 1;
      this.searchers.push({ u: side * R.range(30, 70), y: this.searchY, z: R.range(110, 170), ph: R.range(0, 6), side });
    }
    if (this.searchers.length && this.searchers[0].y < yMin - 100) this.searchers = this.searchers.filter((q) => q.y >= yMin - 100);
    while (this.st.blimps !== false && this.blimpY < yMax + 600) this.addBlimp();
    for (const b of this.blimps) b.y += b.v * dt;
    this.blimps = this.blimps.filter((b) => b.y > yMin - 200);
    this.updateCars(dt, camY);
  }

  addBuilding(S) {
    const R = S.rng, D = this.D, nt = this.tex.length, st = this.st;
    const kind = R.weighted(st.kinds || { block: 34, tiered: 22, needle: 11, slab: 12, low: 17 });
    const sb = st.setback || [0, 14], hk = st.height || 1;
    const H = (a, b) => Math.min(400, R.range(a, b) * hk);
    const uIn = HW + R.range(sb[0], sb[1]);
    let len;
    const boxes = [];
    const box = (u, y0, y1, zBot, zTop, tex) => {
      const l = y1 - y0, dpt = 140;
      boxes.push({ uIn: u, depth: dpt, y0, y1, zBot, zTop, tex, texU: R.range(0, Math.max(0, TEX_W - l / TEX - 1)), frontU: R.range(0, Math.max(0, TEX_W - dpt / TEX - 1)) });
    };
    const y0 = S.y;
    const b = { side: S.s, kind, y0, roof: hex(D.roof), trim: hex(R.pick(D.neon)), signs: [], spire: null, board: null, low: false, girders: [] };
    const pickTex = (pref) => (pref !== undefined && R.chance(0.7) ? pref : R.int(0, nt - 1));
    if (kind === 'block') {
      len = R.range(60, 170);
      box(uIn, y0, y0 + len, STREET, H(60, 270), pickTex());
    } else if (kind === 'tiered') {
      len = R.range(110, 210);
      const t = pickTex();
      let zt = H(20, 120), u = uIn, a = y0, c = y0 + len;
      box(u, a, c, STREET, zt, t);
      const tiers = R.chance(0.5) ? 3 : 2;
      for (let k = 1; k < tiers; k++) {
        u += R.range(10, 26);
        const inset = (c - a) * R.range(0.1, 0.25);
        a += inset;
        c -= inset * R.range(0.6, 1.4);
        if (c - a < 25) break;
        const nz = Math.min(400, zt + R.range(60, 140) * hk);
        if (nz <= zt + 10) break;
        box(u, a, c, zt, nz, R.chance(0.6) ? t : pickTex());
        zt = nz;
      }
      if (R.chance(0.6)) b.spire = { u: u + 20, y: (a + c) / 2, z: zt, h: R.range(40, 90) };
    } else if (kind === 'needle') {
      len = R.range(30, 60);
      const zt = H(270, 380);
      box(uIn + R.range(0, 18), y0, y0 + len, STREET, zt, pickTex(5));
      b.spire = { u: uIn + 30, y: y0 + len / 2, z: zt, h: R.range(60, 120) };
    } else if (kind === 'slab') {
      len = R.range(180, 250);
      box(uIn, y0, y0 + len, STREET, H(80, 170), pickTex(R.chance(0.5) ? 3 : 4));
    } else if (kind === 'ruin') {
      // Tour éventrée : plusieurs tronçons de hauteurs différentes, poutrelles à nu
      len = R.range(80, 190);
      const base = H(70, 230), t = pickTex();
      const parts = R.int(2, 4);
      let a = y0;
      for (let k = 0; k < parts; k++) {
        const c = k === parts - 1 ? y0 + len : a + (len / parts) * R.range(0.7, 1.3);
        const collapsed = R.chance(0.22);
        const zt = collapsed ? R.range(-200, -110) : base * R.range(0.45, 1);
        box(uIn + (collapsed ? 0 : R.range(0, 6)), a, c, STREET, zt, t);
        if (!collapsed && R.chance(0.55)) {
          for (let g = 0; g < 3; g++) b.girders.push({ u: uIn + R.range(4, 50), y: a + (c - a) * R.range(0.15, 0.85), z: zt, h: R.range(12, 40) });
        }
        a = c;
      }
    } else {
      len = R.range(50, 160);
      const zt = R.range(-150, 0);
      box(uIn, y0, y0 + len, STREET, zt, pickTex());
      b.low = true;
      // Grand panneau publicitaire sur le toit, tourné vers l'avenue
      if (!st.broken && R.chance(0.65) && len > 60) {
        const w = Math.min(len - 16, R.range(50, 110));
        const by = y0 + (len - w) / 2;
        b.board = { u: uIn + 6, y0: by, y1: by + w, z0: zt + 8, z1: zt + 8 + w * 0.5, tex: R.int(0, this.boardTex.length - 1) };
      }
    }
    // Enseignes verticales en saillie au-dessus de la rue
    const sg = st.signs || [0.7, 1, 3];
    if (!b.low && R.chance(sg[0])) {
      const n = R.int(sg[1], sg[2]);
      const top = boxes[0].zTop;
      for (let k = 0; k < n; k++) {
        const h = R.range(30, 75);
        const z0 = R.range(-190, Math.min(30, top - h - 5));
        if (z0 + h > top - 2) continue;
        b.signs.push({ y: y0 + R.range(8, Math.max(9, len - 8)), z0, z1: z0 + h, len: R.range(8, 15), tex: R.int(0, this.signTex.length - 1), broken: !!st.broken && R.chance(0.5) });
      }
    }
    // Écran vidéo géant plaqué sur la façade, et ascenseur vitré
    const b0 = boxes[0];
    if (!b.low && kind !== 'needle' && b0.zTop > 40 && R.chance(st.screens || 0.25)) {
      const w = Math.min(len - 10, R.range(55, 95));
      const sy = y0 + (len - w) * R.range(0.2, 0.8);
      const h = w * 0.62;
      const z0 = R.range(-120, Math.max(-110, Math.min(60, b0.zTop - h - 10)));
      b.screen = { y0: sy, y1: sy + w, z0, z1: z0 + h, k: R.int(0, this.screenFrames.length - 1), ph: R.range(0, 8), broken: !!st.broken };
    }
    if (!b.low && b0.zTop > 60 && R.chance(st.elevators || 0.2)) {
      const ey = y0 + R.range(6, Math.max(7, len - 6));
      if (!b.screen || ey < b.screen.y0 - 6 || ey > b.screen.y1 + 6) b.elev = { y: ey, z0: STREET + 20, z1: b0.zTop - 12, sp: R.range(0.08, 0.2), ph: R.range(0, 6) };
    }
    b.boxes = boxes;
    b.y1 = y0 + len;
    this.buildings.push(b);
    let gap = 0;
    if (R.chance(st.broken ? 0.45 : 0.35)) gap = R.range(18, 45);
    if (R.chance(0.1)) gap = R.range(70, 110); // grande rue transversale
    S.y += len + gap;
  }

  addGround() {
    const R = this.groundRng, D = this.D, g = this.st.ground;
    const neons = D.neon.map(hex);
    if (g === 'market') {
      this.groundY += R.range(30, 70);
      const y = this.groundY, s = R.chance(0.5) ? -1 : 1;
      // Grappe de passants sous des parapluies lumineux, sur le trottoir
      const n = R.int(5, 14), people = [];
      const crossing = R.chance(0.08);
      for (let i = 0; i < n; i++) people.push({ du: R.range(-7, 7), dy: R.range(-14, 14), col: R.pick(neons), ph: R.range(0, 6), sp: R.range(0.6, 1.4) * (R.chance(0.5) ? 1 : -1) });
      if (crossing) this.ground.push({ type: 'crowd', u: R.range(-50, 50), y, people, crossing: true });
      else this.ground.push({ type: 'crowd', u: s * (HW - R.range(8, 16)), y, people });
      if (R.chance(0.3)) this.ground.push({ type: 'stall', u: -s * (HW - R.range(18, 26)), y: y + R.range(-10, 10), w: R.range(9, 14), d: R.range(6, 9), col: R.pick(neons), side: -s });
      if (R.chance(0.22)) this.ground.push({ type: 'steam', u: R.range(-60, 60), y: y + R.range(0, 20), ph: R.range(0, 6), tall: R.chance(0.35) });
      if (R.chance(0.06)) this.ground.push({ type: 'zebra', u: 0, y: y + 20 });
    } else if (g === 'wasteland') {
      this.groundY += R.range(60, 130);
      const y = this.groundY;
      const k = R.weighted({ wreck: 40, fire: 34, statue: 12, none: 14 });
      if (k === 'wreck') {
        this.ground.push({ type: 'wreck', u: R.range(-75, 75), y, yaw: R.range(0, 6.28), roll: R.range(-0.5, 0.5), variant: R.int(0, 4) });
        if (R.chance(0.35)) this.ground.push({ type: 'fire', u: R.range(-75, 75), y: y + 8, ph: R.range(0, 6) });
      } else if (k === 'fire') this.ground.push({ type: 'fire', u: R.range(-78, 78), y, ph: R.range(0, 6) });
      else if (k === 'statue') {
        const sd = R.chance(0.5) ? -1 : 1;
        this.ground.push({ type: 'statue', u: sd * R.range(18, 55), y, h: R.range(70, 110), kind: R.int(0, this.statueTex.length - 1), flip: sd > 0 });
      }
    } else if (g === 'plaza') {
      this.groundY += R.range(50, 110);
      const y = this.groundY;
      if (R.chance(0.45)) this.ground.push({ type: 'beam', u: R.range(-75, 75), y, col: R.pick(neons), ph: R.range(0, 6) });
      if (R.chance(0.25)) this.ground.push({ type: 'tree', u: R.range(-70, 70), y: y + 20, col: R.pick(neons) });
    } else this.groundY += 200;
  }

  updateTrains(dt, camY) {
    const R = this.trainRng;
    for (const t of this.trains) t.y += t.v * dt;
    this.trains = this.trains.filter((t) => t.y + t.len > camY - 100 && t.y - t.len < camY + 1600);
    while (this.trains.length < 2) {
      const dir = this.trains.length ? -this.trains[0].dir : R.chance(0.5) ? 1 : -1;
      this.trains.push({ u: dir * 26, dir, v: dir * R.range(180, 260) + 92, y: camY + (dir > 0 ? R.range(-600, -200) : R.range(900, 1400)), len: R.int(5, 8) * 24 });
    }
  }

  addHolo() {
    const R = this.holoRng;
    const gp = this.st.holoGap || [380, 760];
    this.holoY += R.range(gp[0], gp[1]);
    const street = R.chance(0.4);
    const kind = this.st.holoKinds ? R.pick(this.st.holoKinds) : R.int(0, this.holoTex.length - 1);
    const tex = this.holoTex[kind];
    if (street) {
      const h = R.range(170, 205);
      this.holos.push({ y: this.holoY, u: R.range(-35, 35), z0: STREET, h, w: (h * tex.width) / tex.height, tex, kind, ph: R.range(0, 6), broken: !!this.st.broken, street: true });
    } else {
      const s = R.chance(0.5) ? -1 : 1;
      const h = R.range(380, 520);
      this.holos.push({ y: this.holoY, u: s * (HW + R.range(40, 120)), z0: STREET + 30, h, w: (h * tex.width) / tex.height, tex, kind, ph: R.range(0, 6), broken: !!this.st.broken });
    }
  }

  addBlimp() {
    const R = this.blimpRng;
    this.blimpY += R.range(1100, 2000);
    const s = R.chance(0.5) ? -1 : 1;
    this.blimps.push({ y: this.blimpY, u: s * R.range(70, 260), z: R.range(190, 300), w: R.range(150, 210), v: R.range(-15, 15) });
  }

  updateCars(dt, camY) {
    const R = this.carRng, D = this.D;
    const want = 22;
    for (const c of this.cars) c.y += c.v * dt;
    this.cars = this.cars.filter((c) => c.y > camY - 30 && c.y < camY + 1100);
    while (this.cars.length < want) {
      const lane = R.int(0, 6);
      const z = [-200, -155, -110, 95, 130, 165, STREET + 6][lane];
      const dir = R.chance(0.5) ? 1 : -1;
      const u = R.range(10, 70) * (R.chance(0.5) ? 1 : -1);
      this.cars.push({
        u, z,
        y: camY + R.range(this.cars.length < 8 ? 60 : 500, 1050),
        v: dir * R.range(30, 80),
        dir,
        variant: R.chance(0.16) ? 10 : R.int(0, 4),
        neon: hex(R.pick(D.neon)),
      });
    }
  }
}

// ------------------------------------------------------------- Textures de façade
// Quatre styles : grille de fenêtres, mur-rideau en verre, béton brutaliste, façade
// couverte d'enseignes. 1 texel = 1 unité monde.
function makeFacades(D, R, list) {
  const out = [];
  const walls = D.walls.map(hex), neons = D.neon.map(hex), wins = D.window.map(hex), holos = D.holo.map(hex);
  const styles = list || ['grid', 'grid', 'neon', 'glass', 'concrete', 'glass', 'grid', 'concrete'];
  styles.forEach((style, v) => {
    const c = makeCanvas(TEX_W, TEX_H);
    const x = c.getContext('2d');
    const base = walls[v % walls.length];
    const fill = (col, a, b, w, h) => { x.fillStyle = typeof col === 'string' ? col : rgb(col); x.fillRect(a, b, w, h); };
    if (style === 'glass') {
      const tint = mix(base, [40, 90, 140], 0.45);
      const g = x.createLinearGradient(0, 0, TEX_W, TEX_H);
      g.addColorStop(0, rgb(shade(tint, 1.25)));
      g.addColorStop(0.5, rgb(shade(tint, 0.7)));
      g.addColorStop(1, rgb(shade(tint, 1.05)));
      x.fillStyle = g;
      x.fillRect(0, 0, TEX_W, TEX_H);
      // Reflets obliques
      x.globalAlpha = 0.12;
      for (let k = 0; k < 6; k++) {
        x.fillStyle = '#cfe8ff';
        const o = R.range(-200, TEX_W);
        x.beginPath();
        x.moveTo(o, 0); x.lineTo(o + 30, 0); x.lineTo(o + 30 + TEX_H * 0.4, TEX_H); x.lineTo(o + TEX_H * 0.4, TEX_H);
        x.fill();
      }
      x.globalAlpha = 1;
      for (let ry = 6; ry < TEX_H; ry += 7) fill(shade(tint, 0.45), 0, ry, TEX_W, 1);
      for (let rx = 0; rx < TEX_W; rx += 12) fill(shade(tint, 0.55), rx, 0, 1, TEX_H);
      // Quelques bureaux allumés
      for (let ry = 7; ry < TEX_H - 6; ry += 7) for (let rx = 1; rx < TEX_W - 11; rx += 12) {
        if (R.chance(0.13)) { fill(mix(R.pick(wins), [255, 255, 255], 0.2), rx, ry, 11, 6); x.globalAlpha = 0.25; fill('#fff', rx, ry, 11, 1); x.globalAlpha = 1; }
      }
    } else if (style === 'rust') {
      // Tôle ondulée rouillée, coulures, fenêtres crevées
      const rust = mix(base, [150, 70, 25], 0.45);
      for (let px = 0; px < TEX_W; px += 2) fill(shade(rust, px % 4 ? 0.85 : 1.1), px, 0, 2, TEX_H);
      for (let k = 0; k < 70; k++) {
        x.globalAlpha = R.range(0.1, 0.3);
        fill(R.chance(0.5) ? [90, 40, 15] : [30, 18, 10], R.int(0, TEX_W), R.int(0, TEX_H), R.int(2, 6), R.int(20, 120));
      }
      x.globalAlpha = 1;
      for (let py = 0; py < TEX_H; py += 30) fill(shade(rust, 0.5), 0, py, TEX_W, 2);
      for (let py = 10; py < TEX_H - 12; py += 30) for (let px = 6; px < TEX_W - 14; px += 22) {
        const r = R.next();
        if (r < 0.55) fill([12, 8, 6], px, py, 12, 10);
        else if (r < 0.62) fill(R.pick(wins), px, py, 12, 10);
      }
    } else if (style === 'concrete') {
      fill(shade(base, 1.15), 0, 0, TEX_W, TEX_H);
      // Grands panneaux, coulures, petites fenêtres en bandeau
      for (let py = 0; py < TEX_H; py += 22) for (let px = 0; px < TEX_W; px += 32) {
        fill(shade(base, 0.85 + hash3(px, py, v) * 0.4), px + 1, py + 1, 30, 20);
      }
      for (let k = 0; k < 40; k++) {
        x.globalAlpha = 0.15;
        fill('#000', R.int(0, TEX_W), R.int(0, TEX_H), R.int(1, 3), R.int(10, 60));
      }
      x.globalAlpha = 1;
      for (let py = 14; py < TEX_H; py += 22) {
        const lit = R.chance(0.6);
        for (let px = 4; px < TEX_W - 8; px += 8) fill(lit && R.chance(0.45) ? R.pick(wins) : shade(base, 0.4), px, py, 6, 3);
      }
    } else {
      fill(shade(base, 0.9), 0, 0, TEX_W, TEX_H);
      const pw = 18 + (v % 3) * 5;
      for (let px = 0; px < TEX_W; px += pw) fill(shade(base, 1.3), px, 0, 1, TEX_H);
      // Fenêtres avec encadrement
      const rowH = 6 + (v % 2), colW = 5;
      const litP = style === 'neon' ? 0.3 : 0.22 + R.range(0, 0.2);
      const glass = shade(base, 0.5);
      for (let ry = 8; ry < TEX_H - 4; ry += rowH) {
        const darkFloor = R.chance(0.12);
        const floorCol = R.pick(wins);
        for (let rx = 2; rx < TEX_W - colW; rx += colW) {
          if (rx % pw < 2) continue;
          let col = glass;
          if (!darkFloor && R.chance(litP)) col = R.chance(0.7) ? floorCol : R.pick(wins);
          fill(col, rx, ry, colW - 2, rowH - 3);
          if (col !== glass) { x.globalAlpha = 0.35; fill('#fff', rx, ry, colW - 2, 1); x.globalAlpha = 1; }
        }
      }
      if (v % 3 === 0) {
        const n = neons[v % neons.length];
        for (let ry = 40 + R.int(0, 30); ry < TEX_H; ry += 60 + R.int(0, 40)) {
          fill(n, 0, ry, TEX_W, 2);
          fill(shade(n, 0.35), 0, ry + 2, TEX_W, 1);
        }
      }
    }
    // Pubs holographiques plaquées sur la façade
    const ads = style === 'neon' ? 4 : style === 'rust' ? 0 : style === 'concrete' ? 1 : R.int(0, 2);
    for (let k = 0; k < ads; k++) {
      const w = R.int(50, 100), h = R.int(34, 64);
      const ax = R.int(4, TEX_W - w - 4), ay = R.int(20, 300);
      const hc = R.pick(holos);
      const g = x.createLinearGradient(ax, ay, ax + w * 0.3, ay + h);
      g.addColorStop(0, rgb(shade(hc, 1.15)));
      g.addColorStop(1, rgb(shade(hc, 0.3)));
      fill(shade(base, 0.25), ax - 2, ay - 2, w + 4, h + 4);
      x.fillStyle = g;
      x.fillRect(ax, ay, w, h);
      x.fillStyle = 'rgba(255,255,255,0.85)';
      const motif = R.int(0, 3);
      if (motif === 0) {
        x.beginPath();
        x.arc(ax + w * 0.3, ay + h * 0.5, h * 0.3, 0, Math.PI * 2);
        x.fill();
        x.fillRect(ax + w * 0.58, ay + h * 0.3, w * 0.34, 3);
        x.fillRect(ax + w * 0.58, ay + h * 0.55, w * 0.24, 3);
      } else if (motif === 1) {
        for (let k2 = 0; k2 < 5; k2++) x.fillRect(ax + 4 + k2 * (w / 5), ay + h - 5 - (k2 * 4 + 5), w / 5 - 4, k2 * 4 + 5);
      } else if (motif === 2) {
        for (let gy = 0; gy < 3; gy++) for (let gx = 0; gx < 5; gx++) if (hash3(gx, gy, v * 10 + k) > 0.4) x.fillRect(ax + 5 + gx * (w / 5.4), ay + 5 + gy * (h / 3.3), w / 7, h / 5);
      } else {
        x.beginPath();
        x.moveTo(ax + w * 0.5, ay + 6); x.lineTo(ax + w - 8, ay + h - 6); x.lineTo(ax + 8, ay + h - 6);
        x.fill();
      }
      x.fillStyle = 'rgba(0,0,0,0.18)';
      for (let sy = ay; sy < ay + h; sy += 3) x.fillRect(ax, sy, w, 1);
    }
    // Enseignes kanji peintes
    const signs = style === 'neon' ? 6 : style === 'rust' ? R.int(0, 1) : 1 + R.int(0, 2);
    for (let k = 0; k < signs; k++) {
      const sw = 12, sh = R.int(60, 130);
      const sx = R.int(4, TEX_W - sw - 4), sy = R.int(10, 400);
      const n = R.pick(neons);
      fill(shade(n, 0.16), sx, sy, sw, sh);
      fill(n, sx, sy, sw, 1);
      fill(n, sx, sy + sh - 1, sw, 1);
      for (let gy = sy + 4; gy < sy + sh - 10; gy += 11) glyph(x, sx + 2, gy, 8, mix(n, [255, 255, 255], 0.35), v * 31 + gy);
    }
    // Corniche et liseré du toit
    fill(shade(base, 1.6), 0, 0, TEX_W, 3);
    fill(neons[(v + 1) % neons.length], 0, 3, TEX_W, 1);
    out.push(c);
  });
  return out;
}

/** Petit idéogramme imaginaire (pas un vrai caractère) dans un carré de taille s. */
function glyph(x, gx, gy, s, col, seed) {
  x.fillStyle = rgb(col);
  const h = (a, b) => hash3(a, b, seed);
  x.fillRect(gx, gy + Math.floor(h(1, 2) * 3), s, 1);
  if (h(2, 3) > 0.3) x.fillRect(gx + Math.floor(h(3, 4) * (s - 2)) + 1, gy, 1, s);
  if (h(4, 5) > 0.4) x.fillRect(gx, gy + s - 2, s, 1);
  if (h(5, 6) > 0.5) x.fillRect(gx + 1, gy + Math.floor(s / 2), s - 2, 1);
  if (h(6, 7) > 0.5) x.fillRect(gx + s - 2, gy + 2, 1, s - 3);
  if (h(7, 8) > 0.6) x.fillRect(gx + 2, gy + 2, 1, s - 4);
}

/** Enseignes verticales en saillie (vues de face) : idéogrammes néon sur fond sombre. */
function makeSigns(D, R) {
  const out = [];
  const neons = D.neon.map(hex);
  for (let k = 0; k < 6; k++) {
    const n = neons[k % neons.length];
    const c = makeCanvas(16, 72);
    const x = c.getContext('2d');
    x.fillStyle = rgb(shade(n, 0.12));
    x.fillRect(0, 0, 16, 72);
    x.fillStyle = rgb(n);
    x.fillRect(0, 0, 16, 1); x.fillRect(0, 71, 16, 1); x.fillRect(0, 0, 1, 72); x.fillRect(15, 0, 1, 72);
    for (let gy = 4; gy < 66; gy += 13) glyph(x, 3, gy, 10, mix(n, [255, 255, 255], 0.3), k * 97 + gy + R.int(0, 99));
    out.push(c);
  }
  return out;
}

/** Panneaux publicitaires de toit. */
function makeBoards(D, R) {
  const out = [];
  const holos = D.holo.map(hex), neons = D.neon.map(hex);
  for (let k = 0; k < 4; k++) {
    const c = makeCanvas(96, 48);
    const x = c.getContext('2d');
    const h = holos[k % holos.length];
    const g = x.createLinearGradient(0, 0, 96, 48);
    g.addColorStop(0, rgb(shade(h, 1.2)));
    g.addColorStop(1, rgb(shade(R.pick(neons), 0.45)));
    x.fillStyle = g;
    x.fillRect(0, 0, 96, 48);
    x.fillStyle = 'rgba(255,255,255,0.9)';
    if (k % 2 === 0) {
      x.beginPath();
      x.arc(26, 24, 15, 0, Math.PI * 2);
      x.fill();
      for (let i = 0; i < 3; i++) x.fillRect(50, 12 + i * 10, 36 - i * 8, 4);
    } else {
      for (let i = 0; i < 4; i++) glyph(x, 8 + i * 21, 14, 16, [255, 255, 255], k * 13 + i);
    }
    x.fillStyle = 'rgba(0,0,0,0.2)';
    for (let sy = 0; sy < 48; sy += 3) x.fillRect(0, sy, 96, 1);
    x.fillStyle = rgb(shade(h, 0.3));
    x.fillRect(0, 0, 96, 2);
    x.fillRect(0, 46, 96, 2);
    out.push(c);
  }
  return out;
}

// ------------------------------------------------------------- Hologrammes géants
// Silhouettes originales dessinées en code : danseuse en kimono avec éventail, carpe
// koï, méduse, emblème corporatiste. Dégradés + lignes de balayage, rendus en additif.
function makeHolos(D) {
  const cols = D.holo.map(hex);
  const c1 = cols[0], c2 = cols[1 % cols.length], c3 = cols[2 % cols.length] || c1;
  const W = 180, H = 360;
  const make = (draw, a, b) => {
    const c = makeCanvas(W, H);
    const x = c.getContext('2d');
    x.save();
    draw(x);
    x.restore();
    // Colorisation en dégradé (on garde la forme dessinée en blanc)
    x.globalCompositeOperation = 'source-in';
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, rgb(mix(a, [255, 255, 255], 0.35)));
    g.addColorStop(0.55, rgb(a));
    g.addColorStop(1, rgb(b));
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
    // Lignes de balayage
    x.globalCompositeOperation = 'destination-out';
    x.fillStyle = 'rgba(0,0,0,0.55)';
    for (let y = 0; y < H; y += 4) x.fillRect(0, y, W, 1);
    x.globalCompositeOperation = 'source-over';
    return c;
  };
  const dancer = (x) => {
    x.fillStyle = '#fff';
    x.strokeStyle = '#fff';
    // Chignon et tête
    x.beginPath(); x.ellipse(92, 44, 20, 16, 0.2, 0, Math.PI * 2); x.fill();
    x.beginPath(); x.ellipse(88, 68, 15, 19, 0, 0, Math.PI * 2); x.fill();
    x.fillRect(110, 34, 14, 3); // épingle
    // Cou et kimono évasé
    x.fillRect(83, 84, 10, 12);
    x.beginPath();
    x.moveTo(66, 98); x.lineTo(112, 98); x.quadraticCurveTo(122, 200, 140, 330);
    x.lineTo(46, 330); x.quadraticCurveTo(58, 200, 66, 98); x.fill();
    // Manches : un bras levé tenant l'éventail, l'autre replié
    x.beginPath(); x.moveTo(108, 104); x.quadraticCurveTo(140, 90, 150, 56); x.lineTo(162, 64); x.quadraticCurveTo(150, 120, 112, 140); x.fill();
    x.beginPath(); x.moveTo(70, 106); x.quadraticCurveTo(30, 140, 26, 190); x.lineTo(52, 196); x.quadraticCurveTo(58, 160, 76, 140); x.fill();
    // Éventail ouvert
    x.beginPath(); x.moveTo(156, 60); x.arc(156, 60, 44, -2.6, -0.9); x.closePath(); x.fill();
    // Obi (ceinture) et nervures de l'éventail évidées
    x.globalCompositeOperation = 'destination-out';
    x.fillRect(60, 150, 70, 5);
    x.fillRect(62, 172, 66, 3);
    x.lineWidth = 2;
    for (let k = 0; k < 6; k++) { x.beginPath(); x.moveTo(156, 60); x.lineTo(156 + Math.cos(-2.5 + k * 0.3) * 42, 60 + Math.sin(-2.5 + k * 0.3) * 42); x.stroke(); }
    x.globalCompositeOperation = 'source-over';
  };
  const koi = (x) => {
    x.fillStyle = '#fff';
    x.translate(90, 180);
    x.rotate(-1.35);
    x.beginPath(); x.ellipse(0, 0, 120, 38, 0, 0, Math.PI * 2); x.fill();
    x.beginPath(); x.moveTo(-100, 0); x.lineTo(-165, -45); x.quadraticCurveTo(-140, 0, -165, 45); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(10, 30); x.lineTo(-20, 75); x.lineTo(-40, 32); x.fill();
    x.beginPath(); x.moveTo(10, -30); x.lineTo(-20, -75); x.lineTo(-40, -32); x.fill();
    x.globalCompositeOperation = 'destination-out';
    x.globalAlpha = 0.6;
    for (const [a, b, r] of [[40, -10, 16], [-10, 12, 20], [-55, -6, 14], [70, 12, 9]]) { x.beginPath(); x.arc(a, b, r, 0, Math.PI * 2); x.fill(); }
    x.globalAlpha = 1;
    x.beginPath(); x.arc(92, -12, 5, 0, Math.PI * 2); x.fill();
    x.globalCompositeOperation = 'source-over';
  };
  const jelly = (x) => {
    x.fillStyle = '#fff';
    x.strokeStyle = '#fff';
    x.beginPath(); x.ellipse(90, 90, 70, 58, 0, Math.PI, 0); x.quadraticCurveTo(90, 120, 20, 90); x.fill();
    x.lineWidth = 5;
    for (let k = 0; k < 7; k++) {
      x.beginPath();
      const sx = 34 + k * 19;
      x.moveTo(sx, 100);
      for (let t = 0; t <= 1; t += 0.05) x.lineTo(sx + Math.sin(t * 9 + k) * 12 * t, 100 + t * 240);
      x.stroke();
    }
    x.globalCompositeOperation = 'destination-out';
    x.globalAlpha = 0.5;
    x.beginPath(); x.ellipse(90, 75, 40, 28, 0, Math.PI, 0); x.fill();
    x.globalCompositeOperation = 'source-over';
    x.globalAlpha = 1;
  };
  const emblem = (x) => {
    x.fillStyle = '#fff';
    x.strokeStyle = '#fff';
    x.lineWidth = 8;
    x.beginPath(); x.arc(90, 120, 72, 0, Math.PI * 2); x.stroke();
    x.lineWidth = 3;
    x.beginPath(); x.arc(90, 120, 58, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.moveTo(90, 66); x.lineTo(136, 150); x.lineTo(44, 150); x.closePath(); x.fill();
    x.globalCompositeOperation = 'destination-out';
    x.beginPath(); x.moveTo(90, 92); x.lineTo(118, 140); x.lineTo(62, 140); x.closePath(); x.fill();
    x.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 4; i++) glyph(x, 34 + i * 30, 220, 22, [255, 255, 255], 77 + i);
    x.fillRect(30, 260, 120, 4);
    for (let i = 0; i < 5; i++) glyph(x, 38 + i * 22, 276, 16, [255, 255, 255], 120 + i);
  };
  return [make(dancer, c1, c2), make(koi, c3, c1), make(jelly, c2, c1), make(emblem, c1, c3)];
}

function makeBlimp(D) {
  const c = makeCanvas(220, 80);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 10, 0, 70);
  g.addColorStop(0, '#3a3f52');
  g.addColorStop(1, '#0c0d14');
  x.fillStyle = g;
  x.beginPath(); x.ellipse(110, 40, 100, 28, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#14161e';
  x.beginPath(); x.moveTo(196, 30); x.lineTo(218, 12); x.lineTo(214, 40); x.closePath(); x.fill();
  x.beginPath(); x.moveTo(196, 50); x.lineTo(218, 68); x.lineTo(214, 40); x.closePath(); x.fill();
  // Écran publicitaire
  const h = hex(D.holo[0]);
  const sg = x.createLinearGradient(40, 0, 170, 0);
  sg.addColorStop(0, rgb(h));
  sg.addColorStop(1, rgb(hex(D.holo[1 % D.holo.length])));
  x.fillStyle = sg;
  x.fillRect(44, 26, 120, 28);
  for (let i = 0; i < 6; i++) glyph(x, 52 + i * 18, 32, 14, [255, 255, 255], 300 + i);
  x.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = 26; y < 54; y += 3) x.fillRect(44, y, 120, 1);
  x.fillStyle = '#ff3050';
  x.fillRect(12, 39, 3, 3);
  x.fillRect(205, 39, 3, 3);
  return c;
}

/** Rez-de-chaussée des tours : vitrines éclairées, devantures fermées ou halls vitrés. */
function makeStorefront(D, ground) {
  const W = 256, H = 26;
  const c = makeCanvas(W, H);
  const x = c.getContext('2d');
  const neons = D.neon.map(hex), wins = D.window.map(hex);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  if (ground === 'wasteland') {
    x.fillStyle = '#20140c';
    x.fillRect(0, 0, W, H);
    for (let px = 0; px < W; px += 18) {
      x.fillStyle = rnd() < 0.15 ? '#ff8a3a' : '#0b0705';
      x.fillRect(px + 2, 8, 14, 18);
      x.fillStyle = '#3a2618';
      for (let k = 0; k < 3; k++) x.fillRect(px + 2, 10 + k * 5, 14, 1); // planches
    }
  } else if (ground === 'plaza') {
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#dff6ff');
    g.addColorStop(1, '#3a90b0');
    x.fillStyle = '#0c1a26';
    x.fillRect(0, 0, W, H);
    x.fillStyle = g;
    x.fillRect(0, 4, W, H - 4);
    x.fillStyle = '#0c1a26';
    for (let px = 0; px < W; px += 16) x.fillRect(px, 4, 1, H);
    x.fillStyle = rgb(neons[0]);
    x.fillRect(0, 2, W, 1);
  } else {
    x.fillStyle = '#120a16';
    x.fillRect(0, 0, W, H);
    for (let px = 0; px < W;) {
      const w = 20 + Math.floor(rnd() * 26);
      const lit = rnd() < 0.8;
      const col = pick(wins), n = pick(neons);
      // Auvent, vitrine, enseigne
      x.fillStyle = rgb(n);
      x.fillRect(px + 1, 3, w - 2, 3);
      x.fillStyle = rgb(shade(n, 0.5));
      x.fillRect(px + 1, 6, w - 2, 1);
      x.fillStyle = lit ? rgb(col) : '#1a1020';
      x.fillRect(px + 2, 9, w - 4, H - 9);
      if (lit) {
        x.fillStyle = 'rgba(0,0,0,0.35)';
        for (let k = px + 4; k < px + w - 4; k += 5) x.fillRect(k, 12, 2, H - 12); // silhouettes, étagères
      }
      px += w;
    }
  }
  return c;
}

/** Statues géantes renversées (silhouettes originales en pierre) pour la Zone Ambre. */
function makeStatues(D) {
  const out = [];
  const lightC = mix(hex(D.haze), [255, 255, 255], 0.2);
  const mk = (draw) => {
    const c = makeCanvas(160, 160);
    const x = c.getContext('2d');
    draw(x);
    // Lumière orangée rasante d'un côté
    x.globalCompositeOperation = 'source-atop';
    const g = x.createLinearGradient(0, 0, 160, 40);
    g.addColorStop(0, rgb(lightC, 0.5));
    g.addColorStop(0.6, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.45)');
    x.fillStyle = g;
    x.fillRect(0, 0, 160, 160);
    x.globalCompositeOperation = 'source-over';
    return c;
  };
  // Tête couchée sur la joue
  out.push(mk((x) => {
    x.fillStyle = '#6e5a48';
    x.beginPath();
    x.moveTo(10, 150); x.quadraticCurveTo(0, 70, 50, 40); x.quadraticCurveTo(90, 18, 130, 46);
    x.lineTo(138, 70); x.lineTo(150, 82); x.lineTo(138, 90); x.lineTo(142, 104); x.lineTo(134, 112);
    x.quadraticCurveTo(130, 140, 100, 150); x.closePath(); x.fill();
    x.fillStyle = '#4a3a2e';
    x.beginPath(); x.ellipse(112, 66, 10, 4, -0.2, 0, Math.PI * 2); x.fill(); // œil
    x.fillRect(120, 100, 12, 2); // lèvres
    x.strokeStyle = '#2e241c';
    x.lineWidth = 2;
    x.beginPath(); x.moveTo(60, 42); x.lineTo(72, 80); x.lineTo(64, 110); x.moveTo(30, 120); x.lineTo(52, 135); x.stroke();
    x.fillStyle = '#3a2e24';
    x.fillRect(8, 146, 100, 8); // socle cassé
  }));
  // Main ouverte, paume vers le ciel
  out.push(mk((x) => {
    x.fillStyle = '#6e5a48';
    x.beginPath();
    x.moveTo(30, 155); x.lineTo(40, 100); x.lineTo(26, 60); x.lineTo(36, 56); x.lineTo(52, 90);
    x.lineTo(54, 30); x.lineTo(66, 28); x.lineTo(70, 86); x.lineTo(76, 22); x.lineTo(88, 22); x.lineTo(90, 86);
    x.lineTo(98, 32); x.lineTo(110, 34); x.lineTo(108, 92); x.lineTo(120, 60); x.lineTo(132, 64); x.lineTo(118, 120);
    x.lineTo(112, 155); x.closePath(); x.fill();
    x.strokeStyle = '#2e241c';
    x.lineWidth = 2;
    x.beginPath(); x.moveTo(70, 120); x.lineTo(84, 104); x.lineTo(80, 140); x.stroke();
  }));
  return out;
}

/** Écrans publicitaires animés (8 images par pub) : visage, canette, bandeau d'info, logo. */
function makeScreens(D) {
  const holos = D.holo.map(hex), neons = D.neon.map(hex);
  const W = 96, H = 60, N = 8;
  const out = [];
  const scan = (x) => {
    x.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < H; y += 3) x.fillRect(0, y, W, 1);
  };
  const bg = (x, a, b) => {
    const g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, rgb(a));
    g.addColorStop(1, rgb(b));
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
  };
  const c1 = holos[0], c2 = holos[1 % holos.length], n1 = neons[0], n2 = neons[1 % neons.length];
  const mk = (draw) => {
    const frames = [];
    for (let f = 0; f < N; f++) {
      const c = makeCanvas(W, H), x = c.getContext('2d');
      draw(x, f);
      scan(x);
      frames.push(c);
    }
    return frames;
  };
  // Visage stylisé de profil qui cligne des yeux et sourit
  out.push(mk((x, f) => {
    bg(x, shade(c1, 0.35), shade(c2, 0.5));
    x.fillStyle = rgb(mix(c1, [255, 230, 220], 0.5));
    x.beginPath(); x.ellipse(40, 32, 17, 22, -0.15, 0, Math.PI * 2); x.fill();
    x.fillStyle = rgb(shade(c2, 0.4));
    x.beginPath(); x.ellipse(36, 17, 22, 14, -0.3, Math.PI, 0); x.fill(); // cheveux
    x.fillRect(16, 14, 8, 30);
    x.fillStyle = '#1a0a16';
    if (f === 3 || f === 4) x.fillRect(44, 28, 8, 1);
    else { x.beginPath(); x.ellipse(48, 28, 4, 2, 0, 0, Math.PI * 2); x.fill(); }
    x.fillStyle = rgb(n1);
    x.fillRect(46, 42, f % 4 < 2 ? 7 : 8, 2); // lèvres
    for (let i = 0; i < 4; i++) glyph(x, 74, 6 + i * 13, 10, [255, 255, 255], 600 + i);
  }));
  // Canette qui tourne
  out.push(mk((x, f) => {
    bg(x, shade(c2, 0.3), shade(n2, 0.6));
    x.fillStyle = rgb(shade(c1, 1.1));
    x.fillRect(16, 10, 24, 42);
    for (let k = 0; k < 4; k++) {
      const sx = 16 + ((k * 8 + f * 3) % 24);
      x.fillStyle = 'rgba(255,255,255,0.5)';
      x.fillRect(sx, 10, 2, 42);
    }
    x.fillStyle = rgb(n1);
    x.fillRect(16, 24, 24, 8);
    x.fillStyle = '#cfd6e0';
    x.fillRect(17, 8, 22, 3);
    for (let i = 0; i < 3; i++) glyph(x, 50 + i * 15, 12, 12, [255, 255, 255], 700 + i);
    x.fillStyle = rgb(n2);
    x.fillRect(50, 34, 40 * ((f + 1) / N), 4);
    x.fillStyle = 'rgba(255,255,255,0.85)';
    x.fillRect(50, 44, 30, 6);
  }));
  // Bandeau d'information qui défile
  out.push(mk((x, f) => {
    bg(x, [10, 14, 30], shade(c1, 0.4));
    x.fillStyle = rgb(n1);
    x.beginPath(); x.arc(16, 22, 8 + (f % 4), 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.9)';
    for (let i = 0; i < 6; i++) glyph(x, 30 + i * 12 - ((f * 4) % 12), 12, 10, [255, 255, 255], 800 + ((i + Math.floor(f / 3)) % 6));
    x.fillStyle = rgb(n2);
    x.fillRect(0, 44, W, 12);
    for (let i = 0; i < 10; i++) glyph(x, i * 12 - f * 6 + 4, 45, 9, [10, 10, 20], 900 + i);
  }));
  // Logo pyramidal qui tourne avec rayons
  out.push(mk((x, f) => {
    bg(x, [6, 6, 14], shade(c2, 0.35));
    const a = (f / N) * Math.PI;
    x.strokeStyle = rgb(n1, 0.5);
    for (let k = 0; k < 8; k++) {
      const r = a + (k * Math.PI) / 4;
      x.beginPath(); x.moveTo(48, 30); x.lineTo(48 + Math.cos(r) * 60, 30 + Math.sin(r) * 60); x.stroke();
    }
    const w = 22 * Math.abs(Math.cos(a)) + 4;
    x.fillStyle = rgb(mix(c1, [255, 255, 255], 0.4));
    x.beginPath(); x.moveTo(48, 10); x.lineTo(48 + w, 46); x.lineTo(48 - w, 46); x.closePath(); x.fill();
    x.fillStyle = rgb(shade(c1, 0.5));
    x.fillRect(48 - w * 0.5, 34, w, 2);
  }));
  return out;
}
