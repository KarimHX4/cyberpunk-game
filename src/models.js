// Modèles voxel construits en code puis convertis en piles de tranches.
// eslint-disable-next-line no-unused-vars
import { buildStack } from './stack.js';
import { hex, shade, mix, hash3 } from './util.js';

export const SHIPS = [
  { id: 'spinner', name: 'Spinner', stars: 0, hull: '#5a647c', dark: '#1c2130', trim: '#05d9e8', glass: '#7ad7ff', engine: '#05d9e8', trail: '#05d9e8', police: true },
  { id: 'kanji', name: 'Kanji', stars: 3, hull: '#b3182f', dark: '#2a0c12', trim: '#ffc857', glass: '#ffb347', engine: '#ff3355', trail: '#ff3355' },
  { id: 'netrunner', name: 'Netrunner', stars: 6, hull: '#3d1f63', dark: '#150a24', trim: '#39ff88', glass: '#39ff88', engine: '#39ff88', trail: '#39ff88' },
  { id: 'ambre', name: 'Taxi ambre', stars: 10, hull: '#e0a030', dark: '#3a2a10', trim: '#ff7b00', glass: '#ffe2a8', engine: '#ff9e2c', trail: '#ff9e2c' },
  { id: 'chrome', name: 'Chrome', stars: 15, hull: '#9aa7b8', dark: '#3c4452', trim: '#ffffff', glass: '#9be7ff', engine: '#e8f6ff', trail: '#e8f6ff' },
  { id: 'oni', name: 'Oni', stars: 21, hull: '#141418', dark: '#060608', trim: '#ff2a6d', glass: '#ff2a6d', engine: '#ff2a6d', trail: '#ff2a6d' },
  { id: 'legend', name: 'Légende', stars: 27, hull: '#c9a227', dark: '#3a2e0a', trim: '#fff2a8', glass: '#ffffff', engine: '#ffffff', trail: 'rainbow' },
];

// ---------------------------------------------------------------- Vaisseaux
// Spinner : avant = +x, empreinte 22 x 14, 8 tranches.
function spinnerFn(sk) {
  const H = hex(sk.hull), HL = shade(H, 1.18), HD = shade(H, 0.72), D = hex(sk.dark);
  const T = hex(sk.trim), G = hex(sk.glass), GD = shade(G, 0.55), E = hex(sk.engine);
  return (x, y, z) => {
    const cy = 6.5, dy = Math.abs(y - cy);
    // Demi-largeur de la coque selon la position (nez effilé, arrière large)
    const w = x < 3 ? 3.2 + x * 0.6 : x < 14 ? 5 : 5 - (x - 14) * 0.62;
    const inHull = x >= 0 && x <= 21 && dy <= w;
    // Nacelles de propulsion aux quatre coins
    const pod = (x >= 1 && x <= 5 || x >= 13 && x <= 17) && dy >= 5.5 && dy <= 6.6;
    if (z === 0) {
      if (pod) return (x === 1 || x === 13) ? E : D;
      return inHull && dy <= w - 1.5 && x >= 2 && x <= 18 ? D : null;
    }
    if (z === 1) {
      if (pod) return x === 5 || x === 17 ? T : HD;
      if (!inHull) return null;
      if (x === 0 && dy <= 2) return E;
      return dy > w - 1 ? HD : H;
    }
    if (z === 2) {
      if (pod) return x === 5 || x === 17 ? T : H;
      if (!inHull) return null;
      if (dy > w - 1) return T; // liseré néon latéral
      if (x >= 19 && dy <= 1.5) return [255, 250, 225]; // phares
      return H;
    }
    if (z === 3) {
      if (!inHull || dy > w - 0.5) return null;
      if (x >= 8 && x <= 15 && dy <= 3.2) return x === 15 ? G : GD;
      return x < 3 ? HD : HL;
    }
    if (z === 4) {
      if (x >= 8 && x <= 14 && dy <= 2.6) return x >= 12 ? G : GD;
      if (x >= 2 && x <= 7 && dy <= 3) return HL;
      return null;
    }
    if (z === 5) {
      if (x >= 9 && x <= 12 && dy <= 1.8) return shade(G, 1.2);
      if (sk.police && x === 6 && dy <= 2.2) return y < cy ? [255, 40, 60] : [60, 120, 255];
      if (x >= 3 && x <= 7 && dy <= 2) return HL;
      return null;
    }
    if (z === 6) return x >= 3 && x <= 4 && dy <= 0.6 ? T : null; // aileron
    return null;
  };
}

