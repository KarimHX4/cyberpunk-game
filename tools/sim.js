// Bot de test : joue chaque niveau sans affichage pour vérifier qu'il est faisable
// et régler les scores des médailles. À lancer dans une page du projet :
//   window.__NO_BOOT__ = true; import('/tools/sim.js').then((m) => m.simAll(3))
import { DISTRICTS } from '../src/districts.js';
import { Mission } from '../src/mission.js';
import { PLAY_U, Z_MIN, Z_MAX } from '../src/corridor.js';
import { ROLL_COST } from '../src/ship.js';

function choose(M, rnd, skill, dodge = 1) {
  const S = M.ship, C = M.combat;
  const cands = [];
  for (let u = -PLAY_U; u <= PLAY_U + 0.1; u += 8) for (let z = Z_MIN; z <= Z_MAX + 0.1; z += 7) cands.push([u, z]);
  let best = null, bc = Infinity;
  const threats = [];
  for (const b of C.ebullets) {
    const rel = b.y - S.y, s = S.v - b.vy;
    if (rel < -1 || s <= 0) continue;
    const T = rel / s;
    if (T < 1.4 && dodge > 0) threats.push({ T, u: b.u + b.vu * T, z: b.z + b.vz * T, ru: 5.5, rz: 4.2, w: 40 * dodge });
  }
  for (const e of C.enemies) {
    if (e.big || e.dead) continue;
    const rel = e.y - S.y, s = S.v - e.vy;
    if (rel < -2 || s <= 0) continue;
    const T = rel / s;
    if (T < 1.4) threats.push({ T, u: e.u + (e.vu || 0) * T * 0.5, z: e.z, ru: e.ru + 5, rz: e.rz + 3, w: 45 });
  }
  for (const o of M.obstacles) {
    const rel = o.y0 - S.y;
    if (rel < -o.y1 + o.y0 - 2 || rel > S.v * 1.6) continue;
    threats.push({ box: o, T: Math.max(0, rel / S.v) });
  }
  for (const c of cands) {
    const need = Math.hypot(c[0] - S.u, c[1] - S.z) / (110 * skill);
    let cost = Math.hypot(c[0] - S.tu, c[1] - S.tz) * 0.03 + Math.abs(c[1]) * 0.01;
    for (const t of threats) {
      const k = need > t.T ? t.T / need : 1;
      const pu = S.u + (c[0] - S.u) * k, pz = S.z + (c[1] - S.z) * k;
      if (t.box) {
        const o = t.box;
        if (pu + 6 > o.u0 && pu - 6 < o.u1 && pz + 4.5 > o.z0 && pz - 4.5 < o.z1) cost += 120 / (1 + t.T);
      } else {
        const du = (pu - t.u) / t.ru, dz = (pz - t.z) / t.rz;
        cost += (t.w * Math.exp(-(du * du + dz * dz))) / (0.6 + t.T);
      }
    }
    for (const l of C.lasers) {
      const T = Math.max(0, l.tele - l.t) + 0.3;
      const lu = l.u + l.vu * T, lz = l.z + l.vz * T;
      if (Math.abs(c[0] - lu) < 9 && Math.abs(c[1] - lz) < 8) cost += 60;
    }
    // Se placer dans l'axe des cibles pour les abattre
    for (const e of C.enemies) {
      if (e.dead || e.entering) continue;
      const rel = e.y - S.y;
      if (rel < 40 || rel > 420) continue;
      if (Math.abs(c[0] - e.u) < e.ru + 6 + rel * 0.08 && Math.abs(c[1] - e.z) < e.rz + 5 + rel * 0.06) cost -= e.big ? 4 : 2.5;
    }
    // Aller chercher les NéoBits proches
    for (const k of M.coins || []) {
      const rel = k.y - S.y;
      if (rel < 15 || rel > 170) continue;
      if (Math.abs(c[0] - k.u) < 8 && Math.abs(c[1] - k.z) < 7) cost -= 1.5;
    }
    for (const p of M.pickups) {
      if (S.hull > 85 || p.y < S.y) continue;
      if (Math.hypot(c[0] - p.u, c[1] - p.z) < 8) cost -= 6;
    }
    cost += rnd() * 0.6;
    if (cost < bc) { bc = cost; best = c; }
  }
  return best;
}

