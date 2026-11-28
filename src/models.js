// Modèles voxel construits en code puis convertis en piles de tranches.
import { buildStack } from './stack.js';
import { hex, shade, mix, hash3 } from './util.js';

export const SKINS = [
  { id: 'courier', name: 'Coursier', stars: 0, jacket: '#2b3a5c', trim: '#05d9e8', visor: '#05d9e8', pants: '#1b1b26', hair: '#141018', skin: '#c99a7a', pack: '#ff2a6d', trail: '#05d9e8' },
  { id: 'samurai', name: 'Samouraï', stars: 3, jacket: '#a01d33', trim: '#ffc857', visor: '#ffc857', pants: '#22141a', hair: '#1b1b1b', skin: '#d8a988', pack: '#ffc857', trail: '#ff3355' },
  { id: 'netrunner', name: 'Netrunner', stars: 6, jacket: '#3d1f63', trim: '#39ff88', visor: '#39ff88', pants: '#161022', hair: '#d300c5', skin: '#b98a6e', pack: '#39ff88', trail: '#39ff88' },
  { id: 'replicant', name: 'Réplicant', stars: 10, jacket: '#6e5439', trim: '#ffb347', visor: '#ff7b00', pants: '#2a2018', hair: '#3a2a1a', skin: '#d9b49a', pack: '#ff7b00', trail: '#ff9e2c', coat: true },
  { id: 'chrome', name: 'Chrome', stars: 15, jacket: '#9aa7b8', trim: '#ffffff', visor: '#9be7ff', pants: '#3c4452', hair: '#e8eef5', skin: '#a7b4c4', pack: '#9be7ff', trail: '#e8f6ff' },
  { id: 'oni', name: 'Oni', stars: 21, jacket: '#141418', trim: '#ff2a6d', visor: '#ff2a6d', pants: '#0b0b0e', hair: '#ff2a6d', skin: '#8a6a5a', pack: '#ff2a6d', trail: '#ff2a6d', coat: true },
  { id: 'legend', name: 'Légende', stars: 27, jacket: '#c9a227', trim: '#fff2a8', visor: '#ffffff', pants: '#3a2e0a', hair: '#fff2a8', skin: '#e0b48e', pack: '#ffffff', trail: 'rainbow' },
];

// ---------------------------------------------------------------- Coureur
const RW = 11, RC = 5; // empreinte 11x11, centre (5,5), avant = +x