const COP_SKIN = { id: 'cop', hull: '#1a2a52', dark: '#0a1020', trim: '#e8eef8', glass: '#9fd8ff', engine: '#4aa0ff', police: true };
const ENEMY_SKIN = { id: 'enemy', hull: '#c02848', dark: '#3a0a16', trim: '#ffd0dc', glass: '#ffe060', engine: '#ff2a6d', police: true };

// Vaisseau-boss : aile volante massive, réacteurs, cœur lumineux. Avant = +x.
// frame sert de variante de couleur (0 Kabuki, 1 Ambre, 2 Spire).
function carrierFn(variant) {
  const accents = [[255, 42, 109], [255, 140, 30], [60, 220, 255]];
  const A = accents[variant % 3], AD = shade(A, 0.4);
  const hullC = [[58, 54, 72], [74, 58, 44], [44, 60, 78]][variant % 3];
  const H = hullC, HL = shade(H, 1.3), HD = shade(H, 0.65);
  return (x, y, z) => {
    const cy = 24.5, dy = Math.abs(y - cy);
    // Profil en flèche : large à l'arrière, effilé à l'avant
    const w = x < 8 ? 10 + x * 1.6 : x < 46 ? 23 - Math.max(0, x - 30) * 0.15 : 20.6 - (x - 46) * 0.85;
    if (x < 0 || x > 69 || dy > w) return null;
    if (z === 0) {
      if (dy > w - 3) return null;
      if (x < 4 && dy > 4 && dy < 18 && dy % 6 < 3) return A; // réacteurs
      return x % 10 < 2 && dy < 18 ? AD : HD;
    }
    if (z <= 3) {
      if (dy > w - 1) return z === 2 && x % 4 < 2 ? A : HD;
      if (x <= 1 && dy < 20) return [255, 200, 140];
      return z === 3 ? H : HD;
    }
    if (z <= 6) {
      if (dy > w - 4) return null;
      if (z === 5 && dy > w - 5 && x % 3 === 0) return [255, 220, 170];
      if (x > 50 && dy < 3) return z === 6 ? A : H;
      return z === 6 ? HL : H;
    }
    // Superstructure centrale + tourelles latérales
    if (z <= 10) {
      if (x > 16 && x < 50 && dy < 9 - (z - 7)) return z === 10 ? HL : H;
      if (x > 24 && x < 36 && dy > 13 && dy < 18) return z === 10 ? A : HD; // tourelles
      return null;
    }
    if (z <= 13) {
      const r = (x - 33) ** 2 + (dy * 1.4) ** 2;
      if (r < 40 - (z - 11) * 10) return z === 13 ? [255, 255, 255] : A; // cœur
      if (x > 40 && x < 46 && dy < 2) return HL;
      return null;
    }
    return x > 41 && x < 44 && dy < 1 ? A : null;
  };
}

const shipCache = new Map();
// ---------------------------------------------------------------- Autres coques
// Chaque vaisseau du hangar a sa propre forme. Avant = +x, y = côté tribord.
// Kanji : intercepteur effilé, ailes en flèche inversée, double dérive.
function kanjiFn(sk) {
  const H = hex(sk.hull), HL = shade(H, 1.25), HD = shade(H, 0.65), D = hex(sk.dark);
  const T = hex(sk.trim), G = hex(sk.glass), E = hex(sk.engine);
  return (x, y, z) => {
    const cy = 7.5, dy = Math.abs(y - cy);
    const w = x < 18 ? 2.2 : 2.2 - (x - 18) * 0.28;
    const body = x >= 0 && x <= 25 && dy <= w;
    // Ailes en flèche inversée : le bord d'attaque avance avec l'envergure
    const wing = dy > 1.5 && dy <= 7.5 && x >= 6 + (dy - 2) * 0.7 && x <= 10 + (dy - 2) * 1.0;
    if (z === 0) return body && x > 1 && x < 22 ? D : null;
    if (z === 1) {
      if (wing) return dy > 6.5 ? T : x % 4 === 0 ? HD : H;
      if (!body) return null;
      if (x <= 1) return E;
      return H;
    }
    if (z === 2) {
      if (!body) return null;
      if (x >= 24) return [255, 250, 225];
      if (dy > w - 0.8) return T;
      return HL;
    }
    if (z === 3) {
      if (x >= 1 && x <= 4 && dy >= 2.2 && dy <= 3.2) return T; // dérives
      if (body && x >= 14 && x <= 19 && dy <= 1.3) return x === 19 ? G : shade(G, 0.6);
      return body && x < 14 && dy <= 1.2 ? H : null;
    }
    if (z === 4) return x >= 1 && x <= 3 && dy >= 2.2 && dy <= 3.2 ? (x === 1 ? T : HD) : null;
    return null;
  };
}

