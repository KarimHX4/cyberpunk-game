// Interface DOM : menus, briefing, résultats, hangar, réglages, HUD de combat.
import { DISTRICTS } from './districts.js';
import { SHIPS, shipModel } from './models.js';
import { drawStack } from './stack.js';
import { fmtTime } from './util.js';
import { totalStars } from './save.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['title', 'map', 'brief', 'results', 'pause', 'hangar', 'settings'];
const TYPE_LABEL = { hunt: 'TRAQUE', escape: 'FUITE', boss: 'BOSS' };
const TYPE_ICON = { hunt: '◎', escape: '➤', boss: '☠' };

export class UI {
  constructor(game) {
    this.g = game;
    this.current = 'title';
    this.hudTime = $('hud-time');
    this.compass = $('compass');
    this.compassD = $('compass-d');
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
    bindRange('set-sens', 'sens', (v) => (this.g.input.sens = 0.012 * v));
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
            <span class="cbest">${save.best[id] ? fmtTime(save.best[id]) : ''}</span>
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
    $('brief-best').textContent = save.best[id] ? fmtTime(save.best[id]) : '—';
    const best = save.best[id] || Infinity;
    $('brief-medals').innerHTML = P.medals
      .map((t, i) => `<div class="${best <= t ? 'got' : ''}"><i class="medal m${3 - i}"></i>${fmtTime(t)}</div>`)
      .join('');
    $('brief-controls').classList.toggle('hidden', !!save.tutorial && P.mi + P.D.level > 0);
    this.show('brief');
  }

  setMission(P) {
    $('hud-obj').textContent = P.type === 'hunt' ? 'ABATS LE FUYARD' : P.type === 'escape' ? `BALISE 1/${P.checkpoints.length}` : 'DÉTRUIS LE CROISEUR';
    $('hud-hp').classList.toggle('hidden', P.type === 'escape');
    $('hud-warn').classList.add('hidden');
    this.goalM = -1;
    this.setGoal(P.medals, 0);
  }

  showResults(r) {
    const md = $('res-medal');
    if (r.failed) {
      $('res-title').textContent = r.reason === 'escape' ? 'LA CIBLE S’EST ÉCHAPPÉE' : 'SPINNER ABATTU';
      md.className = 'big-medal m0';
      md.textContent = 'ÉCHEC';
      $('res-time').textContent = fmtTime(r.time);
      $('res-record').classList.add('hidden');
      $('res-sub').textContent = `Ennemis abattus : ${r.kills}`;
      $('res-unlocks').innerHTML = '';
      $('btn-next').textContent = 'RÉESSAYER';
    } else {
      $('res-title').textContent = 'MISSION ACCOMPLIE';
      md.className = 'big-medal m' + r.medal;
      md.textContent = r.medal === 3 ? 'OR' : r.medal === 2 ? 'AG' : r.medal === 1 ? 'BZ' : 'LENT';
      $('res-time').textContent = fmtTime(r.time);
      $('res-record').classList.toggle('hidden', !r.record);
      const [g, s, b] = r.P.medals;
      const next = r.medal === 0 ? b : r.medal === 1 ? s : r.medal === 2 ? g : null;
      let sub = `Record : ${fmtTime(r.best)} · Ennemis abattus : ${r.kills}`;
      if (next) sub += ` · Médaille suivante : ${fmtTime(next)}`;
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
      drawStack(ctx, p.model, 40, 48, t * 0.8, 3);
    }
  }

  // ------------------------------------------------------------- HUD
  updateHud(g) {
    const t = fmtTime(g.runTime);
    if (t !== this.lastTime) {
      this.hudTime.textContent = t;
      this.lastTime = t;
    }
    const sh = g.ship, P = g.plan;
    this.hudTime.classList.toggle('over', g.runTime > P.medals[2]);
    $('bar-shield').style.width = `${Math.round(sh.shield)}%`;
    $('bar-shield').classList.toggle('low', sh.shield < 30);
    $('bar-boost').style.width = `${Math.round(sh.energy)}%`;
    const sp = $('special');
    sp.style.setProperty('--p', `${Math.round(sh.special)}%`);
    sp.classList.toggle('ready', sh.special >= 100);
    // Objectif
    let target = null;
    if (P.type === 'escape') {
      target = g.beacon;
      $('hud-obj').textContent = `BALISE ${Math.min(g.cp + 1, P.checkpoints.length)}/${P.checkpoints.length}`;
    } else if (g.objective) {
      target = g.objective.dead ? null : g.objective;
      $('hud-hp-fill').style.width = `${Math.max(0, (g.objective.hp / g.objective.maxhp) * 100)}%`;
      const warn = P.type === 'hunt' && g.objective.escapeT > 0.5;
      $('hud-warn').classList.toggle('hidden', !warn);
      if (warn) $('hud-warn').textContent = `IL S’ÉCHAPPE ! ${Math.max(0, 7 - g.objective.escapeT).toFixed(1)} s`;
    }
    if (!target) {
      this.compass.classList.add('hidden');
      return;
    }
    this.compass.classList.remove('hidden');
    const p = g.renderer.toCSS(target.x, target.y, target.z || g.city.cruise);
    const W = window.innerWidth, H = window.innerHeight;
    const m = 34;
    const onScreen = p.x > m && p.x < W - m && p.y > 110 && p.y < H - 110;
    const d = Math.hypot(target.x - sh.x, target.y - sh.y) * 0.5;
    this.compassD.textContent = `${Math.round(d)} m`;
    this.compass.classList.toggle('on-screen', onScreen);
    if (onScreen) {
      this.compass.style.transform = `translate(${p.x}px, ${p.y - 18}px)`;
    } else {
      const cx = W / 2, cy = H * 0.6;
      const dx = p.x - cx, dy = p.y - cy;
      const k = Math.min((W / 2 - m) / Math.abs(dx || 1e-3), dy < 0 ? (cy - 120) / Math.abs(dy || 1e-3) : (H - cy - 120) / Math.abs(dy || 1e-3));
      this.compass.style.transform = `translate(${cx + dx * k}px, ${cy + dy * k}px)`;
      this.compass.querySelector('.tip').style.transform = `rotate(${Math.atan2(dy, dx) + Math.PI / 2}rad)`;
    }
  }

  setGoal(medals, t) {
    const m = t <= medals[0] ? 3 : t <= medals[1] ? 2 : t <= medals[2] ? 1 : 0;
    if (m !== this.goalM) {
      this.goalM = m;
      $('hud-medal').className = 'medal m' + m;
      $('hud-goal-t').textContent = m ? fmtTime(medals[3 - m]) : 'hors délai';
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
