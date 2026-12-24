// Packs: gacha-style banners (one per set) and the pack opening.
// The banners are HTML; the opening is drawn with Pixi on the game canvas. Pulls go to your collection.
import { tween, wait, killTweens, burst, anim } from './fx.js?v=my14c0wd';
import { artCanvas, faceCanvas, W as CW, H as CH } from './cardart.js?v=my14c0wd';
import { sfx } from './sfx.js?v=my14c0wd';
import { CONFIG } from '../config.js?v=my14c0wd';
import * as Journey from '../journey.js?v=my14c0wd';
import { PRODUCTS, TIER, RARITY_NAME, RARITY_COLOR, RANKS, openPack, pullRates, loadCollection, addPulls, ownedById } from '../packs.js?v=my14c0wd';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = n => '#' + n.toString(16).padStart(6, '0');
const FONT = "'Baloo 2', Nunito, system-ui, sans-serif";
const TIER_COL = [0xe6dcff, 0x9fdcff, 0xffcf5a, 0xff8fd0];
const hsv = (h, s = 0.55, v = 1) => { const f = n => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return (Math.round(f(5) * 255) << 16) | (Math.round(f(3) * 255) << 8) | Math.round(f(1) * 255); };
const BG = f => `assets/menu/${f}`;
const ARROW = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const TICKET = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z" fill="currentColor"/></svg>';

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), c); return PIXI.Texture.from(c); }
function loadImg(src, cors) { return new Promise(res => { const im = new Image(); if (cors) im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => res(null); im.src = src; }); }