// Netrunner : catamaran, deux flotteurs reliés à une nacelle centrale.
function netrunnerFn(sk) {
  const H = hex(sk.hull), HL = shade(H, 1.3), HD = shade(H, 0.6), D = hex(sk.dark);
  const T = hex(sk.trim), G = hex(sk.glass), E = hex(sk.engine);
  return (x, y, z) => {
    const cy = 7.5, dy = Math.abs(y - cy);
    const tip = x > 18 ? (x - 18) * 0.5 : 0;
    const pont = x >= 0 && x <= 21 && dy >= 4.2 + tip * 0.3 && dy <= 6.8 - tip * 0.6;
    const pod = (x - 12) ** 2 / 20 + dy * dy / 6.5 <= 1;
    const bridge = x >= 8 && x <= 13 && dy < 4.5;
    if (z === 0) return pont ? (x <= 1 ? E : D) : pod ? D : null;
    if (z === 1) {
      if (pont) return x % 3 === 0 ? T : H; // circuits lumineux
      if (bridge) return HD;
      return pod ? H : null;
    }
    if (z === 2) {
      if (pont) return x >= 20 ? [230, 255, 240] : HL;
      if (bridge) return x === 8 || x === 13 ? T : H;
      return pod ? H : null;
    }
    if (z === 3) {
      if ((x - 12.5) ** 2 / 12 + dy * dy / 4 <= 1) return x >= 13 ? G : shade(G, 0.55);
      return pont && x >= 2 && x <= 6 && dy >= 5 && dy <= 6 ? T : null;
    }
    if (z === 4) return (x - 12.5) ** 2 / 6 + dy * dy / 2 <= 1 ? shade(G, 1.2) : null;
    return null;
  };
}

// Taxi ambre : cabine carrée, damier, enseigne sur le toit, quatre turbines rondes.
function taxiFn(sk) {
  const H = hex(sk.hull), HL = shade(H, 1.2), HD = shade(H, 0.7), D = hex(sk.dark);
  const T = hex(sk.trim), G = hex(sk.glass), E = hex(sk.engine);
  return (x, y, z) => {
    const cy = 7.5, dy = Math.abs(y - cy);
    const body = x >= 1 && x <= 20 && dy <= 5.5;
    const fan = [[3, 6.8], [18, 6.8]].some(([fx, fd]) => (x - fx) ** 2 + (dy - fd) ** 2 <= 3.2);
    if (z === 0) {
      if (fan) return (x - 3) ** 2 + (dy - 6.8) ** 2 < 1 || (x - 18) ** 2 + (dy - 6.8) ** 2 < 1 ? E : D;
      return body ? D : null;
    }
    if (z === 1) {
      if (fan) return HD;
      if (!body) return null;
      if (x === 1 || x === 20) return [40, 40, 44]; // pare-chocs
      return H;
    }
    if (z === 2) {
      if (!body) return null;
      if (x === 20 && dy >= 2.5 && dy <= 4.5) return [255, 250, 220]; // phares
      if (x === 1 && dy >= 3 && dy <= 5) return [255, 40, 40];
      if (dy > 4.5) return (x + Math.floor(z)) % 2 ? [20, 20, 22] : [250, 240, 220]; // damier
      return H;
    }
    if (z === 3) return body && dy <= 5 ? (x < 6 || x > 15 ? HL : H) : null;
    if (z === 4 || z === 5) {
      const cab = x >= 6 && x <= 15 && dy <= 4.5;
      if (!cab) return null;
      if (z === 4 && (dy > 3.5 || x === 15 || x === 6)) return x === 15 ? G : shade(G, 0.7);
      return z === 5 ? HL : D;
    }
    if (z === 6) return x >= 9 && x <= 12 && dy <= 1.6 ? T : null; // enseigne TAXI
    return null;
  };
}