function runnerFn(sk, pose) {
  const J = hex(sk.jacket), JL = shade(J, 1.35), JD = shade(J, 0.7);
  const T = hex(sk.trim), V = hex(sk.visor), P = hex(sk.pants), H = hex(sk.hair);
  const S = hex(sk.skin), K = hex(sk.pack), KD = shade(K, 0.35), B = [22, 20, 26];

  if (pose.slide) {
    return (x, y, z) => {
      // Jambes tendues vers l'avant, buste couché, tête en arrière.
      if (z <= 1 && (y === 4 || y === 6) && x >= 6 && x <= 9) return z === 0 && x === 9 ? B : P;
      if (z === 0 && x === 10 && (y === 4 || y === 6)) return B;
      if (z >= 1 && z <= 3 && x >= 2 && x <= 5 && y >= 3 && y <= 7) {
        if (z === 3 && y === 5) return T;
        return z === 3 ? JL : J;
      }
      if (z >= 2 && z <= 4 && x >= 0 && x <= 1 && y >= 4 && y <= 6) {
        if (z === 4) return H;
        if (x === 1 && z === 3) return V;
        return S;
      }
      if (z === 0 && x === 3 && y === 1) return S; // main qui frotte le sol
      if (z === 0 && x === 3 && y === 2) return J;
      if (z === 2 && x === 5 && y === 8) return J;
      if (z === 2 && x === 2 && y === 5) return K;
      return null;
    };
  }

  return (x, y, z) => {
    const leg = pose.leg || 0, arm = pose.arm || 0;
    const footZ = pose.tuck ? 2 : 0;
    // Jambes
    if (z >= footZ && z <= 4) {
      for (let k = 0; k < 2; k++) {
        const ly = k === 0 ? 4 : 6;
        const sw = k === 0 ? leg : -leg;
        if (y !== ly) continue;
        const t = (4 - z) / Math.max(1, 4 - footZ);
        const lx = Math.round(RC + sw * t + (pose.tuck ? 1 : 0));
        if (x === lx) return z === footZ ? B : P;
      }
      if (sk.coat && z >= 2 && x >= 3 && x <= 4 && y >= 3 && y <= 7) return JD; // pan de manteau
      if (z <= 4) return null;
    }
    // Buste
    if (z >= 5 && z <= 9) {
      if (x >= 4 && x <= 6 && y >= 3 && y <= 7) {
        if (x === 6 && y === 5) return T;
        if (z === 9 && (y === 3 || y === 7)) return T;
        return z === 9 ? JL : x === 4 ? JD : J;
      }
      // Sac de livraison lumineux
      if (x === 3 && y >= 4 && y <= 6 && z <= 8) return z === 7 ? K : KD;
      // Bras
      for (let k = 0; k < 2; k++) {
        const ay = k === 0 ? 2 : 8;
        if (y !== ay) continue;
        if (pose.climb) {
          if (z >= 8 && x === 6) return J;
          continue;
        }
        const sw = k === 0 ? -arm : arm;
        const ax = Math.round(RC + sw * (8 - z) / 3);
        if (x === ax && z <= 8) return z === 5 ? S : J;
      }
      return null;
    }
    if (pose.climb && z >= 10 && z <= 12 && x === 6 && (y === 2 || y === 8)) return z === 12 ? S : J;
    // Tête
    if (z >= 10 && z <= 12) {
      if (x >= 4 && x <= 6 && y >= 4 && y <= 6) {
        if (z === 12) return H;
        if (x === 6 && z === 11) return V;
        if (z === 10 && x !== 5) return null;
        return S;
      }
      if (x === 3 && y === 5 && z >= 10) return H;
      return null;
    }
    if (z === 13 && x >= 4 && x <= 5 && y >= 4 && y <= 6) return H;
    return null;
  };
}

const RUN_FRAMES = 6;
function poseList() {
  const out = {};
  out.run = [];
  for (let i = 0; i < RUN_FRAMES; i++) {
    const ph = (i / RUN_FRAMES) * Math.PI * 2;
    out.run.push({ leg: Math.sin(ph) * 2.2, arm: Math.sin(ph) * 1.6 });
  }
  out.idle = { leg: 0, arm: 0.3 };
  out.air = { leg: 1, arm: -1.2, tuck: true };
  out.slide = { slide: true };
  out.climb = { climb: true, leg: 0.6, tuck: true };
  return out;
}

