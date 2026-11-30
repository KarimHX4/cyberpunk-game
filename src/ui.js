// Interface DOM : menus, briefing, résultats, hangar, réglages, HUD de combat.
import { DISTRICTS } from './districts.js';
import { SHIPS, shipModel } from './models.js';
import { drawStack } from './stack.js';
import { SPEED } from './ship.js';
import { totalStars } from './save.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['title', 'map', 'brief', 'results', 'pause', 'hangar', 'settings'];
const TYPE_LABEL = { raid: 'RAID', assault: 'ASSAUT', boss: 'BOSS' };
const TYPE_ICON = { raid: '◈', assault: '✦', boss: '☠' };
const fmtScore = (n) => Math.round(n).toLocaleString('fr-FR');

export class UI {
  constructor(game) {
    this.g = game;
    this.current = 'title';
    this.hudScore = $('hud-score');
    this.lastScore = -1;
    this.segHull = this.makeSegs($('seg-hull'), 10);
    this.segBoost = this.makeSegs($('seg-boost'), 10);
    this.bossSegs = this.makeSegs($('boss-bar'), 20);
    this.callouts = $('callouts');
    this.hint = $('hint');
    this.big = $('bigmsg');
    this.lastTime = '';
    this.previews = [];

    document.querySelectorAll('[data-go]').forEach((b) =>
      b.addEventListener('click', () => {
        this.g.audio.play('click');
        this.show(b.dataset.go);
      })
    );
    const on = (id, fn) => $(id).addEventListener('click', () => { this.g.audio.init(); this.g.audio.play('click'); fn(); });
    on('btn-play', () => { this.g.goFullscreen(); this.show('map'); });
    on('btn-hangar', () => this.show('hangar'));
    on('btn-settings', () => this.show('settings'));
    on('btn-go', () => this.g.startMission());
    on('btn-retry', () => this.g.startMission());
    on('btn-next', () => (this.g.results && this.g.results.failed ? this.g.startMission() : this.g.nextMission()));
    on('btn-res-map', () => this.g.toMenu('map'));
    on('btn-resume', () => this.g.resume());
    on('btn-restart', () => this.g.startMission());
    on('btn-quit', () => this.g.toMenu('map'));
    $('btn-pause').addEventListener('click', () => this.g.pause());
    $('btn-missile').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.g.input.events.missile = true;
      this.g.onGesture('missile');
    });

    const S = this.g.save.settings;
    const bindTog = (id, key, fn) => {
      const el = $(id);
      el.checked = !!S[key];
      el.addEventListener('change', () => { S[key] = el.checked; fn && fn(el.checked); this.g.persist(); });
    };
    bindTog('set-sound', 'sound', (v) => this.g.audio.setEnabled(v));
    bindTog('set-music', 'music', (v) => this.g.audio.setMusic(v));
    bindTog('set-haptics', 'haptics');
    bindTog('set-bloom', 'bloom', (v) => (this.g.renderer.quality.bloom = v));
    const bindRange = (id, key, fn) => {
      const el = $(id);
      el.value = S[key];
      el.addEventListener('input', () => { S[key] = parseFloat(el.value); fn && fn(S[key]); this.g.persist(); });
    };
    bindRange('set-sens', 'sens', (v) => (this.g.input.sens = 0.3 * v));
    bindRange('set-rain', 'rain', (v) => (this.g.renderer.quality.rain = v));
  }

  show(name) {
    this.current = name;
    for (const s of SCREENS) $('scr-' + s).classList.toggle('hidden', s !== name);
    if (name === 'title') $('title-stars').textContent = `★ ${totalStars(this.g.save)} / 27`;
    if (name === 'map') this.buildMap();
    if (name === 'hangar') this.buildHangar();
    if (name !== 'hangar') this.previews = [];
  }
  hideAll() {
    this.current = null;
    for (const s of SCREENS) $('scr-' + s).classList.add('hidden');
  }
  setHud(on) {
    $('hud').classList.toggle('hidden', !on);
  }
  loading(on) {
    $('loading').classList.toggle('hidden', !on);
  }

  buildMap() {
    const save = this.g.save;
    const stars = totalStars(save);
    $('map-stars').textContent = `★ ${stars}`;
    const root = $('districts');
    root.innerHTML = '';
    DISTRICTS.forEach((D, di) => {
      const el = document.createElement('div');
      el.className = 'district';
      el.style.setProperty('--dcol', D.neon[0]);
      el.style.setProperty('--dgrad', `linear-gradient(120deg, ${D.sky[1]}, transparent 70%)`);
      const locked = stars < D.stars;
      if (locked) el.classList.add('locked');
      el.innerHTML = `<h3>${D.name}</h3><div class="dsub">${D.sub}</div>`;
      if (locked) {
        el.innerHTML += `<div class="lockmsg">🔒 ${D.stars} ★ pour débloquer (encore ${D.stars - stars})</div>`;
      } else {
        D.missions.forEach((M, mi) => {
          const id = `${D.id}-${mi}`;
          const m = save.medals[id] || 0;
          const b = document.createElement('button');
          b.className = 'contract';
          b.innerHTML = `<span class="num">${TYPE_ICON[M.type]}</span><span class="cname">${M.name}<small>${TYPE_LABEL[M.type]}</small></span>
            <span class="cbest">${save.best[id] ? fmtScore(save.best[id]) : ''}</span>
            <span class="stars">${[1, 2, 3].map((k) => `<i class="star ${m >= k ? 'on' : ''}"></i>`).join('')}</span>`;
          b.addEventListener('click', () => {
            this.g.audio.init();
            this.g.audio.play('click');
            this.g.selectMission(di, mi);
          });
          el.appendChild(b);
        });
      }
      root.appendChild(el);
    });
  }

  showBrief(P) {
    const save = this.g.save;
    const id = `${P.D.id}-${P.mi}`;
    $('brief-district').textContent = P.D.name;
    $('brief-num').textContent = TYPE_LABEL[P.type];
    $('brief-name').textContent = P.name;
    $('brief-client').textContent = P.brief;
    $('brief-best').textContent = save.best[id] ? fmtScore(save.best[id]) : '—';
    const best = save.best[id] || 0;
    $('brief-medals').innerHTML = P.medals
      .map((t, i) => `<div class="${best >= t ? 'got' : ''}"><i class="medal m${3 - i}"></i>${fmtScore(t)}</div>`)
      .join('');
    const hideCtl = !!save.tutorial && P.mi + P.D.level > 0;
    const pc = matchMedia('(pointer: fine)').matches && !matchMedia('(pointer: coarse)').matches;
    $('brief-controls').classList.toggle('hidden', hideCtl || pc);
    $('brief-controls-pc').classList.toggle('hidden', hideCtl || !pc);
    this.show('brief');
  }

  makeSegs(el, n) {
    el.innerHTML = '';
    const out = [];
    for (let i = 0; i < n; i++) {
      const s = document.createElement('i');
      el.appendChild(s);
      out.push(s);
    }
    return out;
  }

  setSegs(segs, frac) {
    const n = Math.ceil(frac * segs.length - 1e-6);
    for (let i = 0; i < segs.length; i++) {
      const off = i >= n;
      if (segs[i]._off !== off) {
        segs[i]._off = off;
        segs[i].classList.toggle('off', off);
      }
    }
  }

  setMission(P) {
    $('hud-obj').textContent = P.name.toUpperCase();
    $('hud-boss').classList.add('hidden');
    $('hud-prog').classList.remove('hidden');
    this.goalM = -1;
    this.lastScore = -1;
    this.setGoal(P.medals, 0);
  }

  showBoss(name) {
    $('boss-name').textContent = name;
    $('boss-sub').textContent = 'APPROCHE';
    $('hud-boss').classList.remove('hidden');
    $('hud-prog').classList.add('hidden');
  }

  showResults(r) {
    const md = $('res-medal');
    const brk = $('res-break');
    if (r.failed) {
      $('res-title').textContent = 'SPINNER ABATTU';
      md.className = 'big-medal m0';
      md.textContent = 'ÉCHEC';
      $('res-time').textContent = fmtScore(r.score);
      $('res-record').classList.add('hidden');
      brk.innerHTML = '';
      $('res-sub').textContent = `Parcours : ${Math.round(r.progress * 100)} % · Ennemis abattus : ${r.kills}`;
      $('res-unlocks').innerHTML = '';
      $('btn-next').textContent = 'RÉESSAYER';
    } else {
      $('res-title').textContent = 'NIVEAU TERMINÉ';
      md.className = 'big-medal m' + r.medal;
      md.textContent = r.medal === 3 ? 'OR' : r.medal === 2 ? 'AG' : r.medal === 1 ? 'BZ' : '—';
      $('res-time').textContent = fmtScore(r.score);
      $('res-record').classList.toggle('hidden', !r.record);
      const row = (a, b) => `<div class="row2"><span>${a}</span><b>${b}</b></div>`;
      brk.innerHTML =
        row('Ennemis abattus', r.kills) +
        row('Meilleure chaîne', r.maxChain) +
        row('Frôlements', r.grazes) +
        row(`Coque restante (${r.hull} %)`, `+${fmtScore(r.bonus.hull)}`) +
        (r.bonus.perfect ? row('Aucun dégât !', `+${fmtScore(r.bonus.perfect)}`) : '');
      const [g, s, b] = r.P.medals;
      const next = r.medal === 0 ? b : r.medal === 1 ? s : r.medal === 2 ? g : null;
      let sub = `Meilleur score : ${fmtScore(r.best)}`;
      if (next) sub += ` · Médaille suivante : ${fmtScore(next)}`;
      $('res-sub').textContent = sub;
      $('res-unlocks').innerHTML = r.unlocks.map((u) => `<div>${u}</div>`).join('');
      $('btn-next').textContent = r.hasNext ? 'SUIVANT' : 'MISSIONS';
    }
    this.show('results');
  }

  buildHangar() {
    const save = this.g.save;
    const stars = totalStars(save);
    $('hangar-stars').textContent = `★ ${stars}`;
    const root = $('ships');
    root.innerHTML = '';
    this.previews = [];
    SHIPS.forEach((sk) => {
      const locked = stars < sk.stars;
      const el = document.createElement('div');
      el.className = 'skin' + (save.ship === sk.id ? ' sel' : '') + (locked ? ' locked' : '');
      const cv = document.createElement('canvas');
      cv.width = 80;
      cv.height = 80;
      el.appendChild(cv);
      el.insertAdjacentHTML('beforeend', `<div class="sname">${sk.name}</div><div class="sreq">${locked ? `🔒 ${sk.stars} ★` : save.ship === sk.id ? 'ÉQUIPÉ' : 'DISPONIBLE'}</div>`);
      if (!locked && !save.seenShips.includes(sk.id)) el.insertAdjacentHTML('beforeend', '<span class="newtag">NOUVEAU</span>');
      el.addEventListener('click', () => {
        if (locked) return;
        this.g.audio.init();
        this.g.audio.play('click');
        save.ship = sk.id;
        if (!save.seenShips.includes(sk.id)) save.seenShips.push(sk.id);
        this.g.setShip(sk.id);
        this.g.persist();
        this.buildHangar();
      });
      root.appendChild(el);
      this.previews.push({ cv, model: shipModel(sk) });
    });
  }

  tickPreviews(t) {
    for (const p of this.previews) {
      const ctx = p.cv.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, 80, 80);
      ctx.imageSmoothingEnabled = false;
      drawStack(ctx, p.model, 40, 46, t * 0.8, Math.min(3, 62 / Math.max(p.model.w, p.model.d)));
    }
  }

  // ------------------------------------------------------------- HUD
  updateHud(g) {
    const M = g.mission, sh = M.ship, P = g.plan;
    const sc = Math.round(M.score);
    if (sc !== this.lastScore) {
      this.lastScore = sc;
      this.hudScore.textContent = fmtScore(sc);
      this.setGoal(P.medals, sc);
    }
    const mult = $('hud-mult');
    const mt = `×${M.mult}`;
    if (mult.textContent !== mt) mult.textContent = mt;
    mult.classList.toggle('hot', M.mult > 1 && M.chainT < 0.8);
    this.setSegs(this.segHull, sh.hull / 100);
    $('seg-hull').classList.toggle('low', sh.hull <= 30);
    this.setSegs(this.segBoost, sh.energy / 100);
    const spd = String(Math.round((sh.v / SPEED) * 640));
    if ($('st-spd').textContent !== spd) $('st-spd').textContent = spd;
    const alt = String(Math.round((sh.z + 240) * 2));
    if ($('st-alt').textContent !== alt) $('st-alt').textContent = alt;
    const btn = $('btn-missile');
    btn.style.setProperty('--p', `${Math.round(sh.special)}%`);
    btn.classList.toggle('ready', sh.special >= 100);
    $('hud-prog-fill').style.width = `${Math.round(M.progress() * 100)}%`;
    const B = M.boss;
    if (B) {
      this.setSegs(this.bossSegs, Math.max(0, B.hp / B.maxhp));
      const sub = B.dead ? 'DÉTRUIT' : B.entering ? 'APPROCHE' : B.type === 'boss' ? `PHASE ${B.phase + 1}/3 · DÉGÂTS ${Math.round(B.maxhp - B.hp)}` : `DÉGÂTS ${Math.round(B.maxhp - B.hp)}`;
      if ($('boss-sub').textContent !== sub) $('boss-sub').textContent = sub;
    }
  }

  setGoal(medals, score) {
    const m = score >= medals[0] ? 3 : score >= medals[1] ? 2 : score >= medals[2] ? 1 : 0;
    if (m !== this.goalM) {
      this.goalM = m;
      $('hud-medal').className = 'medal m' + Math.min(3, m + 1);
      $('hud-goal-t').textContent = m >= 3 ? 'OR !' : fmtScore(medals[2 - m]);
    }
  }

  callout(txt, col) {
    const el = document.createElement('div');
    el.className = 'callout';
    el.textContent = txt;
    if (col) el.style.color = col;
    this.callouts.appendChild(el);
    while (this.callouts.children.length > 3) this.callouts.firstChild.remove();
    setTimeout(() => el.remove(), 900);
  }

  showHint(glyph, text) {
    $('hint-glyph').textContent = glyph;
    $('hint-text').textContent = text;
    this.hint.classList.remove('hidden');
    clearTimeout(this.hintTO);
    this.hintTO = setTimeout(() => this.hint.classList.add('hidden'), 3000);
  }
  hideHint() {
    this.hint.classList.add('hidden');
  }

  bigMsg(txt, cls = '', sub = '') {
    this.big.className = cls;
    this.big.innerHTML = txt ? `${txt}${sub ? `<span class="sub">${sub}</span>` : ''}` : '';
  }
}
