// Rendu en vue plongeante : perspective (les tours montent vers la caméra, la rue
// s'enfonce) + légère inclinaison qui donne leur relief aux piles de sprites.
// Petite résolution interne agrandie au pixel près, néons en passe additive, bloom.
import { makeCanvas, glowSprite } from './stack.js';
import { hex, rgb, clamp, TAU } from './util.js';

const RAINBOW = [[255, 42, 109], [255, 158, 0], [255, 240, 80], [57, 255, 136], [5, 217, 232], [150, 90, 255]];
const F = 230; // hauteur de la caméra au-dessus de l'altitude de vol
const TILT = 0.32; // inclinaison (décalage vertical par unité de hauteur)
const LZ = 1.4; // hauteur monde d'une tranche (décor des toits)
const LZV = 2.3; // hauteur d'une tranche pour les véhicules (plus de relief)

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.main = canvas.getContext('2d');
    this.view = makeCanvas(2, 2);
    this.v = this.view.getContext('2d');
    this.b1 = makeCanvas(2, 2);
    this.b2 = makeCanvas(2, 2);
    this.cam = { x: 0, y: 0, z: 90, a: 0, zoom: 0.9 };
    this.quality = { bloom: true, rain: 1 };
    this.items = [];
    this.glows = [];
    this.rain = [];
    this.speedLines = [];
    this.time = 0;
    this.anchorY = 0.62;
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(window.innerWidth * dpr), ch = Math.round(window.innerHeight * dpr);
    this.canvas.width = cw;
    this.canvas.height = ch;
    this.cw = cw;
    this.ch = ch;
    this.dpr = dpr;
    const ps = Math.max(1, Math.round(Math.min(cw, ch) / 190));
    this.ps = ps;
    this.W = Math.ceil(cw / ps);
    this.H = Math.ceil(ch / ps);
    this.view.width = this.W;
    this.view.height = this.H;
    this.b1.width = Math.ceil(this.W / 2);
    this.b1.height = Math.ceil(this.H / 2);
    this.b2.width = Math.ceil(this.W / 5);
    this.b2.height = Math.ceil(this.H / 5);
    this.rain.length = 0;
    this.skyKey = null;
  }

  setDistrict(D) {
    this.D = D;
    this.fog = hex(D.fog);
    this.haze = hex(D.haze);
    this.skyKey = null;
    this.rain.length = 0;
  }

  // ------------------------------------------------------------- Projection
  setup() {
    const cam = this.cam;
    this.th = -Math.PI / 2 - cam.a;
    this.c = Math.cos(this.th);
    this.s = Math.sin(this.th);
    this.cx = cam.x;
    this.cy = cam.y;
    this.cz = cam.z;
    this.zm = cam.zoom;
    this.camH = cam.z + F;
    this.ax = this.W / 2;
    this.ay = this.H * this.anchorY;
    // Œil fictif pour le tri en profondeur (vers le bas de l'écran)
    const E = F * TILT;
    this.ex = cam.x + E * this.s;
    this.ey = cam.y + E * this.c;
  }

  proj(x, y, z) {
    const dx = x - this.cx, dy = y - this.cy;
    const rx = dx * this.c - dy * this.s, ry = dx * this.s + dy * this.c;
    const k = (this.zm * F) / Math.max(18, this.camH - z);
    this.pk = k;
    this.px = this.ax + rx * k;
    this.py = this.ay + ry * k - (z - this.cz) * TILT * this.zm;
  }

  toCSS(x, y, z) {
    this.proj(x, y, z);
    return { x: (this.px * this.ps) / this.dpr, y: (this.py * this.ps) / this.dpr };
  }

  depthKey(x, y) {
    return -Math.hypot(x - this.ex, y - this.ey);
  }
  rectKey(r) {
    const qx = clamp(this.ex, r.x0, r.x1), qy = clamp(this.ey, r.y0, r.y1);
    return -Math.hypot(qx - this.ex, qy - this.ey);
  }

  /** Pile de sprites en perspective. rot = cap dans le monde, bank = roulis visuel. */
  stack(st, x, y, z, rot, bank = 0, alpha = 1, lz = LZV) {
    const ctx = this.v, L = st.layers;
    const a = this.th + rot;
    const ca = Math.cos(a), sa = Math.sin(a);
    // Vecteur « droite » de l'objet à l'écran, pour simuler l'inclinaison en virage
    const bx = -sa, by = ca;
    if (alpha !== 1) ctx.globalAlpha = alpha;
    const mid = L.length / 2;
    for (let i = 0; i < L.length; i++) {
      const l = L[i];
      if (!l) continue;
      this.proj(x, y, z + i * lz);
      const k = this.pk, o = bank * (i - mid) * 0.7 * k;
      ctx.setTransform(ca * k, sa * k, -sa * k, ca * k, this.px + bx * o, this.py + by * o);
      ctx.drawImage(l, -st.ox, -st.oy);
    }
    if (alpha !== 1) ctx.globalAlpha = 1;
  }

  glow(x, y, z, r, col, a) {
    this.proj(x, y, z);
    if (this.px < -40 || this.px > this.W + 40 || this.py < -40 || this.py > this.H + 40) return;
    this.glows.push(this.px, this.py, r * this.pk, col, a);
  }

  // ------------------------------------------------------------- Image complète
  render(g, dt) {
    this.time += dt;
    this.setup();
    const ctx = this.v, W = this.W, H = this.H, D = this.D, city = g.city;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = false;
    if (this.skyKey !== W + 'x' + H) {
      const gr = ctx.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, D.sky[1]);
      gr.addColorStop(1, D.sky[0]);
      this.sky = gr;
      this.skyKey = W + 'x' + H;
    }
    ctx.fillStyle = this.sky;
    ctx.fillRect(0, 0, W, H);

    // Sol : la rue tout en bas
    this.proj(0, 0, 0);
    const k0 = this.pk;
    ctx.imageSmoothingEnabled = true;
    ctx.setTransform(this.c * k0, this.s * k0, -this.s * k0, this.c * k0, this.px, this.py);
    ctx.drawImage(city.ground, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = rgb(this.fog, 0.4);
    ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = false;

    // Liste d'affichage
    const items = this.items;
    items.length = 0;
    this.glows.length = 0;
    const frame = (this.frameId = (this.frameId || 0) + 1);
    for (const b of city.buildings) {
      this.proj(b.cx, b.cy, 0);
      const x0 = this.px, y0 = this.py, r0 = b.rad * this.pk;
      this.proj(b.cx, b.cy, b.h);
      const x1 = this.px, y1 = this.py, r1 = b.rad * this.pk;
      if (Math.max(x0 + r0, x1 + r1) < -2 || Math.min(x0 - r0, x1 - r1) > W + 2) continue;
      if (Math.max(y0 + r0, y1 + r1) < -2 || Math.min(y0 - r0, y1 - r1) > H + 2) continue;
      b._f = frame;
      b._k = this.rectKey(b);
      items.push({ k: b._k, t: 0, o: b });
    }
    for (const cw of city.catwalks) {
      this.proj(cw.cx, cw.cy, cw.z1);
      if (this.px < -40 || this.px > W + 40 || this.py < -40 || this.py > H + 40) continue;
      items.push({ k: this.rectKey(cw), t: 1, o: cw });
    }
    const above = (o, z) => {
      // Un objet volant au-dessus d'un toit doit être dessiné après ce toit
      let k = this.depthKey(o.x, o.y);
      const sf = city.surfaceBelow(o.x, o.y, z);
      if (sf && sf.b && sf.b._f === frame) k = Math.max(k, sf.b._k + 0.01);
      return k;
    };
    for (const car of city.cars) {
      this.proj(car.x, car.y, car.z);
      if (this.px < -20 || this.px > W + 20 || this.py < -20 || this.py > H + 20) continue;
      items.push({ k: this.depthKey(car.x, car.y), t: 2, o: car });
    }
    for (const h of city.holos) {
      this.proj(h.x, h.y, h.z);
      if (this.px < -60 || this.px > W + 60 || this.py < -60 || this.py > H + 60) continue;
      items.push({ k: above(h, h.z), t: 3, o: h });
    }
    for (const e of g.enemies) {
      this.proj(e.x, e.y, e.z);
      e._sx = this.px;
      e._sy = this.py;
      e._on = this.px > -10 && this.px < W + 10 && this.py > -10 && this.py < H + 10;
      if (this.px < -60 || this.px > W + 60 || this.py < -60 || this.py > H + 60) continue;
      items.push({ k: above(e, e.z), t: 4, o: e });
    }
    for (const m of g.mines) items.push({ k: above(m, m.z), t: 5, o: m });
    items.sort((a, b) => a.k - b.k);

    for (const it of items) {
      switch (it.t) {
        case 0: this.drawBuilding(it.o); break;
        case 1: this.drawCatwalk(it.o); break;
        case 2: this.drawCar(it.o); break;
        case 3: this.drawHolo(it.o); break;
        case 4: this.drawEnemy(it.o, g); break;
        case 5: this.drawMine(it.o); break;
      }
    }

    // Le vaisseau du joueur passe toujours au premier plan (lisibilité)
    if (g.ghost && g.ghost.visible) this.drawGhost(g.ghost, g);
    if (g.ship && g.showShip) this.drawShip(g.ship, g);

    // --- Passe additive
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    const gl = this.glows;
    for (let i = 0; i < gl.length; i += 5) {
      const r = gl[i + 2];
      ctx.globalAlpha = gl[i + 4];
      ctx.drawImage(glowSprite(gl[i + 3]), gl[i] - r, gl[i + 1] - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    if (g.trails) this.drawTrails(g);
    if (g.beacon) this.drawBeacon(g.beacon);
    this.drawBullets(g);
    this.drawRings(g);
    for (const p of g.particles) {
      this.proj(p.x, p.y, p.z);
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.css;
      const sz = Math.max(1, p.size * this.pk);
      ctx.fillRect(this.px - sz / 2, this.py - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (g.lock) this.drawLock(g.lock);
    ctx.globalCompositeOperation = 'source-over';

    this.drawWeather(g, dt);
    const hz = ctx.createLinearGradient(0, 0, 0, H * 0.5);
    hz.addColorStop(0, rgb(this.haze, 0.14));
    hz.addColorStop(1, rgb(this.haze, 0));
    ctx.fillStyle = hz;
    ctx.fillRect(0, 0, W, H * 0.5);
    this.drawSpeedLines(g, dt);
    this.drawIndicators(g);
    if (g.hurt > 0) {
      const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.7);
      v.addColorStop(0, 'rgba(255,0,40,0)');
      v.addColorStop(1, `rgba(255,0,40,${(g.hurt * 0.5).toFixed(3)})`);
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, W, H);
    }
    if (g.flash > 0) {
      ctx.fillStyle = `rgba(210,220,255,${(g.flash * 0.35).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    this.present(g);
  }

  // ------------------------------------------------------------- Ville
  drawBuilding(b) {
    const ctx = this.v;
    const zmid = b.h * 0.5;
    ctx.imageSmoothingEnabled = true;
    for (const f of b.faces) {
      // Face visible si elle est orientée vers l'œil (produit vectoriel à l'écran)
      this.proj(f.ax, f.ay, zmid);
      const ax = this.px, ay = this.py;
      this.proj(f.bx, f.by, zmid);
      const ex = this.px - ax, ey = this.py - ay;
      this.proj(f.ax, f.ay, zmid + 1);
      if (ex * (this.py - ay) - ey * (this.px - ax) <= 0.0001) continue;
      // En perspective la face est un trapèze : on la découpe en bandes affines
      this.proj(f.ax, f.ay, 0);
      const kb = this.pk;
      this.proj(f.ax, f.ay, b.h);
      const n = clamp(Math.ceil((this.pk / kb - 1) / 0.05), 1, 22);
      const L = f.L;
      for (let j = 0; j < n; j++) {
        const za = (b.h * j) / n, zb = (b.h * (j + 1)) / n;
        this.proj(f.ax, f.ay, zb);
        const tx = this.px, ty = this.py;
        this.proj(f.bx, f.by, zb);
        const ux = (this.px - tx) / L, uy = (this.py - ty) / L;
        this.proj(f.ax, f.ay, za);
        const bh = zb - za;
        ctx.setTransform(ux, uy, (this.px - tx) / bh, (this.py - ty) / bh, tx, ty);
        ctx.drawImage(f.c, 0, b.h - zb, L, bh, 0, 0, L, bh + 0.6);
      }
    }
    ctx.imageSmoothingEnabled = false;
    this.proj(b.cx, b.cy, b.h);
    const k = this.pk;
    ctx.setTransform(this.c * k, this.s * k, -this.s * k, this.c * k, this.px, this.py);
    ctx.drawImage(b.roof, -b.w / 2, -b.d / 2);
    for (const d of b.decor) {
      this.stack(d.model, d.x, d.y, d.z, d.rot, 0, 1, LZ);
      const on = Math.sin(this.time * 3 + d.phase) > -0.92 ? 1 : 0.2;
      this.glow(d.x, d.y, d.z + 16, 20, d.neon, 0.4 * on);
    }
    for (const p of b.props) {
      this.stack(p.model, p.x, p.y, p.z, p.rot, 0, 1, LZ);
      if (p.type === 'antenna' && Math.sin(this.time * 4 + p.phase) > 0) this.glow(p.x, p.y, p.z + 40, 9, [255, 60, 60], 0.9);
      else if (p.type === 'sign') this.glow(p.x, p.y, p.z + 18, 20, p.neon, 0.4);
    }
    for (const gl of b.glows) {
      if (!gl.blink || Math.sin(this.time * Math.PI * gl.blink + b.id) > 0.2) this.glow(gl.x, gl.y, b.h + 1, gl.r, gl.col, 0.9);
    }
  }

  drawCatwalk(w) {
    const ctx = this.v;
    this.proj(w.cx, w.cy, w.z1);
    const k = this.pk;
    ctx.setTransform(this.c * k, this.s * k, -this.s * k, this.c * k, this.px, this.py);
    ctx.fillStyle = '#5b6378';
    ctx.fillRect(-w.w / 2, -w.d / 2, w.w, w.d);
    ctx.fillStyle = '#8c95ad';
    if (w.horiz) { ctx.fillRect(-w.w / 2, -w.d / 2, w.w, 1); ctx.fillRect(-w.w / 2, w.d / 2 - 1, w.w, 1); }
    else { ctx.fillRect(-w.w / 2, -w.d / 2, 1, w.d); ctx.fillRect(w.w / 2 - 1, -w.d / 2, 1, w.d); }
  }

  drawCar(car) {
    this.stack(car.model, car.x, car.y, car.z, car.a);
    const fx = Math.cos(car.a), fy = Math.sin(car.a);
    this.glow(car.x + fx * 9, car.y + fy * 9, car.z + 2, 11, [255, 240, 210], 0.5);
    this.glow(car.x - fx * 8, car.y - fy * 8, car.z + 2, 7, [255, 30, 60], 0.55);
    if (car.police) this.glow(car.x, car.y, car.z + 8, 16, Math.sin(this.time * 14) > 0 ? [255, 30, 60] : [40, 90, 255], 0.8);
  }

  drawHolo(h) {
    const ctx = this.v;
    ctx.globalCompositeOperation = 'lighter';
    const a = Math.random() < 0.04 ? 0.15 : 0.42 + 0.08 * Math.sin(this.time * 7);
    this.stack(h.model, h.x, h.y, h.z, h.a, 0, a);
    ctx.globalCompositeOperation = 'source-over';
    this.glow(h.x, h.y, h.z, 34, h.col, 0.22);
  }

  // ------------------------------------------------------------- Vaisseaux
  drawShip(sh, g) {
    if (sh.dead) return;
    const ctx = this.v;
    // Ombre portée tout en bas, sur un toit ou dans la rue
    const sf = g.city.surfaceBelow(sh.x, sh.y, sh.z - 1);
    this.proj(sh.x, sh.y, sf ? sf.z1 : 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(this.px, this.py, 9 * this.pk, 6 * this.pk, 0, 0, TAU);
    ctx.fill();
    const blink = sh.inv > 0 && !sh.boosting && Math.floor(this.time * 20) % 2 === 0;
    if (!blink) this.stack(g.shipModel, sh.x, sh.y, sh.z, sh.a + sh.spin, sh.bank);
    const fx = Math.cos(sh.a), fy = Math.sin(sh.a);
    const pw = sh.boosting ? 1 : clamp((sh.v - 40) / 80, 0, 1);
    this.glow(sh.x - fx * 12, sh.y - fy * 12, sh.z + 2, 8 + pw * 12, g.shipCol.engine, 0.4 + pw * 0.45);
    this.glow(sh.x + fx * 12, sh.y + fy * 12, sh.z + 3, 6, [255, 250, 220], 0.15);
    if (g.shipCol.police) this.glow(sh.x - fx * 2, sh.y - fy * 2, sh.z + 8, 9, Math.sin(this.time * 10) > 0 ? [255, 40, 60] : [60, 120, 255], 0.7);
    if (sh.shieldHit > 0) {
      this.proj(sh.x, sh.y, sh.z + 4);
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(120,220,255,${(sh.shieldHit * 0.9).toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(this.px, this.py, 15 * this.pk, 0, TAU);
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  drawGhost(gh, g) {
    const ctx = this.v;
    ctx.globalCompositeOperation = 'lighter';
    this.stack(g.shipModel, gh.x, gh.y, gh.z, gh.a, gh.bank, 0.3);
    ctx.globalCompositeOperation = 'source-over';
  }

  drawEnemy(e) {
    this.stack(e.model, e.x, e.y, e.z, e.a, e.bank || 0);
    const ca = Math.cos(e.a), sa = Math.sin(e.a);
    if (e.turrets) for (const t of e.turrets) {
      if (t.dead) continue;
      const tx = e.x + t.ox * ca - t.oy * sa, ty = e.y + t.ox * sa + t.oy * ca;
      this.stack(t.model, tx, ty, e.z + 10 * LZV, t.aim);
    }
    if (e.type === 'drone') this.glow(e.x, e.y, e.z, 9, Math.sin(this.time * 12 + e.id) > 0 ? [255, 40, 60] : [60, 120, 255], 0.75);
    else if (e.type === 'gunship') {
      for (const s of [-9, 0, 9]) this.glow(e.x - ca * 28 - sa * s, e.y - sa * 28 + ca * s, e.z + 4, 16, [255, 140, 50], 0.6);
      this.glow(e.x, e.y, e.z + 12, 44, [255, 42, 109], 0.14);
    } else {
      this.glow(e.x - ca * 10, e.y - sa * 10, e.z + 2, 11, e.type === 'target' ? [255, 160, 40] : [255, 40, 60], 0.7);
      if (e.type === 'interceptor') this.glow(e.x, e.y, e.z + 8, 14, Math.sin(this.time * 14) > 0 ? [255, 30, 60] : [40, 90, 255], 0.8);
      if (e.type === 'target') this.glow(e.x, e.y, e.z + 6, 24, [255, 160, 40], 0.25 + 0.15 * Math.sin(this.time * 6));
    }
    if (e.hitT > 0) this.glow(e.x, e.y, e.z + 3, e.type === 'gunship' ? 40 : 14, [255, 255, 255], Math.min(1, e.hitT * 4));
  }

  drawMine(m) {
    this.stack(m.model, m.x, m.y, m.z, this.time * 2);
    this.glow(m.x, m.y, m.z + 2, 12, [255, 70, 40], 0.5 + 0.4 * Math.sin(this.time * 10 + m.id));
  }

  // ------------------------------------------------------------- Effets
  drawTrails(g) {
    const ctx = this.v;
    ctx.lineCap = 'round';
    for (const tr of g.trails) {
      const pts = tr.pts, n = pts.length;
      if (n < 2) continue;
      for (let i = 1; i < n; i++) {
        const a = pts[i - 1], b = pts[i];
        const kk = i / n;
        const alpha = kk * kk * tr.alpha;
        if (alpha < 0.02) continue;
        this.proj(a.x, a.y, a.z);
        const x1 = this.px, y1 = this.py;
        this.proj(b.x, b.y, b.z);
        const col = tr.rainbow ? RAINBOW[Math.floor(i / 3) % RAINBOW.length] : tr.col;
        ctx.strokeStyle = rgb(col, alpha);
        ctx.lineWidth = (0.6 + kk * tr.w) * this.pk;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(this.px, this.py);
        ctx.stroke();
      }
    }
  }

  drawBullets(g) {
    const ctx = this.v;
    ctx.lineCap = 'round';
    for (const b of g.bullets) {
      this.proj(b.x, b.y, b.z);
      const x2 = this.px, y2 = this.py;
      this.proj(b.x - b.vx * 0.035, b.y - b.vy * 0.035, b.z);
      ctx.strokeStyle = b.css;
      ctx.lineWidth = (b.enemy ? 2.4 : 1.4) * this.pk;
      ctx.beginPath();
      ctx.moveTo(this.px, this.py);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (b.enemy) {
        const r = 7 * this.pk;
        ctx.drawImage(glowSprite(b.col), x2 - r, y2 - r, r * 2, r * 2);
      }
    }
    for (const m of g.missiles) {
      this.proj(m.x, m.y, m.z);
      const r = 8 * this.pk;
      ctx.drawImage(glowSprite([255, 170, 80]), this.px - r, this.py - r, r * 2, r * 2);
      ctx.fillStyle = '#fff';
      ctx.fillRect(this.px - 0.5, this.py - 0.5, 1.5, 1.5);
    }
  }

  drawRings(g) {
    const ctx = this.v;
    for (const r of g.rings) {
      this.proj(r.x, r.y, r.z);
      const t = r.t / r.max;
      ctx.strokeStyle = rgb(r.col, (1 - t) * 0.9);
      ctx.lineWidth = Math.max(1, (1 - t) * 3 * this.pk);
      ctx.beginPath();
      ctx.arc(this.px, this.py, (r.r0 + (r.r1 - r.r0) * Math.sqrt(t)) * this.pk, 0, TAU);
      ctx.stroke();
    }
  }

  drawBeacon(bc) {
    const ctx = this.v;
    this.proj(bc.x, bc.y, 0);
    const bx = this.px, by = this.py;
    this.proj(bc.x, bc.y, bc.z + 70);
    const col = bc.col;
    // Colonne de lumière depuis la rue jusqu'au ciel
    ctx.strokeStyle = rgb(col, 0.3);
    ctx.lineWidth = 7 * this.pk;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(this.px, this.py);
    ctx.stroke();
    ctx.strokeStyle = rgb([255, 255, 255], 0.5);
    ctx.lineWidth = 1;
    ctx.stroke();
    // Anneau à traverser à l'altitude de vol
    this.proj(bc.x, bc.y, bc.z);
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 5);
    ctx.strokeStyle = rgb(col, 0.7 + 0.3 * pulse);
    ctx.lineWidth = 2 * this.pk;
    ctx.beginPath();
    ctx.arc(this.px, this.py, bc.r * this.pk, 0, TAU);
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const t = (this.time * 0.8 + i / 3) % 1;
      ctx.strokeStyle = rgb(col, (1 - t) * 0.6);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(this.px, this.py, bc.r * (1 + t * 0.8) * this.pk, 0, TAU);
      ctx.stroke();
    }
    const r = 30 * this.pk;
    ctx.drawImage(glowSprite(col), this.px - r, this.py - r, r * 2, r * 2);
  }

  drawLock(e) {
    const ctx = this.v;
    this.proj(e.x, e.y, e.z + 3);
    const r = (e.radius + 6) * this.pk;
    const rot = this.time * 2;
    ctx.strokeStyle = e.type === 'target' || e.type === 'gunship' ? 'rgba(255,180,60,0.95)' : 'rgba(255,60,90,0.9)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const a = rot + (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.arc(this.px, this.py, r, a, a + 0.6);
      ctx.stroke();
    }
  }

  /** Flèches au bord de l'écran vers les ennemis hors champ. */
  drawIndicators(g) {
    const ctx = this.v, W = this.W, H = this.H;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const cx = W / 2, cy = H * this.anchorY;
    for (const e of g.enemies) {
      if (e._on || e.dead || e._sx === undefined) continue;
      const dx = e._sx - cx, dy = e._sy - cy;
      const k = Math.min((W / 2 - 6) / Math.abs(dx || 1e-3), (dy < 0 ? cy - 24 : H - cy - 34) / Math.abs(dy || 1e-3));
      const x = cx + dx * k, y = cy + dy * k;
      const a = Math.atan2(dy, dx);
      const big = e.type === 'gunship' || e.type === 'target';
      const s = big ? 6 : 4;
      ctx.fillStyle = big ? '#ffb347' : '#ff2a6d';
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * s, y + Math.sin(a) * s);
      ctx.lineTo(x + Math.cos(a + 2.5) * s, y + Math.sin(a + 2.5) * s);
      ctx.lineTo(x + Math.cos(a - 2.5) * s, y + Math.sin(a - 2.5) * s);
      ctx.fill();
    }
  }

  drawWeather(g, dt) {
    const ctx = this.v, W = this.W, H = this.H, D = this.D;
    const n = Math.round(D.rain * this.quality.rain * (W * H) / (212 * 420));
    const dust = D.weather === 'dust';
    while (this.rain.length < n) {
      this.rain.push({ x: Math.random() * W, y: Math.random() * H, l: 3 + Math.random() * 7, v: dust ? 10 + Math.random() * 20 : 240 + Math.random() * 160, p: Math.random() * 6 });
    }
    this.rain.length = Math.min(this.rain.length, n);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const spin = g.camSpin || 0, fwd = g.forward || 0;
    if (dust) {
      ctx.fillStyle = 'rgba(255,190,120,0.5)';
      for (const d of this.rain) {
        d.x += (d.v + spin * 50) * dt;
        d.y += Math.sin(this.time + d.p) * 6 * dt + fwd * dt;
        d.x = (d.x + W) % W;
        d.y = (d.y + H) % H;
        ctx.fillRect(d.x | 0, d.y | 0, 1, 1);
      }
    } else {
      ctx.strokeStyle = 'rgba(170,195,255,0.3)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const slant = 0.18 + spin * 0.4;
      for (const d of this.rain) {
        d.y += (d.v + fwd) * dt;
        d.x += spin * 70 * dt + d.v * 0.05 * dt;
        if (d.y > H) { d.y -= H + 10; d.x = Math.random() * W; }
        d.x = (d.x + W) % W;
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - d.l * slant, d.y - d.l * (1 + fwd / 400));
      }
      ctx.stroke();
    }
  }

  drawSpeedLines(g, dt) {
    const ctx = this.v, W = this.W, H = this.H;
    const sp = g.speedFx || 0;
    if (sp > 0.05 && Math.random() < sp * 1.6) {
      const side = Math.random() < 0.5 ? Math.random() * W * 0.32 : W - Math.random() * W * 0.32;
      this.speedLines.push({ x: side, y: -10, l: 12 + Math.random() * 30, v: 360 + Math.random() * 240 });
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = `rgba(255,255,255,${(0.18 + sp * 0.3).toFixed(3)})`;
    ctx.beginPath();
    for (let i = this.speedLines.length - 1; i >= 0; i--) {
      const l = this.speedLines[i];
      l.y += l.v * dt;
      if (l.y > H + 30) { this.speedLines.splice(i, 1); continue; }
      ctx.moveTo(l.x, l.y);
      ctx.lineTo(l.x, l.y - l.l);
    }
    ctx.stroke();
  }

  present(g) {
    const m = this.main, cw = this.cw, ch = this.ch;
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.globalCompositeOperation = 'source-over';
    m.globalAlpha = 1;
    m.imageSmoothingEnabled = false;
    let ox = 0, oy = 0;
    if (g.shake > 0) {
      ox = (Math.random() - 0.5) * g.shake * this.ps * 4;
      oy = (Math.random() - 0.5) * g.shake * this.ps * 4;
    }
    const W = this.W, H = this.H, ps = this.ps;
    if (g.glitch > 0) {
      m.fillStyle = '#000';
      m.fillRect(0, 0, cw, ch);
      const strips = 14;
      for (let i = 0; i < strips; i++) {
        const sy = (H / strips) * i, sh = H / strips;
        const off = Math.random() < g.glitch ? (Math.random() - 0.5) * 30 * g.glitch : 0;
        m.drawImage(this.view, 0, sy, W, sh, off * ps + ox, sy * ps + oy, W * ps, sh * ps + 1);
      }
      m.globalCompositeOperation = 'lighter';
      m.globalAlpha = 0.35 * g.glitch;
      m.drawImage(this.view, 3 * ps, 0, W * ps, H * ps);
      m.globalAlpha = 1;
      m.globalCompositeOperation = 'source-over';
    } else m.drawImage(this.view, ox, oy, W * ps, H * ps);
    if (this.quality.bloom) {
      const b1 = this.b1.getContext('2d'), b2 = this.b2.getContext('2d');
      b1.globalCompositeOperation = 'source-over';
      b1.imageSmoothingEnabled = true;
      b1.drawImage(this.view, 0, 0, this.b1.width, this.b1.height);
      b1.globalCompositeOperation = 'multiply';
      b1.drawImage(this.b1, 0, 0);
      b1.globalCompositeOperation = 'source-over';
      b2.imageSmoothingEnabled = true;
      b2.drawImage(this.b1, 0, 0, this.b2.width, this.b2.height);
      m.imageSmoothingEnabled = true;
      m.globalCompositeOperation = 'lighter';
      m.globalAlpha = 0.55;
      m.drawImage(this.b2, ox, oy, cw, ch);
      m.globalAlpha = 0.35;
      m.drawImage(this.b1, ox, oy, cw, ch);
      m.globalAlpha = 1;
      m.globalCompositeOperation = 'source-over';
    }
  }
}

export { RAINBOW, LZ };
