// Rendu en vue de poursuite : la caméra suit le vaisseau par l'arrière, légèrement
// au-dessus, l'horizon en haut de l'écran. Les tours sont des boîtes texturées
// (façades dessinées en bandes verticales), les vaisseaux restent des piles de
// sprites projetées en 3D (chaque tranche est un plan incliné dans la scène).
// Petite résolution interne agrandie au pixel près, néons additifs, bloom.
import { makeCanvas, glowSprite } from './stack.js';
import { HW, STREET, TEX } from './corridor.js';
import { hex, rgb, mix, shade, clamp, TAU, hash3 } from './util.js';

const RAINBOW = [[255, 42, 109], [255, 158, 0], [255, 240, 80], [57, 255, 136], [5, 217, 232], [150, 90, 255]];
const NEAR = 4;
export const FAR = 980;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.main = canvas.getContext('2d');
    this.view = makeCanvas(2, 2);
    this.v = this.view.getContext('2d');
    this.b1 = makeCanvas(2, 2);
    this.b2 = makeCanvas(2, 2);
    this.cam = { u: 0, y: -46, z: 26, yaw: 0, pitch: 0.14 };
    this.quality = { bloom: true, rain: 1 };
    this.rain = [];
    this.speedLines = [];
    this.popups = [];
    this.time = 0;
    this.items = [];
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vw = window.innerWidth, vh = window.innerHeight;
    // Résolution interne ~210 px sur le petit côté, sortie à 2× : l'écran agrandit
    // ensuite au pixel près (image-rendering: pixelated), ce qui allège le GPU.
    const ps = Math.max(1, Math.round(Math.min(vw, vh) * dpr / 210));
    this.dpr = dpr;
    this.W = Math.ceil((vw * dpr) / ps);
    this.H = Math.ceil((vh * dpr) / ps);
    this.ps = 2;
    this.cssK = vw / this.W;
    const cw = this.W * this.ps, ch = this.H * this.ps;
    this.canvas.width = cw;
    this.canvas.height = ch;
    this.cw = cw;
    this.ch = ch;
    this.view.width = this.W;
    this.view.height = this.H;
    this.b1.width = Math.ceil(this.W / 2);
    this.b1.height = Math.ceil(this.H / 2);
    this.b2.width = Math.ceil(this.W / 5);
    this.b2.height = Math.ceil(this.H / 5);
    this.rain.length = 0;
    if (this.D) this.makeBackground();
    this.makeVignette();
  }

  setDistrict(D, cor) {
    this.D = D;
    this.cor = cor;
    this.fog = hex(D.fog);
    this.fogCss = (a) => rgb(this.fog, a);
    this.haze = hex(D.haze);
    this.streetCol = hex(D.street);
    this.rain.length = 0;
    this.makeBackground();
    this.makeObstacleTex();
  }

  // ------------------------------------------------------------- Caméra et projection
  setup() {
    const c = this.cam, cor = this.cor;
    this.F = Math.min(this.H * 0.72, this.W * 1.6);
    this.cx0 = this.W / 2;
    this.cy0 = this.H * 0.39;
    this.camX = cor.center(c.y) + c.u;
    this.camY = c.y;
    this.camZ = c.z;
    const yaw = Math.atan(cor.slope(c.y + 40)) + (c.yaw || 0);
    this.yawW = yaw;
    this.cyw = Math.cos(yaw);
    this.syw = Math.sin(yaw);
    this.cp = Math.cos(c.pitch);
    this.sp = Math.sin(c.pitch);
    // Marges de visibilité verticale (pour rogner les façades très hautes)
    this.topK = Math.tan(Math.atan(this.cy0 / this.F) - c.pitch) + 0.06;
    this.botK = Math.tan(c.pitch + Math.atan((this.H - this.cy0) / this.F)) + 0.12;
    this.horizon = this.cy0 - this.F * Math.tan(c.pitch);
  }

  /** Coordonnées couloir -> repère caméra (vr à droite, vd en profondeur, vv vers le haut). */
  tv(u, y, z) {
    const X = this.cor.center(y) + u;
    const dx = X - this.camX, dy = y - this.camY, dz = z - this.camZ;
    const f = dx * this.syw + dy * this.cyw;
    this.vr = dx * this.cyw - dy * this.syw;
    this.vf = f;
    this.vd = f * this.cp - dz * this.sp;
    this.vv = f * this.sp + dz * this.cp;
  }

  proj(u, y, z) {
    this.tv(u, y, z);
    if (this.vd < NEAR) return false;
    this.px = this.cx0 + (this.F * this.vr) / this.vd;
    this.py = this.cy0 - (this.F * this.vv) / this.vd;
    return true;
  }

  toCSS(u, y, z) {
    if (!this.proj(u, y, z)) return null;
    return { x: this.px * this.cssK, y: this.py * this.cssK };
  }

  fogAt(d) {
    const t = clamp((d - 140) / (FAR - 140), 0, 1);
    return t * (0.4 + 0.55 * t);
  }

  // ------------------------------------------------------------- Rendu principal
  render(g, dt) {
    this.time += dt;
    const ctx = this.v, W = this.W, H = this.H;
    this.setup();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this.drawBackground();
    this.drawStreet();
    this.drawBuildings();
    this.drawCables(g);

    // Objets du couloir triés par profondeur
    const items = this.items;
    items.length = 0;
    const push = (d, kind, o) => items.push({ d, kind, o });
    for (const o of g.obstacles) {
      this.tv(0, o.y0, (o.z0 + o.z1) / 2);
      if (this.vf > -20 && this.vf < FAR) push(this.vd, 'obst', o);
    }
    for (const c of this.cor.cars) {
      this.tv(c.u, c.y, c.z);
      if (this.vd > NEAR && this.vd < FAR) push(this.vd, 'car', c);
    }
    for (const e of g.enemies) {
      if (e.dead) continue;
      this.tv(e.u, e.y, e.z);
      if (this.vd > NEAR && this.vd < FAR + 200) push(this.vd, 'enemy', e);
    }
    for (const p of g.pickups) {
      this.tv(p.u, p.y, p.z);
      if (this.vd > NEAR && this.vd < FAR) push(this.vd, 'pickup', p);
    }
    if (g.showShip && g.ship && !g.ship.gone) {
      this.tv(g.ship.u, g.ship.y, g.ship.z);
      push(this.vd, 'ship', g.ship);
    }
    items.sort((a, b) => b.d - a.d);
    for (const it of items) {
      if (it.kind === 'obst') this.drawObstacle(it.o);
      else if (it.kind === 'car') this.drawCar(it.o, it.d);
      else if (it.kind === 'enemy') this.drawEnemy(it.o, it.d, g);
      else if (it.kind === 'pickup') this.drawPickup(it.o, it.d);
      else if (it.kind === 'ship') this.drawShip(it.o, g);
    }

    // Passe additive : traînées, tirs, explosions, lasers
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    if (g.trails) this.drawTrails(g);
    this.drawLasers(g);
    this.drawBullets(g);
    this.drawParticles(g);
    this.drawRings(g);
    if (g.showShip && g.ship && !g.ship.dead) this.drawEngine(g.ship, g);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    if (g.lock) this.drawLock(g.lock);
    this.drawWeather(g, dt);
    this.drawSpeedLines(g, dt);
    if (g.hurt > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = Math.min(1, g.hurt);
      ctx.drawImage(this.vignette, 0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    if (g.flash > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(220,230,255,${(g.flash * 0.35).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    this.present(g, dt);
  }

  // ------------------------------------------------------------- Décor lointain
  makeBackground() {
    const W = this.W, H = this.H, D = this.D;
    const SW = Math.ceil(W * 5), SH = Math.ceil(H * 0.42);
    const sky = hex(D.sky[0]), sky2 = hex(D.sky[1]), fog = hex(D.fog);
    const wins = D.window.map(hex), neons = D.neon.map(hex), holos = D.holo.map(hex);
    const sk = makeCanvas(SW, SH);
    const x = sk.getContext('2d');
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // Deux plans de silhouettes : lointain (brumeux) puis proche
    for (const layer of [0, 1]) {
      const col = layer ? mix(fog, [8, 6, 14], 0.55) : mix(fog, sky2, 0.35);
      for (let px = 0; px < SW;) {
        const w = 4 + rnd() * (layer ? 14 : 9);
        const h = SH * (layer ? 0.15 + rnd() * 0.55 : 0.3 + rnd() * 0.6) * (rnd() < 0.08 ? 1.5 : 1);
        x.fillStyle = rgb(col);
        x.fillRect(px | 0, (SH - h) | 0, Math.ceil(w), Math.ceil(h));
        if (rnd() < 0.3) x.fillRect((px + w / 2) | 0, (SH - h - 5 - rnd() * 8) | 0, 1, 8); // antenne
        if (layer) {
          for (let wy = SH - h + 2; wy < SH; wy += 2) {
            for (let wx = px + 1; wx < px + w - 1; wx += 2) {
              if (rnd() < 0.16) {
                x.fillStyle = rgb(mix(col, wins[(rnd() * wins.length) | 0], 0.5 + rnd() * 0.4));
                x.fillRect(wx | 0, wy | 0, 1, 1);
              }
            }
          }
          if (rnd() < 0.12 && h > SH * 0.4) {
            // Grande pub holographique sur une tour lointaine
            const ah = 6 + rnd() * 8, aw = Math.max(3, w - 2);
            x.fillStyle = rgb(holos[(rnd() * holos.length) | 0]);
            x.globalAlpha = 0.85;
            x.fillRect((px + 1) | 0, (SH - h + 3) | 0, aw | 0, ah | 0);
            x.globalAlpha = 1;
          }
          if (rnd() < 0.2) {
            x.fillStyle = rgb(neons[(rnd() * neons.length) | 0]);
            x.fillRect(px | 0, (SH - h) | 0, Math.ceil(w), 1);
          }
        }
        px += w + (layer ? rnd() * 3 : rnd() * 2);
      }
    }
    this.skyline = sk;
    // Lumières de la ville en contrebas, sous l'horizon
    const lw = makeCanvas(SW, Math.ceil(H * 0.5));
    const lx = lw.getContext('2d');
    for (let i = 0; i < SW * 1.4; i++) {
      const yy = Math.pow(rnd(), 1.8) * lw.height;
      lx.fillStyle = rgb(mix(fog, rnd() < 0.15 ? neons[(rnd() * neons.length) | 0] : wins[(rnd() * wins.length) | 0], 0.25 + 0.5 * (yy / lw.height)));
      lx.fillRect((rnd() * SW) | 0, yy | 0, 1, 1);
    }
    this.cityLights = lw;
    this.skyCols = [rgb(sky), rgb(sky2), rgb(fog)];
  }

  drawBackground() {
    const ctx = this.v, W = this.W, H = this.H;
    const hy = this.horizon;
    const g = ctx.createLinearGradient(0, Math.min(hy - H * 0.5, 0), 0, hy);
    g.addColorStop(0, this.skyCols[0]);
    g.addColorStop(0.75, this.skyCols[1]);
    g.addColorStop(1, this.skyCols[2]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, Math.max(0, hy + 1));
    const g2 = ctx.createLinearGradient(0, hy, 0, H);
    g2.addColorStop(0, this.skyCols[2]);
    g2.addColorStop(1, rgb(hex(this.D.ground)));
    ctx.fillStyle = g2;
    ctx.fillRect(0, Math.max(0, hy), W, H - hy);
    // Silhouettes et lumières défilent avec le cap
    const SW = this.skyline.width;
    let off = (-this.yawW * this.F * 1.0) % SW;
    if (off > 0) off -= SW;
    for (let x0 = off; x0 < W; x0 += SW) {
      ctx.drawImage(this.skyline, Math.round(x0), Math.round(hy - this.skyline.height + 2));
      ctx.drawImage(this.cityLights, Math.round(x0), Math.round(hy + 1));
    }
    // Halo de la ville à l'horizon
    ctx.globalCompositeOperation = 'lighter';
    const hz = ctx.createRadialGradient(W / 2, hy, 0, W / 2, hy, W * 0.9);
    hz.addColorStop(0, rgb(this.haze, 0.22));
    hz.addColorStop(1, rgb(this.haze, 0));
    ctx.fillStyle = hz;
    ctx.fillRect(0, hy - W * 0.5, W, W);
    ctx.globalCompositeOperation = 'source-over';
  }

  // ------------------------------------------------------------- Rue au fond du canyon
  drawStreet() {
    const ctx = this.v, cam = this.cam;
    const y0 = cam.y + 10, y1 = cam.y + FAR;
    const L = [], R = [];
    for (let y = y0; y <= y1; y += 60) {
      if (this.proj(-HW, y, STREET)) L.push(this.px, this.py);
      if (this.proj(HW, y, STREET)) R.push(this.px, this.py);
    }
    if (L.length < 4 || R.length < 4) return;
    ctx.beginPath();
    ctx.moveTo(L[0], L[1]);
    for (let i = 2; i < L.length; i += 2) ctx.lineTo(L[i], L[i + 1]);
    for (let i = R.length - 2; i >= 0; i -= 2) ctx.lineTo(R[i], R[i + 1]);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, this.horizon, 0, this.H);
    g.addColorStop(0, this.skyCols[2]);
    g.addColorStop(1, rgb(shade(hex(this.D.ground), 1.4)));
    ctx.fillStyle = g;
    ctx.fill();
    // Néons au pied des façades + flux de véhicules
    ctx.globalCompositeOperation = 'lighter';
    const sc = this.streetCol;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      let first = true;
      for (let y = y0; y <= y1; y += 40) {
        if (!this.proj(side * (HW - 3), y, STREET + 3)) continue;
        if (first) ctx.moveTo(this.px, this.py);
        else ctx.lineTo(this.px, this.py);
        first = false;
      }
      ctx.strokeStyle = rgb(sc, 0.55);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    const t = this.time;
    for (let lane = 0; lane < 4; lane++) {
      const u = -45 + lane * 30, dir = lane < 2 ? 1 : -1;
      ctx.fillStyle = dir > 0 ? 'rgba(255,60,60,0.8)' : 'rgba(255,240,210,0.85)';
      const sp = 50 * dir, gap = 34;
      const base = Math.floor(y0 / gap) * gap;
      for (let y = base; y < y1; y += gap) {
        const yy = y + ((t * sp) % gap + gap) % gap;
        if (hash3(Math.floor(y / gap), lane, 3) < 0.45) continue;
        if (!this.proj(u + (hash3(Math.floor(y / gap), lane, 1) - 0.5) * 8, yy, STREET + 1)) continue;
        const f = this.fogAt(this.vd);
        if (f > 0.9) continue;
        ctx.globalAlpha = 1 - f;
        ctx.fillRect(this.px | 0, this.py | 0, 1, 1);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // ------------------------------------------------------------- Tours
  drawBuildings() {
    const cam = this.cam, cor = this.cor;
    const list = [];
    for (const b of cor.buildings) {
      if (b.y1 < cam.y - 10 || b.y0 > cam.y + FAR) continue;
      list.push(b);
    }
    list.sort((a, b) => Math.max(b.y0, cam.y) - Math.max(a.y0, cam.y));
    for (const b of list) this.drawBuilding(b);
  }

  drawBuilding(b) {
    const s = b.side, tex = this.cor.tex[b.tex];
    const uIn = s * b.uIn, uOut = s * (b.uIn + b.depth);
    // Façade intérieure (face au couloir)
    this.face(tex, uIn, b.y0, uIn, b.y1, b.zTop, STREET, b.texU, b.texU + (b.y1 - b.y0) / TEX, TEX, 0);
    // Façade avant (perpendiculaire, visible quand la tour est devant)
    if (this.camY < b.y0) this.face(tex, uOut, b.y0, uIn, b.y0, b.zTop, STREET, b.frontU, b.frontU + b.depth / TEX, TEX, 0.35);
    // Toit des tours basses
    if (b.zTop < this.camZ - 2) this.roof(b, uIn, uOut);
  }

  /**
   * Face verticale texturée entre les points de plan (u0,y0) et (u1,y1), de zBot à zTop.
   * La texture couvre s0..s1 en largeur (texels) et la rangée 0 correspond à zTop.
   */
  face(tex, u0, y0, u1, y1, zTop, zBot, s0, s1, rowScale, dark) {
    const ctx = this.v;
    this.tv(u0, y0, this.camZ);
    let f0 = this.vf;
    this.tv(u1, y1, this.camZ);
    let f1 = this.vf;
    let ta = 0, tb = 1;
    const nearF = NEAR + 2;
    if (f0 < nearF && f1 < nearF) return;
    if (f0 > FAR && f1 > FAR) return;
    if (f0 < nearF) ta = (nearF - f0) / (f1 - f0);
    if (f1 < nearF) tb = (nearF - f0) / (f1 - f0);
    if (f0 > FAR) ta = Math.max(ta, (FAR - f0) / (f1 - f0));
    if (f1 > FAR) tb = Math.min(tb, (FAR - f0) / (f1 - f0));
    if (tb - ta < 1e-4) return;
    const fa = f0 + (f1 - f0) * ta, fb = f0 + (f1 - f0) * tb;
    // Largeur à l'écran pour choisir le nombre de bandes
    const ua = u0 + (u1 - u0) * ta, ya = y0 + (y1 - y0) * ta;
    const ub = u0 + (u1 - u0) * tb, yb = y0 + (y1 - y0) * tb;
    if (!this.proj(ua, ya, this.camZ)) return;
    const xa = this.px;
    if (!this.proj(ub, yb, this.camZ)) return;
    const xb = this.px;
    if ((xa < -2 && xb < -2) || (xa > this.W + 2 && xb > this.W + 2)) return;
    const n = clamp(Math.ceil(Math.abs(xb - xa) / 5), 1, 26);
    const fogC = this.fog;
    const tAt = (k) => {
      const sv = k / n;
      const f = 1 / ((1 - sv) / fa + sv / fb);
      return Math.abs(fb - fa) < 1e-3 ? ta + (tb - ta) * sv : ta + ((f - fa) / (fb - fa)) * (tb - ta);
    };
    let tPrev = tAt(0);
    for (let k = 0; k < n; k++) {
      const tNext = tAt(k + 1);
      const fA = f0 + (f1 - f0) * tPrev, fB = f0 + (f1 - f0) * tNext;
      const fmin = Math.max(nearF, Math.min(fA, fB));
      const zt = Math.min(zTop, this.camZ + this.topK * fmin + 4);
      const zb = Math.max(zBot, this.camZ - this.botK * fmin - 4);
      if (zt > zb) {
        const uA = u0 + (u1 - u0) * tPrev, yA = y0 + (y1 - y0) * tPrev;
        const uB = u0 + (u1 - u0) * tNext, yB = y0 + (y1 - y0) * tNext;
        this.proj(uA, yA, zt);
        const tlx = this.px, tly = this.py;
        this.proj(uB, yB, zt);
        const trx = this.px, try_ = this.py;
        this.proj(uA, yA, zb);
        const blx = this.px, bly = this.py;
        this.proj(uB, yB, zb);
        const brx = this.px, bry = this.py, dMid = this.vd;
        const sx = s0 + (s1 - s0) * tPrev, sw = (s1 - s0) * (tNext - tPrev);
        const sy = (zTop - zt) / rowScale, sh = Math.min(tex.height - sy, (zt - zb) / rowScale);
        if (Math.abs(sw) > 0.02 && sh > 0.05) {
          const a = (trx - tlx) / sw, bb = (try_ - tly) / sw;
          const c = (blx - tlx) / sh, d = (bly - tly) / sh;
          ctx.setTransform(a, bb, c, d, tlx - a * sx - c * sy, tly - bb * sx - d * sy);
          const pad = sw > 0 ? Math.min(0.7, tex.width - sx - sw) : 0;
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(tex, sx, sy, Math.max(0.05, sw + pad), sh, sx, sy, Math.max(0.05, sw + pad), sh);
          ctx.imageSmoothingEnabled = false;
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          const fg = this.fogAt(dMid);
          if (fg > 0.02 || dark > 0) {
            ctx.beginPath();
            ctx.moveTo(tlx, tly);
            ctx.lineTo(trx + (trx > tlx ? 0.5 : -0.5), try_);
            ctx.lineTo(brx + (brx > blx ? 0.5 : -0.5), bry);
            ctx.lineTo(blx, bly);
            ctx.closePath();
            if (dark > 0) {
              ctx.fillStyle = `rgba(0,0,0,${dark})`;
              ctx.fill();
            }
            if (fg > 0.02) {
              ctx.fillStyle = rgb(fogC, fg);
              ctx.fill();
            }
          }
        }
      }
      tPrev = tNext;
    }
  }

  roof(b, uIn, uOut) {
    const ctx = this.v;
    const y0 = Math.max(b.y0, this.camY + NEAR + 4);
    if (y0 >= b.y1) return;
    const P = [];
    for (const [u, y] of [[uIn, y0], [uIn, b.y1], [uOut, b.y1], [uOut, y0]]) {
      if (!this.proj(u, y, b.zTop)) return;
      P.push(this.px, this.py);
    }
    this.tv(uIn, (y0 + b.y1) / 2, b.zTop);
    const fg = this.fogAt(this.vd);
    ctx.beginPath();
    ctx.moveTo(P[0], P[1]);
    for (let i = 2; i < 8; i += 2) ctx.lineTo(P[i], P[i + 1]);
    ctx.closePath();
    ctx.fillStyle = rgb(mix(b.roof, this.fog, fg));
    ctx.fill();
    ctx.strokeStyle = rgb(mix(b.trim, this.fog, fg));
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(P[0], P[1]);
    ctx.lineTo(P[2], P[3]);
    ctx.stroke();
  }

  drawCables(g) {
    const ctx = this.v;
    ctx.lineWidth = 1;
    for (const c of this.cor.cables) {
      this.tv(0, c.y, c.z);
      if (this.vf < 20 || this.vf > FAR) continue;
      const fg = this.fogAt(this.vd);
      ctx.beginPath();
      let first = true;
      for (let i = 0; i <= 8; i++) {
        const u = -HW - 6 + ((2 * HW + 12) * i) / 8;
        const sag = c.sag * (1 - ((i - 4) / 4) ** 2);
        if (!this.proj(u, c.y, c.z - sag)) { first = true; continue; }
        if (first) ctx.moveTo(this.px, this.py);
        else ctx.lineTo(this.px, this.py);
        first = false;
      }
      if (c.lit) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = rgb(hex(c.col), 0.7 * (1 - fg));
      } else ctx.strokeStyle = rgb(mix([20, 20, 28], this.fog, fg));
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  // ------------------------------------------------------------- Obstacles
  makeObstacleTex() {
    const D = this.D, neons = D.neon.map(hex), holos = D.holo.map(hex);
    const base = hex(D.walls[0]);
    // Passerelle : bande de fenêtres + liserés néon
    const br = makeCanvas(120, 9);
    let x = br.getContext('2d');
    x.fillStyle = rgb(shade(base, 1.2));
    x.fillRect(0, 0, 120, 9);
    x.fillStyle = rgb(neons[0]);
    x.fillRect(0, 0, 120, 1);
    x.fillRect(0, 8, 120, 1);
    for (let i = 2; i < 118; i += 3) {
      x.fillStyle = hash3(i, 1, 2) > 0.45 ? rgb(hex(D.window[i % D.window.length])) : rgb(shade(base, 0.6));
      x.fillRect(i, 3, 2, 3);
    }
    this.bridgeTex = br;
    // Panneaux publicitaires suspendus
    this.signTex = [];
    for (let k = 0; k < 3; k++) {
      const c = makeCanvas(48, 24);
      x = c.getContext('2d');
      const h = holos[k % holos.length];
      const g = x.createLinearGradient(0, 0, 48, 24);
      g.addColorStop(0, rgb(shade(h, 1.2)));
      g.addColorStop(1, rgb(shade(h, 0.4)));
      x.fillStyle = g;
      x.fillRect(0, 0, 48, 24);
      x.fillStyle = 'rgba(255,255,255,0.9)';
      for (let gy = 0; gy < 3; gy++) for (let gx = 0; gx < 6; gx++) if (hash3(gx, gy, k + 9) > 0.45) x.fillRect(4 + gx * 7, 3 + gy * 7, 5, 5);
      x.fillStyle = rgb(shade(h, 0.25));
      x.fillRect(0, 0, 48, 1);
      x.fillRect(0, 23, 48, 1);
      this.signTex.push(c);
    }
    const pipe = makeCanvas(60, 4);
    x = pipe.getContext('2d');
    x.fillStyle = '#4a4f60';
    x.fillRect(0, 0, 60, 4);
    x.fillStyle = '#8a90a4';
    x.fillRect(0, 1, 60, 1);
    x.fillStyle = '#20232c';
    x.fillRect(0, 3, 60, 1);
    for (let i = 0; i < 60; i += 10) {
      x.fillStyle = '#ff9e00';
      x.fillRect(i, 0, 2, 4);
    }
    this.pipeTex = pipe;
  }

  drawObstacle(o) {
    const ctx = this.v;
    let tex = this.bridgeTex, s1 = 120, rs = (o.z1 - o.z0) / 9;
    if (o.kind === 'sign') {
      tex = this.signTex[o.variant % 3];
      s1 = 48;
      rs = (o.z1 - o.z0) / 24;
    } else if (o.kind === 'pipe') {
      tex = this.pipeTex;
      s1 = 60;
      rs = (o.z1 - o.z0) / 4;
    }
    const sx = s1 / (o.u1 - o.u0);
    const colTop = o.kind === 'sign' ? [30, 30, 40] : o.kind === 'pipe' ? [110, 116, 132] : shade(hex(this.D.roof), 1.1);
    // Dessus / dessous
    const z = this.camZ > o.z1 ? o.z1 : this.camZ < o.z0 ? o.z0 : null;
    if (z !== null) {
      const ya = Math.max(o.y0, this.camY + NEAR + 3);
      if (ya < o.y1) {
        const P = [];
        let ok = true;
        for (const [u, y] of [[o.u0, ya], [o.u1, ya], [o.u1, o.y1], [o.u0, o.y1]]) {
          if (!this.proj(u, y, z)) { ok = false; break; }
          P.push(this.px, this.py);
        }
        if (ok) {
          const fg = this.fogAt(this.vd);
          ctx.beginPath();
          ctx.moveTo(P[0], P[1]);
          for (let i = 2; i < 8; i += 2) ctx.lineTo(P[i], P[i + 1]);
          ctx.closePath();
          ctx.fillStyle = rgb(mix(z === o.z1 ? colTop : shade(colTop, 0.4), this.fog, fg));
          ctx.fill();
        }
      }
    }
    if (this.camY < o.y0) this.face(tex, o.u0, o.y0, o.u1, o.y0, o.z1, o.z0, 0, (o.u1 - o.u0) * sx, rs, 0);
    if (o.kind === 'sign') {
      // Câbles de suspension
      ctx.strokeStyle = 'rgba(40,40,50,0.9)';
      ctx.beginPath();
      for (const u of [o.u0 + 3, o.u1 - 3]) {
        if (this.proj(u, o.y0, o.z1) ) {
          const x0 = this.px, y0 = this.py;
          if (this.proj(u, o.y0, o.z1 + 90)) {
            ctx.moveTo(x0, y0);
            ctx.lineTo(this.px, this.py);
          }
        }
      }
      ctx.stroke();
    }
  }

  // ------------------------------------------------------------- Piles de sprites en 3D
  /**
   * Dessine une pile de sprites centrée en (u,y,z) avec cap / tangage / roulis locaux.
   * vs = taille d'un voxel (unités monde), lzk = épaisseur relative d'une tranche.
   */
  stack3(st, u, y, z, yaw, pitch, roll, vs, lzk = 1, alpha = 1) {
    if (!this.proj(u, y, z)) return false;
    const ctx = this.v, F = this.F;
    const sx0 = this.px, sy0 = this.py, d0 = this.vd, r0 = this.vr, v0 = this.vv;
    const psi = Math.atan(this.cor.slope(y)) + yaw;
    const cy = Math.cos(psi), sy = Math.sin(psi), cpi = Math.cos(pitch), spi = Math.sin(pitch);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const fx = sy * cpi, fy = cy * cpi, fz = spi;
    const rx = cy, ry = -sy, rz = 0;
    const ux = -sy * spi, uy = -cy * spi, uz = cpi;
    const Rx = rx * cr - ux * sr, Ry = ry * cr - uy * sr, Rz = rz * cr - uz * sr;
    const Ux = ux * cr + rx * sr, Uy = uy * cr + ry * sr, Uz = uz * cr + rz * sr;
    const cyw = this.cyw, syw = this.syw, cp = this.cp, sp = this.sp;
    const J = (wx, wy, wz, k) => {
      wx *= k; wy *= k; wz *= k;
      const r = wx * cyw - wy * syw, f = wx * syw + wy * cyw;
      const d = f * cp - wz * sp, v = f * sp + wz * cp;
      return [(F / d0) * (r - (r0 / d0) * d), (-F / d0) * (v - (v0 / d0) * d)];
    };
    const [ax, ay] = J(fx, fy, fz, vs);
    const [bx, by] = J(Rx, Ry, Rz, vs);
    const [wx, wy] = J(Ux, Uy, Uz, vs * lzk);
    const L = st.layers, n = L.length;
    const baseX = sx0 - ax * st.ox - bx * st.oy - (wx * n) / 2;
    const baseY = sy0 - ay * st.ox - by * st.oy - (wy * n) / 2;
    const stepLen = Math.hypot(wx, wy);
    const sub = stepLen > 1.05 ? Math.ceil(stepLen) : 1;
    ctx.globalAlpha = alpha;
    const fromTop = this.camZ < z - (vs * lzk * n) / 2; // vue par-dessous
    for (let q = 0; q < n; q++) {
      const i = fromTop ? n - 1 - q : q;
      const l = L[i];
      if (!l) continue;
      for (let j = 0; j < sub; j++) {
        const k = fromTop ? i + 1 - (j + 1) / sub : i + j / sub;
        ctx.setTransform(ax, ay, bx, by, baseX + wx * k, baseY + wy * k);
        ctx.drawImage(l, 0, 0);
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    this.sx = sx0;
    this.sy = sy0;
    this.sd = d0;
    return true;
  }

  drawShip(sh, g) {
    if (sh.dead) return;
    const blink = sh.inv > 0 && !sh.rolling && Math.floor(this.time * 20) % 2 === 0;
    if (blink) return;
    this.stack3(g.shipModel, sh.u, sh.y, sh.z, sh.yawV || 0, sh.pitch, sh.bank + sh.spin, 0.42, 1.05);
  }

  drawEnemy(e, d, g) {
    const fg = this.fogAt(d);
    const a = 1 - fg * 0.85;
    const m = g.models[e.model];
    if (!m) return;
    this.stack3(m, e.u, e.y, e.z, e.yaw, e.pitch || 0, e.roll || 0, e.vs, e.lzk || 1, a);
    if (e.flash > 0 && this.sd) {
      const ctx = this.v;
      ctx.globalCompositeOperation = 'lighter';
      const r = (this.F * (e.ru || 5) * 2.2) / this.sd;
      ctx.globalAlpha = Math.min(1, e.flash * 4);
      ctx.drawImage(glowSprite([255, 255, 255]), this.sx - r, this.sy - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    // Petits feux de position rouges
    if (e.type !== 'mine' && this.sd < 600) {
      const ctx = this.v;
      ctx.globalCompositeOperation = 'lighter';
      const r = Math.max(2, (this.F * 3) / this.sd);
      const on = Math.sin(this.time * 9 + e.u) > 0;
      ctx.globalAlpha = (on ? 0.8 : 0.35) * a;
      ctx.drawImage(glowSprite(e.glow || [255, 40, 80]), this.sx - r, this.sy - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  drawPickup(p, d) {
    const st = p.model;
    this.stack3(st, p.u, p.y, p.z, this.time * 2.5, 0, 0, 0.7, 1);
    if (this.sd) {
      const ctx = this.v, r = (this.F * 9) / this.sd;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.6 + 0.3 * Math.sin(this.time * 6);
      ctx.drawImage(glowSprite([60, 255, 120]), this.sx - r, this.sy - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  drawCar(c, d) {
    if (!c.model) return;
    const fg = this.fogAt(d);
    this.stack3(c.model, c.u, c.y, c.z, c.dir > 0 ? 0 : Math.PI, 0, 0, 0.55, 1.1, 1 - fg * 0.9);
    if (this.sd && fg < 0.85) {
      const ctx = this.v;
      ctx.globalCompositeOperation = 'lighter';
      const r = Math.max(1.5, (this.F * 4) / this.sd);
      ctx.globalAlpha = 0.7 * (1 - fg);
      // Feux arrière vus de dos, phares vus de face
      ctx.drawImage(glowSprite(c.dir > 0 ? [255, 40, 60] : [255, 240, 210]), this.sx - r, this.sy - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  // ------------------------------------------------------------- Effets additifs
  glowAt(u, y, z, size, col, a = 1) {
    if (!this.proj(u, y, z)) return false;
    const r = Math.max(1, (this.F * size) / this.vd);
    this.v.globalAlpha = Math.min(1, a);
    this.v.drawImage(glowSprite(col), this.px - r, this.py - r, r * 2, r * 2);
    return true;
  }

  drawEngine(sh, g) {
    const c = g.shipCol.engine;
    const k = sh.rolling ? 1.5 : 1;
    for (const s of [-1, 1]) this.glowAt(sh.u + s * 2.4, sh.y - 4.6, sh.z - 0.3, 1.1 * k, c, 0.75);
    this.v.globalAlpha = 1;
  }

  drawTrails(g) {
    const ctx = this.v;
    for (const t of g.trails) {
      const P = t.pts;
      if (P.length < 2) continue;
      for (let i = 1; i < P.length; i++) {
        const a = P[i - 1], b = P[i];
        if (!this.proj(a.u, a.y, a.z)) continue;
        const x0 = this.px, y0 = this.py;
        if (!this.proj(b.u, b.y, b.z)) continue;
        const k = i / P.length;
        const col = t.rainbow ? RAINBOW[(i + Math.floor(this.time * 12)) % RAINBOW.length] : t.col;
        ctx.strokeStyle = rgb(col, t.alpha * k);
        ctx.lineWidth = Math.max(1, t.w * k);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(this.px, this.py);
        ctx.stroke();
      }
    }
  }

  drawBullets(g) {
    const ctx = this.v;
    // Tirs du joueur : traits lumineux
    ctx.lineWidth = 1;
    for (const b of g.bullets) {
      if (!this.proj(b.u, b.y, b.z)) continue;
      const x0 = this.px, y0 = this.py, d = this.vd;
      if (!this.proj(b.u - b.vu * 0.02, b.y - 16, b.z - b.vz * 0.02)) continue;
      ctx.strokeStyle = rgb(b.col, 0.95);
      ctx.lineWidth = d < 80 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(this.px, this.py);
      ctx.stroke();
    }
    for (const m of g.missiles) {
      this.glowAt(m.u, m.y, m.z, 3, [255, 200, 120], 1);
      for (const p of m.trail) this.glowAt(p.u, p.y, p.z, 1.6, [255, 140, 60], 0.35);
    }
    // Tirs ennemis : noyau blanc + halo coloré, toujours bien visibles
    for (const b of g.ebullets) {
      if (!this.proj(b.u, b.y, b.z)) continue;
      const d = this.vd;
      if (d > FAR) continue;
      const r = Math.max(2, (this.F * b.r * 2.4) / d);
      ctx.globalAlpha = 1;
      ctx.drawImage(glowSprite(b.col), this.px - r, this.py - r, r * 2, r * 2);
      const c = Math.max(1, r * 0.28);
      ctx.fillStyle = '#fff';
      ctx.fillRect(this.px - c / 2, this.py - c / 2, c, c);
    }
    ctx.globalAlpha = 1;
  }

  drawLasers(g) {
    const ctx = this.v;
    for (const l of g.lasers) {
      const y1 = this.camY + 6;
      if (!this.proj(l.u, l.y, l.z)) continue;
      const x0 = this.px, y0 = this.py;
      if (!this.proj(l.u, y1, l.z)) continue;
      const tele = l.t < l.tele;
      const col = l.col || [255, 42, 109];
      if (tele) {
        ctx.strokeStyle = rgb(col, 0.35 + 0.35 * Math.sin(this.time * 40));
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(this.px, this.py);
        ctx.stroke();
      } else {
        const w = (this.F * 4.5) / Math.max(20, this.vd);
        for (const [lw, a] of [[w * 2.6, 0.25], [w * 1.2, 0.6], [Math.max(1, w * 0.4), 1]]) {
          ctx.strokeStyle = a === 1 ? 'rgba(255,255,255,1)' : rgb(col, a);
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(this.px, this.py);
          ctx.stroke();
        }
        this.glowAt(l.u, l.y, l.z, 7, col, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  drawParticles(g) {
    const ctx = this.v;
    for (const p of g.particles) {
      if (!this.proj(p.u, p.y, p.z)) continue;
      const k = p.life / p.max;
      if (p.glow) {
        const r = Math.max(1, (this.F * p.size * (p.grow ? 1 + (1 - k) * p.grow : 1)) / this.vd);
        ctx.globalAlpha = Math.min(1, k * 1.4);
        ctx.drawImage(glowSprite(p.col), this.px - r, this.py - r, r * 2, r * 2);
      } else {
        ctx.globalAlpha = Math.min(1, k * 2);
        ctx.fillStyle = p.css;
        const s = Math.max(1, Math.round((this.F * p.size) / this.vd));
        ctx.fillRect(this.px | 0, this.py | 0, s, s);
      }
    }
    ctx.globalAlpha = 1;
  }

  drawRings(g) {
    const ctx = this.v;
    for (const r of g.rings) {
      const k = r.t / r.max;
      const rad = r.r0 + (r.r1 - r.r0) * Math.sqrt(k);
      ctx.strokeStyle = rgb(r.col, (1 - k) * 0.9);
      ctx.lineWidth = 1;
      ctx.beginPath();
      let first = true;
      for (let i = 0; i <= 20; i++) {
        const a = (i / 20) * TAU;
        if (!this.proj(r.u + Math.cos(a) * rad, r.y, r.z + Math.sin(a) * rad)) { first = true; continue; }
        if (first) ctx.moveTo(this.px, this.py);
        else ctx.lineTo(this.px, this.py);
        first = false;
      }
      ctx.stroke();
    }
  }

  drawLock(e) {
    if (e.dead || !this.proj(e.u, e.y, e.z)) return;
    const ctx = this.v;
    const r = Math.max(5, (this.F * (e.ru || 5) * 1.25) / this.vd);
    const x = Math.round(this.px), y = Math.round(this.py), s = Math.round(r);
    const l = Math.max(2, Math.round(s * 0.45));
    ctx.fillStyle = 'rgba(255,60,90,0.95)';
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const cx = x + sx * s, cy = y + sy * s;
      ctx.fillRect(sx < 0 ? cx : cx - l + 1, cy, l, 1);
      ctx.fillRect(cx, sy < 0 ? cy : cy - l + 1, 1, l);
    }
    // Petite croix centrale façon viseur
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(x - 1, y, 3, 1);
    ctx.fillRect(x, y - 1, 1, 3);
  }

  drawWeather(g, dt) {
    const ctx = this.v, W = this.W, H = this.H, D = this.D;
    const n = Math.round(D.rain * this.quality.rain * (W * H) / (212 * 420));
    const dust = D.weather === 'dust';
    const vx = this.cx0, vy = this.horizon;
    while (this.rain.length < n) {
      this.rain.push({ x: Math.random() * W, y: Math.random() * H, l: 2 + Math.random() * 6, v: dust ? 12 + Math.random() * 20 : 200 + Math.random() * 160 });
    }
    this.rain.length = Math.min(this.rain.length, n);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const fwd = (g.forward || 0) * 0.012;
    if (dust) {
      ctx.fillStyle = 'rgba(255,190,120,0.55)';
      for (const d of this.rain) {
        d.x += ((d.x - vx) * fwd + d.v * 0.4) * dt;
        d.y += ((d.y - vy) * fwd + Math.sin(this.time + d.l) * 5) * dt;
        if (d.x < 0 || d.x > W || d.y < 0 || d.y > H) { d.x = vx + (Math.random() - 0.5) * W; d.y = vy + (Math.random() - 0.3) * H * 0.6; }
        ctx.fillRect(d.x | 0, d.y | 0, 1, 1);
      }
    } else {
      ctx.strokeStyle = 'rgba(170,195,255,0.32)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const d of this.rain) {
        const ex = (d.x - vx) * fwd, ey = (d.y - vy) * fwd + d.v;
        d.x += ex * dt;
        d.y += ey * dt;
        if (d.y > H || d.x < -5 || d.x > W + 5) { d.y = Math.random() * H * 0.5; d.x = Math.random() * W; }
        const k = d.l / Math.hypot(ex, ey);
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - ex * k, d.y - ey * k);
      }
      ctx.stroke();
    }
  }

  drawSpeedLines(g, dt) {
    const ctx = this.v, W = this.W, H = this.H;
    const sp = g.speedFx || 0;
    const vx = this.cx0, vy = this.horizon;
    if (sp > 0.05 && Math.random() < sp * 2.5) {
      const a = Math.random() * TAU;
      this.speedLines.push({ a, r: W * (0.2 + Math.random() * 0.2), l: 6 + Math.random() * 14, v: 300 + Math.random() * 200 });
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = `rgba(255,255,255,${(0.2 + sp * 0.35).toFixed(3)})`;
    ctx.beginPath();
    for (let i = this.speedLines.length - 1; i >= 0; i--) {
      const l = this.speedLines[i];
      l.r += l.v * dt;
      if (l.r > Math.max(W, H)) { this.speedLines.splice(i, 1); continue; }
      const c = Math.cos(l.a), s = Math.sin(l.a);
      ctx.moveTo(vx + c * l.r, vy + s * l.r);
      ctx.lineTo(vx + c * (l.r + l.l), vy + s * (l.r + l.l));
    }
    ctx.stroke();
  }

  makeVignette() {
    const W = this.W, H = this.H;
    const c = makeCanvas(W, H), x = c.getContext('2d');
    const g = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
    g.addColorStop(0, 'rgba(255,0,40,0)');
    g.addColorStop(1, 'rgba(255,0,40,0.55)');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
    this.vignette = c;
  }

  addPopup(u, y, z, txt, col = '#ffc857', big = false) {
    if (!this.proj(u, y, z)) return;
    this.popups.push({ x: this.px * this.ps, y: this.py * this.ps, txt, col, t: 0, big });
    if (this.popups.length > 12) this.popups.shift();
  }

  present(g, dt) {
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
      m.globalAlpha = 0.5;
      m.drawImage(this.b2, ox, oy, cw, ch);
      m.globalAlpha = 0.3;
      m.drawImage(this.b1, ox, oy, cw, ch);
      m.globalAlpha = 1;
      m.globalCompositeOperation = 'source-over';
    }
    // Points gagnés, en surimpression nette
    if (this.popups.length) {
      const fs = 12;
      m.textAlign = 'center';
      m.textBaseline = 'middle';
      for (let i = this.popups.length - 1; i >= 0; i--) {
        const p = this.popups[i];
        p.t += dt;
        if (p.t > 0.9) { this.popups.splice(i, 1); continue; }
        const a = p.t < 0.6 ? 1 : 1 - (p.t - 0.6) / 0.3;
        m.font = `bold ${p.big ? fs * 1.6 : fs}px "Courier New", monospace`;
        m.globalAlpha = a;
        const yy = p.y - p.t * 22;
        m.fillStyle = 'rgba(0,0,0,0.7)';
        m.fillText(p.txt, p.x + 1, yy + 1);
        m.fillStyle = p.col;
        m.fillText(p.txt, p.x, yy);
      }
      m.globalAlpha = 1;
    }
  }
}

export { RAINBOW };
