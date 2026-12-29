// Packs: gacha-style banners (one per set) and the pack opening.
// The banners are HTML; the opening is drawn with Pixi on the game canvas. Pulls go to your collection.
import { tween, wait, killTweens, burst, anim } from './fx.js?v=my8t918k';
import { artCanvas, faceCanvas, W as CW, H as CH } from './cardart.js?v=my8t918k';
import { sfx } from './sfx.js?v=my8t918k';
import { CONFIG } from '../config.js?v=my8t918k';
import { pickStarter } from './starterpick.js?v=my8t918k';
import * as Journey from '../journey.js?v=my8t918k';
import { PRODUCTS, TIER, RARITY_NAME, RARITY_COLOR, RANKS, openPack, pullRates, loadCollection, addPulls, ownedById, openBox, boxSize } from '../packs.js?v=my8t918k';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = n => '#' + n.toString(16).padStart(6, '0');
const FONT = "'Baloo 2', Nunito, system-ui, sans-serif";
const hsv = (h, s = 0.6, v = 1) => { const f = n => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return (Math.round(f(5) * 255) << 16) | (Math.round(f(3) * 255) << 8) | Math.round(f(1) * 255); };
const BG = f => `assets/menu/${f}`;
const ARROW = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const TICKET = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z" fill="currentColor"/></svg>';
const GRID = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/></svg>';

// Every rarity's look follows its name: ruby red, emerald green, sapphire blue, gold, silver, colorful = rainbow.
const BASE = r => String(r).replace('※', '');
const RCOL = { C: 0xe9e0ff, U: 0xd2e4ff, SPR: 0x3f82ff, ER: 0x22d07f, SR: 0xdfe7f3, GR: 0xffc531, CR: null, RR: 0xff2848 };
const SHAPE = { C: 'dot', U: 'dot', SPR: 'gem', ER: 'gem', RR: 'gem', SR: 'spark', GR: 'ribbon', CR: 'confetti' };
const rcol = (r, t = 0, i = 0) => RCOL[BASE(r)] ?? hsv((t * 0.5 + i * 0.13) % 1, 0.65);

const DEV = (() => { try { const q = new URLSearchParams(location.search).get('dev'); if (q === '1') localStorage.setItem('ponytcg.dev', '1'); if (q === '0') localStorage.removeItem('ponytcg.dev'); return localStorage.getItem('ponytcg.dev') === '1'; } catch (e) { return false; } })();

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), c); return PIXI.Texture.from(c); }
function loadImg(src, cors) { return new Promise(res => { const im = new Image(); if (cors) im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => res(null); im.src = src; }); }

