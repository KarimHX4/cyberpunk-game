// Rendu en vue de poursuite : la caméra suit le vaisseau par l'arrière, légèrement
// au-dessus, l'horizon en haut de l'écran. Les tours sont des boîtes texturées
// (façades dessinées en bandes verticales), les vaisseaux restent des piles de
// sprites projetées en 3D (chaque tranche est un plan incliné dans la scène).
// Petite résolution interne agrandie au pixel près, néons additifs, bloom.
import { makeCanvas, glowSprite } from './stack.js';
import { propModel } from './models.js';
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
    this.cam = { u: 0, y: -46, z: 26, yaw: 0, pitch: 0.14 };
    this.quality = { bloom: true, rain: 1 };
    this.rain = [];
    this.speedLines = [];
    this.popups = [];
    this.time = 0;
    this.items = [];
    this.outTop = [];
    this.outBot = [];
    this.outFog = [];
    this.quadP = [];
    this.target = 340; // résolution interne visée (petit côté), réduite si l'appareil peine
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vw = window.innerWidth, vh = window.innerHeight;
    // Résolution interne ~340 px sur le petit côté (baissée si l'appareil peine) ;
    // le canevas reste à cette taille et le navigateur l'agrandit en lissant.
    const devW = vw * dpr, devH = vh * dpr;
    const ps = Math.max(1, Math.min(devW, devH) / this.target);
    this.dpr = dpr;
    this.W = Math.ceil(devW / ps);
    this.H = Math.ceil(devH / ps);
    this.ps = 1;
    this.cssK = vw / this.W;
    const cw = Math.round(this.W * this.ps), ch = Math.round(this.H * this.ps);
    this.canvas.width = cw;
    this.canvas.height = ch;
    this.cw = cw;
    this.ch = ch;
    this.view.width = this.W;
    this.view.height = this.H;
    this.b1.width = Math.ceil(this.W / 4);
    this.b1.height = Math.ceil(this.H / 4);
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
    this.drawGround();
    this.drawBuildings();
    this.drawCables(g);
    this.drawSearchers(g);

    // Objets du couloir triés par profondeur
    const items = this.items;
    items.length = 0;
    const push = (d, kind, o) => items.push({ d, kind, o });
    for (const o of g.obstacles) {
      this.tv(0, o.y0, (o.z0 + o.z1) / 2);
      if (this.vf > -20 && this.vf < FAR) push(this.vd, 'obst', o);
    }
    for (const o of this.cor.walkways) {
      this.tv(0, o.y0, (o.z0 + o.z1) / 2);
      if (this.vf > -20 && this.vf < FAR) push(this.vd, 'obst', o);
    }
    for (const o of this.cor.skybridges) {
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
    if (g.coins && g.coins.length) this.drawCoins(g.coins);
    if (g.showShip && g.ship && !g.ship.dead && g.ship.shield) this.drawShield(g.ship);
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
    const st = (this.cor && this.cor.st) || {};
    for (const layer of [0, 1]) {
      if (layer === 1) this.landmarks(x, SW, SH, st, fog, sky2, wins, rnd);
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
    // Torchères des usines au loin (crachent du feu par intermittence)
    this.flares = [];
    if (st.flares) for (let i = 0; i < 6; i++) this.flares.push({ x: rnd() * SW, h: SH * (0.25 + rnd() * 0.45), ph: rnd() * 6, sp: 0.4 + rnd() * 0.5 });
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

  /** Repères à l'horizon propres au quartier : pyramides (Spire), statues géantes (Ambre). */
  landmarks(x, SW, SH, st, fog, sky2, wins, rnd) {
    if (st.pyramids) {
      for (const cx of [SW * 0.18, SW * 0.62]) {
        const bw = SH * 1.25, h = SH * 0.95;
        const col = mix(fog, [6, 8, 16], 0.5);
        x.fillStyle = rgb(col);
        x.beginPath();
        x.moveTo(cx - bw / 2, SH);
        x.lineTo(cx - bw * 0.06, SH - h);
        x.lineTo(cx + bw * 0.06, SH - h);
        x.lineTo(cx + bw / 2, SH);
        x.closePath();
        x.fill();
        // Étages éclairés en gradins
        for (let yy = SH - 3; yy > SH - h + 6; yy -= 3) {
          const k = (SH - yy) / h;
          const half = (bw / 2) * (1 - k) + bw * 0.06 * k;
          for (let xx = cx - half + 2; xx < cx + half - 2; xx += 2) if (rnd() < 0.18) {
            x.fillStyle = rgb(mix(col, wins[(rnd() * wins.length) | 0], 0.7));
            x.fillRect(xx | 0, yy | 0, 1, 1);
          }
        }
        x.fillStyle = 'rgba(255,240,200,0.9)';
        x.fillRect((cx - 2) | 0, (SH - h) | 0, 4, 2);
      }
    }
    if (st.statues) {
      // Silhouettes de statues géantes dans la brume
      const col = mix(fog, sky2, 0.25);
      x.fillStyle = rgb(shade(col, 0.85));
      for (const [cx, sc, pose] of [[SW * 0.3, 1, 0], [SW * 0.72, 0.85, 1]]) {
        const h = SH * 0.95 * sc, b = SH;
        const w = h * 0.22;
        x.fillRect(cx - w * 0.5, b - h * 0.45, w * 0.38, h * 0.45); // jambes
        x.fillRect(cx + w * 0.12, b - h * 0.45, w * 0.38, h * 0.45);
        x.beginPath();
        x.moveTo(cx - w * 0.55, b - h * 0.45);
        x.lineTo(cx - w * 0.65, b - h * 0.8);
        x.lineTo(cx + w * 0.65, b - h * 0.8);
        x.lineTo(cx + w * 0.55, b - h * 0.45);
        x.fill();
        x.beginPath();
        x.ellipse(cx, b - h * 0.88, w * 0.2, h * 0.08, 0, 0, Math.PI * 2);
        x.fill();
        // Bras : l'un le long du corps, l'autre levé
        x.fillRect(cx - w * 0.85, b - h * 0.8, w * 0.2, h * 0.32);
        if (pose) x.fillRect(cx + w * 0.62, b - h, w * 0.18, h * 0.24);
        else x.fillRect(cx + w * 0.65, b - h * 0.8, w * 0.2, h * 0.3);
      }
    }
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
      if (this.flares.length) {
        ctx.globalCompositeOperation = 'lighter';
        for (const fl of this.flares) {
          const I = Math.pow(Math.max(0, Math.sin(this.time * fl.sp + fl.ph)), 6) * (0.8 + 0.2 * Math.sin(this.time * 23 + fl.ph));
          if (I < 0.03) continue;
          const fx = x0 + fl.x, fy = hy - fl.h + 2, fh = 6 + 34 * I;
          if (fx < -20 || fx > W + 20) continue;
          ctx.globalAlpha = Math.min(1, I * 1.2);
          ctx.drawImage(glowSprite([255, 130, 30]), fx - 5, fy - fh, 10, fh * 1.2);
          ctx.drawImage(glowSprite([255, 230, 150]), fx - 2, fy - fh * 0.5, 4, fh * 0.55);
          ctx.globalAlpha = I * 0.25;
          ctx.drawImage(glowSprite([255, 120, 40]), fx - 40, fy - 50, 80, 80);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.drawImage(this.cityLights, Math.round(x0), Math.round(hy + 1));
    }
    // Soleil voilé de la Zone Ambre, fixe dans le ciel
    const sun = this.cor.st.sun;
    if (sun) {
      const sx = W / 2 + ((((0.35 - this.yawW) * this.F) % (W * 3)) + W * 3) % (W * 3) - W;
      const sr = W * 0.32;
      const sg = ctx.createRadialGradient(sx, hy - sr * 0.35, 0, sx, hy - sr * 0.35, sr * 2.4);
      sg.addColorStop(0, 'rgba(255,236,190,0.95)');
      sg.addColorStop(0.18, rgb(hex(sun), 0.8));
      sg.addColorStop(0.45, rgb(hex(sun), 0.2));
      sg.addColorStop(1, rgb(hex(sun), 0));
      ctx.fillStyle = sg;
      ctx.fillRect(sx - sr * 2.4, hy - sr * 2.8, sr * 4.8, sr * 2.8);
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
    const ctx = this.v, cam = this.cam, gt = this.cor.st.ground;
    const y0 = cam.y + 10, y1 = cam.y + FAR;
    const L = [], R = [];
    for (let y = y0; y <= y1; y += 60) {
      if (this.proj(-HW - 20, y, STREET)) L.push(this.px, this.py);
      if (this.proj(HW + 20, y, STREET)) R.push(this.px, this.py);
    }
    if (L.length < 4 || R.length < 4) return;
    ctx.beginPath();
    ctx.moveTo(L[0], L[1]);
    for (let i = 2; i < L.length; i += 2) ctx.lineTo(L[i], L[i + 1]);
    for (let i = R.length - 2; i >= 0; i -= 2) ctx.lineTo(R[i], R[i + 1]);
    ctx.closePath();
    const groundC = gt === 'wasteland' ? [120, 66, 30] : gt === 'plaza' ? [14, 26, 40] : shade(hex(this.D.ground), 1.6);
    const g = ctx.createLinearGradient(0, this.horizon, 0, this.H);
    g.addColorStop(0, this.skyCols[2]);
    g.addColorStop(1, rgb(groundC));
    ctx.fillStyle = g;
    ctx.fill();
    const t = this.time;
    const near = cam.y + 700;
    // Motif propre à chaque quartier
    if (gt === 'wasteland') {
      // Rides de sable
      ctx.lineWidth = 1;
      for (let y = Math.ceil(y0 / 38) * 38; y < near; y += 38) {
        ctx.beginPath();
        let first = true;
        for (let i = 0; i <= 8; i++) {
          const u = -HW + (2 * HW * i) / 8;
          if (!this.proj(u, y + Math.sin(i * 1.3 + y * 0.05) * 8, STREET)) { first = true; continue; }
          if (first) ctx.moveTo(this.px, this.py);
          else ctx.lineTo(this.px, this.py);
          first = false;
        }
        ctx.strokeStyle = rgb(mix([70, 34, 12], this.fog, this.fogAt(this.vd)), 0.8);
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'lighter';
    if (gt === 'plaza') {
      // Esplanade quadrillée de lumière
      ctx.lineWidth = 1;
      const col = hex(this.D.neon[0]);
      ctx.beginPath();
      for (let u = -80; u <= 80; u += 20) {
        let first = true;
        for (let y = y0; y <= near; y += 70) {
          if (!this.proj(u, y, STREET)) continue;
          if (first) ctx.moveTo(this.px, this.py);
          else ctx.lineTo(this.px, this.py);
          first = false;
        }
      }
      for (let y = Math.ceil(y0 / 40) * 40; y < near; y += 40) {
        if (!this.proj(-80, y, STREET)) continue;
        ctx.moveTo(this.px, this.py);
        if (this.proj(80, y, STREET)) ctx.lineTo(this.px, this.py);
      }
      ctx.strokeStyle = rgb(col, 0.22);
      ctx.stroke();
      // Rails maglev
      for (const u of [-26, 26]) {
        ctx.beginPath();
        let first = true;
        for (let y = y0; y <= y1; y += 50) {
          if (!this.proj(u, y, STREET + 2)) continue;
          if (first) ctx.moveTo(this.px, this.py);
          else ctx.lineTo(this.px, this.py);
          first = false;
        }
        ctx.strokeStyle = 'rgba(200,240,255,0.5)';
        ctx.stroke();
      }
    }
    // Néons au pied des façades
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
      ctx.strokeStyle = rgb(sc, gt === 'wasteland' ? 0.15 : 0.55);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (gt === 'market' || gt === 'plaza') {
      // Sol mouillé : flaques qui reflètent les néons
      const neons = this.D.neon;
      for (let y = Math.ceil(y0 / 30) * 30; y < near; y += 30) {
        const k = Math.floor(y / 30);
        for (let j = 0; j < 2; j++) {
          if (hash3(k, j, 11) < 0.45) continue;
          const u = (hash3(k, j, 12) - 0.5) * 2 * (HW - 6);
          if (!this.proj(u, y, STREET)) continue;
          const f = this.fogAt(this.vd);
          const r = (this.F * (6 + hash3(k, j, 13) * 10)) / this.vd;
          ctx.globalAlpha = 0.28 * (1 - f);
          ctx.drawImage(glowSprite(hex(neons[(((k + j) % neons.length) + neons.length) % neons.length])), this.px - r, this.py - r * 0.35, r * 2, r * 0.7);
        }
      }
      ctx.globalAlpha = 1;
    }
    if (gt !== 'wasteland') {
      // Flux de véhicules au sol
      const lanes = [[-45, STREET + 1, 1], [-15, STREET + 1, 1], [15, STREET + 1, -1], [45, STREET + 1, -1],
        [-(HW - 12), -150, 1], [HW - 12, -150, -1], [-(HW - 16), -95, -1], [HW - 16, -95, 1]];
      for (let lane = 0; lane < lanes.length; lane++) {
        const [u, lz, dir] = lanes[lane];
        ctx.fillStyle = dir > 0 ? 'rgba(255,60,60,0.85)' : 'rgba(255,240,210,0.9)';
        const sp = 50 * dir, gap = 30;
        const base = Math.floor(y0 / gap) * gap;
        for (let y = base; y < y1; y += gap) {
          const yy = y + ((t * sp) % gap + gap) % gap;
          if (hash3(Math.floor(y / gap), lane, 3) < 0.4) continue;
          if (!this.proj(u + (hash3(Math.floor(y / gap), lane, 1) - 0.5) * 8, yy, lz)) continue;
          const f = this.fogAt(this.vd);
          if (f > 0.9) continue;
          ctx.globalAlpha = 1 - f;
          const w = Math.max(1, (this.F * 2.2) / this.vd);
          ctx.fillRect(this.px - w / 2, this.py, w * 0.4, Math.max(1, w * 0.3));
          ctx.fillRect(this.px + w * 0.1, this.py, w * 0.4, Math.max(1, w * 0.3));
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // ------------------------------------------------------------- Vie au sol
  drawGround() {
    const ctx = this.v, cor = this.cor, cam = this.cam, t = this.time;
    const yMax = cam.y + 720;
    const G = cor.ground;
    for (let i = G.length - 1; i >= 0; i--) {
      const p = G[i];
      if (p.y > yMax || p.y < cam.y + 15) continue;
      if (p.type === 'crowd') this.drawCrowd(p, t);
      else if (p.type === 'stall') this.drawStall(p, t);
      else if (p.type === 'steam') this.drawSteam(p, t);
      else if (p.type === 'zebra') this.drawZebra(p);
      else if (p.type === 'wreck') this.drawWreck(p);
      else if (p.type === 'fire') this.drawFire(p, t);
      else if (p.type === 'statue') this.drawStatue(p);
      else if (p.type === 'beam') this.drawBeam(p, t);
      else if (p.type === 'tree') this.drawLightTree(p, t);
    }
    if (cor.trains.length) this.drawTrains();
  }

  drawCrowd(p, t) {
    const ctx = this.v;
    if (!this.proj(p.u, p.y, STREET)) return;
    const f = this.fogAt(this.vd);
    if (f > 0.85) return;
    const r = (this.F * 2.6) / this.vd;
    ctx.globalCompositeOperation = 'lighter';
    for (const q of p.people) {
      const du = p.crossing ? ((q.du + t * 4 * q.sp + 200) % 120) - 60 : q.du;
      const dy = p.crossing ? q.dy * 0.3 : q.dy + Math.sin(t * 0.3 * q.sp + q.ph) * 6;
      if (!this.proj(p.u + du, p.y + dy, STREET + 3.5)) continue;
      ctx.globalAlpha = 0.85 * (1 - f);
      if (r < 1.2) {
        ctx.fillStyle = rgb(q.col);
        ctx.fillRect(this.px | 0, this.py | 0, 1, 1);
      } else {
        // Parapluie lumineux : dôme coloré + halo
        ctx.drawImage(glowSprite(q.col), this.px - r * 2, this.py - r * 1.4, r * 4, r * 2.8);
        ctx.fillStyle = rgb(mix(q.col, [255, 255, 255], 0.35));
        ctx.beginPath();
        ctx.ellipse(this.px, this.py, r, r * 0.45, 0, Math.PI, 0);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  quadZ(u0, u1, y0, y1, z) {
    const P = this.quadP;
    P.length = 0;
    for (const [u, y] of [[u0, y0], [u1, y0], [u1, y1], [u0, y1]]) {
      if (!this.proj(u, y, z)) return false;
      P.push(this.px, this.py);
    }
    const ctx = this.v;
    ctx.beginPath();
    ctx.moveTo(P[0], P[1]);
    for (let i = 2; i < 8; i += 2) ctx.lineTo(P[i], P[i + 1]);
    ctx.closePath();
    return true;
  }

  drawStall(p, t) {
    const ctx = this.v;
    this.tv(p.u, p.y, STREET);
    const f = this.fogAt(this.vd);
    if (f > 0.85) return;
    // Comptoir éclairé puis auvent rayé
    this.glowAt(p.u, p.y, STREET + 4, p.w * 0.7, [255, 190, 110], 0.55 * (1 - f), true);
    if (this.quadZ(p.u - p.w / 2, p.u + p.w / 2, p.y - p.d / 2, p.y + p.d / 2, STREET + 8)) {
      ctx.fillStyle = rgb(mix(shade(p.col, 0.75), this.fog, f));
      ctx.fill();
      ctx.strokeStyle = rgb(mix([255, 240, 220], this.fog, f), 0.7);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    for (let k = 0; k < 3; k++) {
      const on = 0.75 + 0.25 * Math.sin(t * 5 + k + p.y);
      this.glowAt(p.u - p.w / 2 + (k + 0.5) * (p.w / 3), p.y - p.d / 2, STREET + 9.5, 2.2, [255, 60, 40], on * (1 - f), true);
    }
  }

  drawSteam(p, t) {
    const ctx = this.v;
    const tall = p.tall, n = tall ? 7 : 4, hgt = tall ? 230 : 50;
    for (let k = 0; k < n; k++) {
      const ph = (t * (tall ? 0.12 : 0.35) + k / n + p.ph) % 1;
      if (!this.proj(p.u + Math.sin(ph * 4 + k) * (tall ? 14 : 3), p.y, STREET + 4 + ph * hgt)) continue;
      const f = this.fogAt(this.vd);
      const r = (this.F * (6 + ph * (tall ? 40 : 16))) / this.vd;
      ctx.globalAlpha = (tall ? 0.09 : 0.13) * (1 - ph) * (1 - f);
      ctx.drawImage(glowSprite([220, 220, 240]), this.px - r, this.py - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }

  drawZebra(p) {
    const ctx = this.v;
    this.tv(0, p.y, STREET);
    const f = this.fogAt(this.vd);
    ctx.fillStyle = rgb(mix([200, 200, 210], this.fog, f), 0.5);
    for (let u = -HW + 8; u < HW - 8; u += 10) if (this.quadZ(u, u + 5, p.y, p.y + 14, STREET)) ctx.fill();
  }

  carModel(v) {
    this.carCache = this.carCache || {};
    if (!this.carCache[v]) this.carCache[v] = propModel('car', v);
    return this.carCache[v];
  }

  drawWreck(p) {
    this.tv(p.u, p.y, STREET);
    const f = this.fogAt(this.vd);
    if (f > 0.85) return;
    this.stack3(this.carModel(p.variant), p.u, p.y, STREET + 2.5, p.yaw, 0, p.roll, 0.8, 1.1, 1 - f * 0.8);
    const ctx = this.v;
    if (this.sd) {
      // Rouille / poussière : voile sombre sur l'épave
      const r = (this.F * 8) / this.sd;
      ctx.globalAlpha = 0.35;
      ctx.drawImage(glowSprite([30, 15, 5]), this.sx - r, this.sy - r * 0.6, r * 2, r * 1.2);
      ctx.globalAlpha = 1;
    }
  }

  drawFire(p, t) {
    const ctx = this.v;
    this.tv(p.u, p.y, STREET);
    const f = this.fogAt(this.vd);
    if (f > 0.9) return;
    // Fumée sombre, flammes, étincelles
    for (let k = 0; k < 3; k++) {
      const ph = (t * 0.25 + k / 3 + p.ph) % 1;
      if (!this.proj(p.u + Math.sin(ph * 3 + k) * 4, p.y, STREET + 8 + ph * 60)) continue;
      const r = (this.F * (5 + ph * 14)) / this.vd;
      ctx.globalAlpha = 0.25 * (1 - ph) * (1 - f);
      ctx.drawImage(glowSprite([20, 10, 6]), this.px - r, this.py - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    const fl = 0.75 + 0.25 * Math.sin(t * 17 + p.ph) * Math.sin(t * 7.3 + p.ph * 2);
    this.glowAt(p.u, p.y, STREET + 5, 14 * fl, [255, 110, 30], 0.6 * (1 - f), true);
    this.glowAt(p.u, p.y, STREET + 4, 4 * fl, [255, 230, 140], 1 - f, true);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255,190,90,0.9)';
    for (let k = 0; k < 5; k++) {
      const ph = (t * 0.8 + k / 5 + p.ph) % 1;
      if (!this.proj(p.u + Math.sin(k * 7 + t) * 3, p.y, STREET + 5 + ph * 30)) continue;
      ctx.globalAlpha = (1 - ph) * (1 - f);
      ctx.fillRect(this.px | 0, this.py | 0, 1, 1);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  drawStatue(p) {
    if (!this.proj(p.u, p.y, STREET)) return;
    const bx = this.px, by = this.py, d = this.vd;
    if (!this.proj(p.u, p.y, STREET + p.h)) return;
    const hp = by - this.py;
    if (hp < 3) return;
    const tex = this.cor.statueTex[p.kind];
    const ctx = this.v;
    const f = this.fogAt(d);
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 1 - f * 0.85;
    ctx.setTransform(p.flip ? -1 : 1, 0, 0, 1, bx, by);
    ctx.drawImage(tex, -hp / 2, -hp, hp, hp);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
  }

  drawBeam(p, t) {
    const ctx = this.v;
    if (!this.proj(p.u, p.y, STREET)) return;
    const bx = this.px, by = this.py, d = this.vd;
    if (!this.proj(p.u, p.y, STREET + 170)) return;
    const f = this.fogAt(d);
    const w = Math.max(1, (this.F * 3) / d);
    const a = (0.35 + 0.15 * Math.sin(t * 2 + p.ph)) * (1 - f);
    const g = ctx.createLinearGradient(0, by, 0, this.py);
    g.addColorStop(0, rgb(p.col, a));
    g.addColorStop(1, rgb(p.col, 0));
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    ctx.fillRect(bx - w / 2, this.py, w, by - this.py);
    ctx.globalCompositeOperation = 'source-over';
    this.glowAt(p.u, p.y, STREET + 1, 7, p.col, a * 1.5, true);
  }

  drawLightTree(p, t) {
    // Arbre de fibres optiques sur l'esplanade
    const ctx = this.v;
    this.tv(p.u, p.y, STREET);
    const f = this.fogAt(this.vd);
    if (f > 0.85) return;
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * TAU + t * 0.2;
      this.glowAt(p.u + Math.cos(a) * 5, p.y + Math.sin(a) * 5, STREET + 12 + Math.sin(t * 1.5 + k) * 2, 2.5, p.col, 0.8 * (1 - f), true);
    }
    this.glowAt(p.u, p.y, STREET + 6, 9, p.col, 0.3 * (1 - f), true);
  }

  drawTrains() {
    const ctx = this.v, cam = this.cam;
    for (const tr of this.cor.trains) {
      const n = tr.len / 24;
      for (let k = 0; k < n; k++) {
        const y = tr.y - tr.dir * k * 24;
        if (y < cam.y + 15 || y > cam.y + FAR) continue;
        this.tv(tr.u, y, STREET);
        const f = this.fogAt(this.vd);
        if (this.quadZ(tr.u - 3.5, tr.u + 3.5, y - 10, y + 10, STREET + 6)) {
          ctx.fillStyle = rgb(mix([150, 170, 190], this.fog, f));
          ctx.fill();
        }
        // Bandeau de fenêtres éclairées
        ctx.globalCompositeOperation = 'lighter';
        if (this.proj(tr.u, y - 9, STREET + 5)) {
          const x0 = this.px, y0 = this.py;
          if (this.proj(tr.u, y + 9, STREET + 5)) {
            ctx.strokeStyle = rgb([140, 240, 255], 0.9 * (1 - f));
            ctx.lineWidth = Math.max(1, (this.F * 1.2) / this.vd);
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(this.px, this.py);
            ctx.stroke();
          }
        }
        ctx.globalCompositeOperation = 'source-over';
        if (k === 0) this.glowAt(tr.u, y + tr.dir * 11, STREET + 5, 6, [230, 250, 255], 1 - f, true);
      }
    }
  }

  // ------------------------------------------------------------- Tours
  drawBuildings() {
    const cam = this.cam, cor = this.cor;
    const list = [];
    for (const b of cor.buildings) {
      if (b.y1 < cam.y - 10 || b.y0 > cam.y + FAR) continue;
      list.push({ k: Math.max(b.y0, cam.y) - cam.y, b });
    }
    for (const h of cor.holos) if (h.y > cam.y + 20 && h.y < cam.y + FAR + 100) list.push({ k: h.y - cam.y, h });
    for (const bl of cor.blimps) if (bl.y > cam.y + 40 && bl.y < cam.y + FAR + 400) list.push({ k: bl.y - cam.y, bl });
    list.sort((a, b) => b.k - a.k);
    for (const it of list) {
      if (it.b) this.drawBuilding(it.b);
      else if (it.h) this.drawHolo(it.h);
      else this.drawBlimp(it.bl);
    }
  }

  drawBuilding(b) {
    const s = b.side, cor = this.cor, ctx = this.v;
    for (const bx of b.boxes) {
      const tex = cor.tex[bx.tex];
      const uIn = s * bx.uIn, uOut = s * (bx.uIn + bx.depth);
      // Façade intérieure (face au couloir)
      this.face(tex, uIn, bx.y0, uIn, bx.y1, bx.zTop, bx.zBot, bx.texU, bx.texU + (bx.y1 - bx.y0) / TEX, TEX, 0);
      // Façade avant (perpendiculaire, visible quand la tour est devant)
      if (this.camY < bx.y0) this.face(tex, uOut, bx.y0, uIn, bx.y0, bx.zTop, bx.zBot, bx.frontU, bx.frontU + bx.depth / TEX, TEX, 0.35);
      // Rez-de-chaussée : vitrines (seulement de près, sinon noyé dans le brouillard)
      if (bx.zBot === STREET && bx.zTop > STREET + 30 && bx.y0 < this.camY + 650) {
        const st = cor.storeTex;
        this.face(st, uIn - s * 0.5, bx.y0, uIn - s * 0.5, bx.y1, STREET + 26, STREET, bx.texU, bx.texU + (bx.y1 - bx.y0), 1, 0);
      }
      // Toit
      if (bx.zTop < this.camZ - 2) this.roof(bx, b, uIn, uOut);
    }
    // Poutrelles à nu des tours en ruine
    if (b.girders.length) {
      ctx.lineWidth = 1;
      for (const gd of b.girders) {
        const u = s * gd.u;
        if (!this.proj(u, gd.y, gd.z)) continue;
        const x0 = this.px, y0 = this.py, d = this.vd;
        if (!this.proj(u, gd.y, gd.z + gd.h)) continue;
        const fg = this.fogAt(d);
        const w = Math.max(1, (this.F * 1.3) / d);
        ctx.strokeStyle = rgb(mix([40, 26, 18], this.fog, fg));
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(this.px, this.py);
        ctx.moveTo(x0 + w * 3, y0);
        ctx.lineTo(this.px + w * 3, this.py + w);
        ctx.stroke();
      }
    }
    if (b.board) {
      const o = b.board, u = s * o.u;
      ctx.strokeStyle = 'rgba(30,30,40,0.95)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const y of [o.y0 + 6, o.y1 - 6]) {
        if (this.proj(u, y, o.z0 - 8)) {
          const x0 = this.px, y0 = this.py;
          if (this.proj(u, y, o.z0)) { ctx.moveTo(x0, y0); ctx.lineTo(this.px, this.py); }
        }
      }
      ctx.stroke();
      this.face(cor.boardTex[o.tex], u, o.y0, u, o.y1, o.z1, o.z0, 0, 96, (o.z1 - o.z0) / 48, 0);
      this.glowAt(u, (o.y0 + o.y1) / 2, (o.z0 + o.z1) / 2, (o.y1 - o.y0) * 0.5, hex(this.D.holo[o.tex % this.D.holo.length]), 0.18, true);
    }
    const u0 = s * b.boxes[0].uIn;
    // Écran vidéo géant
    if (b.screen && b.screen.y0 > this.camY - 20) {
      const sc = b.screen;
      const t = this.time;
      const dead = sc.broken ? hash3(Math.floor(t * 6), Math.floor(sc.y0), 2) > 0.5 : hash3(Math.floor(t * 10), Math.floor(sc.y0), 2) > 0.97;
      const frames = cor.screenFrames[sc.k];
      const fr = frames[Math.floor(t * 7 + sc.ph) % frames.length];
      const us = u0 - s * 0.6;
      this.face(fr, us, sc.y0, us, sc.y1, sc.z1, sc.z0, 0, 96, (sc.z1 - sc.z0) / 60, dead ? 0.8 : 0);
      if (!dead) this.glowAt(us - s * 6, (sc.y0 + sc.y1) / 2, (sc.z0 + sc.z1) / 2, (sc.y1 - sc.y0) * 0.55, hex(this.D.holo[sc.k % this.D.holo.length]), 0.14, true);
    }
    // Ascenseur vitré qui monte et descend le long de la façade
    if (b.elev && b.elev.y > this.camY + 10) {
      const e = b.elev, ue = u0 - s * 0.8;
      if (this.proj(ue, e.y, e.z0)) {
        const x0 = this.px, y0 = this.py, d = this.vd;
        if (this.proj(ue, e.y, e.z1)) {
          const fg = this.fogAt(d);
          ctx.strokeStyle = rgb(mix([60, 70, 90], this.fog, fg), 0.8);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(this.px, this.py);
          ctx.stroke();
          const k = 0.5 + 0.5 * Math.sin(this.time * e.sp * 6 + e.ph);
          const z = e.z0 + (e.z1 - e.z0) * k;
          if (this.proj(ue, e.y, z)) {
            const w = Math.max(1.5, (this.F * 3) / this.vd), h = Math.max(2, (this.F * 4.5) / this.vd);
            ctx.fillStyle = rgb(mix([255, 236, 190], this.fog, fg * 0.7));
            ctx.fillRect(this.px - w / 2, this.py - h / 2, w, h);
            this.glowAt(ue - s * 2, e.y, z, 5, [255, 220, 160], 0.5 * (1 - fg), true);
          }
        }
      }
    }
    // Enseignes verticales en saillie
    for (const g of b.signs) {
      if (this.camY >= g.y) continue;
      const tex = cor.signTex[g.tex];
      // Enseignes cassées de la Zone Ambre : elles grésillent et s'éteignent
      const off = g.broken ? hash3(Math.floor(this.time * 9), Math.floor(g.y), 4) > 0.55 : hash3(Math.floor(this.time * 14), Math.floor(g.y), 7) > 0.985;
      this.face(tex, u0, g.y, u0 - s * g.len, g.y, g.z1, g.z0, 0, 16, (g.z1 - g.z0) / 72, off ? 0.75 : 0);
      if (!off) this.glowAt(u0 - s * g.len * 0.5, g.y, (g.z0 + g.z1) / 2, (g.z1 - g.z0) * 0.35, hex(this.D.neon[g.tex % this.D.neon.length]), 0.22, true);
    }
    if (b.spire) {
      const p = b.spire, u = s * p.u;
      if (this.proj(u, p.y, p.z)) {
        const x0 = this.px, y0 = this.py;
        if (this.proj(u, p.y, p.z + p.h)) {
          const fg = this.fogAt(this.vd);
          ctx.strokeStyle = rgb(mix([70, 74, 90], this.fog, fg));
          ctx.lineWidth = Math.max(1, (this.F * 1.6) / this.vd);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(this.px, this.py);
          ctx.stroke();
          if (Math.sin(this.time * 3 + p.y) > 0) this.glowAt(u, p.y, p.z + p.h, 5, [255, 40, 60], 0.9, true);
        }
      }
    }
  }

  /** Hologramme géant : panneau toujours face caméra, additif, scintillant. */
  drawHolo(h) {
    if (!this.proj(h.u, h.y, h.z0)) return;
    const bx = this.px, by = this.py, d = this.vd;
    if (!this.proj(h.u, h.y, h.z0 + h.h)) return;
    const ty = this.py, tx = this.px;
    const hp = by - ty;
    if (hp < 4) return;
    const wp = (hp * h.tex.width) / h.tex.height;
    const t = this.time + h.ph;
    const fg = this.fogAt(d);
    let a = (0.5 + 0.12 * Math.sin(t * 11) + 0.06 * Math.sin(t * 37)) * (1 - fg * 0.6);
    if (hash3(Math.floor(t * 8), h.kind, 5) > (h.broken ? 0.6 : 0.93)) a *= h.broken ? 0.1 : 0.35; // coupure
    const ctx = this.v;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.max(0, a);
    ctx.imageSmoothingEnabled = true;
    const cx = (bx + tx) / 2;
    let sx = 1, skew = 0, ox = 0, sy = 1;
    if (h.kind === 0) skew = Math.sin(t * 0.7) * 0.06;
    else if (h.kind === 1) ox = Math.sin(t * 0.4) * wp * 0.15;
    else if (h.kind === 2) sy = 1 + Math.sin(t * 1.6) * 0.04;
    else sx = Math.cos(t * 0.6);
    const glitch = hash3(Math.floor(t * 12), h.kind, 9) > 0.85;
    const bands = glitch ? 6 : 1;
    const tw = h.tex.width, th = h.tex.height;
    for (let k = 0; k < bands; k++) {
      const s0 = (k / bands) * th, s1 = ((k + 1) / bands) * th;
      const off = glitch ? (hash3(k, Math.floor(t * 12), 3) - 0.5) * wp * 0.25 : 0;
      ctx.setTransform(sx, 0, skew, 1, cx + ox + off, by);
      ctx.drawImage(h.tex, 0, s0, tw, s1 - s0, -wp / 2, -hp * sy + (s0 / th) * hp * sy, wp, ((s1 - s0) / th) * hp * sy);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Reflet sur le sol mouillé
    if (h.street && this.cor.st.ground !== 'wasteland') {
      ctx.globalAlpha = Math.max(0, a) * 0.22;
      ctx.setTransform(sx, 0, 0, -0.35, cx + ox, by);
      ctx.drawImage(h.tex, -wp / 2, -hp, wp, hp);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    // Faisceau du projecteur au sol
    const col = hex(this.D.holo[h.kind % this.D.holo.length]);
    const g = ctx.createLinearGradient(0, by, 0, by - hp * 0.5);
    g.addColorStop(0, rgb(col, 0.35 * (1 - fg)));
    g.addColorStop(1, rgb(col, 0));
    ctx.fillStyle = g;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 2, by);
    ctx.lineTo(cx + 2, by);
    ctx.lineTo(cx + wp * 0.6, by - hp * 0.5);
    ctx.lineTo(cx - wp * 0.6, by - hp * 0.5);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = false;
  }

  drawBlimp(bl) {
    if (!this.proj(bl.u, bl.y, bl.z)) return;
    const d = this.vd, x = this.px, y = this.py;
    const tex = this.cor.blimpTex;
    const w = (this.F * bl.w) / d, h = (w * tex.height) / tex.width;
    const fg = this.fogAt(d * 0.8);
    const ctx = this.v;
    if (d < 260 || w > this.W * 0.9) return;
    // Projecteurs balayant la ville
    ctx.globalCompositeOperation = 'lighter';
    for (const k of [-1, 1]) {
      const a = Math.sin(this.time * 0.5 + k) * 0.5 + k * 0.25;
      const len = Math.min(h * 6, this.H * 0.35);
      const g = ctx.createLinearGradient(x, y, x + Math.sin(a) * len, y + Math.cos(a) * len);
      g.addColorStop(0, `rgba(220,235,255,${(0.14 * (1 - fg)).toFixed(3)})`);
      g.addColorStop(1, 'rgba(220,235,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x + k * w * 0.1, y + h * 0.2);
      ctx.lineTo(x + Math.sin(a - 0.08) * len, y + Math.cos(a - 0.08) * len);
      ctx.lineTo(x + Math.sin(a + 0.08) * len, y + Math.cos(a + 0.08) * len);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 1 - fg * 0.7;
    ctx.drawImage(tex, x - w / 2, y - h / 2, w, h);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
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
    const n = clamp(Math.ceil(Math.abs(xb - xa) / 9), 1, 16);
    const tAt = (k) => {
      const sv = k / n;
      const f = 1 / ((1 - sv) / fa + sv / fb);
      return Math.abs(fb - fa) < 1e-3 ? ta + (tb - ta) * sv : ta + ((f - fa) / (fb - fa)) * (tb - ta);
    };
    // Contour de la face pour un seul voile de brouillard (dégradé) après les bandes
    const top = this.outTop, bot = this.outBot, fogs = this.outFog;
    top.length = bot.length = fogs.length = 0;
    ctx.imageSmoothingEnabled = true;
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
        const blx = this.px, bly = this.py, dA = this.vd;
        this.proj(uB, yB, zb);
        const brx = this.px, bry = this.py, dB = this.vd;
        const sx = s0 + (s1 - s0) * tPrev, sw = (s1 - s0) * (tNext - tPrev);
        const sy = (zTop - zt) / rowScale, sh = Math.min(tex.height - sy, (zt - zb) / rowScale);
        if (Math.abs(sw) > 0.02 && sh > 0.05) {
          const a = (trx - tlx) / sw, bb = (try_ - tly) / sw;
          const c = (blx - tlx) / sh, d = (bly - tly) / sh;
          ctx.setTransform(a, bb, c, d, tlx - a * sx - c * sy, tly - bb * sx - d * sy);
          const pad = sw > 0 ? Math.min(0.7, tex.width - sx - sw) : 0;
          ctx.drawImage(tex, sx, sy, Math.max(0.05, sw + pad), sh, sx, sy, Math.max(0.05, sw + pad), sh);
          if (!top.length) {
            top.push(tlx, tly);
            bot.push(blx, bly);
            fogs.push(tlx, this.fogAt(Math.min(dA, (fA + fB) / 2)));
          }
          top.push(trx, try_);
          bot.push(brx, bry);
          fogs.push(trx, this.fogAt(Math.min(dB, fB)));
        }
      }
      tPrev = tNext;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    if (top.length < 4) return;
    // Voile : assombrissement des façades de côté puis brouillard selon la distance
    const fc = this.fog;
    const overlay = (fg) => {
      const A = 1 - (1 - dark) * (1 - fg);
      if (A < 0.01) return 'rgba(0,0,0,0)';
      const k = fg / A;
      return `rgba(${Math.round(fc[0] * k)},${Math.round(fc[1] * k)},${Math.round(fc[2] * k)},${A.toFixed(3)})`;
    };
    const fMax = Math.max(dark, fogs[1], fogs[fogs.length - 1]);
    if (fMax < 0.02) return;
    ctx.beginPath();
    ctx.moveTo(top[0], top[1]);
    for (let i = 2; i < top.length; i += 2) ctx.lineTo(top[i], top[i + 1]);
    for (let i = bot.length - 2; i >= 0; i -= 2) ctx.lineTo(bot[i], bot[i + 1]);
    ctx.closePath();
    const x0 = fogs[0], x1 = fogs[fogs.length - 2];
    if (Math.abs(x1 - x0) < 1.5) ctx.fillStyle = overlay(fogs[fogs.length - 1]);
    else {
      const g = ctx.createLinearGradient(x0, 0, x1, 0);
      const m = fogs.length / 2;
      const step = Math.max(1, Math.floor(m / 4));
      for (let i = 0; i < m; i += step) g.addColorStop(clamp((fogs[i * 2] - x0) / (x1 - x0), 0, 1), overlay(fogs[i * 2 + 1]));
      g.addColorStop(1, overlay(fogs[fogs.length - 1]));
      ctx.fillStyle = g;
    }
    ctx.fill();
  }

  roof(b, bd, uIn, uOut) {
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
    ctx.fillStyle = rgb(mix(bd.roof, this.fog, fg));
    ctx.fill();
    ctx.strokeStyle = rgb(mix(bd.trim, this.fog, fg));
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
      if (c.lanterns && this.vd < 650) {
        // Lanternes de papier rouges le long de la guirlande
        for (let i = 1; i < 12; i++) {
          const u = -HW - 6 + ((2 * HW + 12) * i) / 12;
          const k = (i / 12) * 8;
          const sag = c.sag * (1 - ((k - 4) / 4) ** 2);
          this.glowAt(u, c.y, c.z - sag - 2, 2.2, i % 3 ? [255, 50, 30] : [255, 170, 60], 0.9 * (1 - fg), true);
        }
      }
    }
  }

  /** Spinners de police en vol stationnaire qui balaient la rue de leurs projecteurs. */
  drawSearchers(g) {
    const ctx = this.v, cam = this.cam, t = this.time;
    for (const q of this.cor.searchers) {
      if (q.y < cam.y + 30 || q.y > cam.y + FAR) continue;
      const tu = Math.sin(t * 0.35 + q.ph) * 65, ty = q.y + 40 + Math.cos(t * 0.27 + q.ph) * 55;
      if (!this.proj(q.u, q.y, q.z - 2)) continue;
      const sx = this.px, sy = this.py, d0 = this.vd;
      if (!this.proj(tu, ty, STREET)) continue;
      const ex = this.px, ey = this.py, d1 = this.vd;
      // Trop près de la caméra, le faisceau barrerait tout l'écran
      if (d0 < 140) continue;
      const near = Math.min(1, (d0 - 140) / 160);
      const f = 1 - (1 - this.fogAt(d0)) * near;
      const rad = (this.F * 16) / d1;
      // Cône de lumière (additif, dégradé vers le sol)
      ctx.globalCompositeOperation = 'lighter';
      const gr = ctx.createLinearGradient(sx, sy, ex, ey);
      gr.addColorStop(0, `rgba(210,230,255,${(0.26 * (1 - f)).toFixed(3)})`);
      gr.addColorStop(1, `rgba(210,230,255,${(0.06 * (1 - f)).toFixed(3)})`);
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.moveTo(sx - 1, sy);
      ctx.lineTo(sx + 1, sy);
      ctx.lineTo(ex + rad, ey);
      ctx.lineTo(ex - rad, ey);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.35 * (1 - this.fogAt(d1));
      ctx.drawImage(glowSprite([220, 235, 255]), ex - rad * 1.4, ey - rad * 0.5, rad * 2.8, rad);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      if (g.models && g.models.cop) {
        this.stack3(g.models.cop, q.u, q.y, q.z, q.side > 0 ? -Math.PI / 2 : Math.PI / 2, 0, 0, 0.64, 1, 1 - f * 0.7);
        const ph = Math.floor(t * 6 + q.ph) % 2;
        this.glowAt(q.u, q.y - 1.5, q.z + 2.6, 4, [255, 30, 50], ph ? 0.9 : 0.2, true);
        this.glowAt(q.u, q.y + 1.5, q.z + 2.6, 4, [50, 110, 255], ph ? 0.2 : 0.9, true);
      }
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
    // Passerelle vitrée de la Spire : tube de verre éclairé
    const sky = makeCanvas(120, 12);
    x = sky.getContext('2d');
    const sg = x.createLinearGradient(0, 0, 0, 12);
    sg.addColorStop(0, '#d8f4ff');
    sg.addColorStop(0.5, '#3c7fa8');
    sg.addColorStop(1, '#0c2234');
    x.fillStyle = sg;
    x.fillRect(0, 0, 120, 12);
    x.fillStyle = 'rgba(10,30,45,0.8)';
    for (let i = 0; i < 120; i += 8) x.fillRect(i, 0, 1, 12);
    for (let i = 3; i < 117; i += 8) if (hash3(i, 2, 5) > 0.5) { x.fillStyle = 'rgba(255,255,230,0.9)'; x.fillRect(i, 5, 3, 3); }
    x.fillStyle = rgb(neons[0]);
    x.fillRect(0, 11, 120, 1);
    this.skyTex = sky;
  }

  /** Passerelle piétonne vitrée : passants qui la traversent, toit translucide. */
  drawWalkway(o) {
    const ctx = this.v, t = this.time;
    this.tv(0, o.y0, o.z0);
    const f = this.fogAt(this.vd);
    if (this.camY < o.y0) this.face(this.skyTex, o.u0, o.y0, o.u1, o.y0, o.z1, o.z0, 0, 120, (o.z1 - o.z0) / 12, 0.2);
    const span = o.u1 - o.u0 - 10;
    for (const p of o.people) {
      const u = o.u0 + 5 + ((((p.u0 - o.u0 + t * p.sp) % span) + span) % span);
      if (!this.proj(u, o.y0 + 5, o.z0 + 2.5)) continue;
      const w = Math.max(1, (this.F * 1.2) / this.vd), h = Math.max(1.5, (this.F * 3.4) / this.vd);
      ctx.fillStyle = rgb(mix([14, 12, 20], this.fog, f * 0.8));
      ctx.fillRect(this.px - w / 2, this.py - h, w, h);
      ctx.fillStyle = rgb(p.col, 0.8 * (1 - f));
      ctx.fillRect(this.px - w / 2, this.py - h * 0.6, w, Math.max(1, h * 0.25));
    }
    if (this.camZ > o.z1) {
      const ya = Math.max(o.y0, this.camY + NEAR + 3);
      if (ya < o.y1 && this.quadZ(o.u0, o.u1, ya, o.y1, o.z1)) {
        ctx.fillStyle = `rgba(120,200,240,${(0.3 * (1 - f)).toFixed(3)})`;
        ctx.fill();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = rgb(this.streetCol, 0.5 * (1 - f));
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  drawObstacle(o) {
    const ctx = this.v;
    if (o.kind === 'walk') return this.drawWalkway(o);
    let tex = this.bridgeTex, s1 = 120, rs = (o.z1 - o.z0) / 9;
    if (o.kind === 'sky') {
      tex = this.skyTex;
      s1 = 120;
      rs = (o.z1 - o.z0) / 12;
    } else if (o.kind === 'sign') {
      tex = this.signTex[o.variant % 3];
      s1 = 48;
      rs = (o.z1 - o.z0) / 24;
    } else if (o.kind === 'pipe') {
      tex = this.pipeTex;
      s1 = 60;
      rs = (o.z1 - o.z0) / 4;
    }
    const sx = s1 / (o.u1 - o.u0);
    const colTop = o.kind === 'sign' ? [30, 30, 40] : o.kind === 'pipe' ? [110, 116, 132] : o.kind === 'sky' ? [120, 190, 230] : shade(hex(this.D.roof), 1.1);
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
          if (o.kind === 'bridge' || o.kind === 'sky') {
            // Bords lumineux et marquage de la passerelle vue de dessus/dessous
            ctx.globalCompositeOperation = 'lighter';
            ctx.strokeStyle = rgb(this.streetCol, 0.6 * (1 - fg));
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(P[0], P[1]); ctx.lineTo(P[2], P[3]);
            ctx.moveTo(P[4], P[5]); ctx.lineTo(P[6], P[7]);
            ctx.stroke();
            ctx.strokeStyle = rgb([255, 240, 200], 0.25 * (1 - fg));
            ctx.beginPath();
            for (let k = 1; k < 10; k++) {
              const u = o.u0 + ((o.u1 - o.u0) * k) / 10;
              if (!this.proj(u, ya + 2, z)) continue;
              const xa = this.px, ya2 = this.py;
              if (this.proj(u, o.y1 - 2, z)) { ctx.moveTo(xa, ya2); ctx.lineTo(this.px, this.py); }
            }
            ctx.stroke();
            ctx.globalCompositeOperation = 'source-over';
          }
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
    // Lissage des tranches quand un voxel fait plusieurs pixels : contours plus doux
    ctx.imageSmoothingEnabled = Math.hypot(ax, ay) > 2.2;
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
    ctx.imageSmoothingEnabled = false;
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
    const a = 1 - fg * 0.3;
    const m = g.models[e.model];
    if (!m) return;
    const ctx = this.v;
    const col = e.glow || (e.type === 'turret' ? [255, 150, 40] : [255, 40, 90]);
    // Halo coloré derrière l'ennemi pour le détacher du décor
    if (this.proj(e.u, e.y, e.z)) {
      const r = (this.F * (e.ru || 5) * (e.big ? 1.6 : 2.6)) / this.vd;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (e.big ? 0.25 : 0.5) * a;
      ctx.drawImage(glowSprite(col), this.px - r, this.py - r, r * 2, r * 2);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    this.stack3(m, e.u, e.y, e.z, e.yaw, e.pitch || 0, e.roll || 0, e.vs, e.lzk || 1, a);
    if (!this.sd) return;
    const sx = this.sx, sy = this.sy;
    if (e.flash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      const r = (this.F * (e.ru || 5) * 2.2) / this.sd;
      ctx.globalAlpha = Math.min(1, e.flash * 4);
      ctx.drawImage(glowSprite([255, 255, 255]), sx - r, sy - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    // Marqueur de menace à taille fixe au-dessus des ennemis lointains
    if (!e.big && e.type !== 'mine' && e.type !== 'micro' && d > 70 && !e.entering) {
      const sz = Math.max(4, Math.round(this.H / 120));
      const top = sy - Math.max(6, (this.F * (e.rz || 4) * 1.6) / d) - sz * 2;
      ctx.fillStyle = e.type === 'turret' || e.type === 'hauler' ? '#ffb347' : e.type === 'cop' ? '#5aa0ff' : e.type === 'sniper' ? '#e07aff' : e.type === 'shield' ? '#6fe6ff' : '#ff2a6d';
      ctx.beginPath();
      ctx.moveTo(sx, top + sz * 1.6);
      ctx.lineTo(sx - sz, top);
      ctx.lineTo(sx + sz, top);
      ctx.closePath();
      ctx.fill();
    }
    if (e.type === 'mine') {
      const on = Math.sin(this.time * 9 + e.u) > 0;
      this.glowAt(e.u, e.y, e.z, 5, [255, 90, 40], on ? 0.9 : 0.4, true);
    } else if (e.type === 'cop') {
      // Gyrophares rouge/bleu, affolés juste avant une charge
      const fast = e.state === 'warn' || e.state === 'ram';
      const ph = Math.floor(this.time * (fast ? 16 : 7)) % 2;
      const sz = fast ? 7 : 4.5;
      this.glowAt(e.u - 1.6, e.y, e.z + 2.6, sz, ph ? [255, 30, 50] : [255, 30, 50], ph ? 0.95 : 0.25, true);
      this.glowAt(e.u + 1.6, e.y, e.z + 2.6, sz, [50, 110, 255], ph ? 0.25 : 0.95, true);
    } else if (e.type === 'kamikaze') {
      const rate = e.state === 'dive' ? 14 : 4;
      this.glowAt(e.u, e.y, e.z, e.state === 'dive' ? 7 : 4, [255, 60, 20], Math.sin(this.time * rate) > 0 ? 1 : 0.3, true);
    } else if (e.type === 'shield' && e.shieldUp) {
      // Champ de force hexagonal face au joueur
      const P = [];
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        if (!this.proj(e.u + Math.cos(a) * e.ru * 1.35, e.y - 6, e.z + Math.sin(a) * e.ru * 1.1)) return;
        P.push(this.px, this.py);
      }
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      ctx.moveTo(P[0], P[1]);
      for (let i = 2; i < 12; i += 2) ctx.lineTo(P[i], P[i + 1]);
      ctx.closePath();
      ctx.fillStyle = `rgba(60,200,255,${(0.12 + 0.06 * Math.sin(this.time * 9)).toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = 'rgba(140,240,255,0.75)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    } else if (e.type === 'hauler') {
      const on = Math.sin(this.time * 5) > 0;
      for (const k of [-1, 1]) this.glowAt(e.u + k * 13, e.y - 18, e.z + 2, 4, [255, 170, 30], on ? 0.9 : 0.3, true);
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
      if (c.variant === 10) {
        const ph = Math.floor(this.time * 7 + c.u) % 2;
        this.glowAt(c.u - 1, c.y, c.z + 2, 3.5, [255, 30, 50], ph ? 0.9 * (1 - fg) : 0.15, true);
        this.glowAt(c.u + 1, c.y, c.z + 2, 3.5, [50, 110, 255], ph ? 0.15 : 0.9 * (1 - fg), true);
      }
    }
  }

  // ------------------------------------------------------------- Effets additifs
  glowAt(u, y, z, size, col, a = 1, additive = false) {
    if (!this.proj(u, y, z)) return false;
    const r = Math.max(1, (this.F * size) / this.vd);
    const ctx = this.v;
    if (additive) ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, a);
    ctx.drawImage(glowSprite(col), this.px - r, this.py - r, r * 2, r * 2);
    if (additive) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    return true;
  }

  /** NéoBit : jeton hexagonal qui tourne sur lui-même, halo cyan. */
  coinSprite() {
    if (this._coin) return this._coin;
    const c = makeCanvas(32, 32), x = c.getContext('2d');
    const hexPath = (r) => {
      x.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        x[i ? 'lineTo' : 'moveTo'](16 + Math.cos(a) * r, 16 + Math.sin(a) * r);
      }
      x.closePath();
    };
    const g = x.createLinearGradient(0, 0, 32, 32);
    g.addColorStop(0, '#fff6b0');
    g.addColorStop(0.5, '#ffc23a');
    g.addColorStop(1, '#c77a00');
    hexPath(15);
    x.fillStyle = g;
    x.fill();
    hexPath(11);
    x.fillStyle = '#7a4a00';
    x.fill();
    // Monogramme « N » stylisé
    x.strokeStyle = '#8ff6ff';
    x.lineWidth = 3;
    x.beginPath();
    x.moveTo(11, 22); x.lineTo(11, 10); x.lineTo(21, 22); x.lineTo(21, 10);
    x.stroke();
    this._coin = c;
    return c;
  }

  drawCoins(coins) {
    const ctx = this.v, spr = this.coinSprite();
    ctx.imageSmoothingEnabled = true;
    for (const c of coins) {
      if (!this.proj(c.u, c.y, c.z)) continue;
      const d = this.vd;
      if (d > 700) continue;
      const r = Math.max(1.5, (this.F * 1.6) / d);
      const f = this.fogAt(d);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5 * (1 - f);
      ctx.drawImage(glowSprite([80, 230, 255]), this.px - r * 2.2, this.py - r * 2.2, r * 4.4, r * 4.4);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1 - f * 0.6;
      const w = Math.max(0.4, Math.abs(Math.cos(c.ph))) * r;
      ctx.drawImage(spr, this.px - w, this.py - r, w * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
  }

  drawShield(sh) {
    if (!this.proj(sh.u, sh.y, sh.z)) return;
    const ctx = this.v, r = (this.F * 7) / this.vd;
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(120,230,255,${(0.35 + 0.15 * Math.sin(this.time * 6)).toFixed(3)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = Math.PI / 6 + (i * Math.PI) / 3 + this.time * 0.6;
      const x = this.px + Math.cos(a) * r, y = this.py + Math.sin(a) * r * 0.55;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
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
      if (b.fast) {
        const x0 = this.px, y0 = this.py;
        if (this.proj(b.u - b.vu * 0.05, b.y + 18, b.z - b.vz * 0.05)) {
          ctx.strokeStyle = rgb(b.col, 0.9);
          ctx.lineWidth = Math.max(1, r * 0.5);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(this.px, this.py);
          ctx.stroke();
          this.proj(b.u, b.y, b.z);
        }
      }
      ctx.drawImage(glowSprite(b.col), this.px - r, this.py - r, r * 2, r * 2);
      const c = Math.max(1, r * 0.28);
      ctx.fillStyle = '#fff';
      ctx.fillRect(this.px - c / 2, this.py - c / 2, c, c);
    }
    ctx.globalAlpha = 1;
  }

  drawLasers(g) {
    const ctx = this.v;
    // Lasers de visée des tireurs d'élite
    for (const e of g.enemies) {
      if (e.type !== 'sniper' || !(e.aimT > 0) || e.dead || !g.ship) continue;
      if (!this.proj(e.u, e.y - 6, e.z)) continue;
      const x0 = this.px, y0 = this.py;
      if (!this.proj(e.aimU, g.ship.y - 4, e.aimZ)) continue;
      const locked = e.aimT <= 0.35;
      ctx.strokeStyle = locked ? 'rgba(255,120,240,0.95)' : `rgba(255,60,200,${(0.25 + 0.2 * Math.sin(this.time * 30)).toFixed(3)})`;
      ctx.lineWidth = locked ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(this.px, this.py);
      ctx.stroke();
      this.glowAt(e.aimU, g.ship.y - 4, e.aimZ, locked ? 4 : 2.5, [255, 60, 200], 0.9);
    }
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
    m.imageSmoothingEnabled = true;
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
      // Bloom en une passe : quart de résolution, on garde les zones vives, on ajoute
      const b1 = this.b1.getContext('2d');
      b1.globalCompositeOperation = 'source-over';
      b1.imageSmoothingEnabled = true;
      b1.drawImage(this.view, 0, 0, this.b1.width, this.b1.height);
      b1.globalCompositeOperation = 'multiply';
      b1.drawImage(this.b1, 0, 0);
      b1.globalCompositeOperation = 'source-over';
      m.imageSmoothingEnabled = true;
      m.globalCompositeOperation = 'lighter';
      m.globalAlpha = 0.6;
      m.drawImage(this.b1, ox, oy, cw, ch);
      m.globalAlpha = 1;
      m.globalCompositeOperation = 'source-over';
    }
    // Points gagnés, en surimpression nette
    if (this.popups.length) {
      const k = this.ps / this.cssK; // pixels de sortie par pixel CSS
      const fs = Math.round(13 * k);
      m.textAlign = 'center';
      m.textBaseline = 'middle';
      for (let i = this.popups.length - 1; i >= 0; i--) {
        const p = this.popups[i];
        p.t += dt;
        if (p.t > 0.9) { this.popups.splice(i, 1); continue; }
        const a = p.t < 0.6 ? 1 : 1 - (p.t - 0.6) / 0.3;
        m.font = `bold ${p.big ? fs * 1.6 : fs}px "Courier New", monospace`;
        m.globalAlpha = a;
        const yy = p.y - p.t * 22 * k;
        m.fillStyle = 'rgba(0,0,0,0.7)';
        m.fillText(p.txt, p.x + k, yy + k);
        m.fillStyle = p.col;
        m.fillText(p.txt, p.x, yy);
      }
      m.globalAlpha = 1;
    }
  }
}

export { RAINBOW };
