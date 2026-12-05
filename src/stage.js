// Script d'un niveau : une liste d'évènements le long de l'avenue (vagues de drones,
// chasseurs, tourelles, champs de mines, passerelles à éviter, réparations, lignes
// de NéoBits, boss). En campagne tout est tiré d'une graine fixe : un niveau est
// toujours le même. En mode Poursuite, Survival génère les vagues à la volée et la
// difficulté monte avec le temps.
import { RNG } from './rng.js';
import { HW, Z_MIN, Z_MAX } from './corridor.js';

export const SPAWN = 600; // distance d'apparition devant le vaisseau
export const START_Y = -430; // le décompte se joue avant la zone des ennemis
export const POINTS = { drone: 100, fighter: 250, turret: 200, mine: 50, gunship: 3000, boss: 8000, cop: 300, kamikaze: 150, shield: 250, sniper: 300, hauler: 1200, micro: 40 };
const OBSTACLES = ['bridge', 'sign', 'pipes'];

function kindWeights(L, early, chase = false) {
  return {
    line: 3,
    vee: 2.6,
    column: 2,
    grid: L >= 1 ? 1.8 : 1,
    fighters: !early || L >= 1 ? 1.4 + L * 0.5 : 0.5,
    turrets: 1.3 + Math.min(L, 4) * 0.4,
    mines: L >= 1 ? 1.1 : 0.5,
    // Ennemis apparus avec la police à tes trousses
    cops: (early ? 0.4 : 1.3 + Math.min(L, 4) * 0.3) * (chase ? 1.7 : 1),
    roadblock: (L >= 1 ? 0.8 : 0.3) * (chase ? 1.5 : 1),
    kamikaze: 0.8 + Math.min(L, 4) * 0.4,
    swarm: L >= 1 ? 1.1 : 0.3,
    shields: L >= 1 ? 1 : 0,
    snipers: L >= 2 ? 1 : L >= 1 ? 0.4 : 0,
    hauler: L >= 1 ? 0.5 : 0,
  };
}

/** Points de base (sans multiplicateur) d'un évènement. */
export function eventPoints(e) {
  const k = e.kind;
  if (k === 'line' || k === 'vee' || k === 'column') return e.n * POINTS.drone;
  if (k === 'grid') return e.rows * e.cols * POINTS.drone;
  if (k === 'fighters') return e.n * POINTS.fighter;
  if (k === 'turrets') return e.n * POINTS.turret;
  if (k === 'mines') return e.rows * 5 * POINTS.mine;
  if (k === 'cops') return e.n * POINTS.cop;
  if (k === 'roadblock') return (e.n - 1) * POINTS.cop;
  if (k === 'kamikaze') return e.n * POINTS.kamikaze;
  if (k === 'shields') return e.n * POINTS.shield;
  if (k === 'snipers') return e.n * POINTS.sniper;
  if (k === 'hauler') return POINTS.hauler;
  if (k === 'swarm') return e.n * POINTS.micro;
  return 0;
}