// Chrome : aile delta, verrière bulle, arêtes lumineuses.
function deltaFn(sk) {
  const H = hex(sk.hull), HL = shade(H, 1.35), HD = shade(H, 0.6), D = hex(sk.dark);
  const T = hex(sk.trim), G = hex(sk.glass), E = hex(sk.engine);
  return (x, y, z) => {
    const cy = 9.5, dy = Math.abs(y - cy);
    const w = 9.6 * (1 - x / 25);
    const plate = x >= 0 && x <= 24 && dy <= w;
    if (z === 0) {
      if (!plate || dy > w * 0.5) return null;
      return x <= 1 ? E : D;
    }
    if (z === 1) {
      if (!plate) return null;
      if (dy > w - 1) return T;
      if (x <= 1 && dy <= 3) return E;
      return (x + Math.round(dy)) % 6 === 0 ? HD : H;
    }
    if (z === 2) {
      if (plate && dy <= w * 0.38) return x > 20 ? T : HL;
      return x >= 1 && x <= 4 && dy >= 4.5 && dy <= 5.5 ? HD : null;
    }
    if (z === 3) {
      if (x >= 11 && x <= 17 && dy <= 1.6) return x >= 15 ? G : shade(G, 0.6);
      return x >= 1 && x <= 3 && dy >= 4.5 && dy <= 5.5 ? T : null;
    }
    if (z === 4) return x >= 12 && x <= 15 && dy <= 0.8 ? shade(G, 1.3) : null;
    return null;
  };
}

// Oni : coque noire, mandibules avant, lames latérales, cornes, yeux rouges.
function oniFn(sk) {
  const H = hex(sk.hull), HL = shade(H, 1.8), D = hex(sk.dark);
  const T = hex(sk.trim), E = hex(sk.engine);
  return (x, y, z) => {
    const cy = 7.5, dy = Math.abs(y - cy);
    const w = x < 4 ? 2 + x * 0.5 : x < 11 ? 4.2 : 4.2 - (x - 11) * 0.22;
    const body = x >= 1 && x <= 17 && dy <= w;
    const prong = x >= 16 && x <= 24 && dy >= 1.6 + (x - 16) * 0.12 && dy <= 3.4 + (x - 16) * 0.05;
    const blade = dy > 3.5 && dy <= 7.5 && x >= 5 + (dy - 4) * 1.3 && x <= 9 + (dy - 4) * 0.5;
    const spike = x <= 2 && (dy <= 0.6 || (dy >= 2.5 && dy <= 3.3));
    if (z === 0) return body && x > 2 ? D : null;
    if (z === 1) {
      if (prong) return x >= 23 ? T : H;
      if (blade) return dy > 6.5 ? T : H;
      if (spike) return x === 0 ? E : H;
      return body ? H : null;
    }
    if (z === 2) {
      if (prong && x < 21) return HL;
      if (!body) return null;
      if (x >= 14 && x <= 16 && dy >= 1 && dy <= 2.2) return [255, 30, 60]; // yeux
      if (dy > w - 0.8) return T;
      return HL;
    }
    if (z === 3) return body && dy <= w - 1.4 ? (x === 3 ? E : H) : null;
    // Cornes qui se recourbent vers l'arrière
    if (z >= 4 && z <= 6) {
      const hx = 14 - (z - 4) * 1.5;
      return Math.abs(x - hx) <= 0.8 && dy >= 1.3 + (z - 4) * 0.5 && dy <= 2.3 + (z - 4) * 0.6 ? (z === 6 ? T : HL) : null;
    }
    return null;
  };
}

