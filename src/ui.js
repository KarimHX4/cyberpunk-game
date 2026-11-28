// Interface DOM : menus, briefing, résultats, garde-robe, réglages, HUD.
import { DISTRICTS } from './districts.js';
import { SKINS, runnerModel } from './models.js';
import { drawStack } from './stack.js';
import { fmtTime } from './util.js';
import { totalStars } from './save.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['title', 'map', 'brief', 'results', 'pause', 'wardrobe', 'settings'];

export class UI {
  constructor(game) {
    this.g = game;
    this.current = 'title';
    this.hudTime = $('hud-time');
    this.flowFill = $('hud-flow-fill');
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
    on('btn-wardrobe', () => this.show('wardrobe'));
    on('btn-settings', () => this.show('settings'));
    on('btn-go', () => this.g.startContract());
    on('btn-retry', () => this.g.startContract());
    on('btn-next', () => this.g.nextContract());
    on('btn-res-map', () => this.g.toMenu('map'));
    on('btn-resume', () => this.g.resume());
    on('btn-restart', () => this.g.startContract());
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
    bindRange('set-sens', 'sens', (v) => (this.g.input.sens = 0.0105 * v));
    bindRange('set-rain', 'rain', (v) => (this.g.renderer.quality.rain = v));
  }

  show(name) {
    this.current = name;
    for (const s of SCREENS) $('scr-' + s).classList.toggle('hidden', s !== name);
    if (name === 'title') this.refreshTitle();
    if (name === 'map') this.buildMap();
    if (name === 'wardrobe') this.buildWardrobe();
    if (name !== 'wardrobe') this.previews = [];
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

  refreshTitle() {
    $('title-stars').textContent = `★ ${totalStars(this.g.save)} / 27`;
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
        D.contracts.forEach((C, ci) => {
          const id = `${D.id}-${ci}`;
          const m = save.medals[id] || 0;
          const b = document.createElement('button');
          b.className = 'contract';
          b.innerHTML = `<span class="num">0${ci + 1}</span><span class="cname">${C.name}</span>
            <span class="cbest">${save.best[id] ? fmtTime(save.best[id]) : ''}</span>
            <span class="stars">${[1, 2, 3].map((k) => `<i class="star ${m >= k ? 'on' : ''}"></i>`).join('')}</span>`;
          b.addEventListener('click', () => {
            this.g.audio.init();
            this.g.audio.play('click');
            this.g.selectContract(di, ci);
          });
          el.appendChild(b);
        });
      }
      root.appendChild(el);
    });
  }

  showBrief(D, C) {
    const save = this.g.save;
    $('brief-district').textContent = D.name;
    $('brief-num').textContent = `0${C.index + 1}`;
    $('brief-name').textContent = C.name;
    $('brief-client').textContent = 'Pour : ' + C.client;
    $('brief-dist').textContent = `${Math.round(C.dist * 0.5)} m`;
    $('brief-best').textContent = save.best[C.id] ? fmtTime(save.best[C.id]) : '—';
    const best = save.best[C.id] || Infinity;
    $('brief-medals').innerHTML = [
      [3, C.gold], [2, C.silver], [1, C.bronze],
    ].map(([m, t]) => `<div class="${best <= t ? 'got' : ''}"><i class="medal m${m}"></i>${fmtTime(t)}</div>`).join('');
    $('brief-controls').classList.toggle('hidden', !!save.tutorial && C.index > 0);
    this.show('brief');
  }

  showResults(r) {
    $('res-title').textContent = r.medal > 0 ? 'LIVRAISON EFFECTUÉE' : 'LIVRÉ… EN RETARD';
    const md = $('res-medal');
    md.className = 'big-medal m' + r.medal;
    md.textContent = r.medal === 3 ? 'OR' : r.medal === 2 ? 'AG' : r.medal === 1 ? 'BZ' : 'RETARD';
    $('res-time').textContent = fmtTime(r.time);
    $('res-record').classList.toggle('hidden', !r.record);
    const next = r.medal < 3 ? [null, r.C.silver, r.C.gold][r.medal] ?? r.C.bronze : null;
    let sub = `Record : ${fmtTime(r.best)}`;
    if (r.medal === 0) sub += ` · Bronze en ${fmtTime(r.C.bronze)}`;
    else if (next) sub += ` · Médaille suivante : ${fmtTime(next)}`;
    if (r.falls) sub += ` · Chutes : ${r.falls}`;
    $('res-sub').textContent = sub;
    $('res-unlocks').innerHTML = r.unlocks.map((u) => `<div>${u}</div>`).join('');
    $('btn-next').textContent = r.hasNext ? 'SUIVANT' : 'CONTRATS';
    this.show('results');
  }

  buildWardrobe() {
    const save = this.g.save;
    const stars = totalStars(save);
    $('ward-stars').textContent = `★ ${stars}`;
    const root = $('skins');
    root.innerHTML = '';
    this.previews = [];
    SKINS.forEach((sk) => {
      const locked = stars < sk.stars;
      const el = document.createElement('div');
      el.className = 'skin' + (save.skin === sk.id ? ' sel' : '') + (locked ? ' locked' : '');
      const cv = document.createElement('canvas');
      cv.width = 72;
      cv.height = 72;
      el.appendChild(cv);
      el.insertAdjacentHTML('beforeend', `<div class="sname">${sk.name}</div><div class="sreq">${locked ? `🔒 ${sk.stars} ★` : save.skin === sk.id ? 'ÉQUIPÉ' : 'DISPONIBLE'}</div>`);
      if (!locked && !save.seenSkins.includes(sk.id)) el.insertAdjacentHTML('beforeend', '<span class="newtag">NOUVEAU</span>');
      el.addEventListener('click', () => {
        if (locked) return;
        this.g.audio.init();
        this.g.audio.play('click');
        save.skin = sk.id;
        if (!save.seenSkins.includes(sk.id)) save.seenSkins.push(sk.id);
        this.g.setSkin(sk.id);
        this.g.persist();
        this.buildWardrobe();
      });
      root.appendChild(el);
      this.previews.push({ cv, sk, model: runnerModel(sk) });
    });
  }

  tickPreviews(t) {
    for (const p of this.previews) {
      const ctx = p.cv.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, 72, 72);
      ctx.imageSmoothingEnabled = false;
      const frames = p.model.run;
      const st = frames[Math.floor(t * 9) % frames.length];
      drawStack(ctx, st, 36, 58, t * 0.9, 3.6);
    }
  }

  // ------------------------------------------------------------- HUD
  updateHud(g) {
    const t = fmtTime(g.runTime);
    if (t !== this.lastTime) {
      this.hudTime.textContent = t;
      this.lastTime = t;
    }
    this.hudTime.classList.toggle('over', g.runTime > g.contract.bronze);
    this.flowFill.style.width = `${Math.round(g.player.flow * 100)}%`;
    // Boussole vers la livraison
    const C = g.contract;
    const p = g.renderer.toCSS(C.dx, C.dy, C.dz + 6);
    const W = window.innerWidth, H = window.innerHeight;
    const m = 34;
    const onScreen = p.x > m && p.x < W - m && p.y > 90 && p.y < H - 70;
    const d = Math.hypot(C.dx - g.player.x, C.dy - g.player.y) * 0.5;
    this.compassD.textContent = `${Math.round(d)} m`;
    this.compass.classList.toggle('on-screen', onScreen);
    if (onScreen) {
      this.compass.style.transform = `translate(${p.x}px, ${p.y}px)`;
    } else {
      const cx = W / 2, cy = H * 0.6;
      let dx = p.x - cx, dy = p.y - cy;
      const k = Math.min((W / 2 - m) / Math.abs(dx || 1e-3), (H * 0.6 - 90) / Math.abs(dy < 0 ? dy : 1e-3), (H * 0.4 - 70) / Math.abs(dy > 0 ? dy : 1e-3));
      const x = cx + dx * k, y = cy + dy * k;
      const ang = Math.atan2(dy, dx) + Math.PI / 2;
      this.compass.style.transform = `translate(${x}px, ${y}px)`;
      this.compass.querySelector('.tip').style.transform = `rotate(${ang}rad)`;
    }
  }

  setGoal(C, t) {
    const m = t <= C.gold ? 3 : t <= C.silver ? 2 : t <= C.bronze ? 1 : 0;
    const goal = m === 3 ? C.gold : m === 2 ? C.silver : m === 1 ? C.bronze : null;
    if (m !== this.goalM) {
      this.goalM = m;
      $('hud-medal').className = 'medal m' + m;
      $('hud-goal-t').textContent = goal ? fmtTime(goal) : 'hors délai';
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
    this.hintTO = setTimeout(() => this.hint.classList.add('hidden'), 2600);
  }
  hideHint() {
    this.hint.classList.add('hidden');
  }

  bigMsg(txt, cls = '', sub = '') {
    this.big.className = cls;
    this.big.innerHTML = txt ? `${txt}${sub ? `<span class="sub">${sub}</span>` : ''}` : '';
  }

  ghostTag(on) {
    $('ghost-tag').classList.toggle('hidden', !on);
  }
}