/** Remplit les paramètres d'un évènement de type `kind` (L = niveau de difficulté). */
export function makeEvent(R, kind, y, L) {
  const e = { y, kind };
  const Lc = Math.min(L, 3);
  switch (kind) {
    case 'line':
      e.n = 4 + Lc + (R.chance(0.4) ? 1 : 0);
      e.z = R.range(-14, 20);
      e.w = R.range(22, 36);
      break;
    case 'vee':
      e.n = 5 + 2 * Math.min(1, L) + (L >= 3 ? 2 : 0);
      e.u = R.range(-14, 14);
      e.z = R.range(-10, 16);
      break;
    case 'column':
      e.n = 5 + Lc;
      e.u = R.range(-22, 22);
      e.z = R.range(-12, 18);
      e.amp = R.range(12, 24);
      break;
    case 'grid':
      e.rows = 2 + (L >= 3 ? 1 : 0);
      e.cols = 3 + (L >= 2 ? 1 : 0);
      e.u = R.range(-12, 12);
      e.z = R.range(-6, 10);
      break;
    case 'fighters':
      e.n = 2 + (L >= 1 ? 1 : 0) + (L >= 3 ? 1 : 0) + (R.chance(0.3) ? 1 : 0);
      break;
    case 'turrets':
      e.n = 2 + Lc + (R.chance(0.4) ? 1 : 0);
      e.side = R.chance(0.5) ? 1 : -1;
      e.alt = R.chance(0.5);
      break;
    case 'mines':
      e.rows = 2 + Lc;
      e.seed = R.int(0, 9999);
      break;
    case 'bridge': {
      const t = R.int(0, 2);
      if (t === 0) e.z0 = R.range(5, 13); // passer dessous
      else if (t === 1) e.z0 = R.range(-31, -24); // passer dessus
      else e.z0 = R.range(-8, 0); // dessus ou dessous
      e.z1 = e.z0 + 11;
      break;
    }
    case 'sign':
      e.side = R.chance(0.5) ? 1 : -1;
      e.reach = R.range(-6, 10);
      e.z0 = R.range(-12, 4);
      e.z1 = e.z0 + R.range(22, 30);
      e.variant = R.int(0, 2);
      break;
    case 'pipes': {
      const k = R.int(2, 3);
      e.zs = [];
      const span = Z_MAX - Z_MIN;
      for (let i = 0; i < k; i++) e.zs.push(Z_MIN + ((i + 0.5 + R.range(-0.2, 0.2)) * span) / k + (i % 2 ? 4 : -4));
      break;
    }
    case 'cops':
      e.n = 2 + (L >= 2 ? 1 : 0) + (L >= 4 ? 1 : 0);
      break;
    case 'roadblock':
      e.n = 6;
      e.gap = R.int(0, 5);
      e.z = R.range(-14, 18);
      break;
    case 'kamikaze':
      e.n = 3 + Math.min(L, 3);
      e.u = R.range(-25, 25);
      e.z = R.range(-10, 16);
      break;
    case 'shields':
      e.n = 2 + (L >= 3 ? 1 : 0);
      e.u = R.range(-12, 12);
      e.z = R.range(-8, 14);
      break;
    case 'snipers':
      e.n = 1 + (L >= 3 ? 1 : 0);
      break;
    case 'hauler':
      break;
    case 'swarm':
      e.n = 10 + Math.min(L, 4) * 2;
      e.u = R.range(-20, 20);
      e.z = R.range(-8, 14);
      break;
    case 'coins':
      // Ligne de NéoBits à suivre : droite, en vague ou en spirale
      e.shape = R.pick(['line', 'wave', 'spiral']);
      e.n = R.int(6, 10);
      e.u = R.range(-30, 30);
      e.z = R.range(-16, 20);
      break;
  }
  return e;
}

/** Choisit le prochain évènement (obstacle de temps en temps, sinon une vague). */
function pickKind(R, st, L, early, chase = false) {
  if (st.n < 2) return st.n === 0 ? 'line' : chase ? 'cops' : 'vee';
  if (st.sinceObs >= 2 && R.chance(0.5)) return R.weighted({ bridge: 3, sign: 2, pipes: 1.6 });
  let k = R.weighted(kindWeights(L, early, chase));
  // Pas deux gros transporteurs d'affilée
  if (k === 'hauler' && st.last === 'hauler') k = 'line';
  st.last = k;
  return k;
}

function gapAfter(R, kind, L) {
  return (OBSTACLES.includes(kind) ? R.range(150, 220) : R.range(250, 340)) - Math.min(L, 4) * 18;
}

export function buildStage(D, mi) {
  const M = D.missions[mi], L = D.level, type = M.type;
  const R = new RNG(D.seed * 31 + mi * 977 + 7);
  const length = type === 'boss' ? 4200 : type === 'raid' ? 9200 + L * 700 : 8200 + L * 600;
  const ev = [];
  const st = { n: 0, sinceObs: 0 };
  let y = 380, base = 0;
  const endY = length - (type === 'boss' ? 500 : 250);
  while (y < endY) {
    const kind = pickKind(R, st, L, mi === 0);
    const e = makeEvent(R, kind, y, L);
    st.sinceObs = OBSTACLES.includes(kind) ? 0 : st.sinceObs + 1;
    base += eventPoints(e);
    ev.push(e);
    if (st.n % 7 === 6) ev.push({ y: y + 150, kind: 'pickup', u: R.range(-25, 25), z: R.range(-10, 15) });
    if (st.n % 3 === 1) ev.push(makeEvent(R, 'coins', y + 110, L));
    y += gapAfter(R, kind, L);
    st.n++;
  }
  if (type === 'assault') {
    ev.push({ y: length - 260, kind: 'pickup', u: 0, z: 0 });
    ev.push({ y: length, kind: 'gunship' });
    base += POINTS.gunship;
  } else if (type === 'boss') {
    ev.push({ y: length - 300, kind: 'pickup', u: -15, z: 5 });
    ev.push({ y: length - 300, kind: 'pickup', u: 15, z: 5 });
    ev.push({ y: length, kind: 'boss', variant: L });
    base += POINTS.boss;
  }
  ev.sort((a, b) => a.y - b.y);
  const plan = { D, M, mi, type, level: L, name: M.name, brief: M.brief, bossName: M.boss || 'CANONNIÈRE', length, events: ev, base };
  plan.medals = M.medals || medalScores(type, L, base);
  return plan;
}