export class PackScreen {
  constructor(app, opts) {
    PackScreen.inst = this;
    this.app = app; this.o = opts; this.db = opts.db; this.pools = opts.pools;
    this.sets = PRODUCTS.filter(p => this.pools[p.set]);
    this.idx = 0; this.tex = new Map(); this.time = 0; this.cards = []; this.parts = []; this.packArt = new Map();
    this.layer = new PIXI.Container(); this.layer.visible = false; app.stage.addChild(this.layer);
    this.bgL = new PIXI.Container(); this.dim = new PIXI.Graphics(); this.raysL = new PIXI.Container();
    this.stage = new PIXI.Container(); this.cardsL = new PIXI.Container(); this.fx = new PIXI.Container(); this.flash = new PIXI.Graphics();
    this.stage.addChild(this.raysL, this.cardsL, this.fx);
    this.layer.addChild(this.bgL, this.dim, this.stage, this.flash);
    this.T = {
      glow: canvasTex(380, 500, x => { x.shadowColor = '#fff'; x.shadowBlur = 40; x.beginPath(); x.roundRect(40, 40, 300, 420, 26); x.fillStyle = '#fff'; x.fill(); x.fill(); }),
      spark: canvasTex(64, 64, x => { x.fillStyle = '#fff'; x.beginPath(); x.moveTo(32, 0); x.quadraticCurveTo(35, 29, 64, 32); x.quadraticCurveTo(35, 35, 32, 64); x.quadraticCurveTo(29, 35, 0, 32); x.quadraticCurveTo(29, 29, 32, 0); x.fill(); }),
      dot: canvasTex(64, 64, x => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }),
      ring: canvasTex(256, 256, x => { x.shadowColor = '#fff'; x.shadowBlur = 18; x.strokeStyle = '#fff'; x.lineWidth = 10; x.beginPath(); x.arc(128, 128, 100, 0, 7); x.stroke(); }),
      rays: canvasTex(512, 512, x => { const g = x.createRadialGradient(256, 256, 20, 256, 256, 256); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; x.beginPath(); x.moveTo(256, 256); x.arc(256, 256, 256, a, a + Math.PI / 26); x.closePath(); x.fill(); } }),
      beam: canvasTex(128, 512, x => { const g = x.createLinearGradient(0, 0, 128, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 512); const v = x.createLinearGradient(0, 0, 0, 512); v.addColorStop(0, 'rgba(0,0,0,1)'); v.addColorStop(0.5, 'rgba(0,0,0,0)'); x.globalCompositeOperation = 'destination-out'; x.fillStyle = v; x.fillRect(0, 0, 128, 512); }),
      vignette: canvasTex(512, 512, x => { const g = x.createRadialGradient(256, 256, 120, 256, 256, 362); g.addColorStop(0, 'rgba(20,8,40,0)'); g.addColorStop(1, 'rgba(20,8,40,.85)'); x.fillStyle = g; x.fillRect(0, 0, 512, 512); }),
      rainbow: canvasTex(256, 64, x => { const g = x.createLinearGradient(0, 0, 256, 0); [[0, 'rgba(255,255,255,0)'], [0.18, 'rgba(255,120,200,.9)'], [0.34, 'rgba(255,230,120,.9)'], [0.5, 'rgba(120,255,200,.9)'], [0.66, 'rgba(120,200,255,.9)'], [0.82, 'rgba(200,140,255,.9)'], [1, 'rgba(255,255,255,0)']].forEach(s => g.addColorStop(...s)); x.fillStyle = g; x.fillRect(0, 0, 256, 64); }),
      back: PIXI.Texture.from(opts.backCanvas()),
    };
    loadImg('assets/backs/main.webp').then(im => { if (im) this.T.back = PIXI.Texture.from(im); });
    app.ticker.add(t => this.tick(Math.min(t.deltaMS, 50)));
    addEventListener('resize', () => { if (this.layer.visible) this.drawBackdrop(); });
    $('packbar').addEventListener('click', e => { const b = e.target.closest('button'); if (b) this.onBar(b.dataset.a); });
    addEventListener('keydown', e => {
      if ($('packs').hidden || document.body.dataset.screen !== 'packs') return;
      if (!$('packRates').hidden) { if (e.key === 'Escape') this.closeRates(); return; }
      if (!$('info').hidden) return;
      if (e.key === 'ArrowLeft') this.go(-1); else if (e.key === 'ArrowRight') this.go(1);
    });
  }

  /* =================== banners =================== */
  setInfo(p) {
    const pool = this.pools[p.set], ids = new Set(Object.values(pool).flat().map(x => x.id));
    const byR = r => pool[r] || [];
    const hero = byR('※RR')[0] || byR('RR')[0] || byR('GR')[0] || byR('C')[0];
    const hits = [], used = new Set([hero.num]);
    for (let round = 0; hits.length < 3 && round < 3; round++) for (const r of RANKS.slice(0, 8)) {
      const x = byR(r).find(c => !used.has(c.num) && !hits.some(h => h.id === c.id));
      if (x && hits.length < 3 && hits.every(h => h.rarity !== r || round > 0)) { hits.push({ ...x, rarity: r }); used.add(x.num); }
    }
    return { pool, ids, hero, hits };
  }
  cardImg(pull, cls = '') {
    const d = this.db.get(pull.id);
    const src = CONFIG.useCardImages && pull.img ? pull.img : faceCanvas(d).toDataURL('image/webp', 0.8);
    return `<img class="${cls}" alt="${esc(d ? d.name : pull.id)}" data-fid="${esc(pull.id)}" src="${esc(src)}" decoding="async">`;
  }
  fixImgs(root) {
    for (const im of root.querySelectorAll('img[data-fid]')) if (!im.dataset.fb) { im.dataset.fb = 1; im.onerror = () => { im.onerror = null; const d = this.db.get(im.dataset.fid); if (d) im.src = faceCanvas(d).toDataURL('image/webp', 0.8); }; }
  }

  showPicker() {
    document.body.dataset.screen = 'packs';
    const el = $('packs'); el.hidden = false; el.className = 'gacha';
    if (!el.dataset.built) {
      el.dataset.built = 1;
      el.innerHTML = `<div class="gbg"><div class="gbgimg a"></div><div class="gbgimg b"></div><canvas class="gfx" aria-hidden="true"></canvas></div>
        <header class="gtop"><button class="gback" data-g="back">${ARROW(-1)}Back</button><h2>Packs</h2>
          <div class="gtopr"><span class="gtix" id="gTix" hidden></span><button class="gpill" data-g="collection">My collection</button></div></header>
        <main class="gstage" id="gStage" aria-live="polite"></main>
        <button class="garrow l" data-g="prev" aria-label="Previous set">${ARROW(-1)}</button><button class="garrow r" data-g="next" aria-label="Next set">${ARROW(1)}</button>
        <footer class="gfoot"><button class="gpill" data-g="rates"><span class="wide">Pull rates &amp; card list</span><span class="narrow">Rates &amp; cards</span></button><div class="gdots" id="gDots" role="tablist" aria-label="Sets"></div><div class="gpulls" id="gPulls"></div></footer>
        <div id="packRates" class="gmodal" hidden role="dialog" aria-modal="true" aria-labelledby="gRatesTitle"></div>`;
      el.addEventListener('click', e => this.onClick(e));
      this.bindSwipe(el.querySelector('.gstage'));
      this.fxCanvas = el.querySelector('.gfx'); this.bgFlip = false;
      this.amb = []; this.ambT = 0;
    }
    this.render(0);
    this.startAmbient();
  }

  onClick(e) {
    const b = e.target.closest('[data-g]');
    if (!b) { const card = e.target.closest('[data-card]'); if (card) this.details(card.dataset.card, card.dataset.num); return; }
    const a = b.dataset.g;
    if (a === 'back') { this.hide(); this.o.onClose(); }
    else if (a === 'collection') { this.hide(); this.o.onCollection(); }
    else if (a === 'prev') this.go(-1);
    else if (a === 'next') this.go(1);
    else if (a === 'dot') this.go(+b.dataset.i - this.idx);
    else if (a === 'rates') this.openRates();
    else if (a === 'rclose') this.closeRates();
    else if (a === 'rtab') this.ratesTab(b.dataset.t);
    else if (a === 'open') { const n = +b.dataset.n; if (b.disabled) return; this.hide(); this.run(this.sets[this.idx].set, n); }
  }
  details(id, num) {
    const d = this.db.get(id); if (!d || !this.o.details) return;
    const pull = Object.values(this.pools[this.sets[this.idx].set]).flat().find(x => x.num === num);
    this.o.details(d, pull && CONFIG.useCardImages && pull.img ? pull.img : undefined);
  }
  hide() { $('packs').hidden = true; this.stopAmbient(); }

  go(step) {
    if (!step) return;
    const n = this.sets.length; this.render(((this.idx + step) % n + n) % n, step > 0 ? 1 : -1);
  }

  bindSwipe(el) {
    let x0 = null, y0 = 0, id = null;
    el.addEventListener('pointerdown', e => { if (e.button) return; x0 = e.clientX; y0 = e.clientY; id = e.pointerId; });
    el.addEventListener('pointerup', e => {
      if (x0 == null || e.pointerId !== id) return;
      const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) { this.go(dx < 0 ? 1 : -1); this.swiped = performance.now(); }
    });
    el.addEventListener('pointercancel', () => { x0 = null; });
    el.addEventListener('click', e => { if (performance.now() - (this.swiped || 0) < 300) e.stopPropagation(); }, true);
  }

  render(i, dir = 0) {
    this.idx = i; const p = this.sets[i], el = $('packs');
    const { ids, hero, hits } = this.setInfo(p);
    const col = loadCollection(), owned = ownedById(col), have = [...ids].filter(id => owned[id]).length;
    const rates = pullRates(this.pools, p.set), rate = r => rates.find(x => x.rarity === r);
    // background: crossfade between two layers
    const layers = el.querySelectorAll('.gbgimg'), next = layers[this.bgFlip ? 0 : 1], prev = layers[this.bgFlip ? 1 : 0];
    if (!dir) { prev.style.backgroundImage = `url("${BG(p.bg)}")`; prev.style.filter = p.filter || ''; prev.classList.add('on'); next.classList.remove('on'); }
    else { next.style.backgroundImage = `url("${BG(p.bg)}")`; next.style.filter = p.filter || ''; next.classList.add('on'); prev.classList.remove('on'); this.bgFlip = !this.bgFlip; }
    el.style.setProperty('--sa', hex(p.color[0])); el.style.setProperty('--sb', hex(p.color[1]));
    const odds = r => { const x = rate(r); if (!x) return ''; const n = 1 / x.pack; return n >= 1.5 ? `about 1 in ${n >= 20 ? Math.round(n / 5) * 5 : Math.round(n)} packs` : `${Math.round(x.pack * 100)}% of packs`; };
    const heroD = this.db.get(hero.id);
    $('gStage').innerHTML = `<div class="gslide ${dir > 0 ? 'fromr' : dir < 0 ? 'froml' : ''}">
      <button class="ghero" data-card="${esc(hero.id)}" data-num="${esc(hero.num)}" aria-label="Featured card: ${esc(heroD ? heroD.name : '')}, ${esc(RARITY_NAME[hero.rarity] || '')}. Show details">${this.cardImg(hero)}<span class="shine" aria-hidden="true"></span></button>
      <div class="ginfo">
        <span class="gcode">${esc(p.set)} · Booster pack</span>
        <h1 class="gname">${esc(p.name)}</h1>
        <p class="gsub">5 cards a pack · ${have} of ${ids.size} cards collected · ${col.opened[p.set] || 0} opened</p>
        <div class="gprog" role="progressbar" aria-label="Cards collected" aria-valuemin="0" aria-valuemax="${ids.size}" aria-valuenow="${have}"><i style="width:${(have / ids.size) * 100}%"></i></div>
        <section class="ghits" aria-label="Top pulls">
          <h3>Top pulls</h3>
          <div class="ghitrow">${hits.map(h => `<button class="ghit" data-card="${esc(h.id)}" data-num="${esc(h.num)}" style="--rc:${RARITY_COLOR[h.rarity]}" aria-label="${esc(this.db.get(h.id)?.name || '')}, ${esc(RARITY_NAME[h.rarity])}">${this.cardImg(h)}<b>${esc(RARITY_NAME[h.rarity])}</b><small>${esc(odds(h.rarity))}</small></button>`).join('')}</div>
        </section>
      </div></div>`;
    this.fixImgs($('gStage'));
    $('gDots').innerHTML = this.sets.map((s, k) => `<button data-g="dot" data-i="${k}" role="tab" aria-selected="${k === i}" aria-label="${esc(s.name)}" class="${k === i ? 'on' : ''}"></button>`).join('');
    const jOn = Journey.isOn(), tix = Journey.tickets(), many = jOn ? Math.min(10, tix) : 10;
    $('gTix').hidden = !jOn; $('gTix').innerHTML = `${TICKET}${tix} pack ticket${tix === 1 ? '' : 's'}`;
    $('gPulls').innerHTML = `<button class="gopen one" data-g="open" data-n="1" ${jOn && tix < 1 ? 'disabled' : ''}><b>Open 1</b><small>${jOn ? '1 ticket' : '5 cards'}</small></button>
      <button class="gopen ten" data-g="open" data-n="${Math.max(many, 2)}" ${jOn && tix < 2 ? 'disabled' : ''}><b>Open ${Math.max(many, 2)}</b><small>${jOn ? `${Math.max(many, 2)} tickets` : '50 cards'}</small></button>`;
    if (jOn && tix < 1) $('gPulls').insertAdjacentHTML('afterbegin', '<p class="gnote">Win a daily challenge to earn more pack tickets.</p>');
    this.ambKind = p.fx;
    if (!$('packRates').hidden) this.openRates();
  }

  /* ---------- pull rates and card list ---------- */
  openRates(tab = this.rTab || 'rates') {
    const p = this.sets[this.idx], m = $('packRates'), pool = this.pools[p.set], col = loadCollection();
    const rates = pullRates(this.pools, p.set);
    const pct = v => (v >= 0.1 ? Math.round(v * 100) + '%' : v >= 0.01 ? (v * 100).toFixed(1) + '%' : (v * 100).toFixed(2) + '%');
    const oneIn = v => (v < 0.5 ? `1 in ${v > 0.05 ? Math.round(1 / v) : Math.round(1 / v / 5) * 5}` : '');
    const list = RANKS.filter(r => pool[r] && pool[r].length).map(r => `<section><h4><span class="rdot" style="--rc:${RARITY_COLOR[r]}"></span>${esc(RARITY_NAME[r])} <small>${pool[r].length} card${pool[r].length === 1 ? '' : 's'}</small></h4>
      <div class="rgrid">${pool[r].map(x => { const n = (col.cards || {})[x.num] || 0, d = this.db.get(x.id); return `<button class="rc${n ? '' : ' missing'}" data-card="${esc(x.id)}" data-num="${esc(x.num)}" aria-label="${esc(d ? d.name : x.id)}, ${n ? 'you have ' + n : 'not collected yet'}">${this.cardImg(x)}${n ? `<span class="rn">×${n}</span>` : ''}<span class="rl">${esc(d ? d.name : x.id)}</span></button>`; }).join('')}</div></section>`).join('');
    m.innerHTML = `<div class="gsheet"><header><div><h2 id="gRatesTitle">${esc(p.name)}</h2><p>${esc(p.set)} · ${new Set(Object.values(pool).flat().map(x => x.id)).size} different cards</p></div><button class="gx" data-g="rclose" aria-label="Close">×</button></header>
      <div class="gtabs" role="tablist"><button role="tab" data-g="rtab" data-t="rates" aria-selected="${tab === 'rates'}">Pull rates</button><button role="tab" data-g="rtab" data-t="list" aria-selected="${tab === 'list'}">Card list</button></div>
      <div class="gtab" data-t="rates" ${tab === 'rates' ? '' : 'hidden'}>
        <table class="rtable"><thead><tr><th scope="col">Rarity</th><th scope="col">Packs with one</th><th scope="col">Each card</th></tr></thead><tbody>
        ${rates.map(x => `<tr><th scope="row"><span class="rdot" style="--rc:${RARITY_COLOR[x.rarity]}"></span>${esc(RARITY_NAME[x.rarity])}</th><td>${pct(x.pack)} <small>${oneIn(x.pack)}</small></td><td>${pct(x.perCard)}</td></tr>`).join('')}</tbody></table>
        <p class="rnote">Rates follow Kayou's published pack ratios${['BP03', 'BP04'].includes(p.set) ? `. ${p.set} hasn't had English ratios published, so it uses BP01's` : ''}. Every pack has 5 cards. The odds above are measured over 20,000 simulated packs.</p></div>
      <div class="gtab" data-t="list" ${tab === 'list' ? '' : 'hidden'}><p class="rnote">Cards you haven't pulled yet are faded. Click a card for its details.</p>${list}</div></div>`;
    this.fixImgs(m);
    const was = m.hidden; m.hidden = false; this.rTab = tab;
    if (was) { this.rFocus = document.activeElement; m.querySelector('.gx').focus(); }
  }
  ratesTab(t) { this.rTab = t; const m = $('packRates'); for (const b of m.querySelectorAll('[data-g=rtab]')) b.setAttribute('aria-selected', b.dataset.t === t); for (const s of m.querySelectorAll('.gtab')) s.hidden = s.dataset.t !== t; }
  closeRates() { $('packRates').hidden = true; if (this.rFocus && this.rFocus.focus) this.rFocus.focus(); }

  /* ---------- drifting particles on the banner ---------- */
  startAmbient() {
    if (this.ambOn || anim.reduced) return; this.ambOn = true;
    const cv = this.fxCanvas, x = cv.getContext('2d'); let last = performance.now();
    const loop = now => {
      if (!this.ambOn) return;
      const dt = Math.min(50, now - last) / 16.7; last = now;
      const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
      const kind = this.ambKind, want = kind === 'snow' ? 90 : kind === 'fireflies' ? 40 : 45;
      while (this.amb.length < want) this.amb.push(this.newMote(w, h, kind, this.amb.length < want / 2));
      for (const m of this.amb) {
        m.t += dt; m.x += m.vx * dt + Math.sin(m.t * m.wf) * m.wa; m.y += m.vy * dt;
        let a = Math.min(1, m.t / 30) * m.a;
        if (kind === 'fireflies') a *= 0.5 + 0.5 * Math.sin(m.t * 0.07 + m.ph);
        x.globalAlpha = a; x.fillStyle = m.c;
        if (m.k === 'snow' || m.k === 'fireflies') { x.shadowColor = m.c; x.shadowBlur = m.k === 'fireflies' ? 12 : 4; x.beginPath(); x.arc(m.x, m.y, m.r, 0, 7); x.fill(); x.shadowBlur = 0; }
        else if (m.k === 'petals') { x.save(); x.translate(m.x, m.y); x.rotate(m.t * 0.03 + m.ph); x.beginPath(); x.ellipse(0, 0, m.r * 1.6, m.r * 0.8, 0, 0, 7); x.fill(); x.restore(); }
        else { x.save(); x.translate(m.x, m.y); x.rotate(m.t * 0.02); const r = m.r * (0.8 + 0.3 * Math.sin(m.t * 0.1 + m.ph)); x.beginPath(); x.moveTo(0, -r * 2); x.quadraticCurveTo(r * 0.2, -r * 0.2, r * 2, 0); x.quadraticCurveTo(r * 0.2, r * 0.2, 0, r * 2); x.quadraticCurveTo(-r * 0.2, r * 0.2, -r * 2, 0); x.quadraticCurveTo(-r * 0.2, -r * 0.2, 0, -r * 2); x.fill(); x.restore(); }
        if (m.y > h + 20 || m.y < -40 || m.x < -40 || m.x > w + 40 || m.t > m.life) Object.assign(m, this.newMote(w, h, kind, false));
      }
      x.globalAlpha = 1;
      this.ambRaf = requestAnimationFrame(loop);
    };
    this.ambRaf = requestAnimationFrame(loop);
  }
  stopAmbient() { this.ambOn = false; cancelAnimationFrame(this.ambRaf); }
  newMote(w, h, kind, anywhere) {
    const r = Math.random, pick = a => a[Math.floor(r() * a.length)];
    const m = { k: kind, t: 0, ph: r() * 7, wf: 0.02 + r() * 0.03, life: 600 + r() * 600, x: r() * w };
    if (kind === 'snow') Object.assign(m, { y: anywhere ? r() * h : -10, vx: -0.2 + r() * 0.4, vy: 0.5 + r() * 1.1, wa: 0.3, r: 1.2 + r() * 2.6, a: 0.6 + r() * 0.4, c: '#ffffff' });
    else if (kind === 'fireflies') Object.assign(m, { y: h * 0.3 + r() * h * 0.7, vx: -0.25 + r() * 0.5, vy: -0.2 + r() * 0.3, wa: 0.4, r: 1.5 + r() * 2, a: 0.9, c: pick(['#b8ffde', '#7dffd0', '#e0ffb0']), life: 900 + r() * 900 });
    else if (kind === 'petals') Object.assign(m, { y: anywhere ? r() * h : -10, vx: 0.4 + r() * 0.6, vy: 0.5 + r() * 0.8, wa: 0.5, r: 2.5 + r() * 2.5, a: 0.8, c: pick(['#ffc4e1', '#ffd9ec', '#fff0a8']) });
    else Object.assign(m, { y: anywhere ? r() * h : h + 10, vx: -0.2 + r() * 0.4, vy: -(0.3 + r() * 0.6), wa: 0.2, r: 1.5 + r() * 2.5, a: 0.85, c: kind === 'chaos' ? pick(['#ffd36b', '#ff8fd0', '#9b6bff', '#7fe0ff']) : pick(['#ffffff', '#fff2b0', '#ffd0f0']) });
    return m;
  }

  /* =================== opening =================== */
  size() {
    const W = this.app.screen.width, H = this.app.screen.height, portrait = H > W * 1.05;
    const cardH = Math.min(H * (portrait ? 0.46 : 0.52), W * (portrait ? 0.62 : 0.4) * (CH / CW));
    const trayH = Math.min(H * 0.14, W / 6.2 * (CH / CW));
    return { W, H, portrait, k: cardH / CH, trayK: trayH / CH, cx: W / 2, cy: H * (portrait ? 0.38 : 0.4), trayY: H - trayH / 2 - (portrait ? 92 : 78) };
  }

  async run(set, count) {
    this.set = set; this.left = count; this.total = count; this.product = PRODUCTS.find(p => p.set === set); this.session = [];
    this.o.setBoardVisible(false); this.layer.visible = true; this.layer.eventMode = 'static';
    document.body.dataset.screen = 'packs';
    this.bgImg = await loadImg(BG(this.product.bg));
    this.drawBackdrop();
    await this.nextPack();
  }

  drawBackdrop() {
    const { W, H } = this.size();
    this.bgL.removeChildren().forEach(c => c.destroy());
    if (this.bgImg) {
      const s = new PIXI.Sprite(PIXI.Texture.from(this.bgImg)), k = Math.max(W / this.bgImg.width, H / this.bgImg.height) * 1.06;
      s.anchor.set(0.5); s.x = W / 2; s.y = H / 2; s.scale.set(k);
      if (this.product.filter) { const f = new PIXI.ColorMatrixFilter(); f.hue(205, false); s.filters = [f]; }
      this.bgL.addChild(s);
    }
    const v = new PIXI.Sprite(this.T.vignette); v.width = W; v.height = H; this.bgL.addChild(v);
    this.dim.clear().rect(0, 0, W, H).fill(0x1a0b33); this.dim.alpha = 0.55;
    this.layer.hitArea = new PIXI.Rectangle(0, 0, W, H);
  }

  // the booster's wrapper, drawn once per set: foil gradient, crimped ends, the featured card's art in a window
  async packTextures(p) {
    if (this.packArt.has(p.set)) return this.packArt.get(p.set);
    const { hero } = this.setInfo(p), d = this.db.get(hero.id);
    let art = CONFIG.useCardImages && hero.img ? await loadImg((CONFIG.boardImageUrl || CONFIG.imageUrl)(hero), true) : null;
    const W = 360, H = 520, TEAR = 64, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    const crimp = (y, up) => { x.beginPath(); x.moveTo(0, y); for (let i = 0; i <= 36; i++) x.lineTo(i * 10, y + (i % 2 ? (up ? -7 : 7) : 0)); x.lineTo(W, up ? 0 : H); x.lineTo(0, up ? 0 : H); x.closePath(); };
    const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, hex(p.color[0])); g.addColorStop(1, hex(p.color[1]));
    x.fillStyle = g; x.beginPath(); x.roundRect(4, 10, W - 8, H - 20, 14); x.fill();
    x.save(); x.beginPath(); x.roundRect(4, 10, W - 8, H - 20, 14); x.clip();
    x.globalAlpha = 0.18; x.fillStyle = '#fff'; for (let i = -3; i < 8; i++) { x.beginPath(); x.moveTo(i * 70, 0); x.lineTo(i * 70 + 26, 0); x.lineTo(i * 70 + 200, H); x.lineTo(i * 70 + 174, H); x.fill(); } x.globalAlpha = 1;
    // art window
    x.save(); x.beginPath(); x.roundRect(30, 86, W - 60, 268, 16); x.clip();
    const src = art || faceCanvas(d);
    const sw = src.width, sh = src.height * 0.55, sc = Math.max((W - 60) / sw, 268 / sh);
    x.drawImage(src, 0, src.height * (art ? 0.07 : 0.12), sw, sh, 30 + ((W - 60) - sw * sc) / 2, 86 + (268 - sh * sc) / 2, sw * sc, sh * sc);
    x.restore();
    x.lineWidth = 5; x.strokeStyle = 'rgba(255,255,255,.85)'; x.beginPath(); x.roundRect(30, 86, W - 60, 268, 16); x.stroke();
    x.restore();
    // crimped ends and the tear line
    x.fillStyle = 'rgba(255,255,255,.55)'; crimp(22, true); x.fill(); crimp(H - 22, false); x.fill();
    x.setLineDash([8, 7]); x.lineWidth = 2; x.strokeStyle = 'rgba(255,255,255,.75)'; x.beginPath(); x.moveTo(14, TEAR); x.lineTo(W - 14, TEAR); x.stroke(); x.setLineDash([]);
    x.textAlign = 'center'; x.fillStyle = '#fff'; x.font = `800 17px ${FONT}`; x.fillText('MY LITTLE PONY · CARD GAME', W / 2, 49);
    const words = p.name.split(' '), lines = words.length > 2 ? [words.slice(0, 2).join(' '), words.slice(2).join(' ')] : [p.name];
    x.font = `800 ${lines.length > 1 ? 36 : 42}px ${FONT}`; x.lineJoin = 'round'; x.lineWidth = 8; x.strokeStyle = 'rgba(42,18,80,.75)';
    lines.forEach((l, i) => { const y = 404 + i * 38 - (lines.length - 1) * 14, fit = Math.min(1, (W - 56) / x.measureText(l).width); x.save(); x.translate(W / 2, y); x.scale(fit, fit); x.strokeText(l, 0, 0); x.fillText(l, 0, 0); x.restore(); });
    x.font = `800 18px ${FONT}`; x.fillStyle = 'rgba(255,255,255,.92)'; x.fillText(`${p.set} · 5 cards`, W / 2, 470);
    const cut = (y0, y1) => { const k = document.createElement('canvas'); k.width = W; k.height = y1 - y0; k.getContext('2d').drawImage(c, 0, y0, W, y1 - y0, 0, 0, W, y1 - y0); return PIXI.Texture.from(k); };
    const out = { top: cut(0, TEAR), body: cut(TEAR, H), W, H, TEAR };
    this.packArt.set(p.set, out); return out;
  }

  cardTex(pull) {
    if (this.tex.has(pull.num)) return this.tex.get(pull.num);
    const t = PIXI.Texture.from(faceCanvas(this.db.get(pull.id)));
    this.tex.set(pull.num, t);
    if (CONFIG.useCardImages && pull.img) loadImg((CONFIG.boardImageUrl || CONFIG.imageUrl)(pull), true).then(im => {
      if (!im) return; const rt = PIXI.Texture.from(artCanvas(im)); this.tex.set(pull.num, rt);
      for (const c of this.cards) if (!c.destroyed && c.pull.num === pull.num) { c.front.texture = rt; c.front.width = CW; c.front.height = CH; }
    });
    return t;
  }

  roll() {
    if (Journey.isOn() && !Journey.spend(1)) return null;
    const pulls = openPack(this.pools, this.set).sort((a, b) => (TIER[a.rarity] || 0) - (TIER[b.rarity] || 0) || RANKS.indexOf(b.rarity) - RANKS.indexOf(a.rarity));
    const isNew = addPulls(loadCollection(), this.set, pulls);
    this.left--;
    const out = pulls.map((p, i) => ({ ...p, tier: TIER[p.rarity] || 0, isNew: isNew[i] }));
    this.session.push(...out);
    return out;
  }

  async nextPack() {
    $('packres').hidden = true;
    this.clearCards();
    const pulls = this.roll();
    if (!pulls) { this.o.toast && this.o.toast('Journey: no pack tickets left. Win a daily challenge to earn 3 more.'); this.close(); return; }
    this.pulls = pulls; this.best = Math.max(...pulls.map(p => p.tier));
    this.phase = 'pack';
    const { W, H, cx, cy } = this.size(), tx = await this.packTextures(this.product);
    const pk = this.pack = new PIXI.Container(); const ph = Math.min(H * 0.62, W * 0.62 * (tx.H / tx.W)), k = ph / tx.H; pk.k = k; pk.tx = tx;
    // foreshadowing: the pack glows in the colour of its best card (a shining card pretends to be gold until it's torn)
    const aura = new PIXI.Sprite(this.T.glow); aura.anchor.set(0.5); aura.blendMode = 'add'; aura.width = tx.W * 1.25; aura.height = tx.H * 1.18; aura.y = tx.H / 2 - tx.H / 2;
    aura.tint = TIER_COL[Math.min(this.best, 2)]; aura.alpha = 0.35 + this.best * 0.12; pk.aura = aura;
    const body = new PIXI.Sprite(tx.body), top = new PIXI.Sprite(tx.top);
    top.x = -tx.W / 2; top.y = -tx.H / 2; body.x = -tx.W / 2; body.y = -tx.H / 2 + tx.TEAR;
    const tear = new PIXI.Graphics(); pk.tearG = tear; pk.top = top; pk.body = body;
    pk.addChild(aura, body, top, tear); pk.scale.set(k); pk.x = cx; pk.y = -H * 0.5; pk.rotation = -0.2;
    this.stage.addChild(pk);
    this.bar(`<span class="pbhint">${this.total > 1 ? `Pack ${this.session.length / 5} of ${this.total} · ` : ''}Swipe across the top of the pack to open it</span><button data-a="skip" class="alt">Skip${this.left > 0 ? ' all' : ''}</button>`);
    sfx.packDrop();
    await tween(pk, { y: cy, rotation: 0 }, 700, 'outBack');
    if (this.pack !== pk) return;
    pk.ready = true; this.tearAt = 0;
    this.layer.removeAllListeners();
    this.layer.on('pointerdown', e => this.tearDown(e)).on('pointermove', e => this.tearMove(e)).on('pointerup', e => this.tearUp(e)).on('pointerupoutside', e => this.tearUp(e));
    this.layer.cursor = 'grab';
  }

  packBounds() { const pk = this.pack, w = pk.tx.W * pk.k, h = pk.tx.H * pk.k; return { l: pk.x - w / 2, r: pk.x + w / 2, t: pk.y - h / 2, b: pk.y + h / 2, w, h }; }
  tearDown(e) {
    if (this.phase !== 'pack' || !this.pack || !this.pack.ready) return;
    const b = this.packBounds(), p = e.global;
    if (p.x < b.l - 40 || p.x > b.r + 40 || p.y < b.t - 60 || p.y > b.b + 40) return;
    this.drag = { x0: p.x, moved: 0 }; this.layer.cursor = 'grabbing';
  }
  tearMove(e) {
    if (!this.drag || this.phase !== 'pack') return;
    const b = this.packBounds(), d = Math.abs(e.global.x - this.drag.x0); this.drag.moved = Math.max(this.drag.moved, d);
    this.drawTear(Math.min(1, d / (b.w * 0.8)), e.global.x < this.drag.x0);
    if (d > b.w * 0.6) { this.drag = null; this.tear(); }
  }
  tearUp() {
    if (!this.drag) return; const moved = this.drag.moved; this.drag = null; this.layer.cursor = 'grab';
    if (this.phase !== 'pack') return;
    if (moved < 12) this.tear();   // a tap tears it too
    else this.drawTear(0);
  }
  drawTear(f, fromRight = false) {
    const pk = this.pack; if (!pk) return; const g = pk.tearG, { W, H, TEAR } = pk.tx;
    g.clear(); if (f <= 0) return;
    const x0 = fromRight ? W / 2 - W * f : -W / 2, x1 = fromRight ? W / 2 : -W / 2 + W * f, y = -H / 2 + TEAR;
    g.moveTo(x0, y).lineTo(x1, y).stroke({ width: 10, color: 0xffffff, alpha: 0.35 }).moveTo(x0, y).lineTo(x1, y).stroke({ width: 3, color: 0xffffff });
    if (Math.random() < 0.5) burst(this.fx, this.T.spark, pk.x + x1 * pk.k, pk.y + y * pk.k, 1, { colors: [0xffffff, TIER_COL[Math.min(this.best, 2)]], v: 2, g: 0.05, life: 400, size: 0.6, add: true });
  }

  async tear() {
    if (this.phase !== 'pack' || !this.pack) return;
    this.phase = 'tearing'; this.layer.cursor = 'default';
    const pk = this.pack, { W, H } = this.size(), { TEAR } = pk.tx, k = pk.k, topY = pk.y + (-pk.tx.H / 2 + TEAR) * k;
    await tween({ v: 0 }, { v: 1 }, 140, 'linear', 0, f => this.drawTear(f));
    pk.tearG.clear(); sfx.packTear();
    tween(pk.top, { y: pk.top.y - 160, x: pk.top.x + 70, rotation: 0.55, alpha: 0 }, 600, 'outCubic');
    // light pours out of the opening
    const beam = new PIXI.Sprite(this.T.beam); beam.anchor.set(0.5, 1); beam.blendMode = 'add'; beam.x = pk.x; beam.y = topY + 8;
    beam.width = pk.tx.W * k * 0.9; beam.height = 1; beam.tint = TIER_COL[Math.min(this.best, 2)]; this.raysL.addChild(beam);
    sfx.packBeam(this.best);
    await tween(beam, { height: H * 1.1 }, 420, 'outCubic');
    if (this.best >= 3) {   // gold turns rainbow: a shining card is inside
      await wait(250); sfx.upgrade(); this.shake(10); this.flashScreen(0xffffff, 0.7, 380);
      beam.rainbow = true; pk.aura.rainbow = true; pk.aura.alpha = 0.9;
      burst(this.fx, this.T.spark, pk.x, topY, 60, { colors: [0xff7ab6, 0xffcf5a, 0x7dffb0, 0x6fd3ff, 0xb98cff], v: 9, g: 0.04, life: 1200, size: 1.2, add: true, unit: k * 3 });
      await wait(450);
    } else if (this.best >= 2) { this.shake(5); burst(this.fx, this.T.spark, pk.x, topY, 30, { colors: [0xffcf5a, 0xffffff], v: 7, g: 0.05, life: 1000, size: 1, add: true, unit: k * 3 }); await wait(200); }
    this.flashScreen(0xffffff, 0.85, 420);
    tween(beam, { alpha: 0 }, 500).then(() => beam.destroy());
    await tween(pk, { y: H + pk.tx.H * k, alpha: 0 }, 420, 'inQuad');
    pk.destroy({ children: true }); this.pack = null;
    this.dealStack();
  }

  dealStack() {
    const { k, cx, cy } = this.size();
    this.cards = this.pulls.map((pull, i) => {
      const c = new PIXI.Container(); c.pull = pull; c.tier = pull.tier; c.isNew = pull.isNew;
      c.inner = new PIXI.Container(); c.addChild(c.inner);
      c.glow = new PIXI.Sprite(this.T.glow); c.glow.anchor.set(0.5); c.glow.alpha = 0; c.glow.blendMode = 'add'; c.glow.width = CW * 1.3; c.glow.height = CH * 1.25; c.inner.addChild(c.glow);
      c.back = new PIXI.Sprite(this.T.back); c.back.anchor.set(0.5); c.back.width = CW; c.back.height = CH;
      c.front = new PIXI.Sprite(this.cardTex(pull)); c.front.anchor.set(0.5); c.front.width = CW; c.front.height = CH; c.front.visible = false;
      c.inner.addChild(c.back, c.front);
      if (c.tier >= 2) {
        const m = new PIXI.Graphics().roundRect(-CW / 2, -CH / 2, CW, CH, 20).fill(0xffffff);
        const h = new PIXI.TilingSprite({ texture: this.T.rainbow, width: CW, height: CH }); h.x = -CW / 2; h.y = -CH / 2; h.blendMode = 'add'; h.alpha = c.tier >= 3 ? 0.38 : 0.2; h.tileRotation = 0.55; h.tileScale.set(1.6); h.mask = m; h.visible = false;
        c.inner.addChild(m, h); c.holo = h;
      }
      const off = (this.pulls.length - 1 - i);
      c.x = cx + off * 3 * k * 4; c.y = cy - off * 3 * k * 4; c.rotation = (off - 2) * 0.03; c.scale.set(k * 0.6); c.alpha = 0;
      this.cardsL.addChildAt(c, 0);
      tween(c, { alpha: 1 }, 200, 'linear', i * 60); tween(c.scale, { x: k, y: k }, 380, 'outBack', i * 60);
      return c;
    });
    this.revealed = 0; this.phase = 'reveal';
    this.layer.removeAllListeners(); this.layer.on('pointertap', () => this.advance()); this.layer.cursor = 'pointer';
    this.bar(`<span class="pbhint">Tap to reveal · ${this.pulls.length} cards</span><button data-a="skip" class="alt">Skip${this.left > 0 ? ' all' : ''}</button>`);
  }

  async advance() {
    if (this.holdRes) { this.holdRes(); return; }
    if (this.phase !== 'reveal' || this.busy) return;
    const c = this.cards[this.revealed]; if (!c) return;
    this.busy = true;
    try { await (c.tier >= 2 ? this.revealHit(c) : this.revealPlain(c)); } finally { this.busy = false; }
  }

  slot(i) { const { W, trayK, trayY } = this.size(), n = this.cards.length, gap = CW * trayK * 1.1; return { x: W / 2 + (i - (n - 1) / 2) * gap, y: trayY, k: trayK }; }

  async flip(c, dur) {
    sfx.flip();
    await tween(c.inner.scale, { x: 0 }, dur, 'inQuad');
    if (c.destroyed) return;
    c.front.visible = true; c.back.visible = false; c.faceUp = true; if (c.holo) c.holo.visible = true;
    await tween(c.inner.scale, { x: 1 }, dur, 'outQuad');
  }

  async revealPlain(c) {
    const { k, cx, cy } = this.size();
    tween(c, { x: cx, y: cy, rotation: 0 }, 160, 'outQuad');
    await this.flip(c, 110);
    if (c.tier === 1) { this.ring(c.x, c.y, TIER_COL[1], 2, k); c.glow.tint = TIER_COL[1]; c.glow.alpha = 0.45; sfx.buff(true); }
    this.tag(c, c.tier === 1 ? RARITY_NAME[c.pull.rarity] : '', k);
    await wait(c.tier === 1 ? 520 : 300);
    await this.toTray(c);
  }

  async revealHit(c) {
    const { k, cx, cy, W, H } = this.size(), col = TIER_COL[Math.min(c.tier, 3)];
    tween(this.dim, { alpha: 0.86 }, 400);
    for (const o of this.cards) if (o !== c && o.faceUp) { tween(o, { alpha: 0 }, 250); if (o.badge) tween(o.badge, { alpha: 0 }, 250); }
    await Promise.all([tween(c, { x: cx, y: cy, rotation: 0 }, 300, 'outCubic'), tween(c.scale, { x: k * 1.1, y: k * 1.1 }, 300, 'outCubic')]);
    // charge: light gathers into the card and it trembles
    sfx.charge(c.tier); c.glow.tint = col; c.glow.rainbow = c.tier >= 3;
    const n = c.tier >= 3 ? 46 : 30, R = Math.max(W, H) * 0.45;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = new PIXI.Sprite(i % 3 ? this.T.dot : this.T.spark); s.anchor.set(0.5); s.blendMode = 'add';
      s.tint = c.tier >= 3 ? hsv(Math.random()) : i % 2 ? col : 0xffffff; s.scale.set((0.25 + Math.random() * 0.45) * k * 1.3); s.alpha = 0; this.fx.addChild(s);
      this.parts.push({ s, x0: cx + Math.cos(a) * R * (0.7 + Math.random() * 0.5), y0: cy + Math.sin(a) * R * (0.7 + Math.random() * 0.5), tx: cx, ty: cy, t: -Math.random() * 500, dur: 650 });
    }
    tween(c.glow, { alpha: 1 }, 900, 'inQuad');
    const t0 = performance.now();
    await tween({ v: 0 }, { v: 1 }, 1000, 'linear', 0, e => { if (!c.destroyed) { c.rotation = Math.sin((performance.now() - t0) / 22) * 0.035 * e; c.scale.set(k * (1.1 + e * 0.06)); } });
    c.rotation = 0;
    // burst
    this.flashScreen(0xffffff, 1, 520); this.shake(c.tier >= 3 ? 14 : 9);
    (c.tier >= 3 ? sfx.fanfare : sfx.hit)(c.tier);
    const rays = new PIXI.Sprite(this.T.rays); rays.anchor.set(0.5); rays.blendMode = 'add'; rays.x = cx; rays.y = cy; rays.tint = col; rays.rainbow = c.tier >= 3; rays.spin = 0.00035;
    rays.scale.set(Math.max(W, H) / 330); rays.alpha = 0; this.raysL.addChild(rays); c.rays = rays; tween(rays, { alpha: 0.85 }, 300);
    await this.flip(c, 90);
    burst(this.fx, this.T.spark, cx, cy, c.tier >= 3 ? 90 : 55, { colors: c.tier >= 3 ? [0xff7ab6, 0xffcf5a, 0x7dffb0, 0x6fd3ff, 0xb98cff] : [col, 0xffffff], v: c.tier >= 3 ? 12 : 9, g: 0.06, life: 1500, size: 1.3, add: true, unit: k * 3 });
    this.ring(cx, cy, col, 4.5, k);
    await tween(c.scale, { x: k * 1.06, y: k * 1.06 }, 260, 'outBack');
    tween(c.glow, { alpha: 0.6 }, 400);
    this.title(c, k * 1.06);
    this.bar(`<span class="pbhint">${esc(RARITY_NAME[c.pull.rarity])}${c.isNew ? ' · New to your collection' : ''}</span><button data-a="skip" class="alt">Skip${this.left > 0 ? ' all' : ''}</button>`);
    // stay up until tapped
    await new Promise(res => { this.holdRes = res; });
    this.holdRes = null;
    if (c.titleT) { tween(c.titleT, { alpha: 0 }, 200).then(() => c.titleT && c.titleT.destroy()); }
    tween(rays, { alpha: 0 }, 300).then(() => { rays.destroy(); c.rays = null; });
    tween(this.dim, { alpha: 0.55 }, 400);
    for (const o of this.cards) if (o !== c && o.faceUp) { tween(o, { alpha: 1 }, 250); if (o.badge) tween(o.badge, { alpha: 1 }, 250); }
    this.bar(`<span class="pbhint">Tap to reveal</span><button data-a="skip" class="alt">Skip${this.left > 0 ? ' all' : ''}</button>`);
    await this.toTray(c);
  }

  async toTray(c) {
    const i = this.cards.indexOf(c), s = this.slot(i);
    if (c.tagT) tween(c.tagT, { alpha: 0 }, 150).then(() => c.tagT && c.tagT.destroy());
    await Promise.all([tween(c, { x: s.x, y: s.y, rotation: 0 }, 320, 'outCubic'), tween(c.scale, { x: s.k, y: s.k }, 320, 'outCubic')]);
    if (c.isNew) this.newBadge(c, s);
    this.revealed++;
    if (this.revealed >= this.cards.length) { await wait(250); this.showResults(); }
  }

  // name of a big pull, over the card
  title(c, k) {
    const { W } = this.size(), name = RARITY_NAME[c.pull.rarity], sz = Math.round(Math.max(24, Math.min(64, CW * k * 0.2, W * 0.085)));
    const t = new PIXI.Container();
    const txt = new PIXI.Text({ text: name, style: { fontFamily: FONT, fontWeight: '800', fontSize: sz, fill: c.tier >= 3 ? 0xffffff : 0xfff3c4, stroke: { color: 0x2a1250, width: Math.round(sz * 0.18), join: 'round' }, dropShadow: { color: c.tier >= 3 ? 0xff5fae : 0xc98a00, blur: 10, distance: 0, alpha: 0.9 }, align: 'center', wordWrap: true, wordWrapWidth: W * 0.92 } });
    txt.anchor.set(0.5, 0); t.addChild(txt);
    if (c.isNew) {
      const nb = new PIXI.Text({ text: 'New!', style: { fontFamily: FONT, fontWeight: '800', fontSize: Math.round(sz * 0.55), fill: 0xffffff, stroke: { color: 0x1f8a55, width: 6, join: 'round' } } });
      nb.anchor.set(0.5, 0); nb.y = txt.height - sz * 0.1; t.addChild(nb);
    }
    const { cx, cy } = this.size(); t.x = cx; t.y = cy + CH * k / 2 + sz * 0.2;
    t.scale.set(0.4); t.alpha = 0; this.fx.addChild(t); c.titleT = t;
    tween(t, { alpha: 1 }, 200); tween(t.scale, { x: 1, y: 1 }, 380, 'outBack');
  }
  tag(c, text, k) {
    if (!text) return;
    const t = new PIXI.Text({ text, style: { fontFamily: FONT, fontWeight: '800', fontSize: Math.round(Math.max(16, CW * k * 0.11)), fill: 0xffffff, stroke: { color: 0x2a1250, width: 5, join: 'round' } } });
    t.anchor.set(0.5, 0); t.x = c.x; t.y = c.y + CH * k / 2 + 8; t.alpha = 0; this.fx.addChild(t); tween(t, { alpha: 1 }, 150); c.tagT = t;
  }
  newBadge(c, s) {
    const t = new PIXI.Text({ text: 'New', style: { fontFamily: FONT, fontWeight: '800', fontSize: Math.round(Math.max(12, CW * s.k * 0.17)), fill: 0xffffff, stroke: { color: 0x1f8a55, width: 4, join: 'round' } } });
    t.anchor.set(0.5); t.x = s.x; t.y = s.y - CH * s.k / 2 - 4; t.scale.set(0.3); this.fx.addChild(t); c.badge = t; tween(t.scale, { x: 1, y: 1 }, 300, 'outBack');
  }
  ring(x, y, col, size, k) {
    const s = new PIXI.Sprite(this.T.ring); s.anchor.set(0.5); s.blendMode = 'add'; s.tint = col; s.x = x; s.y = y;
    const kk = (CW * k) / 128; s.scale.set(kk * 0.25); this.fx.addChild(s);
    tween(s.scale, { x: kk * size, y: kk * size }, 560, 'outCubic'); tween(s, { alpha: 0 }, 560, 'inQuad').then(() => s.destroy());
  }
  flashScreen(col, a, dur) {
    const { W, H } = this.size(); this.flash.clear().rect(0, 0, W, H).fill(col); this.flash.alpha = anim.reduced ? 0 : a;
    tween(this.flash, { alpha: 0 }, dur, 'inQuad');
  }
  shake(a) { this.shakeA = Math.max(this.shakeA || 0, anim.reduced ? 0 : a); }

  tick(raw) {
    if (!this.layer.visible) return;
    this.time += raw / 1000;
    if (this.shakeA > 0.3) { this.stage.x = (Math.random() - 0.5) * this.shakeA * 2; this.stage.y = (Math.random() - 0.5) * this.shakeA * 2; this.shakeA *= Math.pow(0.86, raw / 16.7); } else { this.stage.x = this.stage.y = 0; this.shakeA = 0; }
    const pk = this.pack;
    if (pk && pk.ready && this.phase === 'pack') { pk.rotation = Math.sin(this.time * 2) * 0.03; pk.aura.alpha = (0.35 + this.best * 0.12) * (0.75 + 0.25 * Math.sin(this.time * 4)); }
    if (pk && pk.aura.rainbow) pk.aura.tint = hsv(this.time * 0.6);
    for (const r of this.raysL.children) { if (r.rainbow) r.tint = hsv(this.time * 0.5); if (r.spin) r.rotation += raw * r.spin; }
    for (const c of this.cards) {
      if (c.destroyed) continue;
      if (c.glow.rainbow) c.glow.tint = hsv(this.time * 0.7);
      if (c.holo && c.holo.visible) { c.holo.tilePosition.x = (this.time * 70) % 400; c.holo.tilePosition.y = this.time * 20; }
    }
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i]; p.t += raw; if (p.s.destroyed) { this.parts.splice(i, 1); continue; }
      if (p.t < 0) continue; const f = Math.min(1, p.t / p.dur), e = f * f;
      p.s.x = p.x0 + (p.tx - p.x0) * e; p.s.y = p.y0 + (p.ty - p.y0) * e; p.s.alpha = Math.min(1, f * 3) * (1 - f * 0.4);
      if (f >= 1) { p.s.destroy(); this.parts.splice(i, 1); }
    }
  }

  /* ---------- results ---------- */
  showResults(all = false) {
    this.phase = 'results'; this.layer.removeAllListeners(); this.layer.cursor = 'default';
    $('packbar').hidden = true;
    const list = all ? [...this.session].sort((a, b) => b.tier - a.tier || RANKS.indexOf(a.rarity) - RANKS.indexOf(b.rarity)) : this.pulls;
    const packsOpened = this.session.length / 5, jOn = Journey.isOn(), tix = Journey.tickets();
    const canMore = !jOn || tix >= 1, newN = list.filter(p => p.isNew).length;
    const el = $('packres');
    el.innerHTML = `<div class="prsheet"><header><h2>${all && packsOpened > 1 ? `${packsOpened} packs opened` : 'Pack results'}</h2><p>${esc(this.product.name)} · ${newN ? `${newN} new card${newN === 1 ? '' : 's'} for your collection` : 'No new cards this time'}</p></header>
      <div class="prgrid${list.length > 5 ? ' many' : ''}">${list.map(p => `<button class="prc t${p.tier}" data-card="${esc(p.id)}" data-num="${esc(p.num)}" style="--rc:${RARITY_COLOR[p.rarity]}" aria-label="${esc(this.db.get(p.id)?.name || p.id)}, ${esc(RARITY_NAME[p.rarity])}${p.isNew ? ', new' : ''}">${this.cardImg(p)}${p.isNew ? '<span class="prnew">New</span>' : ''}<span class="prr">${esc(RARITY_NAME[p.rarity])}</span></button>`).join('')}</div>
      <div class="practs">${this.left > 0 ? `<button class="go" data-a="next">Open next pack <small>${this.left} left</small></button><button class="alt" data-a="skip">Open the rest at once</button>` : canMore ? `<button class="go" data-a="more">Open another</button>` : ''}<button class="alt" data-a="done">Back to packs</button></div></div>`;
    this.fixImgs(el); el.hidden = false;
    el.querySelector('.practs button').focus({ preventScroll: true }); el.querySelector('.prsheet').scrollTop = 0;
    // the cards on the canvas fade behind the results
    tween(this.dim, { alpha: 0.75 }, 300);
  }

  async onBar(a) {
    if (a === 'skip') this.skipAll();
    else if (a === 'next') await this.nextPack();
    else if (a === 'more') { this.left = 1; this.total = this.session.length / 5 + 1; await this.nextPack(); }
    else if (a === 'done') this.close();
  }

  // skip: finish this pack and open every pack left, straight to the results
  skipAll() {
    if (this.holdRes) this.holdRes();
    for (const c of this.cards) killTweens(c);
    this.clearCards();
    if (this.pack) { this.pack.destroy({ children: true }); this.pack = null; }
    while (this.left > 0) { if (!this.roll()) { this.left = 0; break; } }
    this.raysL.removeChildren().forEach(r => r.destroy());
    this.showResults(true);
  }

  clearCards() {
    for (const c of this.cards) { killTweens(c); killTweens(c.inner); if (c.rays) c.rays.destroy(); for (const t of [c.titleT, c.tagT, c.badge]) if (t && !t.destroyed) t.destroy(); c.destroy({ children: true }); }
    this.cards = []; this.fx.removeChildren().forEach(c => c.destroy()); this.parts = [];
    this.raysL.removeChildren().forEach(r => r.destroy());
  }

  bar(html) { $('packbar').innerHTML = html; $('packbar').hidden = false; }

  close() {
    if (this.holdRes) this.holdRes();
    this.clearCards(); if (this.pack) { this.pack.destroy({ children: true }); this.pack = null; }
    this.layer.removeAllListeners(); this.layer.eventMode = 'none'; this.layer.visible = false; this.phase = null;
    $('packbar').hidden = true; $('packres').hidden = true; anim.speed = 1;
    this.o.setBoardVisible(true);
    this.showPicker();
    // land on the set that was just opened
    const i = this.sets.findIndex(p => p.set === this.set); if (i >= 0 && i !== this.idx) this.render(i);
  }
}

// results sheet buttons and card details
document.addEventListener('click', e => {
  const r = e.target.closest('#packres'); if (!r || !PackScreen.inst) return;
  const b = e.target.closest('button[data-a]'); if (b) { PackScreen.inst.onBar(b.dataset.a); return; }
  const c = e.target.closest('[data-card]'); if (c && PackScreen.inst.o.details) { const s = PackScreen.inst; const pull = s.session.find(x => x.num === c.dataset.num); s.o.details(s.db.get(c.dataset.card), pull && CONFIG.useCardImages && pull.img ? pull.img : undefined); }
});
