// Outil de test : à charger depuis la console du jeu servi en local :
//   import("/tools/route-bot.js").then(m => m.runBot()).then(console.table)
// Il génère chaque quartier, calcule un chemin de toits et joue chaque contrat en accéléré.
// Bot de test : suit un chemin de toits et rapporte les temps.
export async function runBot() {
  const { DISTRICTS } = await import('/src/districts.js');
  const { City } = await import('/src/city.js');
  const { Player } = await import('/src/player.js');
  const out = [];
  for (const D of DISTRICTS) {
    const city = new City(D);
    const nodes = city.buildings.filter((b) => !b.tower).map((b) => b.solid).concat(city.catwalks);
    const cx = (s) => (s.x0 + s.x1) / 2, cy = (s) => (s.y0 + s.y1) / 2;
    const gap = (a, b) => Math.hypot(Math.max(0, b.x0 - a.x1, a.x0 - b.x1), Math.max(0, b.y0 - a.y1, a.y0 - b.y1));
    for (const C of city.contracts) {
      const src = nodes.findIndex((s) => s.b && s.b.id === C.fromB), dst = nodes.findIndex((s) => s.b && s.b.id === C.toB);
      const n = nodes.length, dist = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
      dist[src] = 0;
      for (let it = 0; it < n; it++) {
        let u = -1; for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || dist[i] < dist[u])) u = i;
        if (u < 0 || dist[u] === Infinity) break; done[u] = true;
        for (let v = 0; v < n; v++) { if (v === u) continue; const a = nodes[u], b = nodes[v];
          if ((()=>{const dx = Math.max(0, b.x0 - a.x1, a.x0 - b.x1), dy = Math.max(0, b.y0 - a.y1, a.y0 - b.y1); return dx > 0 && dy > 0 ? Math.hypot(dx, dy) <= 14 : Math.max(dx, dy) <= 25;})() && b.z1 - a.z1 <= 21) { const w = Math.hypot(cx(a) - cx(b), cy(a) - cy(b)); if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; } } }
      }
      const path = []; for (let v = dst; v >= 0; v = prev[v]) path.unshift(nodes[v]);
      const p = new Player(); p.flow = 0; p.reset(C.sx, C.sy, C.sz, C.heading, 0);
      let wi = 1, t = 0, falls = 0, climbNext = false, stuck = 0;
      const g = { emit: (e, d) => { if ((e === 'blocked' || e === 'bump') && d && d.climbable) climbNext = true; } };
      const dt = 1 / 60;
      let finished = false;
      while (t < 120) {
        const tgt = path[Math.min(wi, path.length - 1)];
        const m = 5;
        const tx = Math.max(tgt.x0 + m, Math.min(tgt.x1 - m, p.x)), ty = Math.max(tgt.y0 + m, Math.min(tgt.y1 - m, p.y));
        const atx = wi >= path.length - 1 ? C.dx : (tx === p.x ? (tgt.x0+tgt.x1)/2*0.3 + tx*0.7 : tx), aty = wi >= path.length - 1 ? C.dy : (ty === p.y ? (tgt.y0+tgt.y1)/2*0.3+ty*0.7 : ty);
        const want = Math.atan2(aty - p.y, atx - p.x);
        let d = want - p.heading; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        let goal = want;
        const tmp = [];
        const free = (a) => { for (const k of [4, 8, 12]) { const bl = city.blockers(p.x + Math.cos(a) * k, p.y + Math.sin(a) * k, 2.2, p.z, p.z + 12, 2.6, tmp); if (bl.some((s) => !s.climb || s.z1 - p.z > 24 || s.z0 > p.z + 1)) return false; } return true; };
        if (p.grounded && !free(want)) { for (const o of [0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7]) if (free(want + o)) { goal = want + o; break; } }
        d = goal - p.heading; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        if (p.v < 8) stuck += dt; else stuck = 0;
        if (stuck > 0.8) { d = Math.PI * (0.5 + Math.random() * 0.5) * (Math.random() < 0.5 ? -1 : 1); stuck = -0.6; }
        const inp = { steer: Math.max(-0.09, Math.min(0.09, d)) * (Math.abs(d) > 3 ? 30 : 1), jump: false, slide: false, climb: false };
        if (p.grounded) {
          const fx = Math.cos(p.heading), fy = Math.sin(p.heading);
          const s = city.surfaceBelow(p.x + fx * 4, p.y + fy * 4, p.z + 2.6);
          if (!s || s.z1 < p.z - 9) { const s2 = city.surfaceBelow(p.x + fx * 10, p.y + fy * 10, p.z + 2.6); if (!s2 || s2.z1 < p.z - 9) inp.jump = true; }
          for (const L of city.lasers) { if (L.b !== (p.ground && p.ground.b)) continue; const vert = L.ax === L.bx; const ah = vert ? (L.ax - p.x) * Math.sign(fx) : (L.ay - p.y) * Math.sign(fy); const al = vert ? Math.abs(fx) : Math.abs(fy); if (ah > 0 && ah < 7 && al > 0.6 && p.state !== 'slide') inp.slide = true; }
        }
        if (climbNext) { inp.climb = true; climbNext = false; }
        p.update(dt, inp, city, g);
        t += dt;
        if (p.grounded && p.ground && (p.ground === tgt || p.ground.b === tgt.b && tgt.b)) wi = Math.min(wi + 1, path.length - 1);
        if (!p.grounded && p.state !== 'climb' && p.z < 1.5) {
          falls++; t += 1.5;
          const sf = p.safe.filter(s => p.time - s.t > 1.1).pop() || p.safe[0] || { x: C.sx, y: C.sy, z: C.sz, h: p.heading };
          const fl = p.flow; p.reset(sf.x, sf.y, sf.z, sf.h, 40); p.flow = fl; const ix = path.findIndex(n => p.x>=n.x0&&p.x<=n.x1&&p.y>=n.y0&&p.y<=n.y1); if (ix >= 0) wi = ix + 1;
          if (falls > 25) break;
        }
        if (p.grounded && Math.hypot(p.x - C.dx, p.y - C.dy) < 11 && Math.abs(p.z - C.dz) < 3) { finished = true; break; }
      }
      const tg=path[Math.min(wi,path.length-1)], pv=path[Math.max(0,wi-1)]; const near = city.hash.query(p.x-6,p.y-6,p.x+6,p.y+6).map(s=>`${s.kind}:${s.b&&s.b.props.find(q=>q.x0<=s.x0+0.01&&q.y0<=s.y0+0.01&&q.x1>=s.x1-0.01&&q.y1>=s.y1-0.01)?.type||''} [${s.x0},${s.y0},${s.x1},${s.y1}] z${s.z0}-${s.z1} c${s.climb}`); out.push({ near, hd:+p.heading.toFixed(2), wi, plen: path.length, st: p.state, pz: +p.z.toFixed(1), tz: tg.z1, pvz: pv.z1, gapToT: +gap(pv,tg).toFixed(1), kind: tg.kind, wall: +p.lastWallDiff.toFixed(1), pos:[+p.x.toFixed(0),+p.y.toFixed(0)], trect:[tg.x0,tg.y0,tg.x1,tg.y1], v:+p.v.toFixed(0), id: C.id, nodes: path.length, dist: Math.round(C.dist), finished, t: +t.toFixed(1), falls, gold: C.gold, silver: C.silver, bronze: C.bronze });
    }
  }
  return out;
}
