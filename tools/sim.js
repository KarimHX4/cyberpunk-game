// Outil de test : joue chaque mission en accéléré avec un pilote automatique
// pour vérifier qu'elles sont faisables et régler les temps des médailles.
// Depuis la console du jeu servi en local :
//   window.__NO_BOOT__ = true; import('/tools/sim.js').then(m => m.simAll()).then(console.table)
import { DISTRICTS } from '../src/districts.js';
import { City } from '../src/city.js';
import { Ship } from '../src/ship.js';
import { Combat } from '../src/combat.js';
import { planMission } from '../src/main.js';
import { angDiff, clamp } from '../src/util.js';

export async function simAll(runs = 2) {
  const out = [];
  for (const D of DISTRICTS) {
    const city = new City(D);
    for (let mi = 0; mi < 3; mi++) {
      for (let r = 0; r < runs; r++) out.push(simMission(city, D, mi));
    }
  }
  return out;
}

export function simMission(city, D, mi) {
  const P = planMission(city, D, mi);
  const stats = { crashwall: 0, ram: 0, hurt: 0, dodge: 0 };
  const g = { time: 0, particles: [], emit(t) { if (t in stats) stats[t]++; }, sparks() {}, shipCol: { trail: '#05d9e8', trailRGB: [5, 217, 232] } };
  const ship = new Ship();
  const combat = new Combat(g);
  combat.reset(city, P.level);
  ship.reset(P.start.x, P.start.y, city.cruise, P.heading);
  let objective = null, cp = 0, beacon = null;
  const L = P.level;
  const fx = Math.cos(P.heading), fy = Math.sin(P.heading);
  if (P.type === 'hunt') {
    let tx = P.start.x + fx * 170, ty = P.start.y + fy * 170;
    for (let rr = 170; rr < 340 && !city.freeAt(tx, ty, 12); rr += 15) { tx = P.start.x + fx * rr; ty = P.start.y + fy * rr; }
    objective = combat.spawnTarget(tx, ty, P.heading, P.hp);
    combat.wanted = { drones: 1 + L, interceptors: L >= 2 ? 1 : 0, every: 9 - L * 2 };
    combat.spawnT = 6;
  } else if (P.type === 'escape') {
    combat.wanted = { drones: 1 + L, interceptors: L, every: 6 - L * 0.8 };
    combat.spawnT = 2;
    beacon = P.checkpoints[0];
  } else {
    objective = combat.spawnGunship(P.arena.x + 60, P.arena.y, P.hp, P.arena.x, P.arena.y);
  }
  const dt = 1 / 60;
  let t = 0, result = 'timeout';
  const probe = (a, d) => city.freeAt(ship.x + Math.cos(a) * d, ship.y + Math.sin(a) * d, 9);
  while (t < 240) {
    g.time = t;
    let tx, ty;
    if (beacon) { tx = beacon.x; ty = beacon.y; }
    else { tx = objective.x + Math.cos(objective.a) * objective.v * 0.4; ty = objective.y + Math.sin(objective.a) * objective.v * 0.4; }
    const dist = Math.hypot(tx - ship.x, ty - ship.y);
    let want = Math.atan2(ty - ship.y, tx - ship.x);
    // Contre le croiseur : passes de tir, on dégage quand on est trop près puis volte-face
    if (P.type === 'boss') {
      if (dist < 85) want += 1.4;
    }
    const behind = Math.abs(angDiff(ship.a, Math.atan2(objective ? objective.y - ship.y : 0, objective ? objective.x - ship.x : 1)));
    if (!probe(ship.a, 25) || !probe(ship.a, 50)) {
      let best = null;
      for (const o of [0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 2, -2]) {
        const a = ship.a + o;
        if (probe(a, 25) && probe(a, 50) && (best === null || Math.abs(angDiff(a, want)) < Math.abs(angDiff(best, want)))) best = a;
      }
      if (best !== null) want = best;
    }
    const d = angDiff(ship.ta, want);
    const inp = {
      steer: clamp(d, -0.12, 0.12),
      boost: (ship.energy > 55 && dist > 140 && Math.abs(angDiff(ship.a, want)) < 0.5 && probe(ship.a, 80)) || (ship.energy >= 30 && combat.bullets.some((b) => b.enemy && Math.hypot(b.x - ship.x, b.y - ship.y) < 22)),
      flip: P.type === 'boss' && dist > 150 && behind > 2.4 && ship.energy > 40,
      missile: ship.special >= 100,
    };
    ship.update(dt, inp, city, g);
    combat.update(dt, ship, inp);
    t += dt;
    if (ship.dead) { result = 'dead'; break; }
    if (P.type === 'hunt' && objective.dead) { result = 'ok'; break; }
    if (P.type === 'hunt' && objective.escapeT > 7) { result = 'escaped'; break; }
    if (P.type === 'boss' && objective.dead) { result = 'ok'; break; }
    if (beacon && Math.hypot(ship.x - beacon.x, ship.y - beacon.y) < 26) {
      cp++;
      ship.energy = 100;
      if (cp >= P.checkpoints.length) { result = 'ok'; break; }
      beacon = P.checkpoints[cp];
    }
  }
  return { stats, bossHp: objective ? Math.round(objective.hp) : null, id: `${D.id}-${mi}`, type: P.type, result, t: +t.toFixed(1), shield: Math.round(ship.shield), kills: combat.kills, gold: P.medals[0], silver: P.medals[1], bronze: P.medals[2] };
}
