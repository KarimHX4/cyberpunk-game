// Script d'un niveau : une liste d'évènements le long de l'avenue (vagues de drones,
// chasseurs, tourelles, champs de mines, passerelles à éviter, réparations, boss).
// Tout est tiré d'une graine fixe : un niveau est toujours le même, on peut le
// rejouer pour améliorer son score.
import { RNG } from './rng.js';
import { HW, Z_MIN, Z_MAX } from './corridor.js';

export const SPAWN = 600; // distance d'apparition devant le vaisseau
export const START_Y = -430; // le décompte se joue avant la zone des ennemis
export const POINTS = { drone: 100, fighter: 250, turret: 200, mine: 50, gunship: 3000, boss: 8000 };

export function buildStage(D, mi) {
  const M = D.missions[mi], L = D.level, type = M.type;
  const R = new RNG(D.seed * 31 + mi * 977 + 7);
  const length = type === 'boss' ? 2300 : type === 'raid' ? 5400 + L * 500 : 4600 + L * 400;
  const ev = [];
  let y = 380, n = 0, sinceObs = 0, base = 0;
  const kinds = {
    line: 3,
    vee: 3,
    column: 2.2,
    grid: L >= 1 ? 2 : 1,
    fighters: mi >= 1 || L >= 1 ? 1.6 + L * 0.7 : 0.5,
    turrets: 1.4 + L * 0.6,
    mines: L >= 1 ? 1.2 : 0.5,
  };
  const count = (k, e) => {
    if (k === 'line' || k === 'vee' || k === 'column') return e.n * POINTS.drone;
    if (k === 'grid') return e.rows * e.cols * POINTS.drone;
    if (k === 'fighters') return e.n * POINTS.fighter;
    if (k === 'turrets') return e.n * POINTS.turret;
    if (k === 'mines') return e.rows * 5 * POINTS.mine;
    return 0;
  };
  const endY = length - (type === 'boss' ? 500 : 250);
  while (y < endY) {
    let kind;
    if (n < 2) kind = n === 0 ? 'line' : 'vee';
    else if (sinceObs >= 2 && R.chance(0.5)) kind = R.weighted({ bridge: 3, sign: 2, pipes: 1.6 });
    else kind = R.weighted(kinds);
    const e = { y, kind };
    switch (kind) {
      case 'line':
        e.n = 4 + L + (R.chance(0.4) ? 1 : 0);
        e.z = R.range(-14, 20);
        e.w = R.range(22, 36);
        break;
      case 'vee':
        e.n = 5 + 2 * Math.min(1, L) + (L >= 2 ? 0 : 0);
        e.u = R.range(-14, 14);
        e.z = R.range(-10, 16);
        break;
      case 'column':
        e.n = 5 + L;
        e.u = R.range(-22, 22);
        e.z = R.range(-12, 18);
        e.amp = R.range(12, 24);
        break;
      case 'grid':
        e.rows = 2;
        e.cols = 3 + (L >= 2 ? 1 : 0);
        e.u = R.range(-12, 12);
        e.z = R.range(-6, 10);
        break;
      case 'fighters':
        e.n = 2 + (L >= 1 ? 1 : 0) + (R.chance(0.3) ? 1 : 0);
        break;
      case 'turrets':
        e.n = 2 + L + (R.chance(0.4) ? 1 : 0);
        e.side = R.chance(0.5) ? 1 : -1;
        e.alt = R.chance(0.5);
        break;
      case 'mines':
        e.rows = 2 + L;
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
        e.reach = R.range(-6, 10); // jusqu'où le panneau avance dans l'avenue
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
    }
    if (kind === 'bridge' || kind === 'sign' || kind === 'pipes') sinceObs = 0;
    else sinceObs++;
    base += count(kind, e);
    ev.push(e);
    if (n % 7 === 6) ev.push({ y: y + 150, kind: 'pickup', u: R.range(-25, 25), z: R.range(-10, 15) });
    y += (kind === 'bridge' || kind === 'sign' || kind === 'pipes' ? R.range(150, 220) : R.range(250, 340)) - L * 15;
    n++;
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
 * base = somme des points de tous les ennemis du niveau (sans multiplicateur).
 */
export function medalScores(type, L, base) {
  const k = type === 'raid' ? [2.1, 1.35, 0.6] : type === 'assault' ? [2.0, 1.3, 0.6] : [1.75, 1.25, 0.6];
  return k.map((f) => Math.round((base * f) / 500) * 500);
}

export { HW };
