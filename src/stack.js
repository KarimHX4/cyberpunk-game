// Cœur du sprite stacking : un objet 3D = une pile de tranches 2D dessinées
// l'une au-dessus de l'autre, chacune décalée d'un pixel vers le haut et
// tournée avec la caméra.
import { rgb } from './util.js';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w | 0);
  c.height = Math.max(1, h | 0);
  return c;
}

/**
 * Construit une pile à partir d'une fonction voxel fn(x, y, z) -> [r,g,b(,a)] | null.
 * x = axe avant du modèle, y = axe latéral, z = hauteur.
 */
export function buildStack(w, d, h, fn) {
  const layers = [];
  for (let z = 0; z < h; z++) {
    const c = makeCanvas(w, d);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(w, d);
    const px = img.data;
    let any = false;
    for (let y = 0; y < d; y++) {
      for (let x = 0; x < w; x++) {
        const col = fn(x, y, z);
        if (!col) continue;
        const i = (y * w + x) * 4;
        px[i] = col[0];
        px[i + 1] = col[1];
        px[i + 2] = col[2];
        px[i + 3] = col.length > 3 ? col[3] : 255;
        any = true;
      }
    }
    if (any) {
      ctx.putImageData(img, 0, 0);
      layers.push(c);
    } else layers.push(null);
  }
  return { layers, w, d, h, ox: w / 2, oy: d / 2 };
}

/** Dessine une pile : (sx, sy) = position écran de la base, rot = angle écran. */
export function drawStack(ctx, st, sx, sy, rot, zoom, from = 0) {
  const c = Math.cos(rot) * zoom, s = Math.sin(rot) * zoom;
  const L = st.layers;
  // Au-delà d'un zoom de 1, on répète chaque tranche pour ne pas laisser de trous.
  const sub = zoom > 1.01 ? Math.ceil(zoom) : 1;
  for (let i = from; i < L.length; i++) {
    const l = L[i];
    if (!l) continue;
    for (let k = 0; k < sub; k++) {
      ctx.setTransform(c, s, -s, c, sx, sy - i * zoom - (k * zoom) / sub);
      ctx.drawImage(l, -st.ox, -st.oy);
    }
  }
}

const glowCache = new Map();
/** Halo radial pré-calculé (dessiné en mode additif). */
export function glowSprite(col) {
  const key = col.join(',');
  let g = glowCache.get(key);
  if (!g) {
    const s = 64;
    g = makeCanvas(s, s);
    const x = g.getContext('2d');
    const gr = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, rgb(col, 1));
    gr.addColorStop(0.18, rgb(col, 0.55));
    gr.addColorStop(0.45, rgb(col, 0.16));
    gr.addColorStop(1, rgb(col, 0));
    x.fillStyle = gr;
    x.fillRect(0, 0, s, s);
    glowCache.set(key, g);
  }
  return g;
}