// Légende : fuselage doré traversant une aile annulaire.
function ringFn(sk) {
  const H = hex(sk.hull), HL = shade(H, 1.3), HD = shade(H, 0.6), D = hex(sk.dark);
  const T = hex(sk.trim), G = hex(sk.glass), E = hex(sk.engine);
  return (x, y, z) => {
    const cy = 8.5, dy = y - cy, ady = Math.abs(dy);
    const r = Math.hypot(x - 10, dy);
    const ring = r >= 6.4 && r <= 8.3;
    const core = x >= 1 && x <= 22 && ady <= (x > 18 ? 2 - (x - 18) * 0.4 : 2);
    const strut = (Math.abs(dy) <= 0.6 || Math.abs(x - 10) <= 0.6) && r < 6.5;
    if (z === 0) return core ? (x <= 1 ? E : D) : ring ? HD : null;
    if (z === 1) {
      if (ring) return (Math.round(Math.atan2(dy, x - 10) * 4) & 1) ? T : H;
      if (core) return x <= 1 ? E : H;
      return strut ? HD : null;
    }
    if (z === 2) {
      if (ring) return r > 7.6 ? T : HL;
      if (core) return x >= 21 ? [255, 255, 240] : HL;
      return null;
    }
    if (z === 3) return core && x >= 13 && x <= 18 && ady <= 1.2 ? (x >= 17 ? G : shade(G, 0.6)) : core && ady <= 1 ? H : null;
    if (z === 4) return x >= 14 && x <= 16 && ady <= 0.6 ? G : null;
    return null;
  };
}

const SHAPES = {
  spinner: [22, 14, 7, spinnerFn],
  kanji: [26, 16, 5, kanjiFn],
  netrunner: [22, 16, 5, netrunnerFn],
  ambre: [22, 16, 7, taxiFn],
  chrome: [25, 20, 5, deltaFn],
  oni: [25, 16, 7, oniFn],
  legend: [23, 18, 5, ringFn],
};

export function shipModel(sk) {
  if (!shipCache.has(sk.id)) {
    const [w, d, h, fn] = SHAPES[sk.id] || SHAPES.spinner;
    shipCache.set(sk.id, buildStack(w, d, h, fn(sk)));
  }
  return shipCache.get(sk.id);
}

/** Envergure (unités monde, voxel 0,42) pour placer les traînées au bout des ailes. */
export function shipSpan(sk) {
  const [, d] = SHAPES[sk.id] || SHAPES.spinner;
  return (d / 2) * 0.42 - 0.3;
}

