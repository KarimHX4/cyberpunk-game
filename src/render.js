// Rendu : petite résolution interne (pixel art) agrandie à l'écran,
// caméra qui tourne avec le coureur, tri en profondeur des piles,
// passe additive pour les néons, pluie et bloom.
import { makeCanvas, drawStack, glowSprite } from './stack.js';
import { runnerModel, RUN_FRAMES } from './models.js';
import { hex, rgb, clamp, mix, TAU } from './util.js';

const RAINBOW = [[255, 42, 109], [255, 158, 0], [255, 240, 80], [57, 255, 136], [5, 217, 232], [150, 90, 255]];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.main = canvas.getContext('2d');
    this.view = makeCanvas(2, 2);
    this.v = this.view.getContext('2d');
    this.b1 = makeCanvas(2, 2);
    this.b2 = makeCanvas(2, 2);
    this.cam = { x: 0, y: 0, z: 0, a: 0, zoom: 1 };
    this.quality = { bloom: true, rain: 1 };
    this.items = [];
    this.glows = [];
    this.rain = [];
    this.speedLines = [];
    this.splashes = [];
    this.time = 0;
    this.anchorY = 0.68;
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
    const ps = Math.max(1, Math.round(Math.min(cw, ch) / 176));
    this.ps = ps;
    this.W = Math.ceil(cw / ps);
    this.H = Math.ceil(ch / ps);
    this.view.width = this.W;
    this.view.height = this.H;
    this.b1.width = Math.ceil(this.W / 2);
    this.b1.height = Math.ceil(this.H / 2);
    this.b2.width = Math.ceil(this.W / 5);
    this.b2.height = Math.ceil(this.H / 5);
    this.v.imageSmoothingEnabled = false;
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

  proj(x, y, z) {
    const dx = x - this.cx, dy = y - this.cy;
    const ry = dx * this.s + dy * this.c;
    this.px = this.ax + (dx * this.c - dy * this.s) * this.zm;
    this.py = this.ay + ry * this.zm - (z - this.cz) * this.zm;
    this.pr = ry;
  }

  /** Position écran (pixels CSS) d'un point du monde, pour le HUD. */
  toCSS(x, y, z) {
    this.proj(x, y, z);
    return { x: (this.px * this.ps) / this.dpr, y: (this.py * this.ps) / this.dpr };
  }

  render(g, dt) {
    this.time += dt;
    const ctx = this.v, W = this.W, H = this.H, D = this.D, city = g.city;
    const cam = this.cam;
    const th = -Math.PI / 2 - cam.a;
    this.th = th;
    this.c = Math.cos(th);
    this.s = Math.sin(th);
    this.cx = cam.x;
    this.cy = cam.y;
    this.cz = cam.z;
    this.zm = cam.zoom;
    this.ax = W / 2;
    this.ay = H * this.anchorY;
    const zm = this.zm, c = this.c, s = this.s;

    // --- Fond
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (this.skyKey !== W + 'x' + H) {
      const gr = ctx.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, D.sky[1]);
      gr.addColorStop(1, D.sky[0]);
      this.sky = gr;
      this.skyKey = W + 'x' + H;
    }
    ctx.fillStyle = this.sky;
    ctx.fillRect(0, 0, W, H);

    // --- Sol (rue, tout en bas du canyon)
    this.proj(0, 0, 0);
    ctx.setTransform(c * zm, s * zm, -s * zm, c * zm, this.px, this.py);
    ctx.drawImage(city.ground, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = rgb(this.fog, 0.42);
    ctx.fillRect(0, 0, W, H);

    // --- Liste d'affichage triée en profondeur
    const items = this.items;
    items.length = 0;
    this.glows.length = 0;
    const frame = (this.frameId = (this.frameId || 0) + 1);
    for (const b of city.buildings) {
      this.proj(b.cx, b.cy, 0);
      const r = b.rad * zm;
      if (this.px + r < -4 || this.px - r > W + 4) continue;
      if (this.py + r < -4 || this.py - r - b.h * zm > H + 4) continue;
      const it = { k: this.pr, t: 0, o: b, sx: this.px, sy: this.py, kids: null };
      b._f = frame;
      b._it = it;
      items.push(it);
    }
    for (const cw of city.catwalks) {
      this.proj(cw.cx, cw.cy, 0);
      if (this.px < -60 || this.px > W + 60 || this.py < -80 || this.py - cw.z1 * zm > H + 60) continue;
      items.push({ k: this.pr, t: 1, o: cw, sx: this.px, sy: this.py });
    }
    for (const car of city.cars) {
      this.proj(car.x, car.y, car.z);
      if (this.px < -20 || this.px > W + 20 || this.py < -20 || this.py > H + 20) continue;
      items.push({ k: this.pr, t: 2, o: car, sx: this.px, sy: this.py });
    }
    for (const h of city.holos) {
      this.proj(h.x, h.y, h.z);
      if (this.px < -50 || this.px > W + 50 || this.py < -40 || this.py > H + 50) continue;
      items.push({ k: this.pr + 2000, t: 3, o: h, sx: this.px, sy: this.py });
    }
    const actors = [];
    if (g.ghost && g.ghost.visible) actors.push({ t: 5, o: g.ghost });
    if (g.player && g.showPlayer) actors.push({ t: 4, o: g.player });
    let playerK = 0;
    this.playerScreen = null;
    this.playerParent = null;
    for (const a of actors) {
      const p = a.o;
      this.proj(p.x, p.y, p.z);
      a.k = this.pr;
      a.sx = this.px;
      a.sy = this.py;
      if (a.t === 4) { playerK = this.pr; this.playerScreen = [this.px, this.py, p.z, this.pr]; }
      const sf = city.surfaceBelow(p.x, p.y, p.z + 0.5);
      a.surf = sf;
      const pb = sf && sf.b && sf.kind !== 'cat' ? sf.b : null;
      if (a.t === 4) this.playerParent = pb;
      if (pb && pb._f === frame && p.z >= pb.h - 0.5) {
        (pb._it.kids || (pb._it.kids = [])).push(a);
      } else items.push(a);
    }
    items.sort((a, b) => a.k - b.k);

    // --- Dessin
    for (const it of items) {
      switch (it.t) {
        case 0: this.drawBuilding(it, g, playerK); break;
        case 1: this.drawCatwalk(it); break;
        case 2: this.drawCar(it); break;
        case 3: this.drawHolo(it); break;
        default: this.drawActor(it, g);
      }
    }

    // --- Passe additive : halos, balise de livraison, traînée, particules
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    for (const gl of this.glows) {
      const r = gl.r * zm;
      ctx.globalAlpha = gl.a;
      ctx.drawImage(glowSprite(gl.col), gl.x - r, gl.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    if (g.beacon) this.drawBeacon(g.beacon, g);
    if (g.trail && g.trail.length > 1) this.drawTrail(g);
    for (const p of g.particles) {
      this.proj(p.x, p.y, p.z);
      const a = clamp(p.life / p.max, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.css;
      const sz = p.size * zm;
      ctx.fillRect(this.px - sz / 2, this.py - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    this.drawWeather(g, dt);

    // Brume atmosphérique au loin
    const hz = ctx.createLinearGradient(0, 0, 0, H * 0.55);
    hz.addColorStop(0, rgb(this.haze, 0.16));
    hz.addColorStop(1, rgb(this.haze, 0));
    ctx.fillStyle = hz;
    ctx.fillRect(0, 0, W, H * 0.55);

    // Lignes de vitesse
    this.drawSpeedLines(g, dt);

    if (g.flash > 0) {
      ctx.fillStyle = `rgba(210,220,255,${(g.flash * 0.35).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    this.present(g);
  }

  drawBuilding(it, g, playerK) {
    const ctx = this.v, b = it.o, zm = this.zm, c = this.c, s = this.s, H = this.H;
    const A = c * zm, B = s * zm;
    const hw = b.w / 2, hd = b.d / 2;
    const ey = Math.abs(B) * hw + Math.abs(A) * hd;
    const sx = it.sx, sy = it.sy;

    // Découpe des immeubles qui masqueraient le coureur
    let top = b.h, cut = false;
    if (this.playerScreen && g.showPlayer && it.k > playerK && b !== this.playerParent) {
      const [psx, , pz, pk] = this.playerScreen;
      const exr = (Math.abs(c) * hw + Math.abs(s) * hd) * zm;
      const exy = Math.abs(s) * hw + Math.abs(c) * hd;
      if (Math.abs(sx - psx) < exr + 7 * zm && it.k - exy > pk - 2) {
        const zc = Math.floor(pz + Math.max(0, it.k - exy - pk) - 16);
        if (zc < b.h) { top = Math.max(0, zc); cut = true; }
      }
    }

    // Enseignes de façade situées derrière l'immeuble
    for (const d of b.decor) {
      this.proj(d.x, d.y, d.z);
      d._k = this.pr;
      d._x = this.px;
      d._y = this.py;
      if (d._k < it.k) this.drawDecor(d);
    }

    // Façades tournées vers la caméra (normale vers le bas de l'écran)
    for (const f of b.faces) {
      if (f.nx * s + f.ny * c <= 0.001 || top <= 0) continue;
      this.proj(f.ax, f.ay, 0);
      const px = this.px, py = this.py;
      this.proj(f.bx, f.by, 0);
      const ex = (this.px - px) / f.L, eyy = (this.py - py) / f.L;
      ctx.setTransform(ex, eyy, 0, zm, px, py - b.h * zm);
      const r0 = b.h - top;
      ctx.drawImage(f.c, 0, r0, f.L, top, 0, r0, f.L, top);
    }
    const yy = sy - top * zm;
    const visibleTop = yy + ey >= 0 && yy - ey <= H;
    if (visibleTop) {
      ctx.setTransform(A, B, -B, A, sx, yy);
      if (cut) {
        ctx.globalAlpha = 0.5;
        ctx.drawImage(b.roof, -hw, -hd);
        ctx.globalAlpha = 1;
      } else ctx.drawImage(b.roof, -hw, -hd);
    }
    for (const d of b.decor) if (d._k >= it.k) this.drawDecor(d);

    if (!cut) {
      for (const gl of b.glows) {
        this.proj(gl.x, gl.y, b.h + 1);
        const on = !gl.blink || Math.sin(this.time * Math.PI * gl.blink + b.id) > 0.2;
        if (on) this.glows.push({ x: this.px, y: this.py, r: gl.r, col: gl.col, a: 0.9 });
      }
      // Toit : accessoires + acteurs qui s'y trouvent, triés entre eux
      const kids = it.kids || [];
      for (const p of b.props) {
        this.proj(p.x, p.y, p.z);
        kids.push({ k: this.pr, t: 9, o: p, sx: this.px, sy: this.py });
      }
      kids.sort((a, b2) => a.k - b2.k);
      for (const k of kids) {
        if (k.t === 9) this.drawProp(k);
        else this.drawActor(k, g);
      }
      for (const L of b.lasers) this.drawLaser(L);
    } else if (it.kids) for (const k of it.kids) this.drawActor(k, g);
  }

  drawDecor(d) {
    drawStack(this.v, d.model, d._x, d._y, this.th + d.rot, this.zm);
    const flick = Math.sin(this.time * 3 + d.phase) > -0.92 ? 1 : 0.2;
    this.proj(d.x, d.y, d.z + 12);
    this.glows.push({ x: this.px, y: this.py, r: 18, col: d.neon, a: 0.4 * flick });
  }

  drawProp(k) {
    const p = k.o;
    drawStack(this.v, p.model, k.sx, k.sy, this.th + p.rot, this.zm);
    if (p.type === 'antenna') {
      if (Math.sin(this.time * 4 + p.phase) > 0) {
        this.proj(p.x, p.y, p.z + 29);
        this.glows.push({ x: this.px, y: this.py, r: 9, col: [255, 60, 60], a: 0.9 });
      }
    } else if (p.type === 'sign') {
      this.proj(p.x, p.y, p.z + 13);
      this.glows.push({ x: this.px, y: this.py, r: 20, col: p.neon, a: 0.4 });
    } else if (p.type === 'post') {
      this.proj(p.x, p.y, p.z + 9);
      this.glows.push({ x: this.px, y: this.py, r: 6, col: [255, 60, 90], a: 0.8 });
    }
  }

  drawLaser(L) {
    const ctx = this.v;
    const fl = 0.75 + 0.25 * Math.sin(this.time * 40 + L.phase);
    this.proj(L.ax, L.ay, L.z);
    const x1 = this.px, y1 = this.py;
    this.proj(L.bx, L.by, L.z);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(255,40,90,${(0.35 * fl).toFixed(3)})`;
    ctx.lineWidth = 3 * this.zm;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(this.px, this.py);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255,170,190,${fl.toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }

  drawCatwalk(it) {
    const ctx = this.v, w = it.o, zm = this.zm;
    const A = this.c * zm, B = this.s * zm;
    for (let z = w.z0; z <= w.z1; z++) {
      ctx.setTransform(A, B, -B, A, it.sx, it.sy - z * zm);
      ctx.fillStyle = z === w.z1 ? '#5b6378' : '#2b3040';
      ctx.fillRect(-w.w / 2, -w.d / 2, w.w, w.d);
      if (z === w.z1) {
        ctx.fillStyle = '#8c95ad';
        if (w.horiz) { ctx.fillRect(-w.w / 2, -w.d / 2, w.w, 1); ctx.fillRect(-w.w / 2, w.d / 2 - 1, w.w, 1); }
        else { ctx.fillRect(-w.w / 2, -w.d / 2, 1, w.d); ctx.fillRect(w.w / 2 - 1, -w.d / 2, 1, w.d); }
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        for (let t = 0; t < (w.horiz ? w.w : w.d); t += 3) {
          if (w.horiz) ctx.fillRect(-w.w / 2 + t, -w.d / 2 + 1, 1, w.d - 2);
          else ctx.fillRect(-w.w / 2 + 1, -w.d / 2 + t, w.w - 2, 1);
        }
      }
    }
  }

  drawCar(it) {
    const car = it.o;
    drawStack(this.v, car.model, it.sx, it.sy, this.th + car.a, this.zm);
    const fx = Math.cos(car.a), fy = Math.sin(car.a);
    this.proj(car.x + fx * 9, car.y + fy * 9, car.z + 1.5);
    this.glows.push({ x: this.px, y: this.py, r: 11, col: [255, 240, 210], a: 0.55 });
    this.proj(car.x - fx * 8, car.y - fy * 8, car.z + 1.5);
    this.glows.push({ x: this.px, y: this.py, r: 7, col: [255, 30, 60], a: 0.6 });
    if (car.police) {
      const red = Math.sin(this.time * 14) > 0;
      this.proj(car.x, car.y, car.z + 6);
      this.glows.push({ x: this.px, y: this.py, r: 16, col: red ? [255, 30, 60] : [40, 90, 255], a: 0.8 });
    }
  }

  drawHolo(it) {
    const h = it.o, ctx = this.v;
    ctx.globalCompositeOperation = 'lighter';
    const fl = Math.random() < 0.04 ? 0.15 : 0.42 + 0.08 * Math.sin(this.time * 7);
    ctx.globalAlpha = fl;
    drawStack(ctx, h.model, it.sx, it.sy, this.th + h.a, this.zm);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this.glows.push({ x: it.sx, y: it.sy - 4 * this.zm, r: 34, col: h.col, a: 0.22 });
  }

  drawActor(it, g) {
    const ctx = this.v, p = it.o, zm = this.zm;
    const isGhost = it.t === 5;
    // Ombre portée : indispensable pour juger un saut
    if (it.surf) {
      this.proj(p.x, p.y, it.surf.z1);
      const dz = Math.max(0, p.z - it.surf.z1);
      const r = Math.max(1.5, 4 - dz * 0.03) * zm;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(0,0,0,${isGhost ? 0.15 : clamp(0.55 - dz * 0.006, 0.18, 0.55).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(this.px, this.py, r, 0, TAU);
      ctx.fill();
    }
    const model = isGhost ? g.ghostModel : g.playerModel;
    if (!model) return;
    const pose = p.pose();
    let st, rot = this.th + p.heading;
    if (pose === 'run') st = model.run[Math.floor(p.dist / 3.1) % RUN_FRAMES];
    else st = model[pose];
    if (p.state === 'roll') rot += (1 - clamp(p.stateT / 0.34, 0, 1)) * TAU;
    if (isGhost) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5;
    }
    drawStack(ctx, st, it.sx, it.sy, rot, zm);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (!isGhost) {
      // Visière et sac lumineux
      const fx = Math.cos(p.heading), fy = Math.sin(p.heading);
      const vz = pose === 'slide' ? 3 : 11;
      this.proj(p.x + fx * 1.2, p.y + fy * 1.2, p.z + vz);
      this.glows.push({ x: this.px, y: this.py, r: 6, col: g.skinCol.visor, a: 0.8 });
      this.proj(p.x - fx * 2.5, p.y - fy * 2.5, p.z + (pose === 'slide' ? 2 : 7));
      this.glows.push({ x: this.px, y: this.py, r: 7, col: g.skinCol.pack, a: 0.55 });
    }
  }

  drawBeacon(bc, g) {
    const ctx = this.v, zm = this.zm;
    this.proj(bc.x, bc.y, bc.z);
    const x = this.px, y = this.py;
    const col = bc.col;
    // Colonne de lumière
    const hgt = 170 * zm;
    const gr = ctx.createLinearGradient(0, y, 0, y - hgt);
    gr.addColorStop(0, rgb(col, 0.55));
    gr.addColorStop(1, rgb(col, 0));
    ctx.fillStyle = gr;
    ctx.fillRect(x - 4 * zm, y - hgt, 8 * zm, hgt);
    ctx.fillStyle = rgb([255, 255, 255], 0.5);
    ctx.fillRect(x - 0.5, y - hgt * 0.7, 1, hgt * 0.7);
    // Anneaux qui montent
    ctx.lineWidth = 1;
    for (let i = 0; i < 7; i++) {
      const zz = ((this.time * 14 + i * 8) % 56);
      const a = (1 - zz / 56) * 0.8;
      ctx.strokeStyle = rgb(col, a);
      ctx.beginPath();
      ctx.arc(x, y - zz * zm, (9 - zz * 0.05) * zm, 0, TAU);
      ctx.stroke();
    }
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 5);
    ctx.strokeStyle = rgb(col, 0.6 + 0.4 * pulse);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, (10 + pulse * 2) * zm, 0, TAU);
    ctx.stroke();
    ctx.drawImage(glowSprite(col), x - 26 * zm, y - 26 * zm, 52 * zm, 52 * zm);
  }

  drawTrail(g) {
    const ctx = this.v, tr = g.trail, n = tr.length;
    const rainbow = g.skinCol.rainbow;
    ctx.lineCap = 'round';
    for (let i = 1; i < n; i++) {
      const a = tr[i - 1], b = tr[i];
      const k = i / n;
      const alpha = k * k * g.trailAlpha;
      if (alpha < 0.02) continue;
      this.proj(a.x, a.y, a.z + 7);
      const x1 = this.px, y1 = this.py;
      this.proj(b.x, b.y, b.z + 7);
      const col = rainbow ? RAINBOW[Math.floor(i / 3) % RAINBOW.length] : g.skinCol.trail;
      ctx.strokeStyle = rgb(col, alpha);
      ctx.lineWidth = (1 + k * 2.2) * this.zm;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(this.px, this.py);
      ctx.stroke();
    }
  }

  drawWeather(g, dt) {
    const ctx = this.v, W = this.W, H = this.H, D = this.D;
    const n = Math.round(D.rain * this.quality.rain * (W * H) / (212 * 420));
    const dust = D.weather === 'dust';
    while (this.rain.length < n) {
      this.rain.push({ x: Math.random() * W, y: Math.random() * H, l: 3 + Math.random() * 6, v: dust ? 10 + Math.random() * 20 : 220 + Math.random() * 160, p: Math.random() * 6 });
    }
    this.rain.length = Math.min(this.rain.length, n);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const spin = g.camSpin || 0;
    if (dust) {
      ctx.fillStyle = 'rgba(255,190,120,0.5)';
      for (const d of this.rain) {
        d.x += (d.v + spin * 40) * dt;
        d.y += Math.sin(this.time + d.p) * 6 * dt + (g.forward || 0) * dt * 0.6;
        if (d.x > W) d.x -= W; if (d.x < 0) d.x += W;
        if (d.y > H) d.y -= H; if (d.y < 0) d.y += H;
        ctx.fillRect(d.x | 0, d.y | 0, 1, 1);
      }
    } else {
      ctx.strokeStyle = 'rgba(170,195,255,0.32)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const slant = 0.18 + spin * 0.5;
      for (const d of this.rain) {
        d.y += (d.v + (g.forward || 0) * 0.7) * dt;
        d.x += d.v * slant * dt * 0.3 + spin * 60 * dt;
        if (d.y > H) { d.y -= H + 10; d.x = Math.random() * W; }
        if (d.x > W) d.x -= W; if (d.x < 0) d.x += W;
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - d.l * slant, d.y - d.l);
      }
      ctx.stroke();
      // Éclaboussures sur les toits autour du coureur
      if (dt > 0) {
        for (let k = 0; k < 2; k++) {
          const x = this.cx + (Math.random() - 0.5) * 160, y = this.cy + (Math.random() - 0.5) * 200;
          const sf = g.city.surfaceBelow(x, y, 999);
          if (sf) this.splashes.push({ x, y, z: sf.z1, t: 0 });
        }
      }
      ctx.strokeStyle = 'rgba(190,210,255,0.5)';
      for (let i = this.splashes.length - 1; i >= 0; i--) {
        const sp = this.splashes[i];
        sp.t += dt;
        if (sp.t > 0.28) { this.splashes.splice(i, 1); continue; }
        this.proj(sp.x, sp.y, sp.z);
        ctx.globalAlpha = 1 - sp.t / 0.28;
        ctx.beginPath();
        ctx.arc(this.px, this.py, 0.5 + sp.t * 9 * this.zm, 0, TAU);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (this.splashes.length > 60) this.splashes.splice(0, this.splashes.length - 60);
    }
  }

  drawSpeedLines(g, dt) {
    const ctx = this.v, W = this.W, H = this.H;
    const sp = g.speedFx || 0;
    if (sp > 0.05 && Math.random() < sp * 1.4) {
      const side = Math.random() < 0.5 ? Math.random() * W * 0.3 : W - Math.random() * W * 0.3;
      this.speedLines.push({ x: side, y: -10, l: 10 + Math.random() * 25, v: 300 + Math.random() * 200 });
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = `rgba(255,255,255,${(0.2 + sp * 0.3).toFixed(3)})`;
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
      ox = (Math.random() - 0.5) * g.shake * this.ps * 3;
      oy = (Math.random() - 0.5) * g.shake * this.ps * 3;
    }
    const W = this.W, H = this.H, ps = this.ps;
    if (g.glitch > 0) {
      m.fillStyle = '#000';
      m.fillRect(0, 0, cw, ch);
      const strips = 14;
      for (let i = 0; i < strips; i++) {
        const sy = (H / strips) * i, sh = H / strips;
        const off = Math.random() < g.glitch ? (Math.random() - 0.5) * 30 * g.glitch : 0;
        m.drawImage(this.view, 0, sy, W, sh, (off) * ps + ox, sy * ps + oy, W * ps, sh * ps + 1);
      }
      m.globalCompositeOperation = 'lighter';
      m.globalAlpha = 0.35 * g.glitch;
      m.drawImage(this.view, 3 * ps, 0, W * ps, H * ps);
      m.globalAlpha = 1;
      m.globalCompositeOperation = 'source-over';
    } else {
      m.drawImage(this.view, ox, oy, W * ps, H * ps);
    }
    if (this.quality.bloom) {
      const b1 = this.b1.getContext('2d'), b2 = this.b2.getContext('2d');
      b1.globalCompositeOperation = 'source-over';
      b1.imageSmoothingEnabled = true;
      b1.drawImage(this.view, 0, 0, this.b1.width, this.b1.height);
      // Carré de l'image = seuil doux : seules les zones claires bavent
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

export { RAINBOW, mix };
