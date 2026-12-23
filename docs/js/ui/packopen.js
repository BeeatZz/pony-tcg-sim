// Pack opening: pick a set, open packs, flip cards, celebrate the rare ones. Pulls go to your collection.
import { tween, wait, killTweens, burst, shake, anim } from './fx.js?v=my0bpwt2';
import { artCanvas, faceCanvas, W as CW, H as CH } from './cardart.js?v=my0bpwt2';
import { CONFIG } from '../config.js?v=my0bpwt2';
import * as Journey from '../journey.js?v=my0bpwt2';
import { PRODUCTS, TIER, RARITY_NAME, openPack, loadCollection, addPulls, ownedById } from '../packs.js?v=my0bpwt2';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let ac;
function snd(f = 440, d = 0.08, type = 'sine', v = 0.06, slide = 0) {
  if (!PackScreen.sound) return;
  try {
    ac = ac || new AudioContext(); const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, f * slide), t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d + 0.02);
  } catch (e) { /* audio blocked */ }
}
const SFX = {
  flip: () => snd(950, 0.05, 'triangle', 0.04, 0.7), deal: () => snd(660, 0.06, 'triangle', 0.04, 1.4),
  tear: () => { snd(2400, 0.3, 'sawtooth', 0.025, 0.15); snd(90, 0.3, 'sine', 0.2, 0.5); },
  chime: () => [0, 4, 7, 12].forEach((n, i) => setTimeout(() => snd(523 * (2 ** (n / 12)), 0.35, 'sine', 0.06), i * 70)),
  fanfare: () => [0, 4, 7, 12, 16, 19].forEach((n, i) => setTimeout(() => snd(392 * (2 ** (n / 12)), 0.5, 'triangle', 0.06), i * 90)),
};

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); return PIXI.Texture.from(c); }
const hex = n => '#' + n.toString(16).padStart(6, '0');