/** Modèles ennemis. */
export function enemyModel(type, frame = 0) {
  const key = 'enemy:' + type + ':' + frame;
  if (M[key]) return M[key];
  let st;
  if (type === 'drone') {
    // Drone de police quadrirotor
    st = buildStack(13, 13, 5, (x, y, z) => {
      const dx = x - 6, dy = y - 6;
      const arm = Math.abs(Math.abs(dx) - Math.abs(dy)) <= 0.5 && Math.abs(dx) <= 5;
      const rotor = [[-4, -4], [4, -4], [-4, 4], [4, 4]].some(([rx, ry]) => (dx - rx) ** 2 + (dy - ry) ** 2 <= 4.5);
      if (z === 0) return Math.abs(dx) <= 1 && Math.abs(dy) <= 1 ? [255, 40, 60] : null;
      if (z === 1) return Math.abs(dx) <= 2 && Math.abs(dy) <= 2 ? [40, 44, 56] : arm ? [70, 74, 88] : null;
      if (z === 2) {
        if (Math.abs(dx) <= 2 && Math.abs(dy) <= 2) return dx === 2 && Math.abs(dy) <= 1 ? [255, 50, 70] : [210, 214, 222];
        return arm ? [90, 94, 108] : null;
      }
      if (z === 3) {
        if (rotor) {
          const a = Math.atan2(dy, dx) * 2 + frame * 1.3;
          return Math.sin(a * 2) > 0 ? [180, 190, 210, 200] : [80, 86, 100, 160];
        }
        return Math.abs(dx) <= 1 && Math.abs(dy) <= 1 ? [60, 120, 255] : null;
      }
      return null;
    });
  } else if (type === 'gunship') {
    // Croiseur corporatiste : coque massive + baies lumineuses
    st = buildStack(56, 34, 12, (x, y, z) => {
      const cy = 16.5, dy = Math.abs(y - cy);
      const w = x < 10 ? 8 + x * 0.9 : x < 40 ? 17 : 17 - (x - 40) * 0.9;
      if (dy > w) return null;
      if (z === 0) return dy < w - 2 && x > 3 && x < 50 ? ((x % 8 < 2 && dy < 10) ? [255, 120, 40] : [24, 24, 32]) : null;
      if (z <= 3) {
        if (x <= 1 && dy < 10) return [255, 150, 60];
        if (dy > w - 1) return z === 2 && x % 4 < 2 ? [255, 42, 109] : [70, 74, 90];
        return [52, 56, 70];
      }
      if (z <= 6) {
        if (dy > w - 3) return null;
        if (z === 5 && dy > w - 4 && x % 3 === 0) return [255, 210, 140];
        if (dy < 2 && x > 30) return [90, 96, 116];
        return z === 6 ? [96, 100, 120] : [64, 68, 84];
      }
      if (z <= 9) {
        if (x > 18 && x < 44 && dy < 6) return z === 9 ? (x > 38 ? [120, 220, 255] : [110, 116, 136]) : [76, 80, 98];
        if (x > 6 && x < 16 && dy < 4) return z === 9 ? [255, 42, 109] : [70, 74, 90];
        return null;
      }
      if (x > 30 && x < 36 && dy < 1 && z <= 11) return [140, 146, 166];
      return null;
    });
  } else if (type === 'turret') {
    st = buildStack(12, 8, 4, (x, y, z) => {
      const dx = x - 3.5, dy = y - 3.5;
      if (z <= 1) return dx * dx + dy * dy <= 10 ? (z ? [120, 126, 146] : [70, 74, 90]) : null;
      if (z === 2) return (dx * dx + dy * dy <= 6) || (x >= 5 && Math.abs(dy) <= 1.2) ? [150, 156, 176] : null;
      if (z === 3) return x >= 10 && Math.abs(dy) <= 1.2 ? [255, 60, 90] : dx * dx + dy * dy <= 3 ? [255, 60, 90] : null;
      return null;
    });
  } else if (type === 'mine') {
    st = buildStack(7, 7, 4, (x, y, z) => {
      const d = (x - 3) ** 2 + (y - 3) ** 2;
      if (z === 0 || z === 3) return d <= 4 ? [60, 60, 70] : null;
      return d <= 9 ? ((x + y + z) % 2 ? [255, 70, 40] : [90, 30, 20]) : null;
    });
  } else if (type === 'cop') {
    // Spinner de police : bleu nuit, bandes blanches, rampe de gyrophares
    st = buildStack(22, 14, 7, spinnerFn(COP_SKIN));
  } else if (type === 'kamikaze') {
    // Drone kamikaze : boule hérissée à cœur rouge
    st = buildStack(9, 9, 7, (x, y, z) => {
      const dx = x - 4, dy = y - 4, dz = z - 3;
      const r = Math.hypot(dx, dy, dz * 1.2);
      const spike = (Math.abs(dx) === 4 && dy === 0 && dz === 0) || (Math.abs(dy) === 4 && dx === 0 && dz === 0) || (Math.abs(dz) === 3 && dx === 0 && dy === 0);
      if (spike) return [255, 200, 60];
      if (r <= 2.2) return (dx + dy + z) % 2 ? [255, 40, 30] : [255, 90, 40];
      if (r <= 3.3) return (x + y + z) % 3 === 0 ? [255, 160, 40] : [60, 40, 36];
      return null;
    });
  } else if (type === 'shield') {
    // Drone bouclier : caisson massif, projecteur de champ à l'avant
    st = buildStack(12, 12, 6, (x, y, z) => {
      const dx = x - 5.5, dy = y - 5.5, ax = Math.abs(dx), ay = Math.abs(dy);
      if (ax > 5.5 || ay > 5.5) return null;
      if (z === 0) return ax <= 3.5 && ay <= 3.5 ? [20, 30, 50] : null;
      if (z <= 2) {
        if (ax >= 4.5 && ay >= 4.5) return [60, 220, 255]; // pods des coins
        return ax <= 4.5 && ay <= 4.5 ? (z === 2 && x === 11 ? [120, 240, 255] : [40, 60, 96]) : null;
      }
      if (z <= 4) return ax <= 3 && ay <= 3 ? (z === 4 ? (ax <= 1 && ay <= 1 ? [120, 240, 255] : [70, 96, 140]) : [44, 64, 100]) : null;
      return ax <= 0.5 && ay <= 0.5 ? [200, 250, 255] : null;
    });
  } else if (type === 'sniper') {
    // Drone tireur d'élite : long canon électromagnétique, avant = +x
    st = buildStack(20, 9, 5, (x, y, z) => {
      const dy = Math.abs(y - 4);
      if (x >= 9 && dy <= 0.5 && (z === 2 || z === 1)) return x >= 18 ? [255, 60, 200] : (x % 3 === 0 ? [200, 90, 255] : [90, 70, 120]);
      if (x >= 1 && x <= 9) {
        if (z === 0) return dy <= 2 ? [30, 24, 40] : null;
        if (z <= 2) return dy <= 3.5 - (z === 2 ? 1 : 0) ? (dy >= 3 ? [200, 90, 255] : [70, 56, 96]) : null;
        if (z === 3) return dy <= 1.5 && x >= 3 && x <= 7 ? [230, 140, 255] : null;
      }
      if (x === 0 && dy <= 1.5 && z <= 2) return [255, 80, 220];
      return null;
    });
  } else if (type === 'hauler') {
    // Transporteur blindé : conteneur à bandes d'avertissement, poseur de mines
    st = buildStack(44, 26, 12, (x, y, z) => {
      const cy = 12.5, dy = Math.abs(y - cy);
      const nose = x > 36 ? (x - 36) * 1.1 : 0;
      if (dy > 12 - nose) return null;
      if (z === 0) return dy < 9 && x > 3 && x < 40 ? (x % 6 < 2 ? [255, 120, 30] : [24, 22, 26]) : null;
      if (z <= 2) {
        if (x <= 1) return dy < 8 && z === 1 ? [255, 120, 40] : [50, 46, 44];
        return dy > 11 - nose ? ((x + z) % 4 < 2 ? [255, 190, 0] : [30, 28, 30]) : [70, 66, 64];
      }
      if (z <= 8) {
        if (x < 4 || x > 34 || dy > 10.5) return null;
        if (dy > 9.5) return (x + z) % 6 < 3 ? [255, 190, 0] : [40, 36, 36]; // hachures
        if (z === 8) return x % 10 === 0 ? [120, 116, 112] : [150, 140, 130];
        return x % 10 === 0 ? [50, 48, 48] : [110, 100, 92];
      }
      if (z <= 10) return x > 36 && x < 42 && dy < 4 ? (z === 10 ? [120, 230, 255] : [70, 66, 64]) : null;
      return x === 20 && dy < 1 ? [255, 40, 40] : null;
    });
  } else if (type === 'micro') {
    // Micro-drone d'essaim
    st = buildStack(6, 6, 3, (x, y, z) => {
      const dx = x - 2.5, dy = y - 2.5;
      if (z === 0) return Math.abs(dx) <= 1 && Math.abs(dy) <= 1 ? [255, 210, 40] : null;
      if (z === 1) return Math.abs(Math.abs(dx) - Math.abs(dy)) < 1 ? [70, 66, 40] : Math.abs(dx) <= 1 && Math.abs(dy) <= 1 ? [255, 230, 120] : null;
      return Math.abs(dx) >= 2 && Math.abs(dy) >= 2 ? [200, 200, 160, 180] : null;
    });
  } else if (type === 'fighter') {
    st = buildStack(22, 14, 7, spinnerFn(ENEMY_SKIN));
  } else if (type === 'carrier') {
    st = buildStack(70, 50, 15, carrierFn(frame));
  } else if (type === 'pickup') {
    st = buildStack(9, 9, 9, (x, y, z) => {
      const dx = Math.abs(x - 4), dz = Math.abs(z - 4);
      if (Math.abs(y - 4) > 1) return null;
      if ((dx <= 1 && dz <= 4) || (dz <= 1 && dx <= 4)) return dx + dz <= 1 ? [230, 255, 230] : [60, 255, 120];
      return null;
    });
  } else if (type === 'missile') {
    st = buildStack(7, 3, 2, (x, y, z) => (y === 1 || (x < 2 && z === 0) ? (x === 6 ? [255, 255, 255] : x === 0 ? [255, 150, 60] : [200, 205, 215]) : null));
  } else st = buildStack(1, 1, 1, () => null);
  M[key] = st;
  return st;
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