export function simMission(D, mi, seed = 1, skill = 1, dodge = 1) {
  let s = seed * 7919 + 1;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const stats = { hurt: {}, rolls: 0 };
  const M = new Mission(D, mi, (t, d) => {
    if (t === 'hurt') stats.hurt[d.kind] = (stats.hurt[d.kind] || 0) + 1;
    if (t === 'roll') stats.rolls++;
  });
  M.active = true;
  const dt = 1 / 60;
  let goal = [0, 0], planT = 0, t = 0;
  while (t < 260) {
    t += dt;
    const S = M.ship;
    planT -= dt;
    if (planT <= 0) {
      planT = 0.12 / skill;
      goal = choose(M, rnd, skill, dodge) || goal;
    }
    let roll = false;
    if (S.energy >= ROLL_COST && !S.rolling) {
      for (const b of M.combat.ebullets) {
        const rel = b.y - S.y, sp = S.v - b.vy;
        if (rel > 0 && sp > 0 && rel / sp < 0.12 && Math.abs(b.u + b.vu * rel / sp - S.u) < 5 && Math.abs(b.z + b.vz * rel / sp - S.z) < 4) roll = rnd() < 0.7 * skill * dodge;
      }
    }
    const ahead = M.combat.enemies.filter((e) => !e.dead && !e.entering && e.y > S.y + 30 && e.y < S.y + 500).length;
    const missile = S.special >= 100 && (ahead >= 4 || (M.boss && !M.boss.dead && !M.boss.entering));
    const step = 140 * dt * skill;
    const mu = Math.max(-step, Math.min(step, goal[0] - S.tu)), mz = Math.max(-step, Math.min(step, goal[1] - S.tz));
    M.update(dt, { mu, mz, roll, missile });
    if (S.dead || M.done) break;
  }
  return {
    lvl: `${D.id}-${mi}`, done: M.done, dead: M.ship.dead, t: +t.toFixed(1), score: M.score, hull: Math.round(M.ship.hull),
    base: M.plan.base, medals: M.plan.medals, kills: M.combat.kills, chain: M.maxChain, grazes: M.grazes, hurt: stats.hurt,
    bossHp: M.boss ? Math.round(M.boss.hp) : null,
  };
}

/** Mode Poursuite : combien de temps le bot tient (stats = améliorations). */
export function simSurvival(D, seed = 1, skill = 1, dodge = 1, stats = null) {
  let s = seed * 7919 + 1;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const M = new Mission(D, 'survival', null, { seed, stats: stats || undefined });
  M.active = true;
  const dt = 1 / 60;
  let goal = [0, 0], planT = 0, t = 0;
  while (t < 900) {
    t += dt;
    const S = M.ship;
    planT -= dt;
    if (planT <= 0) {
      planT = 0.12 / skill;
      goal = choose(M, rnd, skill, dodge) || goal;
    }
    let roll = false;
    if (S.energy >= S.stats.rollCost && !S.rolling) {
      for (const b of M.combat.ebullets) {
        const rel = b.y - S.y, sp = S.v - b.vy;
        if (rel > 0 && sp > 0 && rel / sp < 0.12 && Math.abs(b.u + b.vu * rel / sp - S.u) < 5 && Math.abs(b.z + b.vz * rel / sp - S.z) < 4) roll = rnd() < 0.7 * skill * dodge;
      }
    }
    const ahead = M.combat.enemies.filter((e) => !e.dead && !e.entering && e.y > S.y + 30 && e.y < S.y + 500).length;
    const missile = S.special >= 100 && (ahead >= 4 || (M.boss && !M.boss.dead && !M.boss.entering));
    const step = 140 * dt * skill;
    M.update(dt, { mu: Math.max(-step, Math.min(step, goal[0] - S.tu)), mz: Math.max(-step, Math.min(step, goal[1] - S.tz)), roll, missile });
    if (S.dead) break;
  }
  return { d: D.id, t: Math.round(t), heat: M.heat, score: Math.round(M.score), meters: Math.round(M.meters()), coins: M.coinsRun, kills: M.combat.kills, bosses: M.gen.bosses };
}

export function simAll(runs = 3, skill = 1, dodge = 1) {
  const out = [];
  DISTRICTS.forEach((D) => D.missions.forEach((_, mi) => {
    for (let r = 0; r < runs; r++) out.push(simMission(D, mi, r + 1, skill, dodge));
  }));
  return out;
}