/**
 * Scores des médailles [or, argent, bronze] par défaut. Chaque niveau a ses propres
 * valeurs dans districts.js, réglées avec le bot de test (tools/sim.js).
 */
export function medalScores(type, L, base) {
  const k = type === 'raid' ? [2.1, 1.35, 0.6] : type === 'assault' ? [2.0, 1.3, 0.6] : [1.75, 1.25, 0.6];
  return k.map((f) => Math.round((base * f) / 500) * 500);
}

// ------------------------------------------------------------- Mode Poursuite
// Niveau de recherche qui monte toutes les 45 s, sans limite : plus d'ennemis, plus
// résistants, tirs plus rapides, vagues plus serrées, vaisseau plus rapide. Au-delà
// de 5 étoiles la pression continue de grimper (vagues doublées de plus en plus souvent).
// Une canonnière toutes les ~70 s, et un vaisseau amiral une fois sur trois.
export const HEAT_STEP = 45;
export const BOSS_EVERY = 6800;

export function survivalPlan(D) {
  return {
    D, M: null, mi: 'survival', type: 'survival', level: 0, name: 'Poursuite', brief: '', bossName: 'CANONNIÈRE',
    length: Infinity, events: [], base: 0, medals: null, endless: true,
  };
}

export class Survival {
  constructor(D, seed) {
    this.D = D;
    this.R = new RNG(seed);
    this.y = 380;
    this.st = { n: 0, sinceObs: 0 };
    this.nextBoss = BOSS_EVERY;
    this.bosses = 0;
  }

  heat(t) {
    return 1 + Math.floor(t / HEAT_STEP);
  }

  /** Produit les évènements jusqu'à yMax. Pendant un combat de boss, pas de nouvelles vagues. */
  generate(yMax, t, bossAlive, out) {
    const R = this.R, L = this.heat(t) - 1;
    if (bossAlive) {
      if (this.y < yMax) this.y = yMax;
      return;
    }
    while (this.y < yMax) {
      if (this.y >= this.nextBoss) {
        this.bosses++;
        const big = this.bosses % 3 === 0;
        out.push({ y: this.y - 260, kind: 'pickup', u: 0, z: 0 });
        out.push({ y: this.y, kind: big ? 'boss' : 'gunship', variant: this.D.level });
        this.nextBoss = this.y + BOSS_EVERY;
        this.y += 400;
        return;
      }
      const kind = pickKind(R, this.st, L, false, true);
      out.push(makeEvent(R, kind, this.y, L));
      this.st.sinceObs = OBSTACLES.includes(kind) ? 0 : this.st.sinceObs + 1;
      if (this.st.n % 8 === 7) out.push({ y: this.y + 150, kind: 'pickup', u: R.range(-25, 25), z: R.range(-10, 15) });
      if (this.st.n % 2 === 1) out.push(makeEvent(R, 'coins', this.y + 110, L));
      // Deux vagues à la fois quand la recherche est au maximum
      if (L >= 3 && R.chance(Math.min(0.9, 0.22 * (L - 2))) && !OBSTACLES.includes(kind)) out.push(makeEvent(R, R.weighted({ ...kindWeights(L, false, true), hauler: 0, roadblock: 0 }), this.y + 60, L));
      this.y += gapAfter(R, kind, L) * Math.max(0.65, 1 - Math.max(0, L - 4) * 0.06);
      this.st.n++;
    }
  }
}

export { HW };