export class PackScreen {
  constructor(app, opts) {
    PackScreen.inst = this;
    this.app = app; this.o = opts; this.db = opts.db; this.pools = opts.pools;
    this.sets = PRODUCTS.filter(p => this.pools[p.set]);
    this.idx = 0; this.tex = new Map(); this.time = 0; this.cards = []; this.parts = []; this.rain = [];
    this.layer = new PIXI.Container(); this.layer.visible = false; app.stage.addChild(this.layer);
    this.bgL = new PIXI.Container(); this.dim = new PIXI.Graphics(); this.wash = new PIXI.Graphics(); this.motes = new PIXI.Container(); this.raysL = new PIXI.Container();
    this.stage = new PIXI.Container(); this.backFx = new PIXI.Container(); this.cardsL = new PIXI.Container(); this.fx = new PIXI.Container(); this.flash = new PIXI.Graphics();
    this.stage.addChild(this.raysL, this.backFx, this.cardsL, this.fx);
    this.layer.addChild(this.bgL, this.dim, this.wash, this.motes, this.stage, this.flash);
    this.wash.alpha = 0;
    const star = (x, cx, cy, r, k = 0.12) => { x.beginPath(); x.moveTo(cx, cy - r); x.quadraticCurveTo(cx + r * k, cy - r * k, cx + r, cy); x.quadraticCurveTo(cx + r * k, cy + r * k, cx, cy + r); x.quadraticCurveTo(cx - r * k, cy + r * k, cx - r, cy); x.quadraticCurveTo(cx - r * k, cy - r * k, cx, cy - r); x.fill(); };
    this.T = {
      glow: canvasTex(380, 500, x => { x.shadowColor = '#fff'; x.shadowBlur = 40; x.beginPath(); x.roundRect(40, 40, 300, 420, 26); x.fillStyle = '#fff'; x.fill(); x.fill(); }),
      spark: canvasTex(64, 64, x => { x.fillStyle = '#fff'; star(x, 32, 32, 32); }),
      dot: canvasTex(64, 64, x => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }),
      gem: canvasTex(48, 64, x => { x.fillStyle = '#fff'; x.beginPath(); x.moveTo(24, 0); x.lineTo(46, 22); x.lineTo(24, 64); x.lineTo(2, 22); x.closePath(); x.fill(); x.fillStyle = 'rgba(0,0,0,.18)'; x.beginPath(); x.moveTo(24, 0); x.lineTo(46, 22); x.lineTo(24, 64); x.closePath(); x.fill(); x.fillStyle = 'rgba(255,255,255,.9)'; x.beginPath(); x.moveTo(12, 20); x.lineTo(24, 8); x.lineTo(20, 26); x.closePath(); x.fill(); }),
      coin: canvasTex(48, 48, x => { x.fillStyle = '#fff'; x.beginPath(); x.arc(24, 24, 22, 0, 7); x.fill(); x.strokeStyle = 'rgba(0,0,0,.25)'; x.lineWidth = 4; x.beginPath(); x.arc(24, 24, 15, 0, 7); x.stroke(); x.fillStyle = 'rgba(255,255,255,.95)'; x.beginPath(); x.ellipse(17, 15, 5, 3, -0.6, 0, 7); x.fill(); }),
      // a curly ribbon strip, lighter on one edge; it twists as it falls
      ribbon: canvasTex(40, 120, x => { const band = (off, col) => { x.strokeStyle = col; x.lineWidth = 9; x.lineCap = 'round'; x.beginPath(); for (let y = 6; y <= 114; y += 2) { const xx = 20 + Math.sin(y / 15) * 11 + off; y === 6 ? x.moveTo(xx, y) : x.lineTo(xx, y); } x.stroke(); };
        band(0, '#fff'); x.globalAlpha = 0.35; band(-2.5, '#000'); x.globalAlpha = 1; band(1.5, '#fff'); x.globalAlpha = 0.8; x.lineWidth = 2; x.strokeStyle = '#fff'; x.beginPath(); for (let y = 6; y <= 114; y += 2) { const xx = 22 + Math.sin(y / 15) * 11; y === 6 ? x.moveTo(xx, y) : x.lineTo(xx, y); } x.stroke(); }),
      // a little golden horseshoe, with nail holes and a shine
      shoe: canvasTex(56, 60, x => { x.lineCap = 'round'; x.strokeStyle = '#fff'; x.lineWidth = 13; x.beginPath(); x.arc(28, 26, 18, Math.PI * 0.95, Math.PI * 2.05); x.lineTo(46, 52); x.moveTo(10, 26); x.lineTo(10, 52); x.stroke();
        x.fillStyle = 'rgba(0,0,0,.3)'; for (const [hx, hy] of [[10, 34], [10, 45], [46, 34], [46, 45], [15, 15], [41, 15]]) { x.beginPath(); x.arc(hx, hy, 1.8, 0, 7); x.fill(); }
        x.strokeStyle = 'rgba(255,255,255,.95)'; x.lineWidth = 3; x.beginPath(); x.arc(28, 26, 22, Math.PI * 1.15, Math.PI * 1.55); x.stroke(); }),
      confetti: canvasTex(16, 28, x => { x.fillStyle = '#fff'; x.fillRect(0, 0, 16, 28); }),
      ring: canvasTex(256, 256, x => { x.shadowColor = '#fff'; x.shadowBlur = 18; x.strokeStyle = '#fff'; x.lineWidth = 10; x.beginPath(); x.arc(128, 128, 100, 0, 7); x.stroke(); }),
      rays: canvasTex(512, 512, x => { const g = x.createRadialGradient(256, 256, 20, 256, 256, 256); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; x.beginPath(); x.moveTo(256, 256); x.arc(256, 256, 256, a, a + Math.PI / 26); x.closePath(); x.fill(); } }),
      rays2: canvasTex(512, 512, x => { const g = x.createRadialGradient(256, 256, 10, 256, 256, 256); g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; x.beginPath(); x.moveTo(256, 256); x.arc(256, 256, 256, a, a + Math.PI / 90); x.closePath(); x.fill(); } }),
      beam: canvasTex(128, 512, x => { const g = x.createLinearGradient(0, 0, 128, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 512); const v = x.createLinearGradient(0, 0, 0, 512); v.addColorStop(0, 'rgba(0,0,0,1)'); v.addColorStop(0.5, 'rgba(0,0,0,0)'); x.globalCompositeOperation = 'destination-out'; x.fillStyle = v; x.fillRect(0, 0, 128, 512); }),
      soft: canvasTex(256, 256, x => { const g = x.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(0.5, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); }),
      vignette: canvasTex(512, 512, x => { const g = x.createRadialGradient(256, 256, 120, 256, 256, 362); g.addColorStop(0, 'rgba(20,8,40,0)'); g.addColorStop(1, 'rgba(20,8,40,.85)'); x.fillStyle = g; x.fillRect(0, 0, 512, 512); }),
      rainbow: canvasTex(256, 64, x => { const g = x.createLinearGradient(0, 0, 256, 0); [[0, 'rgba(255,255,255,0)'], [0.18, 'rgba(255,120,200,.9)'], [0.34, 'rgba(255,230,120,.9)'], [0.5, 'rgba(120,255,200,.9)'], [0.66, 'rgba(120,200,255,.9)'], [0.82, 'rgba(200,140,255,.9)'], [1, 'rgba(255,255,255,0)']].forEach(s => g.addColorStop(...s)); x.fillStyle = g; x.fillRect(0, 0, 256, 64); }),
      back: PIXI.Texture.from(opts.backCanvas()),
    };
    loadImg('assets/backs/main.webp').then(im => { if (im) this.T.back = PIXI.Texture.from(im); });
    this.packImgs = Promise.all([loadImg('assets/packs/logo.webp'), loadImg('assets/packs/kayou.webp')]);
    app.ticker.add(t => this.tick(Math.min(t.deltaMS, 50)));
    addEventListener('resize', () => { if (this.layer.visible) this.drawBackdrop(); });
    $('packbar').addEventListener('click', e => { const b = e.target.closest('button'); if (b) this.onBar(b.dataset.a); });
    addEventListener('keydown', e => {
      if ($('packs').hidden || document.body.dataset.screen !== 'packs') return;
      for (const id of ['packRates', 'packList', 'packDev']) if (!$(id).hidden) { if (e.key === 'Escape') this.closeModal(id); return; }
      if (!$('info').hidden) return;
      if (e.key === 'ArrowLeft') this.go(-1); else if (e.key === 'ArrowRight') this.go(1);
    });
  }

  /* =================== banners =================== */
  // the four cards a banner shows off: the rarest printing first, then one from each of the next big rarities
  setInfo(p) {
    const pool = this.pools[p.set], ids = new Set(Object.values(pool).flat().map(x => x.id));
    const byR = r => pool[r] || [], tops = [], used = new Set();
    for (let round = 0; tops.length < 4 && round < 3; round++) for (const r of RANKS.slice(0, 8)) {
      if (tops.length >= 4) break;
      const x = byR(r).find(c => !used.has(c.num) && !tops.some(h => h.id === c.id));
      if (x && (round > 0 || !tops.some(h => h.rarity === r))) { tops.push({ ...x, rarity: r }); used.add(x.num); }
    }
    if (!tops.length) tops.push({ ...byR('C')[0], rarity: 'C' });
    return { pool, ids, hero: tops[0], tops };
  }
  cardImg(pull, cls = '') {
    const d = this.db.get(pull.id);
    const src = CONFIG.useCardImages && pull.img ? pull.img : faceCanvas(d).toDataURL('image/webp', 0.8);
    return `<img class="${cls}" alt="${esc(d ? d.name : pull.id)}" data-fid="${esc(pull.id)}" src="${esc(src)}" decoding="async">`;
  }
  fixImgs(root) {
    for (const im of root.querySelectorAll('img[data-fid]')) if (!im.dataset.fb) { im.dataset.fb = 1; const fb = () => { im.onerror = null; const d = this.db.get(im.dataset.fid); if (d) im.src = faceCanvas(d).toDataURL('image/webp', 0.8); }; im.onerror = fb; if (im.complete && !im.naturalWidth && !im.src.startsWith('data:')) fb(); }
  }
  odds(set, r) {
    const x = pullRates(this.pools, set).find(v => v.rarity === r); if (!x) return '';
    const n = 1 / x.pack; return n >= 1.5 ? `about 1 in ${n >= 20 ? Math.round(n / 5) * 5 : Math.round(n)} packs` : `${Math.round(x.pack * 100)}% of packs`;
  }

  showPicker() {
    document.body.dataset.screen = 'packs';
    const el = $('packs'); el.hidden = false; el.className = 'gacha';
    if (!el.dataset.built) {
      el.dataset.built = 1;
      el.innerHTML = `<div class="gbg"><div class="gbgimg a"></div><div class="gbgimg b"></div><canvas class="gfx" aria-hidden="true"></canvas></div>
        <header class="gtop"><button class="gback" data-g="back">${ARROW(-1)}Back</button><h2>Packs</h2>
          <div class="gtopr"><span class="gtix" id="gTix" hidden></span><button class="gpill" data-g="list">${GRID}<span>All sets</span></button><button class="gpill gcol" data-g="collection">My collection</button></div></header>
        <main class="gstage" id="gStage" aria-live="polite"></main>
        <button class="garrow l" data-g="prev" aria-label="Previous set">${ARROW(-1)}</button><button class="garrow r" data-g="next" aria-label="Next set">${ARROW(1)}</button>
        <footer class="gfoot"><button class="gpill" data-g="rates"><span class="wide">Card list &amp; pull rates</span><span class="narrow">Cards &amp; rates</span></button><div class="gdots" id="gDots" role="tablist" aria-label="Sets"></div><div class="gpulls" id="gPulls"></div></footer>
        <div id="packRates" class="gmodal" hidden role="dialog" aria-modal="true" aria-labelledby="gRatesTitle"></div>
        <div id="packList" class="gmodal" hidden role="dialog" aria-modal="true" aria-labelledby="gListTitle"></div>
        <div id="packDev" class="gmodal" hidden role="dialog" aria-modal="true" aria-labelledby="gDevTitle"></div>`;
      if (DEV) el.querySelector('.gtopr').insertAdjacentHTML('afterbegin', '<button class="gpill gdev" data-g="dev">Dev: test pulls</button>');
      el.addEventListener('click', e => this.onClick(e));
      const st = el.querySelector('.gstage');
      this.bindSwipe(st);
      this.fxCanvas = el.querySelector('.gfx'); this.bgFlip = false; this.amb = []; this.twk = [];
    }
    this.render(this.idx || 0);
    this.startAmbient();
    clearInterval(this.heroTimer);
    if (!anim.reduced) this.heroTimer = setInterval(() => { if (!document.querySelector('#packs .gheroWrap:hover, #packs .ghits:hover, #packs .gheroWrap:focus-within, #packs .ghits:focus-within') && !$('packs').hidden && $('packRates').hidden && $('packList').hidden && $('packDev').hidden && !document.hidden) this.feature(this.heroAt + 1); }, 4800);
  }

  async onClick(e) {
    const b = e.target.closest('[data-g]');
    if (!b) {
      const t = e.target.closest('.ghit'); if (t) { const i = +t.dataset.i; if (i === this.heroAt) this.details(t.dataset.card, t.dataset.num); else this.feature(i, true); return; }
      const card = e.target.closest('[data-card]'); if (card) this.details(card.dataset.card, card.dataset.num); return;
    }
    const a = b.dataset.g;
    if (a === 'back') { this.hide(); this.o.onClose(); }
    else if (a === 'collection') { this.hide(); this.o.onCollection(); }
    else if (a === 'prev') this.go(-1);
    else if (a === 'next') this.go(1);
    else if (a === 'dot') this.go(+b.dataset.i - this.idx);
    else if (a === 'rates') this.openRates();
    else if (a === 'list') this.openList();
    else if (a === 'dev') this.openDev();
    else if (a === 'devpull') { const f = { rarity: b.dataset.r, save: $('devSave').checked, isNew: $('devNew').checked }; this.closeModal('packDev'); this.hide(); this.run(this.sets[this.idx].set, 1, f); }
    else if (a === 'pick') { this.closeModal('packList'); const i = +b.dataset.i; if (i !== this.idx) this.render(i, i > this.idx ? 1 : -1); }
    else if (a === 'close') this.closeModal(b.closest('.gmodal').id);
    else if (a === 'rtab') this.ratesTab(b.dataset.t);
    else if (a === 'open') { const n = +b.dataset.n; if (b.disabled) return; this.hide(); this.run(this.sets[this.idx].set, n); }
    else if (a === 'box') {
      if (b.disabled) return; const set = this.sets[this.idx].set, n = boxSize(set);
      if (set === 'SD01') {   // a starter deck: choose which one; in Journey its cards join your collection, and its 3 packs open
        const j = Journey.isOn(), starters = (this.o.starters || []).filter(d => /^sd01/.test(d.id));
        const id = await pickStarter({ starters, db: this.db, img: this.o.starterImg, title: 'Choose a starter deck',
          note: j ? `Costs ${n} pack tickets. You get another copy of the deck's 50 cards and its scene in your Journey collection, and its ${n} booster packs open next.` : `Its ${n} booster packs open next. (With Journey on, you'd also get another copy of the deck's cards.)`,
          owned: j ? Object.fromEntries(starters.map(d => [d.id, 1 + (Journey.starterBuys()[d.id] || 0)])) : {}, confirm: j ? `Get it · ${n} tickets` : 'Open its packs' });
        if (!id) return;
        if (j) { if (!Journey.spend(n)) return; Journey.buyStarter(id); this.o.toast(`Another ${(starters.find(d => d.id === id) || {}).name || 'starter deck'} added to your Journey collection.`); }
        this.hide(); this.run(set, n, null, openBox(this.pools, set)); return;
      }
      if (Journey.isOn() && !Journey.spend(n)) return; this.hide(); this.run(set, n, null, openBox(this.pools, set));
    }
  }
  details(id, num) {
    const d = this.db.get(id); if (!d || !this.o.details) return;
    const pool = this.pools[this.sets[this.idx].set], all = RANKS.flatMap(r => pool[r] || []), pull = all.find(x => x.num === num), list = all.map(x => x.num), at = list.indexOf(num);
    this.o.details(d, pull && CONFIG.useCardImages && pull.img ? pull.img : undefined, at < 0 ? null : { list, at, open: n => this.details((all.find(x => x.num === n) || {}).id, n) });
  }
  hide() { $('packs').hidden = true; this.stopAmbient(); clearInterval(this.heroTimer); }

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
    const { ids, tops } = this.setInfo(p); this.tops = tops; this.heroAt = 0;
    const col = loadCollection(), owned = ownedById(col), have = [...ids].filter(id => owned[id]).length;
    const layers = el.querySelectorAll('.gbgimg'), next = layers[this.bgFlip ? 0 : 1], prev = layers[this.bgFlip ? 1 : 0];
    if (!dir) { prev.style.backgroundImage = `url("${BG(p.bg)}")`; prev.style.filter = p.filter || ''; prev.classList.add('on'); next.classList.remove('on'); }
    else { next.style.backgroundImage = `url("${BG(p.bg)}")`; next.style.filter = p.filter || ''; next.classList.add('on'); prev.classList.remove('on'); this.bgFlip = !this.bgFlip; }
    el.style.setProperty('--sa', hex(p.color[0])); el.style.setProperty('--sb', hex(p.color[1]));
    const hero = tops[0], heroD = this.db.get(hero.id);
    $('gStage').innerHTML = `<div class="gslide ${dir > 0 ? 'fromr' : dir < 0 ? 'froml' : ''}">
      <div class="gheroWrap"><button class="ghero" id="gHero" data-card="${esc(hero.id)}" data-num="${esc(hero.num)}" style="--rc:${RARITY_COLOR[hero.rarity]}" aria-label="Featured: ${esc(heroD ? heroD.name : '')}, ${esc(RARITY_NAME[hero.rarity] || '')}. Show details">${this.cardImg(hero)}<span class="shine" aria-hidden="true"></span></button>
        <span class="gherotag" id="gHeroTag" style="--rc:${RARITY_COLOR[hero.rarity]}">${esc(RARITY_NAME[hero.rarity])}</span></div>
      <div class="ginfo">
        <span class="gcode">${esc(p.set)} · Booster pack</span>
        <h1 class="gname">${esc(p.name)}</h1>
        <p class="gsub">5 cards a pack · ${have} of ${ids.size} cards collected · ${col.opened[p.set] || 0} opened</p>
        <div class="gprog" role="progressbar" aria-label="Cards collected" aria-valuemin="0" aria-valuemax="${ids.size}" aria-valuenow="${have}"><i style="width:${(have / ids.size) * 100}%"></i></div>
        <section class="ghits" aria-label="Top pulls">
          <h3>Top pulls</h3>
          <div class="ghitrow">${tops.map((h, k) => `<button class="ghit${k ? '' : ' on'}" data-i="${k}" data-card="${esc(h.id)}" data-num="${esc(h.num)}" style="--rc:${RARITY_COLOR[h.rarity]}" aria-pressed="${!k}" aria-label="${esc(this.db.get(h.id)?.name || '')}, ${esc(RARITY_NAME[h.rarity])}, ${esc(this.odds(p.set, h.rarity))}">${this.cardImg(h)}<b>${esc(RARITY_NAME[h.rarity])}</b><small>${esc(this.odds(p.set, h.rarity))}</small></button>`).join('')}</div>
        </section>
      </div></div>`;
    this.fixImgs($('gStage'));
    $('gDots').innerHTML = this.sets.map((s, k) => `<button data-g="dot" data-i="${k}" role="tab" aria-selected="${k === i}" aria-label="${esc(s.name)}" class="${k === i ? 'on' : ''}"></button>`).join('');
    const jOn = Journey.isOn(), tix = Journey.tickets(), many = jOn ? Math.min(10, tix) : 10;
    $('gTix').hidden = !jOn; $('gTix').innerHTML = `${TICKET}${tix} pack ticket${tix === 1 ? '' : 's'}`;
    $('gPulls').innerHTML = `<button class="gopen one" data-g="open" data-n="1" ${jOn && tix < 1 ? 'disabled' : ''}><b>Open 1</b><small>${jOn ? '1 ticket' : '5 cards'}</small></button>
      <button class="gopen ten" data-g="open" data-n="${Math.max(many, 2)}" ${jOn && tix < 2 ? 'disabled' : ''}><b>Open ${Math.max(many, 2)}</b><small>${jOn ? `${Math.max(many, 2)} tickets` : '50 cards'}</small></button>
      <button class="gopen box" data-g="box" ${jOn && tix < boxSize(p.set) ? 'disabled' : ''} title="${p.set === 'SD01' ? "The 3 packs that come in one starter deck" : 'A sealed box of 20 packs, packed the way Kayou packs real boxes'}"><b>${p.set === 'SD01' ? 'Open a starter' : 'Open a box'}</b><small>${jOn ? `${boxSize(p.set)} tickets` : `${boxSize(p.set)} packs`}</small></button>`;
    if (jOn && tix < 1) $('gPulls').insertAdjacentHTML('afterbegin', '<p class="gnote">Win duels (1 pack vs the computer, 2 vs a player) or a daily challenge (3) to earn more.</p>');
    this.ambKind = p.fx;
    if (!$('packRates').hidden) this.openRates();
  }

  // swap the big featured card for another top pull: it spins round edge-on, changes, and lands with a sparkle
  async feature(i, now = false) {
    const tops = this.tops; if (!tops || tops.length < 2 || this.featuring) return;
    i = ((i % tops.length) + tops.length) % tops.length; if (i === this.heroAt) return;
    const h = tops[i], d = this.db.get(h.id), btn = $('gHero'); if (!btn) return;
    this.featuring = true; this.heroAt = i;
    for (const b of document.querySelectorAll('#packs .ghit')) { const on = +b.dataset.i === i; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    const tag = $('gHeroTag');
    if (!anim.reduced) { btn.classList.add('spin-out'); tag.classList.add('out'); await new Promise(r => setTimeout(r, now ? 180 : 260)); }
    btn.dataset.card = h.id; btn.dataset.num = h.num; btn.style.setProperty('--rc', RARITY_COLOR[h.rarity]);
    btn.setAttribute('aria-label', `Featured: ${d ? d.name : ''}, ${RARITY_NAME[h.rarity] || ''}. Show details`);
    const im = btn.querySelector('img'); im.dataset.fid = h.id; delete im.dataset.fb; im.src = CONFIG.useCardImages && h.img ? h.img : faceCanvas(d).toDataURL('image/webp', 0.8); this.fixImgs(btn);
    tag.textContent = RARITY_NAME[h.rarity]; tag.style.setProperty('--rc', RARITY_COLOR[h.rarity]);
    btn.classList.remove('spin-out'); tag.classList.remove('out');
    if (!anim.reduced) { btn.classList.add('spin-in'); this.heroBurst(h.rarity); await new Promise(r => setTimeout(r, 420)); btn.classList.remove('spin-in'); }
    this.featuring = false;
  }

  /* ---------- all sets, card list and pull rates ---------- */
  openList() {
    const m = $('packList'), col = loadCollection(), owned = ownedById(col);
    m.innerHTML = `<div class="gsheet glist"><header><div><h2 id="gListTitle">All sets</h2><p>${this.sets.length} booster sets</p></div><button class="gx" data-g="close" aria-label="Close">×</button></header>
      <div class="gsets">${this.sets.map((p, k) => { const { ids, hero } = this.setInfo(p), have = [...ids].filter(id => owned[id]).length;
        return `<button class="gset${k === this.idx ? ' on' : ''}" data-g="pick" data-i="${k}" style="--bg:url('${BG(p.bg)}');--bgf:${p.filter || 'none'};--sa:${hex(p.color[0])}" aria-current="${k === this.idx}">
          <span class="gsbg" aria-hidden="true"></span>${this.cardImg(hero, 'gsc')}<span class="gst"><small>${esc(p.set)}</small><b>${esc(p.name)}</b><em>${have} of ${ids.size} collected · ${col.opened[p.set] || 0} opened</em></span></button>`; }).join('')}</div></div>`;
    this.fixImgs(m); this.openModal('packList');
  }
  openRates(tab = this.rTab || 'list') {
    const p = this.sets[this.idx], m = $('packRates'), pool = this.pools[p.set], col = loadCollection();
    const rates = pullRates(this.pools, p.set);
    const pct = v => (v >= 0.1 ? Math.round(v * 100) + '%' : v >= 0.01 ? (v * 100).toFixed(1) + '%' : (v * 100).toFixed(2) + '%');
    const oneIn = v => (v < 0.5 ? `1 in ${v > 0.05 ? Math.round(1 / v) : Math.round(1 / v / 5) * 5}` : '');
    const list = RANKS.filter(r => pool[r] && pool[r].length).map(r => `<section><h4><span class="rdot" style="--rc:${RARITY_COLOR[r]}"></span>${esc(RARITY_NAME[r])} <small>${pool[r].length} card${pool[r].length === 1 ? '' : 's'}</small></h4>
      <div class="rgrid">${pool[r].map(x => { const n = (col.cards || {})[x.num] || 0, d = this.db.get(x.id); return `<button class="rc${n ? '' : ' missing'}" data-card="${esc(x.id)}" data-num="${esc(x.num)}" aria-label="${esc(d ? d.name : x.id)}, ${n ? 'you have ' + n : 'not collected yet'}">${this.cardImg(x)}${n ? `<span class="rn">×${n}</span>` : ''}<span class="rl">${esc(d ? d.name : x.id)}</span></button>`; }).join('')}</div></section>`).join('');
    m.innerHTML = `<div class="gsheet"><header><div><h2 id="gRatesTitle">${esc(p.name)}</h2><p>${esc(p.set)} · ${new Set(Object.values(pool).flat().map(x => x.id)).size} different cards</p></div><button class="gx" data-g="close" aria-label="Close">×</button></header>
      <div class="gtabs" role="tablist"><button role="tab" data-g="rtab" data-t="list" aria-selected="${tab === 'list'}">Card list</button><button role="tab" data-g="rtab" data-t="rates" aria-selected="${tab === 'rates'}">Pull rates</button></div>
      <div class="gtab" data-t="list" ${tab === 'list' ? '' : 'hidden'}><p class="rnote">Cards you haven't pulled yet are faded. Click a card for its details.</p>${list}</div>
      <div class="gtab" data-t="rates" ${tab === 'rates' ? '' : 'hidden'}>
        <table class="rtable"><thead><tr><th scope="col">Rarity</th><th scope="col">Packs with one</th><th scope="col">Each card</th></tr></thead><tbody>
        ${rates.map(x => `<tr><th scope="row"><span class="rdot" style="--rc:${RARITY_COLOR[x.rarity]}"></span>${esc(RARITY_NAME[x.rarity])}</th><td>${pct(x.pack)} <small>${oneIn(x.pack)}</small></td><td>${pct(x.perCard)}</td></tr>`).join('')}</tbody></table>
        <p class="rnote">Rates follow Kayou's published pack ratios for ${esc(p.name)}${['BP02', 'BP03', 'BP04'].includes(p.set) ? `. Kayou prints this set's pack make-up but not the odds for each rarity inside the hit slot, so those come from Fantasy Wonderland's published table${p.set === 'BP04' ? '; the Common slot that can hold a Present token treats each token as one more card in that slot' : ''}` : ''}. Every pack has 5 cards. The odds above are measured over 20,000 simulated packs.</p></div></div>`;
    this.fixImgs(m); this.rTab = tab;
    if (m.hidden) this.openModal('packRates');
  }
  // dev tool: open a pack whose best card is the rarity you pick (add ?dev=1 to the address to show it)
  openDev() {
    const p = this.sets[this.idx], pool = this.pools[p.set], m = $('packDev');
    const rs = RANKS.filter(r => pool[r] && pool[r].length);
    this.set = p.set;
    m.innerHTML = `<div class="gsheet gdevs"><header><div><h2 id="gDevTitle">Test pulls · ${esc(p.name)}</h2><p>Opens one pack with a card of the rarity you pick as its last card. Pack tickets aren't used.</p></div><button class="gx" data-g="close" aria-label="Close">×</button></header>
      <div class="gdevopts"><label><input type="checkbox" id="devNew" checked> Show it as new</label><label><input type="checkbox" id="devSave"> Add the pulls to my collection</label></div>
      <div class="gdevgrid">${rs.map(r => { const fx = this.power(r); return `<button class="gdevr" data-g="devpull" data-r="${esc(r)}" style="--rc:${RARITY_COLOR[r]}"><span class="rdot"></span><b>${esc(RARITY_NAME[r])}</b><small>${esc(this.odds(p.set, r) || 'never in this set\'s packs')} · strength ${fx.P.toFixed(1)}${fx.hit ? ' · big reveal' : ''}</small></button>`; }).join('')}</div></div>`;
    this.openModal('packDev');
  }
  openModal(id) { const m = $(id); this.rFocus = document.activeElement; m.hidden = false; m.querySelector('.gx').focus(); }
  ratesTab(t) { this.rTab = t; const m = $('packRates'); for (const b of m.querySelectorAll('[data-g=rtab]')) b.setAttribute('aria-selected', b.dataset.t === t); for (const s of m.querySelectorAll('.gtab')) s.hidden = s.dataset.t !== t; }
  closeModal(id) { $(id).hidden = true; if (this.rFocus && this.rFocus.focus && document.contains(this.rFocus)) this.rFocus.focus(); }

  /* ---------- drifting particles on the banner, and twinkles round the featured card ---------- */
  heroBurst(r) {
    const h = $('gHero'), cv = this.fxCanvas; if (!h || !cv) return;
    const a = h.getBoundingClientRect(), b = cv.getBoundingClientRect(), cx = a.left - b.left + a.width / 2, cy = a.top - b.top + a.height / 2;
    const c = RARITY_COLOR[r] || '#fff';
    for (let i = 0; i < 26; i++) { const t = Math.random() * Math.PI * 2, v = 2 + Math.random() * 4; this.twk.push({ x: cx + Math.cos(t) * a.width * 0.3, y: cy + Math.sin(t) * a.height * 0.3, vx: Math.cos(t) * v, vy: Math.sin(t) * v, t: 0, life: 40 + Math.random() * 30, r: 3 + Math.random() * 5, c: i % 3 ? c : '#ffffff' }); }
  }
  startAmbient() {
    if (this.ambOn || anim.reduced) return; this.ambOn = true;
    const cv = this.fxCanvas, x = cv.getContext('2d'); let last = performance.now();
    const starP = (cx, cy, r) => { x.beginPath(); x.moveTo(cx, cy - r * 2); x.quadraticCurveTo(cx + r * 0.2, cy - r * 0.2, cx + r * 2, cy); x.quadraticCurveTo(cx + r * 0.2, cy + r * 0.2, cx, cy + r * 2); x.quadraticCurveTo(cx - r * 0.2, cy + r * 0.2, cx - r * 2, cy); x.quadraticCurveTo(cx - r * 0.2, cy - r * 0.2, cx, cy - r * 2); x.fill(); };
    const loop = now => {
      if (!this.ambOn) return;
      const dt = Math.min(50, now - last) / 16.7; last = now;
      const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
      const kind = this.ambKind, want = kind === 'snow' ? 140 : kind === 'fireflies' ? 60 : 75;
      while (this.amb.length < want) this.amb.push(this.newMote(w, h, kind, this.amb.length < want / 2));
      if (this.amb.length > want) this.amb.length = want;
      for (const m of this.amb) {
        if (m.k !== kind) Object.assign(m, this.newMote(w, h, kind, true));
        m.t += dt; m.x += m.vx * dt + Math.sin(m.t * m.wf) * m.wa; m.y += m.vy * dt;
        let a = Math.min(1, m.t / 30) * m.a;
        if (kind === 'fireflies') a *= 0.5 + 0.5 * Math.sin(m.t * 0.07 + m.ph);
        x.globalAlpha = a; x.fillStyle = m.c;
        if (m.k === 'snow' || m.k === 'fireflies') { x.shadowColor = m.c; x.shadowBlur = m.k === 'fireflies' ? 12 : 4; x.beginPath(); x.arc(m.x, m.y, m.r, 0, 7); x.fill(); x.shadowBlur = 0; }
        else if (m.k === 'petals') { x.save(); x.translate(m.x, m.y); x.rotate(m.t * 0.03 + m.ph); x.beginPath(); x.ellipse(0, 0, m.r * 1.6, m.r * 0.8, 0, 0, 7); x.fill(); x.restore(); }
        else starP(m.x, m.y, m.r * (0.8 + 0.3 * Math.sin(m.t * 0.1 + m.ph)));
        if (m.y > h + 20 || m.y < -40 || m.x < -40 || m.x > w + 40 || m.t > m.life) Object.assign(m, this.newMote(w, h, kind, false));
      }
      // twinkles round the featured card
      const hb = $('gHero');
      if (hb && hb.offsetParent && Math.random() < 0.22 * dt) {
        const a = hb.getBoundingClientRect(), b = cv.getBoundingClientRect();
        const side = Math.random() * 4 | 0, u = Math.random();
        const px = a.left - b.left + (side === 0 ? -6 : side === 1 ? a.width + 6 : u * a.width), py = a.top - b.top + (side === 2 ? -6 : side === 3 ? a.height + 6 : u * a.height);
        this.twk.push({ x: px, y: py, vx: (Math.random() - 0.5) * 0.4, vy: -0.3 - Math.random() * 0.5, t: 0, life: 50 + Math.random() * 40, r: 2.5 + Math.random() * 3.5, c: Math.random() < 0.5 ? '#ffffff' : (hb.style.getPropertyValue('--rc') || '#fff6c4') });
      }
      for (let i = this.twk.length - 1; i >= 0; i--) {
        const m = this.twk[i]; m.t += dt; m.x += m.vx * dt; m.y += m.vy * dt; m.vx *= 0.96; m.vy *= 0.96;
        const f = m.t / m.life; if (f >= 1) { this.twk.splice(i, 1); continue; }
        x.globalAlpha = Math.sin(f * Math.PI); x.fillStyle = m.c; x.shadowColor = m.c; x.shadowBlur = 8; starP(m.x, m.y, m.r * (1 - f * 0.4)); x.shadowBlur = 0;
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
    else Object.assign(m, { y: anywhere ? r() * h : h + 10, vx: -0.2 + r() * 0.4, vy: -(0.3 + r() * 0.6), wa: 0.2, r: 1.2 + r() * 2.2, a: 0.85, c: kind === 'chaos' ? pick(['#ffd36b', '#ff8fd0', '#9b6bff', '#7fe0ff']) : pick(['#ffffff', '#fff2b0', '#ffd0f0']) });
    return m;
  }

  /* =================== opening =================== */
  size() {
    const W = this.app.screen.width, H = this.app.screen.height, portrait = H > W * 1.05;
    const cardH = Math.min(H * (portrait ? 0.46 : 0.52), W * (portrait ? 0.62 : 0.4) * (CH / CW));
    const trayH = Math.min(H * 0.14, W / 6.2 * (CH / CW));
    return { W, H, portrait, k: cardH / CH, trayK: trayH / CH, cx: W / 2, cy: H * (portrait ? 0.38 : 0.4), trayY: H - trayH / 2 - (portrait ? 92 : 78) };
  }

  // how hard a rarity hits: gentle up to 1 in 20 packs, then doubling with every halving of the odds
  power(r) {
    const x = pullRates(this.pools, this.set).find(v => v.rarity === r), oneIn = x ? 1 / x.pack : 1;
    const P = oneIn <= 20 ? Math.max(0.5, oneIn / 10) : Math.min(64, 2 * 2 ** (Math.log2(oneIn / 20) * 1.15));
    return { oneIn, P, L: Math.log2(Math.max(1, P)), hit: oneIn >= 5, shining: String(r).startsWith('※'), shape: SHAPE[BASE(r)] || 'spark' };
  }

  async run(set, count, force = null, box = null) {
    this.force = force; this.set = set; this.left = count; this.total = count; this.product = PRODUCTS.find(p => p.set === set); this.session = [];
    this.boxQ = box; this.boxMode = !!box;
    this.o.setBoardVisible(false); this.layer.visible = true; this.layer.eventMode = 'static';
    document.body.dataset.screen = 'packs';
    this.layer.removeAllListeners();
    // tapping while anything is moving speeds it up, like the duel
    this.layer.on('pointerdown', () => { if (this.busy || this.phase === 'drop' || this.phase === 'tearing') anim.speed = 4; });
    this.layer.on('pointerdown', e => this.tearDown(e)).on('pointermove', e => this.tearMove(e)).on('pointerup', e => this.tearUp(e)).on('pointerupoutside', e => this.tearUp(e));
    this.layer.on('pointertap', () => this.advance());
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
    // floating motes behind everything
    this.motes.removeChildren().forEach(c => c.destroy());
    for (let i = 0; i < 46; i++) {
      const s = new PIXI.Sprite(i % 4 ? this.T.dot : this.T.spark); s.anchor.set(0.5); s.blendMode = 'add'; s.x = Math.random() * W; s.y = Math.random() * H;
      s.vy = -(0.15 + Math.random() * 0.5); s.vx = (Math.random() - 0.5) * 0.2; s.ph = Math.random() * 7; s.base = 0.15 + Math.random() * 0.25; s.scale.set(0.12 + Math.random() * 0.25);
      s.tint = [0xffffff, 0xfff0b8, 0xffd0f0, 0xd8ccff][i % 4]; this.motes.addChild(s);
    }
  }

  // the booster wrapper, drawn like the real one: holo foil from lavender to peach, crimped ends, Kayou, logo, faint cutie marks
  async packTextures() {
    if (this.packTx) return this.packTx;
    const [logo, kayou] = await this.packImgs;
    const W = 360, H = 620, TEAR = 52, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    const INK = '#3a2357';
    const g = x.createLinearGradient(0, 0, 40, H); [[0, '#cdbdea'], [0.3, '#dcc4e6'], [0.55, '#ecc0cf'], [0.8, '#f2b6a2'], [1, '#f3a687']].forEach(s => g.addColorStop(...s));
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    // foil wrinkles and sheen
    x.save(); x.globalCompositeOperation = 'soft-light';
    for (let i = 0; i < 9; i++) { const y = 60 + i * 60 + Math.sin(i * 2.3) * 18, gg = x.createLinearGradient(0, y - 22, 0, y + 22); gg.addColorStop(0, 'rgba(255,255,255,0)'); gg.addColorStop(0.5, i % 2 ? 'rgba(255,255,255,.55)' : 'rgba(120,80,160,.35)'); gg.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gg; x.fillRect(0, y - 22, W, 44); }
    x.restore();
    const edge = x.createLinearGradient(0, 0, W, 0); edge.addColorStop(0, 'rgba(80,40,110,.22)'); edge.addColorStop(0.08, 'rgba(255,255,255,0)'); edge.addColorStop(0.92, 'rgba(255,255,255,0)'); edge.addColorStop(1, 'rgba(80,40,110,.22)'); x.fillStyle = edge; x.fillRect(0, 0, W, H);
    // faint cutie marks
    const fill = (col, a, f) => { x.save(); x.globalAlpha = a; x.fillStyle = col; f(); x.restore(); };
    const star6 = (cx, cy, r) => { x.beginPath(); for (let i = 0; i < 12; i++) { const t = -Math.PI / 2 + (i * Math.PI) / 6, rr = i % 2 ? r * 0.42 : r; x.lineTo(cx + Math.cos(t) * rr, cy + Math.sin(t) * rr); } x.closePath(); x.fill(); };
    const diamond = (cx, cy, w, h) => { x.beginPath(); x.moveTo(cx, cy - h); x.lineTo(cx + w, cy); x.lineTo(cx, cy + h); x.lineTo(cx - w, cy); x.closePath(); x.fill(); };
    fill('#ffe27a', 0.85, () => { star6(98, 205, 34); star6(58, 170, 9); star6(140, 168, 8); star6(52, 238, 7); });
    fill('#ffe58c', 0.75, () => { diamond(52, 330, 11, 20); diamond(80, 352, 11, 20); diamond(56, 376, 11, 20); });
    fill('#ffffff', 0.28, () => { for (const [bx, by] of [[285, 258], [312, 238], [300, 290]]) { x.beginPath(); x.ellipse(bx, by, 13, 16, 0, 0, 7); x.fill(); x.fillRect(bx - 1, by + 15, 2, 22); } });
    fill('#ffffff', 0.25, () => { for (const [bx, by] of [[118, 470], [152, 490]]) { x.beginPath(); x.ellipse(bx - 9, by - 6, 10, 13, -0.5, 0, 7); x.ellipse(bx + 9, by - 6, 10, 13, 0.5, 0, 7); x.ellipse(bx - 7, by + 9, 7, 9, -0.3, 0, 7); x.ellipse(bx + 7, by + 9, 7, 9, 0.3, 0, 7); x.fill(); } });
    fill('#ffffff', 0.25, () => { for (const [bx, by] of [[285, 470], [312, 492], [290, 506]]) { x.beginPath(); x.arc(bx, by, 11, 0, 7); x.fill(); } });
    fill('#ffffff', 0.2, () => { x.beginPath(); x.arc(70, 520, 16, Math.PI, 0); x.arc(96, 512, 20, Math.PI, 0); x.arc(120, 522, 14, Math.PI, 0); x.closePath(); x.fill(); });
    // logo
    if (logo) { const lw = 230, lh = lw * (logo.height / logo.width); x.save(); x.shadowColor = 'rgba(60,30,90,.25)'; x.shadowBlur = 10; x.drawImage(logo, (W - lw) / 2, 318 - lh / 2, lw, lh); x.restore(); }
    else { x.textAlign = 'center'; x.font = `800 44px ${FONT}`; x.fillStyle = '#fff'; x.strokeStyle = INK; x.lineWidth = 8; x.lineJoin = 'round'; for (const [t, y] of [['MY LITTLE', 290], ['PONY', 340]]) { x.strokeText(t, W / 2, y); x.fillText(t, W / 2, y); } }
    // crimped ends
    const crimp = (y0, y1, teethUp) => {
      const cg = x.createLinearGradient(0, y0, 0, y1); cg.addColorStop(0, teethUp ? '#e4d8f4' : '#f7c3aa'); cg.addColorStop(1, teethUp ? '#cfc0ea' : '#f2ad8c'); x.fillStyle = cg; x.fillRect(0, y0, W, y1 - y0);
      for (let i = 0; i < W; i += 5) { x.fillStyle = i % 10 ? 'rgba(255,255,255,.35)' : 'rgba(90,50,120,.18)'; x.fillRect(i, y0, 2, y1 - y0); }
      x.fillStyle = 'rgba(90,50,120,.25)'; x.fillRect(0, teethUp ? y1 - 2 : y0, W, 2);
    };
    crimp(0, 30, true); crimp(H - 30, H, false);
    x.globalCompositeOperation = 'destination-out';
    for (let i = 0; i <= W; i += 10) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 5, 5); x.lineTo(i + 10, 0); x.fill(); x.beginPath(); x.moveTo(i, H); x.lineTo(i + 5, H - 5); x.lineTo(i + 10, H); x.fill(); }
    x.globalCompositeOperation = 'source-over';
    // tear notches
    x.fillStyle = 'rgba(90,50,120,.45)'; for (const sx of [0, W]) { x.beginPath(); x.moveTo(sx, TEAR - 5); x.lineTo(sx + (sx ? -8 : 8), TEAR); x.lineTo(sx, TEAR + 5); x.fill(); }
    // Kayou, 5 cards, 10+
    if (kayou) { const kw = 104, kh = kw * (kayou.height / kayou.width), t = document.createElement('canvas'); t.width = kayou.width; t.height = kayou.height; const tx = t.getContext('2d'); tx.drawImage(kayou, 0, 0); tx.globalCompositeOperation = 'source-in'; tx.fillStyle = INK; tx.fillRect(0, 0, t.width, t.height); x.drawImage(t, 26, 62, kw, kh); }
    else { x.font = `800 26px ${FONT}`; x.fillStyle = INK; x.textAlign = 'left'; x.fillText('KAYOU', 26, 86); }
    x.fillStyle = INK; x.textAlign = 'right'; x.font = `800 15px Nunito, ${FONT}`; x.fillText('5 CARDS', W - 26, 80);
    x.strokeStyle = INK; x.lineWidth = 2.2; x.beginPath(); x.arc(W - 46, 112, 17, 0, 7); x.stroke(); x.textAlign = 'center'; x.font = `800 15px Nunito, ${FONT}`; x.fillText('10+', W - 46, 117);
    // warning
    x.save(); x.translate(28, 566); x.strokeStyle = INK; x.lineWidth = 2.2; x.lineJoin = 'round'; x.beginPath(); x.moveTo(13, 0); x.lineTo(26, 22); x.lineTo(0, 22); x.closePath(); x.stroke(); x.fillStyle = INK; x.fillRect(12, 7, 2.4, 8); x.fillRect(12, 17, 2.4, 2.4);
    x.textAlign = 'left'; x.font = `800 14px Nunito, ${FONT}`; x.fillText('WARNING', 34, 10); x.font = `800 10px Nunito, ${FONT}`; x.fillText('CHOKING HAZARD', 34, 23); x.restore();
    const cut = (y0, y1) => { const k = document.createElement('canvas'); k.width = W; k.height = y1 - y0; k.getContext('2d').drawImage(c, 0, y0, W, y1 - y0, 0, 0, W, y1 - y0); return PIXI.Texture.from(k); };
    this.packTx = { top: cut(0, TEAR), body: cut(TEAR, H), W, H, TEAR };
    return this.packTx;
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
    const f = this.force;
    const fromBox = !f && this.boxQ && this.boxQ.length;   // a box's packs are already made (and paid for)
    if (!f && !fromBox && Journey.isOn() && !Journey.spend(1)) return null;
    let raw = fromBox ? this.boxQ.shift() : openPack(this.pools, this.set);
    if (f) { const list = this.pools[this.set][f.rarity]; raw = raw.filter(p => p.rarity !== f.rarity && this.power(p.rarity).oneIn < this.power(f.rarity).oneIn).slice(0, 4); while (raw.length < 4) raw.push({ ...this.pools[this.set].C[0], rarity: 'C' }); raw.push({ ...list[Math.floor(Math.random() * list.length)], rarity: f.rarity }); }
    const pulls = raw.map(p => ({ ...p, fx: this.power(p.rarity) }))
      .sort((a, b) => a.fx.oneIn - b.fx.oneIn || RANKS.indexOf(b.rarity) - RANKS.indexOf(a.rarity));
    const isNew = f && !f.save ? pulls.map((p, i) => i === pulls.length - 1 && f.isNew) : addPulls(loadCollection(), this.set, pulls);
    this.left--;
    const out = pulls.map((p, i) => ({ ...p, tier: TIER[p.rarity] || 0, isNew: isNew[i] }));
    this.session.push(...out);
    return out;
  }

  async nextPack() {
    $('packres').hidden = true; anim.speed = 1;
    this.clearCards();
    const pulls = this.roll();
    if (!pulls) { this.o.toast && this.o.toast('Journey: no packs left. Win a duel (1, or 2 online) or a daily challenge (3) to earn more.'); this.close(); return; }
    this.pulls = pulls; this.bestPull = pulls[pulls.length - 1]; this.best = this.bestPull.fx;
    this.phase = 'drop'; this.peelF = 0;
    const { W, H, cx, cy } = this.size(), tx = await this.packTextures();
    const pk = this.pack = new PIXI.Container(); const ph = Math.min(H * 0.66, W * 0.66 * (tx.H / tx.W)), k = ph / tx.H; pk.k = k; pk.tx = tx;
    // the pack glows in its best card's colour; a Shining card hides behind its plain colour until the rip
    const glowCol = RCOL[BASE(this.bestPull.rarity)] ?? 0xffffff, bp = this.best.hit ? Math.min(1, 0.35 + this.best.L * 0.12) : 0.25;
    const aura = new PIXI.Sprite(this.T.glow); aura.anchor.set(0.5); aura.blendMode = 'add'; aura.width = tx.W * 1.3; aura.height = tx.H * 1.16;
    aura.tint = glowCol; aura.base = bp; aura.alpha = bp; aura.rainbow = BASE(this.bestPull.rarity) === 'CR' && !this.best.shining; pk.aura = aura;
    const body = new PIXI.Sprite(tx.body), top = new PIXI.Sprite(tx.top);
    body.x = -tx.W / 2; body.y = -tx.H / 2 + tx.TEAR; top.x = -tx.W / 2; top.y = -tx.H / 2;
    // moving holo sheen over the foil
    const m = new PIXI.Graphics().rect(-tx.W / 2, -tx.H / 2 + tx.TEAR, tx.W, tx.H - tx.TEAR).fill(0xffffff);
    const holo = new PIXI.TilingSprite({ texture: this.T.rainbow, width: tx.W, height: tx.H }); holo.x = -tx.W / 2; holo.y = -tx.H / 2; holo.blendMode = 'add'; holo.alpha = 0.32; holo.tileRotation = 0.5; holo.tileScale.set(2.6, 9); holo.mask = m;
    const leak = new PIXI.Sprite(this.T.soft); leak.anchor.set(0.5); leak.blendMode = 'add'; leak.alpha = 0; leak.tint = glowCol; leak.y = -tx.H / 2 + tx.TEAR; leak.width = tx.W * 0.5; leak.height = 70;
    const tear = new PIXI.Graphics();
    pk.addChild(aura, body, m, holo, top, leak, tear); Object.assign(pk, { top, body, holo, leak, tearG: tear });
    pk.scale.set(k); pk.x = cx; pk.y = -H * 0.5; pk.rotation = -0.25;
    this.stage.addChild(pk);
    this.bar(`<span class="pbhint">${this.total > 1 ? `Pack ${this.session.length / 5} of ${this.total} · ` : ''}Swipe across the top to rip it open</span><button data-a="skip" class="alt">Skip${this.left > 0 ? ' all' : ''}</button>`);
    sfx.packDrop();
    await tween(pk, { y: cy, rotation: 0 }, 520, 'outBack');
    if (this.pack !== pk) return;
    anim.speed = 1; pk.ready = true; this.phase = 'pack'; this.layer.cursor = 'grab';
  }

  packBounds() { const pk = this.pack, w = pk.tx.W * pk.k, h = pk.tx.H * pk.k; return { l: pk.x - w / 2, r: pk.x + w / 2, t: pk.y - h / 2, b: pk.y + h / 2, w, h }; }
  tearDown(e) {
    if (this.phase !== 'pack' || !this.pack || !this.pack.ready) return;
    const b = this.packBounds(), p = e.global;
    if (p.x < b.l - 60 || p.x > b.r + 60 || p.y < b.t - 80 || p.y > b.b + 40) return;
    this.drag = { x0: p.x, moved: 0, f: 0, fromRight: p.x > this.pack.x }; this.layer.cursor = 'grabbing';
  }
  tearMove(e) {
    const pk = this.pack;
    if (pk && pk.ready && this.phase === 'pack') pk.tilt = Math.max(-1, Math.min(1, (e.global.x - pk.x) / (pk.tx.W * pk.k)));
    if (!this.drag || this.phase !== 'pack') return;
    const b = this.packBounds(), d = this.drag;
    const dx = d.fromRight ? d.x0 - e.global.x : e.global.x - d.x0; d.moved = Math.max(d.moved, Math.abs(e.global.x - d.x0));
    const f = Math.min(1, Math.max(0, dx) / (b.w * 0.75));
    if (f > d.f + 0.05) sfx.cardHover();
    d.f = Math.max(d.f, f); this.peelF = d.f;
    this.peel(d.f, d.fromRight);
    if (d.f >= 0.8) { const fr = d.fromRight; this.drag = null; this.tear(fr); }
  }
  tearUp() {
    if (!this.drag) return; const d = this.drag; this.drag = null; this.layer.cursor = 'grab';
    if (this.phase !== 'pack') return;
    if (d.moved < 14 || d.f > 0.4) this.tear(d.fromRight);   // a tap, or most of the way: finish the rip
    else { this.peelF = 0; this.peel(0); }
  }
  // the top strip peels back from where you started, hinged at the far end, with light leaking from the gap
  peel(f, fromRight = false) {
    const pk = this.pack; if (!pk) return; const { W, H, TEAR } = pk.tx, top = pk.top, g = pk.tearG;
    top.pivot.set(fromRight ? 0 : W, TEAR); top.x = fromRight ? -W / 2 : W / 2; top.y = -H / 2 + TEAR - f * 6;
    top.rotation = (fromRight ? -1 : 1) * f * 0.42;
    pk.leak.alpha = Math.min(1, f * 1.4); pk.leak.x = fromRight ? W / 2 - W * f * 0.5 : -W / 2 + W * f * 0.5; pk.leak.width = W * (0.2 + f * 0.9); pk.leak.height = 40 + f * 80;
    g.clear(); if (f <= 0) return;
    const x0 = fromRight ? W / 2 - W * f : -W / 2, x1 = fromRight ? W / 2 : -W / 2 + W * f, y = -H / 2 + TEAR;
    g.moveTo(x0, y); for (let xx = x0, j = 0; xx <= x1; xx += 8, j++) g.lineTo(xx, y + (j % 2 ? -2.5 : 2.5));
    g.stroke({ width: 9, color: RCOL[BASE(this.bestPull.rarity)] ?? 0xffffff, alpha: 0.45 }); g.moveTo(x0, y).lineTo(x1, y).stroke({ width: 3, color: 0xffffff });
    const tipX = pk.x + (fromRight ? x0 : x1) * pk.k, tipY = pk.y + y * pk.k;
    burst(this.fx, this.T.spark, tipX, tipY, 2, { colors: [0xffffff, RCOL[BASE(this.bestPull.rarity)] ?? 0xffe08a], v: 3, g: 0.08, life: 500, size: 0.5, add: true });
  }

  async tear(fromRight = false) {
    if (this.phase !== 'pack' || !this.pack) return;
    this.phase = 'tearing'; this.layer.cursor = 'default';
    const pk = this.pack, { H } = this.size(), k = pk.k, topY = pk.y + (-pk.tx.H / 2 + pk.tx.TEAR) * k, best = this.best, bcol = RCOL[BASE(this.bestPull.rarity)] ?? 0xffffff;
    const f0 = this.peelF || 0; await tween({ v: 0 }, { v: 1 }, 160 * (1 - f0) + 30, 'inQuad', 0, e => this.peel(f0 + (1 - f0) * e, fromRight));
    pk.tearG.clear(); sfx.packTear();
    // the strip whips off
    tween(pk.top, { y: pk.top.y - 260, x: pk.top.x + (fromRight ? -1 : 1) * 160, rotation: (fromRight ? -1 : 1) * 1.6, alpha: 0 }, 520, 'outCubic');
    burst(this.fx, this.T.confetti, pk.x, topY, 14, { colors: [0xe4d8f4, 0xf7c3aa, 0xffffff], v: 7, g: 0.25, life: 900, size: 0.7, unit: k * 2 });
    const beam = new PIXI.Sprite(this.T.beam); beam.anchor.set(0.5, 1); beam.blendMode = 'add'; beam.x = pk.x; beam.y = topY + 8;
    beam.width = pk.tx.W * k * (0.7 + Math.min(0.8, best.L * 0.12)); beam.height = 1; beam.tint = bcol; beam.rainbow = pk.aura.rainbow; this.raysL.addChild(beam);
    sfx.packBeam(Math.min(3, Math.round(best.L)));
    tween(pk.leak, { alpha: 1, height: 220 }, 300);
    await tween(beam, { height: H * 1.15 }, 300, 'outCubic');
    burst(this.fx, this.T[best.shape === 'dot' ? 'spark' : best.shape], pk.x, topY, Math.round((14 + 10 * best.L) * (best.shape === 'ribbon' ? 0.4 : 1)), { colors: [bcol, 0xffffff], v: 6 + best.L, g: 0.06, life: 900, size: 0.8, add: true, unit: k * 2.4 });
    if (best.shining) {   // the plain colour turns rainbow: a Shining card is inside
      await wait(180); sfx.upgrade(); this.shake(8 + best.L); this.flashScreen(0xffffff, 0.75, 360);
      beam.rainbow = true; pk.aura.rainbow = true; pk.aura.base = 1;
      burst(this.fx, this.T.spark, pk.x, topY, 50 + Math.round(best.L * 12), { colors: [0xff7ab6, 0xffcf5a, 0x7dffb0, 0x6fd3ff, 0xb98cff], v: 9, g: 0.04, life: 1200, size: 1.1, add: true, unit: k * 2.4 });
      await wait(320);
    } else if (best.hit) { this.shake(3 + best.L * 2); await wait(140); }
    this.flashScreen(0xffffff, 0.8, 340);
    tween(beam, { alpha: 0 }, 420).then(() => beam.destroy());
    await tween(pk, { y: H + pk.tx.H * k * 0.6, alpha: 0 }, 340, 'inQuad');
    pk.destroy({ children: true }); this.pack = null;
    this.dealStack();
  }

  dealStack() {
    const { k, cx, cy } = this.size();
    this.cards = this.pulls.map((pull, i) => {
      const c = new PIXI.Container(); c.pull = pull; c.tier = pull.tier; c.isNew = pull.isNew; c.fxp = pull.fx;
      c.inner = new PIXI.Container(); c.addChild(c.inner);
      c.glow = new PIXI.Sprite(this.T.glow); c.glow.anchor.set(0.5); c.glow.alpha = 0; c.glow.blendMode = 'add'; c.glow.width = CW * 1.2; c.glow.height = CH * 1.13; c.inner.addChild(c.glow);
      c.back = new PIXI.Sprite(this.T.back); c.back.anchor.set(0.5); c.back.width = CW; c.back.height = CH;
      c.front = new PIXI.Sprite(this.cardTex(pull)); c.front.anchor.set(0.5); c.front.width = CW; c.front.height = CH; c.front.visible = false;
      c.inner.addChild(c.back, c.front);
      if (pull.fx.hit || pull.fx.shining) {
        const m = new PIXI.Graphics().roundRect(-CW / 2 + 2, -CH / 2 + 2, CW - 4, CH - 4, 15).fill(0xffffff);
        const h = new PIXI.TilingSprite({ texture: this.T.rainbow, width: CW, height: CH }); h.x = -CW / 2; h.y = -CH / 2; h.blendMode = 'add'; h.alpha = pull.fx.shining ? 0.13 : 0.07; h.tileRotation = 0.55; h.tileScale.set(1.6); h.mask = m; h.visible = false;
        if (!pull.fx.shining && RCOL[BASE(pull.rarity)]) { h.texture = this.T.beam; h.tint = RCOL[BASE(pull.rarity)]; h.tileScale.set(1.2, 4); }
        c.inner.addChild(m, h); c.holo = h;
      }
      const off = (this.pulls.length - 1 - i);
      c.x = cx + off * 10 * k; c.y = cy - off * 10 * k; c.rotation = (off - 2) * 0.03; c.scale.set(k * 0.6); c.alpha = 0;
      this.cardsL.addChildAt(c, 0);
      tween(c, { alpha: 1 }, 160, 'linear', i * 40); tween(c.scale, { x: k, y: k }, 300, 'outBack', i * 40);
      return c;
    });
    this.revealed = 0; this.phase = 'reveal'; this.pending = 0; this.layer.cursor = 'pointer';
    this.bar(`<span class="pbhint">Tap to reveal · tap fast to speed up</span><button data-a="skip" class="alt">Skip${this.left > 0 ? ' all' : ''}</button>`);
  }

  async advance() {
    if (this.holdRes) { if (performance.now() - this.holdAt > 250) this.holdRes(); return; }
    if (this.phase !== 'reveal') return;
    if (this.busy) { this.pending = Math.min(this.cards.length, this.pending + 1); return; }
    const c = this.cards[this.revealed]; if (!c) return;
    this.busy = true;
    try { await (c.fxp.hit ? this.revealHit(c) : this.revealPlain(c)); } finally { this.busy = false; }
    if (this.pending > 0 && this.phase === 'reveal') { this.pending--; this.advance(); } else anim.speed = 1;
  }

  slot(i) { const { W, trayK, trayY } = this.size(), n = this.cards.length, gap = CW * trayK * 1.1; return { x: W / 2 + (i - (n - 1) / 2) * gap, y: trayY, k: trayK }; }

  async flip(c, dur) {
    sfx.flip();
    await tween(c.inner.scale, { x: 0 }, dur, 'inQuad');
    if (c.destroyed) return;
    c.front.visible = true; c.back.visible = false; c.faceUp = true; if (c.holo) c.holo.visible = true;
    await tween(c.inner.scale, { x: 1 }, dur, 'outQuad');
  }

  // everyday cards: a quick flip; the coloured rarities get a small ring and a few sparkles in their colour
  async revealPlain(c) {
    const { k, cx, cy } = this.size(), r = c.pull.rarity, col = rcol(r, this.time), base = BASE(r);
    tween(c, { x: cx, y: cy, rotation: 0 }, 130, 'outQuad');
    await this.flip(c, 85);
    const coloured = !['C', 'U'].includes(base);
    if (coloured || c.fxp.shining) {
      this.ring(c.x, c.y, col, 2.2, k); c.glow.tint = col; c.glow.alpha = 0.4; sfx.buff(true);
      burst(this.fx, this.T[c.fxp.shape === 'dot' ? 'spark' : c.fxp.shape], c.x, c.y, 16, { colors: [col, 0xffffff], v: 5, g: 0.08, life: 700, size: 0.7, add: true, unit: k * 2 });
    }
    this.tag(c, coloured ? RARITY_NAME[r] : '', k, col);
    await wait(coloured ? 260 : 110);
    await this.toTray(c);
  }

  // big pulls: the screen darkens, light gathers, then the card bursts open in its rarity's colour.
  // Everything scales with how rare it is: past 1 in 20 packs each halving of the odds roughly doubles the show.
  async revealHit(c) {
    anim.speed = 1; this.pending = 0;
    const { k, cx, cy, W, H } = this.size(), fx = c.fxp, r = c.pull.rarity, L = fx.L, base = BASE(r), rainbow = base === 'CR';
    const col = rcol(r, this.time), big = fx.oneIn > 20;
    for (const o of this.cards) if (o !== c && o.faceUp) { tween(o, { alpha: 0 }, 220); if (o.badge) tween(o.badge, { alpha: 0 }, 220); }
    tween(this.dim, { alpha: Math.min(0.97, 0.78 + L * 0.04) }, 380);
    await Promise.all([tween(c, { x: cx, y: cy, rotation: 0 }, 260, 'outCubic'), tween(c.scale, { x: k * 1.06, y: k * 1.06 }, 260, 'outCubic')]);
    // very rare: a few heartbeats in the dark first
    if (L >= 3) {
      for (let i = 0; i < Math.min(3, Math.floor(L / 1.5)); i++) {
        sfx.place(0.6); this.washPulse(col, 0.25 + i * 0.08, 360, rainbow);
        await Promise.all([tween(c.scale, { x: k * 1.12, y: k * 1.12 }, 110, 'outQuad').then(() => tween(c.scale, { x: k * 1.06, y: k * 1.06 }, 220, 'inQuad')), wait(420)]);
      }
    }
    // charge
    sfx.charge(Math.min(3, 2 + Math.round(L / 3))); c.glow.tint = col; c.glow.rainbow = rainbow;
    const chargeMs = 650 + 170 * L, n = Math.round(22 + 16 * L), R = Math.max(W, H) * 0.5, shapeT = this.T[fx.shape === 'dot' ? 'spark' : fx.shape];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = new PIXI.Sprite(i % 3 ? shapeT : this.T.dot); s.anchor.set(0.5); s.blendMode = 'add';
      s.tint = rainbow ? hsv(Math.random()) : i % 4 ? col : 0xffffff; s.scale.set((0.25 + Math.random() * 0.4) * k * 1.6); s.rotation = Math.random() * 6; s.alpha = 0; this.fx.addChild(s);
      this.parts.push({ s, x0: cx + Math.cos(a) * R * (0.6 + Math.random() * 0.6), y0: cy + Math.sin(a) * R * (0.6 + Math.random() * 0.6), tx: cx, ty: cy, t: -Math.random() * chargeMs * 0.6, dur: chargeMs * 0.5 });
    }
    tween(c.glow, { alpha: 1 }, chargeMs, 'inQuad');
    const t0 = performance.now();
    await tween({ v: 0 }, { v: 1 }, chargeMs, 'linear', 0, e => { if (!c.destroyed) { c.rotation = Math.sin((performance.now() - t0) / 20) * (0.02 + L * 0.008) * e; c.scale.set(k * (1.06 + e * 0.06)); } });
    c.rotation = 0;
    // burst
    this.flashScreen(0xffffff, 1, 480 + L * 60); this.shake(5 + L * 3);
    if (L >= 2) this.washPulse(col, Math.min(0.45, 0.18 + L * 0.05), 900 + L * 150, rainbow);
    if (big || fx.shining) sfx.fanfare(); sfx.hit(Math.min(3, 2 + Math.floor(L / 2)));
    const rays = new PIXI.Sprite(this.T.rays); rays.anchor.set(0.5); rays.blendMode = 'add'; rays.x = cx; rays.y = cy; rays.tint = col; rays.rainbow = rainbow; rays.spin = 0.00035 + L * 0.00008;
    rays.scale.set(Math.max(W, H) / 330); rays.alpha = 0; this.raysL.addChild(rays); c.rays = [rays]; tween(rays, { alpha: Math.min(1, 0.6 + L * 0.1) }, 260);
    if (L >= 2.5) { const r2 = new PIXI.Sprite(this.T.rays2); r2.anchor.set(0.5); r2.blendMode = 'add'; r2.x = cx; r2.y = cy; r2.tint = rainbow ? 0xffffff : col; r2.rainbow = rainbow; r2.spin = -0.0006; r2.scale.set(Math.max(W, H) / 280); r2.alpha = 0; this.raysL.addChild(r2); c.rays.push(r2); tween(r2, { alpha: 0.7 }, 300); }
    if (L >= 4.5) { const halo = new PIXI.Sprite(this.T.soft); halo.anchor.set(0.5); halo.blendMode = 'add'; halo.x = cx; halo.y = cy; halo.tint = col; halo.rainbow = rainbow; halo.scale.set(Math.max(W, H) / 200); halo.alpha = 0; halo.pulse = true; this.raysL.addChild(halo); c.rays.push(halo); tween(halo, { alpha: 0.6 }, 400); }
    await this.flip(c, 80);
    const pc = Math.min(320, Math.round(40 * Math.max(1, fx.P) ** 0.6));
    const lite = (((col >> 16 & 255) + 255) >> 1) << 16 | (((col >> 8 & 255) + 255) >> 1) << 8 | (((col & 255) + 255) >> 1), deep = ((col >> 16 & 255) * 0.8 | 0) << 16 | ((col >> 8 & 255) * 0.8 | 0) << 8 | ((col & 255) * 0.8 | 0);
    const cols = rainbow ? [0xff7ab6, 0xffcf5a, 0x7dffb0, 0x6fd3ff, 0xb98cff] : [col, lite, deep, col];
    burst(this.backFx, shapeT, cx, cy, fx.shape === 'ribbon' ? Math.round(pc * 0.35) : pc, { colors: cols, v: 9 + L * 1.5, g: 0.07, life: 1500 + L * 150, size: 1.1, add: fx.shape === 'spark', unit: k * 2.4 });
    burst(this.backFx, this.T.spark, cx, cy, Math.round(pc / 2), { colors: [0xffffff, col], v: 6 + L, g: 0.02, life: 1300, size: 0.9, add: true, unit: k * 2.4 });
    burst(this.fx, this.T.spark, cx, cy, Math.min(24, 8 + Math.round(L * 3)), { colors: fx.shining ? [0xffffff, col, hsv(0.1), hsv(0.5)] : [0xffffff, col], v: 7 + L, g: 0.03, life: 900, size: 0.6, add: true, unit: k * 2.4 });
    for (let i = 0; i <= Math.floor(L / 1.4); i++) setTimeout(() => this.layer.visible && this.ring(cx, cy, rainbow ? hsv(i * 0.18) : col, 4 + i * 1.6, k), i * 140);
    // something keeps falling while the card is up, by name: gems, coins, silver stars or rainbow confetti
    this.rainFx = { tex: shapeT, cols, rate: Math.min(8, 0.4 + L * 0.9) * (fx.shape === 'ribbon' ? 0.3 : 1), k };
    if (fx.shining) this.orbit(c, Math.round(6 + L * 2), k);
    await tween(c.scale, { x: k * 1.06, y: k * 1.06 }, 240, 'outBack');
    tween(c.glow, { alpha: 0.55 }, 400);
    this.title(c, k * 1.06, col, L);
    this.bar(`<span class="pbhint">${esc(RARITY_NAME[r])}${c.isNew ? ' · new!' : ''} · tap to go on</span><button data-a="skip" class="alt">Skip${this.left > 0 ? ' all' : ''}</button>`);
    anim.speed = 1;
    await new Promise(res => { this.holdRes = res; this.holdAt = performance.now(); });
    this.holdRes = null; this.rainFx = null;
    if (c.titleT) { tween(c.titleT, { alpha: 0 }, 180).then(() => c.titleT && c.titleT.destroy()); }
    for (const o of c.orbit || []) tween(o, { alpha: 0 }, 200).then(() => o.destroy()); c.orbit = null;
    for (const rr of c.rays || []) tween(rr, { alpha: 0 }, 260).then(() => rr.destroy()); c.rays = null;
    tween(this.dim, { alpha: 0.55 }, 360);
    for (const o of this.cards) if (o !== c && o.faceUp) { tween(o, { alpha: 1 }, 220); if (o.badge) tween(o.badge, { alpha: 1 }, 220); }
    this.bar(`<span class="pbhint">Tap to reveal · tap fast to speed up</span><button data-a="skip" class="alt">Skip${this.left > 0 ? ' all' : ''}</button>`);
    await this.toTray(c);
  }

  orbit(c, n, k) {
    c.orbit = [];
    for (let i = 0; i < n; i++) { const s = new PIXI.Sprite(this.T.spark); s.anchor.set(0.5); s.blendMode = 'add'; s.tint = hsv(i / n); s.scale.set(k * (0.35 + (i % 3) * 0.12)); s.orb = { a: (i / n) * Math.PI * 2, rx: CW * k * 0.68, ry: CH * k * 0.6, cx: c.x, cy: c.y, sp: 0.0011 + (i % 2) * 0.0004 }; this.fx.addChild(s); c.orbit.push(s); }
  }
  washPulse(col, a, dur, rainbow = false) {
    const { W, H } = this.size(); this.wash.clear().rect(0, 0, W, H).fill(0xffffff); this.wash.tint = col; this.wash.rainbow = rainbow; this.wash.blendMode = 'add'; this.wash.alpha = anim.reduced ? 0 : a;
    tween(this.wash, { alpha: 0 }, dur, 'inQuad');
  }

  async toTray(c) {
    const i = this.cards.indexOf(c), s = this.slot(i);
    if (c.tagT) tween(c.tagT, { alpha: 0 }, 120).then(() => c.tagT && c.tagT.destroy());
    await Promise.all([tween(c, { x: s.x, y: s.y, rotation: 0 }, 240, 'outCubic'), tween(c.scale, { x: s.k, y: s.k }, 240, 'outCubic')]);
    if (c.isNew) this.newBadge(c, s);
    this.revealed++;
    if (this.revealed >= this.cards.length) { this.phase = 'done'; await wait(220); anim.speed = 1; this.showResults(); }
  }

  title(c, k, col, L) {
    const { W, cx, cy } = this.size(), name = RARITY_NAME[c.pull.rarity];
    const sz = Math.round(Math.max(24, Math.min(64 + L * 4, CW * k * (0.18 + L * 0.012), W * 0.09)));
    const t = new PIXI.Container();
    const txt = new PIXI.Text({ text: name, style: { fontFamily: FONT, fontWeight: '800', fontSize: sz, fill: 0xffffff, stroke: { color: 0x2a1250, width: Math.round(sz * 0.18), join: 'round' }, dropShadow: { color: col, blur: 10 + L * 3, distance: 0, alpha: 1, angle: 0 }, align: 'center', wordWrap: true, wordWrapWidth: W * 0.92 } });
    txt.anchor.set(0.5, 0); t.addChild(txt); t.txt = txt; t.rainbow = BASE(c.pull.rarity) === 'CR' || c.pull.fx.shining;
    const sub = new PIXI.Text({ text: [c.isNew ? 'New!' : '', this.odds(this.set, c.pull.rarity)].filter(Boolean).join(' · '), style: { fontFamily: FONT, fontWeight: '800', fontSize: Math.round(sz * 0.42), fill: c.isNew ? 0xb4ffd0 : 0xffffff, stroke: { color: 0x2a1250, width: 5, join: 'round' } } });
    sub.anchor.set(0.5, 0); sub.y = txt.height - sz * 0.08; t.addChild(sub);
    t.x = cx; t.y = cy + CH * k / 2 + sz * 0.2;
    t.scale.set(0.3); t.alpha = 0; t.pulse = L >= 3; this.fx.addChild(t); c.titleT = t;
    tween(t, { alpha: 1 }, 180); tween(t.scale, { x: 1, y: 1 }, 360, 'outBack');
  }
  tag(c, text, k, col) {
    if (!text) return;
    const t = new PIXI.Text({ text, style: { fontFamily: FONT, fontWeight: '800', fontSize: Math.round(Math.max(16, CW * k * 0.11)), fill: 0xffffff, stroke: { color: 0x2a1250, width: 5, join: 'round' }, dropShadow: { color: col, blur: 8, distance: 0, alpha: 1, angle: 0 } } });
    t.anchor.set(0.5, 0); t.x = c.x; t.y = c.y + CH * k / 2 + 8; t.alpha = 0; this.fx.addChild(t); tween(t, { alpha: 1 }, 120); c.tagT = t;
  }
  newBadge(c, s) {
    const t = new PIXI.Text({ text: 'New', style: { fontFamily: FONT, fontWeight: '800', fontSize: Math.round(Math.max(12, CW * s.k * 0.17)), fill: 0xffffff, stroke: { color: 0x1f8a55, width: 4, join: 'round' } } });
    t.anchor.set(0.5); t.x = s.x; t.y = s.y - CH * s.k / 2 - 4; t.scale.set(0.3); this.fx.addChild(t); c.badge = t; tween(t.scale, { x: 1, y: 1 }, 260, 'outBack');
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
    const dt = raw * anim.speed; this.time += dt / 1000;
    if (this.shakeA > 0.3) { this.stage.x = (Math.random() - 0.5) * this.shakeA * 2; this.stage.y = (Math.random() - 0.5) * this.shakeA * 2; this.shakeA *= Math.pow(0.86, raw / 16.7); } else { this.stage.x = this.stage.y = 0; this.shakeA = 0; }
    const { W, H } = this.size();
    for (const s of this.motes.children) { s.y += s.vy * raw / 16.7; s.x += s.vx * raw / 16.7; s.alpha = s.base * (0.6 + 0.4 * Math.sin(this.time * 2 + s.ph)); if (s.y < -10) { s.y = H + 10; s.x = Math.random() * W; } }
    const pk = this.pack;
    if (pk && !pk.destroyed) {
      if (pk.ready && this.phase === 'pack') { pk.rotation += (((pk.tilt || 0) * 0.06 + Math.sin(this.time * 1.6) * 0.02) - pk.rotation) * 0.1; pk.aura.alpha = pk.aura.base * (0.75 + 0.25 * Math.sin(this.time * 4)); if (Math.random() < 0.15) burst(this.fx, this.T.spark, pk.x + (Math.random() - 0.5) * pk.tx.W * pk.k * 1.1, pk.y + (Math.random() - 0.5) * pk.tx.H * pk.k * 1.05, 1, { colors: [0xffffff, pk.aura.tint], v: 0.6, g: -0.02, life: 900, size: 0.45, add: true }); }
      pk.holo.tilePosition.x = this.time * 60 + (pk.tilt || 0) * 120; pk.holo.alpha = 0.26 + 0.1 * Math.sin(this.time * 2);
      if (pk.aura.rainbow) pk.aura.tint = hsv(this.time * 0.6);
    }
    for (const r of this.raysL.children) { if (r.rainbow) r.tint = hsv(this.time * 0.5); if (r.spin) r.rotation += dt * r.spin; if (r.pulse) r.scale.set(Math.max(W, H) / 200 * (1 + 0.08 * Math.sin(this.time * 5))); }
    if (this.wash.rainbow) this.wash.tint = hsv(this.time * 0.7);
    for (const c of this.cards) {
      if (c.destroyed) continue;
      if (c.glow.rainbow) c.glow.tint = hsv(this.time * 0.7);
      if (c.holo && c.holo.visible) { c.holo.tilePosition.x = (this.time * 70) % 400; c.holo.tilePosition.y = this.time * 20; }
      for (const o of c.orbit || []) { if (o.destroyed) continue; o.orb.a += dt * o.orb.sp; o.x = o.orb.cx + Math.cos(o.orb.a) * o.orb.rx; o.y = o.orb.cy + Math.sin(o.orb.a) * o.orb.ry; o.rotation += dt * 0.004; o.tint = hsv(this.time * 0.4 + o.orb.a / 6.28); }
      if (c.titleT && !c.titleT.destroyed && c.titleT.pulse && c.titleT.alpha >= 1) c.titleT.scale.set(1 + 0.04 * Math.sin(this.time * 6));
    }
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i]; p.t += dt; if (p.s.destroyed) { this.parts.splice(i, 1); continue; }
      if (p.t < 0) continue; const f = Math.min(1, p.t / p.dur), e = f * f;
      p.s.x = p.x0 + (p.tx - p.x0) * e; p.s.y = p.y0 + (p.ty - p.y0) * e; p.s.alpha = Math.min(1, f * 3) * (1 - f * 0.4);
      if (f >= 1) { p.s.destroy(); this.parts.splice(i, 1); }
    }
    // falling gems / coins / stars / confetti while a big pull is up
    const rf = this.rainFx;
    if (rf && !anim.reduced) { let n = rf.rate * raw / 16.7; while (n > 0) { if (Math.random() < n) { const s = new PIXI.Sprite(rf.tex); s.anchor.set(0.5); s.blendMode = rf.tex === this.T.spark ? 'add' : 'normal'; s.alpha = 0.9; s.tint = rf.cols[Math.floor(Math.random() * rf.cols.length)]; s.scale.set(rf.k * (0.3 + Math.random() * 0.5) * 1.6); s.x = Math.random() * W; s.y = -20; s.rotation = Math.random() * 6; this.backFx.addChild(s); const rib = rf.tex === this.T.ribbon; if (rib) { s.rotation = (Math.random() - 0.5) * 0.8; s.scale.set(rf.k * (0.5 + Math.random() * 0.4) * 1.6); } this.rain.push({ s, vx: (Math.random() - 0.5) * 1.5, vy: rib ? 1.3 + Math.random() * 1.4 : 2 + Math.random() * 3, spin: rib ? 0 : (Math.random() - 0.5) * 0.15, sway: Math.random() * 6, rib, sx: s.scale.x }); } n -= 1; } }
    for (let i = this.rain.length - 1; i >= 0; i--) { const d = this.rain[i]; if (d.s.destroyed) { this.rain.splice(i, 1); continue; } const f = raw / 16.7; d.s.x += (d.vx + Math.sin(this.time * 3 + d.sway) * 0.6) * f; d.s.y += d.vy * f; d.s.rotation += d.spin * f; if (d.rib) { d.s.scale.x = d.sx * Math.cos(this.time * 4 + d.sway); d.s.rotation = Math.sin(this.time * 1.5 + d.sway) * 0.35; } if (d.s.y > H + 60) { d.s.destroy(); this.rain.splice(i, 1); } }
  }

  /* ---------- results ---------- */
  showResults(all = false) {
    this.phase = 'results'; this.layer.cursor = 'default';
    $('packbar').hidden = true;
    const list = all ? [...this.session].sort((a, b) => b.fx.oneIn - a.fx.oneIn) : this.pulls;
    const packsOpened = this.session.length / 5, jOn = Journey.isOn(), tix = Journey.tickets();
    const canMore = !jOn || tix >= 1, newN = list.filter(p => p.isNew).length;
    const el = $('packres');
    const boxDone = this.boxMode && this.left === 0 && this.boxQ && !this.boxQ.length;
    const boxSum = boxDone ? (() => { const n = {}; for (const p of this.session) n[p.rarity] = (n[p.rarity] || 0) + 1;
      return `<p class="prbox"><b>Your ${this.set === 'SD01' ? 'starter packs' : 'box'}:</b> ${RANKS.filter(r => n[r] && !['C', 'U', 'SPR', 'ER', 'TK'].includes(r)).map(r => `<span style="--rc:${RARITY_COLOR[r]}">${n[r]} ${esc(RARITY_NAME[r])}</span>`).join('')}</p>`; })() : '';
    el.innerHTML = `<div class="prsheet"><header><h2>${boxDone ? (this.set === 'SD01' ? 'Starter packs opened' : 'Box opened') : all && packsOpened > 1 ? `${packsOpened} packs opened` : this.boxMode ? `Pack ${packsOpened} of ${this.total}` : 'Pack results'}</h2><p>${esc(this.product.name)} · ${newN ? `${newN} new card${newN === 1 ? '' : 's'} for your collection` : 'No new cards this time'}</p>${boxSum}</header>
      <div class="prgrid${list.length > 5 ? ' many' : ''}">${list.map(p => `<button class="prc${p.fx.shining ? ' t3' : p.fx.hit ? ' t2' : ['C', 'U'].includes(BASE(p.rarity)) ? '' : ' t1'}" data-card="${esc(p.id)}" data-num="${esc(p.num)}" style="--rc:${RARITY_COLOR[p.rarity]}" aria-label="${esc(this.db.get(p.id)?.name || p.id)}, ${esc(RARITY_NAME[p.rarity])}${p.isNew ? ', new' : ''}">${this.cardImg(p)}${p.isNew ? '<span class="prnew">New</span>' : ''}<span class="prr">${esc(RARITY_NAME[p.rarity])}</span></button>`).join('')}</div>
      <div class="practs">${this.left > 0 ? `<button class="go" data-a="next">Open next pack <small>${this.left} left</small></button><button class="alt" data-a="skip">Open the rest at once</button>` : canMore ? `<button class="go" data-a="more">Open another</button>` : ''}<button class="alt" data-a="done">Back to packs</button></div></div>`;
    this.fixImgs(el); el.hidden = false;
    el.querySelector('.practs button').focus({ preventScroll: true }); el.querySelector('.prsheet').scrollTop = 0;
    tween(this.dim, { alpha: 0.75 }, 300);
  }

  async onBar(a) {
    if (a === 'skip') this.skipAll();
    else if (a === 'next') await this.nextPack();
    else if (a === 'more') { this.boxMode = false; this.boxQ = null; this.left = 1; this.total = this.session.length / 5 + 1; await this.nextPack(); }
    else if (a === 'done') this.close();
  }

  // skip: finish this pack and open every pack left, straight to the results
  skipAll() {
    if (this.holdRes) this.holdRes();
    this.rainFx = null; anim.speed = 1;
    this.clearCards();
    if (this.pack) { this.pack.destroy({ children: true }); this.pack = null; }
    while (this.left > 0) { if (!this.roll()) { this.left = 0; break; } }
    this.showResults(true);
  }

  clearCards() {
    for (const c of this.cards) { killTweens(c); killTweens(c.inner); for (const t of [c.titleT, c.tagT, c.badge, ...(c.orbit || [])]) if (t && !t.destroyed) t.destroy(); c.destroy({ children: true }); }
    this.cards = []; this.fx.removeChildren().forEach(c => c.destroy()); this.backFx.removeChildren().forEach(c => c.destroy()); this.parts = []; this.rain = []; this.rainFx = null;
    this.raysL.removeChildren().forEach(r => r.destroy()); this.wash.alpha = 0; this.busy = false; this.pending = 0;
  }

  bar(html) { $('packbar').innerHTML = html; $('packbar').hidden = false; }

  close() {
    if (this.holdRes) this.holdRes();
    this.clearCards(); if (this.pack) { this.pack.destroy({ children: true }); this.pack = null; }
    this.layer.removeAllListeners(); this.layer.eventMode = 'none'; this.layer.visible = false; this.phase = null;
    $('packbar').hidden = true; $('packres').hidden = true; anim.speed = 1;
    this.o.setBoardVisible(true);
    const i = this.sets.findIndex(p => p.set === this.set); if (i >= 0) this.idx = i;
    this.showPicker();
  }
}

// results sheet buttons and card details
document.addEventListener('click', e => {
  const r = e.target.closest('#packres'); if (!r || !PackScreen.inst) return;
  const b = e.target.closest('button[data-a]'); if (b) { PackScreen.inst.onBar(b.dataset.a); return; }
  const c = e.target.closest('[data-card]'); if (c && PackScreen.inst.o.details) { const s = PackScreen.inst; const pull = s.session.find(x => x.num === c.dataset.num); s.o.details(s.db.get(c.dataset.card), pull && CONFIG.useCardImages && pull.img ? pull.img : undefined); }
});