const runnerCache = new Map();
export function runnerModel(sk, ghostTint = null) {
  const key = sk.id + (ghostTint ? ':' + ghostTint.join(',') : '');
  if (runnerCache.has(key)) return runnerCache.get(key);
  const poses = poseList();
  const wrap = (fn) =>
    ghostTint
      ? (x, y, z) => {
          const c = fn(x, y, z);
          if (!c) return null;
          const l = (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255;
          return [ghostTint[0] * (0.35 + l), ghostTint[1] * (0.35 + l), ghostTint[2] * (0.35 + l)].map((v) => Math.min(255, v));
        }
      : fn;
  const m = {
    run: poses.run.map((p) => buildStack(RW, RW, 14, wrap(runnerFn(sk, p)))),
    idle: buildStack(RW, RW, 14, wrap(runnerFn(sk, poses.idle))),
    air: buildStack(RW, RW, 14, wrap(runnerFn(sk, poses.air))),
    slide: buildStack(RW, RW, 6, wrap(runnerFn(sk, poses.slide))),
    climb: buildStack(RW, RW, 14, wrap(runnerFn(sk, poses.climb))),
  };
  runnerCache.set(key, m);
  return m;
}

// ---------------------------------------------------------------- Accessoires de toit
const M = {}; // cache des modèles statiques

function cyl(x, y, cx, cy, r) {
  const dx = x - cx, dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

export function propModel(type, variant = 0, neon = '#ff2a6d') {
  const key = type + ':' + variant + ':' + neon;
  if (M[key]) return M[key];
  const N = hex(neon), ND = shade(N, 0.28);
  let st;
  switch (type) {
    case 'ac':
      st = buildStack(9, 7, 7, (x, y, z) => {
        const edge = x === 0 || x === 8 || y === 0 || y === 6;
        if (z < 6) {
          if (!edge) return [64, 70, 86];
          return (x + z) % 2 ? [96, 104, 124] : [72, 78, 96];
        }
        if (cyl(x, y, 4, 3, 2.4)) return (x + y) % 2 ? [30, 32, 40] : [58, 62, 74];
        return [116, 124, 142];
      });
      break;
    case 'vent':
      st = buildStack(6, 6, 6, (x, y, z) => {
        if (!cyl(x, y, 2.5, 2.5, 2.8)) return null;
        if (z === 5) return cyl(x, y, 2.5, 2.5, 1.6) ? [24, 24, 30] : [150, 154, 164];
        return z % 2 ? [104, 108, 118] : [84, 88, 98];
      });
      break;
    case 'tank':
      st = buildStack(12, 12, 18, (x, y, z) => {
        if (z < 6) return (x === 2 || x === 9) && (y === 2 || y === 9) ? [60, 52, 48] : null;
        if (z < 16) {
          if (!cyl(x, y, 5.5, 5.5, 5.4)) return null;
          if (z === 8 || z === 12) return [70, 54, 40];
          return (x + y) % 3 === 0 ? [112, 84, 58] : [128, 96, 66];
        }
        const r = 5.4 * (1 - (z - 15) / 3);
        return cyl(x, y, 5.5, 5.5, r) ? [92, 72, 52] : null;
      });
      break;
    case 'antenna':
      st = buildStack(5, 5, 30, (x, y, z) => {
        if (x === 2 && y === 2) return z === 29 ? [255, 70, 70] : [140, 142, 152];
        if ((z === 18 || z === 24) && y === 2) return [120, 122, 132];
        if (z === 12 && x === 2) return [120, 122, 132];
        return null;
      });
      break;
    case 'dish':
      st = buildStack(9, 9, 8, (x, y, z) => {
        if (z < 4) return x === 4 && y === 4 ? [110, 112, 120] : null;
        const r = [2, 3, 4, 4.4][z - 4];
        if (!cyl(x, y, 4, 4, r)) return null;
        if (z === 7 && cyl(x, y, 4, 4, r - 1.2)) return null;
        return z === 7 ? [220, 224, 232] : [180, 184, 196];
      });
      break;
    case 'crates': {
      const tall = variant === 1;
      const c1 = variant === 1 ? [40, 120, 120] : [170, 96, 40];
      st = buildStack(7, 7, tall ? 8 : 4, (x, y, z) => {
        const edge = x === 0 || x === 6 || y === 0 || y === 6;
        if (z < 4) return edge || z === 3 ? shade(c1, z === 3 ? 1.2 : 0.8) : c1;
        if (x >= 1 && x <= 5 && y >= 1 && y <= 5) {
          const e2 = x === 1 || x === 5 || y === 1 || y === 5;
          return e2 || z === 7 ? [150, 150, 160] : [110, 110, 120];
        }
        return null;
      });
      break;
    }
    case 'sign':
      // Panneau publicitaire de toit : on peut glisser dessous.
      st = buildStack(22, 4, 19, (x, y, z) => {
        if (z < 7) return (x === 2 || x === 19) && y >= 1 && y <= 2 ? [50, 50, 60] : null;
        if (y < 1 || y > 2) return null;
        if (x === 0 || x === 21 || z === 7 || z === 18) return [36, 36, 46];
        const cx = Math.floor((x - 1) / 5), px = (x - 1) % 5, row = Math.floor((z - 8) / 5), pz = (z - 8) % 5;
        if (px === 4 || pz === 4) return ND;
        return hash3(cx + variant * 7, px * 10 + pz, row) > 0.48 ? N : ND;
      });
      break;
    case 'facade':
      // Enseigne verticale accrochée à une façade (façon Blade Runner).
      st = buildStack(9, 3, 24, (x, y, z) => {
        if (x === 0) return y === 1 && z % 6 === 2 ? [60, 60, 70] : null; // fixation au mur
        if (x === 1 || x === 8 || z === 0 || z === 23) return [34, 34, 44];
        const row = Math.floor((z - 1) / 6), pz = (z - 1) % 6, px = x - 2;
        if (pz === 5 || px < 0 || px > 5) return ND;
        return hash3(row + variant * 13, px, pz) > 0.45 ? N : ND;
      });
      break;
    case 'post':
      st = buildStack(3, 3, 10, (x, y, z) => {
        if (x !== 1 || y !== 1) return z === 0 ? [60, 60, 70] : null;
        return z >= 8 ? [255, 60, 90] : [80, 80, 92];
      });
      break;
    case 'car': {
      const palette = [[29, 43, 69], [59, 29, 58], [47, 54, 64], [90, 26, 42], [24, 60, 56]];
      const body = variant >= 10 ? [210, 214, 222] : palette[variant % palette.length];
      const police = variant >= 10;
      st = buildStack(16, 8, 6, (x, y, z) => {
        if (z === 0) return x >= 2 && x <= 13 && y >= 1 && y <= 6 ? [18, 18, 24] : null;
        if (z <= 2) {
          if (x === 15 && (y === 1 || y === 6)) return [255, 248, 220];
          if (x === 0 && (y === 1 || y === 6)) return [255, 40, 60];
          if (police && z === 2 && y === 0) return [20, 20, 30];
          return z === 2 ? shade(body, 1.2) : body;
        }
        if (z === 3) {
          if (x < 1 || x > 14) return null;
          if (x >= 4 && x <= 10 && y >= 1 && y <= 6) return [40, 64, 96];
          return body;
        }
        if (z === 4) return x >= 4 && x <= 10 && y >= 1 && y <= 6 ? (y === 1 || y === 6 ? [60, 96, 140] : [40, 64, 96]) : null;
        if (z === 5) {
          if (police && x === 7 && y >= 2 && y <= 5) return y < 4 ? [255, 40, 60] : [60, 120, 255];
          return x >= 5 && x <= 9 && y >= 2 && y <= 5 ? shade(body, 1.3) : null;
        }
        return null;
      });
      break;
    }
    case 'koi':
      st = buildStack(40, 18, 9, (x, y, z) => {
        const c = [hex(neon)[0], hex(neon)[1], hex(neon)[2]];
        let r = 0;
        if (x >= 3 && x <= 31) r = 6.5 * Math.sin((Math.PI * (x - 3)) / 30) + 0.5;
        const dy = Math.abs(y - 9), dz = Math.abs(z - 4);
        if (r > 0 && (dy / r) ** 2 + (dz / (r * 0.62)) ** 2 <= 1) {
          if (x > 24 && x < 28 && dy < 2 && z > 5) return [255, 255, 255]; // œil
          const spot = hash3(Math.floor(x / 4), Math.floor(y / 3), 3) > 0.62;
          return spot ? mix(c, [255, 255, 255], 0.6) : z % 2 ? c : shade(c, 0.7);
        }
        if (x < 4 && dy <= (4 - x) * 1.6 + 1 && dz <= 1) return shade(c, 0.85); // queue
        if (x >= 14 && x <= 20 && dz === 0 && dy >= 5 && dy <= 5 + (20 - x) * 0.5) return shade(c, 0.85); // nageoires
        return null;
      });
      break;
    default:
      st = buildStack(1, 1, 1, () => null);
  }
  M[key] = st;
  return st;
}

/** Dimensions (empreinte x, y, hauteur) utilisées pour les collisions des accessoires. */
export const PROP_DIMS = {
  ac: [9, 7, 7],
  vent: [6, 6, 6],
  tank: [11, 11, 18],
  antenna: [3, 3, 30],
  dish: [7, 7, 8],
  crates: [7, 7, 4],
  sign: [22, 4, 19],
  post: [2, 2, 10],
};

export { RUN_FRAMES };