export class PackScreen {
  static sound = true;
  constructor(app, opts) {
    this.app = app; this.o = opts; this.db = opts.db; this.pools = opts.pools;
    this.layer = new PIXI.Container(); this.layer.visible = false; app.stage.addChild(this.layer);
    this.dim = new PIXI.Graphics(); this.layer.addChild(this.dim);
    this.cardsL = new PIXI.Container(); this.layer.addChild(this.cardsL);
    this.fx = new PIXI.Container(); this.layer.addChild(this.fx);
    this.tex = new Map(); this.time = 0; this.cards = []; this.rays = new Set();
    this.T = {
      glow: canvasTex(380, 500, x => { x.shadowColor = '#fff'; x.shadowBlur = 34; x.beginPath(); x.roundRect(40, 40, 300, 420, 24); x.fillStyle = '#fff'; x.fill(); x.fill(); }),
      spark: canvasTex(64, 64, x => { x.fillStyle = '#fff'; x.beginPath(); x.moveTo(32, 0); x.quadraticCurveTo(35, 29, 64, 32); x.quadraticCurveTo(35, 35, 32, 64); x.quadraticCurveTo(29, 35, 0, 32); x.quadraticCurveTo(29, 29, 32, 0); x.fill(); }),
      dot: canvasTex(64, 64, x => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }),
      ring: canvasTex(256, 256, x => { x.shadowColor = '#fff'; x.shadowBlur = 18; x.strokeStyle = '#fff'; x.lineWidth = 10; x.beginPath(); x.arc(128, 128, 100, 0, 7); x.stroke(); }),
      rays: canvasTex(512, 512, x => { const g = x.createRadialGradient(256, 256, 20, 256, 256, 256); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; x.beginPath(); x.moveTo(256, 256); x.arc(256, 256, 256, a, a + Math.PI / 30); x.closePath(); x.fill(); } }),
      rainbow: canvasTex(256, 64, x => { const g = x.createLinearGradient(0, 0, 256, 0); [[0, 'rgba(255,255,255,0)'], [0.18, 'rgba(255,120,200,.9)'], [0.34, 'rgba(255,230,120,.9)'], [0.5, 'rgba(120,255,200,.9)'], [0.66, 'rgba(120,200,255,.9)'], [0.82, 'rgba(200,140,255,.9)'], [1, 'rgba(255,255,255,0)']].forEach(s => g.addColorStop(...s)); x.fillStyle = g; x.fillRect(0, 0, 256, 64); }),
      back: PIXI.Texture.from(opts.backCanvas()),
    };
    app.ticker.add(t => {
      if (!this.layer.visible) return;
      const raw = Math.min(t.deltaMS, 50); this.time += raw / 1000;
      if (this.pack && !this.pack.opening) { this.pack.rotation = Math.sin(this.time * 2.2) * 0.04; this.pack.scale.set(this.pack.baseS * (1 + Math.sin(this.time * 3) * 0.018)); }
      for (const c of this.cards) {
        if (c.destroyed) continue;
        if (c.pulse && !c.faceUp) c.glow.alpha = 0.4 + 0.45 * Math.sin(this.time * 6);
        if (c.holo && c.holo.visible) { c.holo.tilePosition.x = (this.time * 70 + c.x * 0.4) % 400; c.holo.tilePosition.y = this.time * 20; }
      }
      for (const r of this.rays) if (!r.destroyed) r.rotation += raw * 0.0005;
    });
    $('packbar').addEventListener('click', e => { const b = e.target.closest('button'); if (b) this.onBar(b.dataset.a); });
  }

  /* ---------- the set picker (HTML) ---------- */
  showPicker() {
    const col = loadCollection(), owned = ownedById(col);
    const jOn = Journey.isOn(), tix = Journey.tickets();
    const can = n => !jOn || tix >= n;
    $('packs').innerHTML = `<div class="sheet"><h2>Open packs</h2><p class="muted">Pull rates follow Kayou's published ratios (BP03 and BP04 use BP01's). You've opened ${col.packs} pack${col.packs === 1 ? '' : 's'}.</p>
      ${jOn ? `<p class="jline"><b>Journey:</b> you have ${tix} pack${tix === 1 ? '' : 's'} to open. Win daily challenges to earn more.</p>` : ''}
      <div class="products">${PRODUCTS.filter(p => this.pools[p.set]).map(p => {
        const ids = new Set(Object.values(this.pools[p.set]).flat().map(x => x.id));
        const have = [...ids].filter(id => owned[id]).length;
        return `<div class="prod" style="--a:${hex(p.color[0])};--b:${hex(p.color[1])}"><div class="pk"><b>${esc(p.name)}</b><span>${esc(p.set)}</span></div>
          <p class="muted">${have}/${ids.size} cards collected · ${col.opened[p.set] || 0} opened</p>
          <div class="row"><button class="go" data-set="${p.set}" data-n="1" ${can(1) ? '' : 'disabled'}>Open 1</button><button class="alt" data-set="${p.set}" data-n="${jOn ? Math.min(10, Math.max(tix, 1)) : 10}" ${can(2) ? '' : 'disabled'}>Open ${jOn ? Math.min(10, Math.max(tix, 1)) : 10}</button></div></div>`;
      }).join('')}</div>
      <div class="row"><button class="alt" id="packsBack">Back</button><button class="alt" id="packsCollection">View collection</button><label class="ck"><input type="checkbox" id="packSound" ${PackScreen.sound ? 'checked' : ''}> Sound</label></div></div>`;
    $('packs').hidden = false; document.body.dataset.screen = 'packs';
    $('packs').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'packsBack') { $('packs').hidden = true; this.o.onClose(); return; }
      if (b.id === 'packsCollection') { $('packs').hidden = true; this.o.onCollection(); return; }
      if (b.dataset.set) { $('packs').hidden = true; this.run(b.dataset.set, +b.dataset.n); }
    };
    $('packSound').onchange = e => { PackScreen.sound = e.target.checked; };
  }

  /* ---------- opening ---------- */
  layoutSize() {
    const W = this.app.screen.width, H = this.app.screen.height, portrait = H > W;
    const pw = portrait ? Math.min(W / 3.4, H * 0.3 / 1.4) : Math.min(W / 6.3, H * 0.44 / 1.4);
    return { W, H, portrait, pw, k: pw / CW };
  }
  positions(n) {
    const { W, H, portrait, pw } = this.layoutSize();
    if (portrait) return [...Array(n)].map((_, i) => { const row = i < 3 ? 0 : 1, cols = row ? n - 3 : Math.min(3, n), j = row ? i - 3 : i; return { x: W / 2 + (j - (cols - 1) / 2) * pw * 1.1, y: H * 0.46 + (row - 0.5) * pw * 1.4 * 1.08 }; });
    return [...Array(n)].map((_, i) => ({ x: W / 2 + (i - (n - 1) / 2) * pw * 1.12, y: H * 0.48 }));
  }

  async run(set, count) {
    this.set = set; this.left = count; this.product = PRODUCTS.find(p => p.set === set);
    this.o.setBoardVisible(false);
    this.layer.visible = true;
    const { W, H } = this.layoutSize();
    this.dim.clear().rect(0, 0, W, H).fill(0x0a0318); this.dim.alpha = 0.92;
    await this.nextPack();
  }

  packTexture(p) {
    const key = 'pack:' + p.set; if (this.tex.has(key)) return this.tex.get(key);
    const t = canvasTex(320, 460, x => {
      const g = x.createLinearGradient(0, 0, 320, 460); g.addColorStop(0, hex(p.color[0])); g.addColorStop(1, hex(p.color[1]));
      x.beginPath(); x.roundRect(0, 14, 320, 432, 18); x.fillStyle = g; x.fill();
      x.save(); x.beginPath(); x.roundRect(0, 14, 320, 432, 18); x.clip(); x.fillStyle = 'rgba(255,255,255,.2)';
      for (let i = -2; i < 6; i++) { x.beginPath(); x.moveTo(i * 80, 0); x.lineTo(i * 80 + 40, 0); x.lineTo(i * 80 + 200, 460); x.lineTo(i * 80 + 160, 460); x.fill(); } x.restore();
      x.fillStyle = '#e8e8f0'; x.fillRect(0, 0, 320, 18); x.fillRect(0, 442, 320, 18);
      x.textAlign = 'center'; x.font = '700 34px Grandstander, Nunito, system-ui, sans-serif'; x.lineWidth = 7; x.strokeStyle = '#2a1250';
      const words = p.name.split(' '); const lines = words.length > 2 ? [words.slice(0, 2).join(' '), words.slice(2).join(' ')] : [p.name];
      lines.forEach((l, i) => { x.strokeText(l, 160, 220 + i * 40); x.fillStyle = '#fff'; x.fillText(l, 160, 220 + i * 40); });
      x.font = '600 22px Grandstander, Nunito, system-ui, sans-serif'; x.fillText(`${p.set} · Booster pack`, 160, 330);
    });
    this.tex.set(key, t); return t;
  }

  cardTex(pull) {
    if (this.tex.has(pull.num)) return this.tex.get(pull.num);
    const d = this.db.get(pull.id);
    const t = PIXI.Texture.from(faceCanvas(d));
    this.tex.set(pull.num, t);
    if (CONFIG.useCardImages && pull.img) {
      const im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = () => { const rt = PIXI.Texture.from(artCanvas(im)); this.tex.set(pull.num, rt); for (const c of this.cards) if (!c.destroyed && c.pull.num === pull.num) { c.front.texture = rt; c.front.width = CW; c.front.height = CH; } };
      im.src = (CONFIG.boardImageUrl || CONFIG.imageUrl)(pull);
    }
    return t;
  }

  async nextPack() {
    // Journey: each pack uses one pack ticket
    if (Journey.isOn() && !Journey.spend(1)) { this.o.toast && this.o.toast('Journey: no packs left to open. Win a daily challenge to earn 3 more.'); this.close(); return; }
    this.clearCards();
    const { W, H, pw } = this.layoutSize();
    const ps = this.pack = new PIXI.Sprite(this.packTexture(this.product)); ps.anchor.set(0.5);
    ps.baseS = Math.min(W * 0.55, H * 0.55) / 460; ps.scale.set(ps.baseS); ps.x = W / 2; ps.y = H + 300; ps.rotation = -0.15;
    this.layer.addChild(ps);
    this.bar(`<b>${esc(this.product.name)}</b><span class="muted">${this.left} pack${this.left === 1 ? '' : 's'} left · tap the pack to open it</span><button data-a="done" class="alt">Stop</button>`);
    await tween(ps, { y: H * 0.48, rotation: 0 }, 650, 'outBack');
    ps.eventMode = 'static'; ps.cursor = 'pointer';
    ps.once('pointertap', () => this.tear());
  }

  async tear() {
    const ps = this.pack; ps.opening = true; ps.eventMode = 'none'; SFX.tear();
    for (let i = 0; i < 6; i++) await tween(ps, { rotation: (i % 2 ? 1 : -1) * 0.07 }, 45);
    ps.rotation = 0;
    await tween(ps.scale, { x: ps.baseS * 1.12, y: ps.baseS * 0.92 }, 120, 'outQuad');
    const fl = new PIXI.Sprite(this.T.dot); fl.anchor.set(0.5); fl.blendMode = 'add'; fl.x = ps.x; fl.y = ps.y; fl.scale.set(2); this.fx.addChild(fl);
    tween(fl.scale, { x: 30, y: 30 }, 450, 'outCubic'); tween(fl, { alpha: 0 }, 450).then(() => fl.destroy());
    burst(this.fx, this.T.spark, ps.x, ps.y, 70, { colors: [0xffffff, 0xffcf5a, 0xff9ad5, 0x9ad8ff], v: 10, g: 0.12, life: 1100, size: 1.3, unit: this.layoutSize().pw / 110 });
    await tween(ps, { alpha: 0 }, 160); ps.destroy(); this.pack = null;
    // roll the pack, highest rarity last for drama
    const pulls = openPack(this.pools, this.set).sort((a, b) => (TIER[a.rarity] || 0) - (TIER[b.rarity] || 0));
    const isNew = addPulls(loadCollection(), this.set, pulls);
    this.left--;
    const { k } = this.layoutSize(), pos = this.positions(pulls.length);
    const { W, H } = this.layoutSize();
    this.cards = pulls.map((pull, i) => {
      const c = new PIXI.Container(); c.pull = pull; c.tier = TIER[pull.rarity] || 0; c.isNew = isNew[i];
      c.inner = new PIXI.Container(); c.addChild(c.inner);
      c.glow = new PIXI.Sprite(this.T.glow); c.glow.anchor.set(0.5); c.glow.alpha = 0; c.glow.blendMode = 'add'; c.inner.addChild(c.glow);
      c.back = new PIXI.Sprite(this.T.back); c.back.anchor.set(0.5);
      c.front = new PIXI.Sprite(this.cardTex(pull)); c.front.anchor.set(0.5); c.front.width = CW; c.front.height = CH; c.front.visible = false;
      c.inner.addChild(c.back, c.front);
      if (c.tier >= 2) {
        const m = new PIXI.Graphics().roundRect(-CW / 2, -CH / 2, CW, CH, 20).fill(0xffffff);
        const h = new PIXI.TilingSprite({ texture: this.T.rainbow, width: CW, height: CH }); h.x = -CW / 2; h.y = -CH / 2; h.blendMode = 'add'; h.alpha = c.tier >= 3 ? 0.4 : 0.22; h.tileRotation = 0.55; h.tileScale.set(1.6); h.mask = m; h.visible = false;
        c.inner.addChild(m, h); c.holo = h;
      }
      c.x = W / 2; c.y = H * 0.48; c.scale.set(k * 0.3); c.alpha = 0; c.home = pos[i]; c.faceUp = false;
      this.cardsL.addChild(c);
      return c;
    });
    await Promise.all(this.cards.map((c, i) => Promise.all([tween(c, { x: c.home.x, y: c.home.y, alpha: 1 }, 520, 'outBack', i * 90), tween(c.scale, { x: k, y: k }, 520, 'outBack', i * 90)]).then(() => SFX.deal())));
    for (const c of this.cards) {
      if (c.tier >= 1) { c.glow.tint = c.tier >= 3 ? 0xff9ad5 : c.tier >= 2 ? 0xffcf5a : 0xcfe6ff; c.pulse = true; }
      c.eventMode = 'static'; c.cursor = 'pointer'; c.once('pointertap', () => this.reveal(c));
    }
    this.updateBar();
  }

  updateBar() {
    const all = this.cards.every(c => c.faceUp);
    this.bar(`<b>${esc(this.product.name)}</b><span class="muted">${all ? 'Added to your collection.' : 'Tap the cards to flip them.'}</span>` +
      (all ? (this.left > 0 ? `<button data-a="next" class="go">Next pack (${this.left} left)</button>` : '') + `<button data-a="more" class="${this.left > 0 ? 'alt' : 'go'}">Open another</button><button data-a="done" class="alt">Done</button>` : `<button data-a="all" class="go">Reveal all</button>`));
  }

  async reveal(c) {
    if (c.faceUp || c.revealing || c.destroyed) return;
    c.revealing = true; c.pulse = false;
    const { k } = this.layoutSize(), big = c.tier >= 2;
    if (big) {
      const r = new PIXI.Sprite(this.T.rays); r.anchor.set(0.5); r.blendMode = 'add'; r.x = c.x; r.y = c.y; r.tint = c.tier >= 3 ? 0xff9ad5 : 0xffd76a; r.alpha = 0; r.scale.set((CW * k) / 190);
      this.cardsL.addChildAt(r, this.cardsL.getChildIndex(c)); c.rays = r; this.rays.add(r); tween(r, { alpha: 0.9 }, 300); c.glow.alpha = 1;
      await tween(c.scale, { x: k * 1.18, y: k * 1.18 }, 380, 'outBack');
      for (let i = 0; i < 5; i++) await tween(c, { rotation: (i % 2 ? 1 : -1) * 0.05 }, 50);
      c.rotation = 0;
    }
    SFX.flip();
    await tween(c.inner.scale, { x: 0 }, big ? 220 : 130, 'inQuad');
    if (c.destroyed) return;
    c.front.visible = true; c.back.visible = false; c.faceUp = true; if (c.holo) c.holo.visible = true;
    await tween(c.inner.scale, { x: 1 }, big ? 220 : 130, 'outQuad');
    const unit = (CW * k) / 110;
    if (big) {
      (c.tier >= 3 ? SFX.fanfare : SFX.chime)(); shake(6);
      this.ring(c.x, c.y, c.tier >= 3 ? 0xff9ad5 : 0xffcf5a, 3, k);
      burst(this.fx, this.T.spark, c.x, c.y, c.tier >= 3 ? 80 : 45, { colors: c.tier >= 3 ? [0xff7ab6, 0xffcf5a, 0x7dffb0, 0x6fd3ff, 0xb98cff] : [0xffcf5a, 0xffffff], v: c.tier >= 3 ? 9 : 6, g: 0.05, life: 1200, size: 1.2, unit });
      await tween(c.scale, { x: k, y: k }, 300, 'outBack');
      tween(c.glow, { alpha: 0.55 }, 400);
    } else if (c.tier === 1) { this.ring(c.x, c.y, 0xcfe6ff, 1.6, k); tween(c.glow, { alpha: 0.35 }, 200); }
    else tween(c.glow, { alpha: 0 }, 200);
    this.label(c, big || c.tier === 1 ? RARITY_NAME[c.pull.rarity] : '', c.isNew);
    this.updateBar();
  }

  label(c, rarity, isNew) {
    const { k } = this.layoutSize(), y = c.y + CH * k * 0.58, size = Math.max(12, CW * k * 0.11);
    const parts = [rarity, isNew ? 'New!' : ''].filter(Boolean).join(' · ');
    if (!parts) return;
    const t = new PIXI.Text({ text: parts, style: { fontFamily: 'Grandstander, Nunito, system-ui, sans-serif', fontWeight: '700', fontSize: Math.round(size), fill: isNew && !rarity ? 0x9dffb0 : 0xffe08a, stroke: { color: 0x14062e, width: 4 }, align: 'center', wordWrap: true, wordWrapWidth: CW * k * 1.1 } });
    t.anchor.set(0.5, 0); t.x = c.x; t.y = y; t.alpha = 0; this.fx.addChild(t); tween(t, { alpha: 1 }, 250); c.labelT = t;
  }

  ring(x, y, col, size, k) {
    const s = new PIXI.Sprite(this.T.ring); s.anchor.set(0.5); s.blendMode = 'add'; s.tint = col; s.x = x; s.y = y;
    const kk = (CW * k) / 128; s.scale.set(kk * 0.25); this.fx.addChild(s);
    tween(s.scale, { x: kk * size, y: kk * size }, 520, 'outCubic'); tween(s, { alpha: 0 }, 520, 'inQuad').then(() => s.destroy());
  }

  async revealAll() {
    for (const c of this.cards) if (!c.faceUp && !c.revealing) { this.reveal(c); await wait(c.tier >= 2 ? 900 : 140); }
  }

  clearCards() {
    for (const c of this.cards) { if (c.rays) { this.rays.delete(c.rays); c.rays.destroy(); } if (c.labelT) c.labelT.destroy(); killTweens(c); c.destroy({ children: true }); }
    this.cards = []; this.fx.removeChildren();
  }

  bar(html) { $('packbar').innerHTML = html; $('packbar').hidden = false; }

  async onBar(a) {
    if (a === 'all') this.revealAll();
    else if (a === 'next') await this.nextPack();
    else if (a === 'more') { if (Journey.isOn() && Journey.tickets() < 1) { this.o.toast && this.o.toast('Journey: no packs left to open.'); return; } this.left = Math.max(this.left, 0) + 1; await this.nextPack(); }
    else if (a === 'done') this.close();
  }

  close() {
    this.clearCards(); if (this.pack) { this.pack.destroy(); this.pack = null; }
    this.layer.visible = false; $('packbar').hidden = true; anim.speed = 1;
    this.o.setBoardVisible(true);
    this.showPicker();
  }
}
