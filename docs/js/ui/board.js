// The battlefield, drawn with PixiJS on the GPU. It reads the engine's state, works out where
// every card belongs, and tweens cards there. Engine events add the flourishes (slams, clashes,
// banners). The look of the table comes from the chosen arena (arenas.js).
import { tween, wait, killTweens, stepAnim, burst, shake, anim } from './fx.js?v=my0d3qx1';
import { faceCanvas, backCanvas, artCanvas, shadowCanvas, cardColor, loadArt, W as CW, H as CH } from './cardart.js?v=my0d3qx1';
import { ARENAS } from './arenas.js?v=my0d3qx1';
import { sfx } from './sfx.js?v=my0d3qx1';
const hexN = h => parseInt(h.replace('#', '').slice(0, 6), 16);

const TAU = Math.PI * 2;

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); return PIXI.Texture.from(c); }

export class Board {
  constructor(app, handlers) {
    this.app = app; this.h = handlers;
    this.stage = app.stage;
    this.bg = new PIXI.Sprite(PIXI.Texture.EMPTY); this.stage.addChild(this.bg);
    this.zoneG = new PIXI.Graphics(); this.stage.addChild(this.zoneG);
    this.labels = new PIXI.Container(); this.stage.addChild(this.labels);
    this.root = new PIXI.Container(); this.root.sortableChildren = true; this.stage.addChild(this.root);
    this.fx = new PIXI.Container(); this.stage.addChild(this.fx);
    this.sprites = new Map(); this.faceTex = new Map(); this.artTex = new Map();
    this.highlight = new Map(); this.selected = new Set();
    this.T = {
      back: PIXI.Texture.from(backCanvas()),
      glow: canvasTex(380, 500, x => { x.shadowColor = '#fff'; x.shadowBlur = 34; x.beginPath(); x.roundRect(40, 40, 300, 420, 24); x.fillStyle = '#fff'; x.fill(); x.fill(); }),
      dot: canvasTex(64, 64, x => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(0.35, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }),
      spark: canvasTex(64, 64, x => { x.fillStyle = '#fff'; x.beginPath(); x.moveTo(32, 0); x.quadraticCurveTo(35, 29, 64, 32); x.quadraticCurveTo(35, 35, 32, 64); x.quadraticCurveTo(29, 35, 0, 32); x.quadraticCurveTo(29, 29, 32, 0); x.fill(); }),
      ring: canvasTex(256, 256, x => { x.shadowColor = '#fff'; x.shadowBlur = 18; x.strokeStyle = '#fff'; x.lineWidth = 10; x.beginPath(); x.arc(128, 128, 100, 0, 7); x.stroke(); }),
      shard: canvasTex(48, 48, x => { x.fillStyle = '#fff'; x.beginPath(); x.moveTo(6, 4); x.lineTo(44, 14); x.lineTo(18, 44); x.closePath(); x.fill(); x.strokeStyle = '#f2c14e'; x.lineWidth = 3; x.stroke(); }),
      rays: canvasTex(512, 512, x => { x.translate(256, 256); for (let i = 0; i < 18; i++) { x.rotate(Math.PI * 2 / 18); const g = x.createLinearGradient(0, 0, 0, -250); g.addColorStop(0, 'rgba(255,243,214,.9)'); g.addColorStop(1, 'rgba(255,243,214,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(0, 0); x.lineTo(-22, -250); x.lineTo(22, -250); x.closePath(); x.fill(); } }),
      shadow: PIXI.Texture.from(shadowCanvas()),
      star: canvasTex(96, 96, x => { const g = x.createRadialGradient(48, 44, 6, 48, 48, 44); g.addColorStop(0, '#fff4c2'); g.addColorStop(1, '#e89a1c'); x.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? 24 : 44; x.lineTo(48 + Math.cos(a) * rr, 50 + Math.sin(a) * rr); } x.closePath(); x.fillStyle = g; x.fill(); x.lineWidth = 5; x.strokeStyle = '#3a2c7a'; x.stroke(); }),
    };
    // drifting particles: petals, sparkles or little clouds, depending on the arena
    this.motes = new PIXI.Container(); this.stage.addChildAt(this.motes, 2);
    this.T.petal = canvasTex(48, 48, x => { x.fillStyle = '#fff'; x.beginPath(); x.ellipse(24, 24, 20, 11, 0.5, 0, 7); x.fill(); });
    for (let i = 0; i < 28; i++) { const m = new PIXI.Sprite(this.T.dot); m.anchor.set(0.5); m.alpha = 0; m.seed = Math.random() * 1000; this.motes.addChild(m); }
    this.arena = ARENAS.picnic;
    this.piles = {};
    this.slotHits = [];
    this.time = 0;
    app.ticker.add(t => {
      const raw = Math.min(t.deltaMS, 50); this.time += raw / 1000;
      stepAnim(raw, this.root, this.cw / 110 || 1);
      if (!anim.reduced && this.W) this.moveMotes();
      else this.motes.visible = false;
      for (const [iid, col] of this.highlight) { const s = this.sprites.get(iid); if (s) { s.glow.tint = col; s.glow.alpha = this.selected.has(iid) ? 1 : 0.35 + 0.3 * Math.sin(this.time * 5); } }
    });
    this.stage.eventMode = 'static'; this.stage.hitArea = app.screen;
    this.stage.on('pointertap', e => { if (e.target === this.stage) this.h.onBackground?.(); });
    this.stage.on('globalpointermove', e => this.dragMove(e));
    this.stage.on('pointerup', e => this.dragEnd(e)); this.stage.on('pointerupoutside', e => this.dragEnd(e));
    this.stage.on('pointerdown', () => { if (this.animating) anim.speed = 5; });
  }

  setArena(a) {
    this.arena = a || ARENAS.picnic;
    const M = this.arena.motes;
    this.motes.children.forEach((m, i) => { m.texture = M.mode === 'fall' ? this.T.petal : this.T.dot; m.tint = M.tints[i % M.tints.length]; m.blendMode = M.mode === 'rise' ? 'add' : 'normal'; });
    if (this.g && this.W) this.drawZones();
  }
  moveMotes() {
    const M = this.arena.motes, W = this.W, H = this.H;
    this.motes.children.forEach((m, i) => {
      const t = this.time * 0.03 + m.seed, sp = 0.5 + (i % 5) / 5, ph = (t * 40 * sp) % 1;
      const baseX = (Math.sin(m.seed) * 0.5 + 0.5) * W;
      if (M.mode === 'fall') { m.x = (baseX + Math.sin(t * 3 + i) * 40 + W) % W; m.y = ph * H; m.rotation = Math.sin(t * 4 + i) * 1.2; m.scale.set((0.14 + (i % 4) * 0.04) * M.size); m.alpha = 0.55 + 0.25 * Math.sin(t * 5 + i); }
      else if (M.mode === 'drift') { m.x = ((baseX + t * 30 * sp * 60) % (W + 200)) - 100; m.y = ((Math.cos(m.seed) * 0.5 + 0.5) * H + Math.sin(t * 2 + i) * 12); m.scale.set((0.5 + (i % 4) * 0.25) * M.size); m.alpha = 0.35; }
      else { m.x = (baseX + Math.sin(t * 3 + i) * 30) % W; m.y = H - ph * H; m.scale.set((0.12 + (i % 4) * 0.05) * M.size); m.alpha = 0.3 + 0.25 * Math.sin(t * 7 + i); }
    });
  }

  attach(game, me) {
    this.g = game; this.me = me;
    for (const s of this.sprites.values()) s.destroy({ children: true });
    this.sprites.clear(); this.highlight.clear(); this.selected.clear();
    this.fx.removeChildren();
    this.layout();
  }

  /* ---------- layout ---------- */
  layout() {
    const W = this.app.screen.width, H = this.app.screen.height;
    this.W = W; this.H = H; this.portrait = H > W * 1.05;
    const insetBottom = this.h.bottomInset ? this.h.bottomInset() : 0;
    const UH = H - insetBottom; this.UH = UH;
    const cw = this.portrait ? Math.min(W / 5.4, UH / 10.5) : Math.min(W / 13, UH / 7.4);
    this.cw = cw; this.ch = cw * 1.4; this.k = cw / CW;
    const ch = this.ch, cx = W / 2, gap = cw * 1.3;
    const L = this.L = {};
    if (this.portrait) {
      L.slotY = { me: UH * 0.565, opp: UH * 0.335 };
      L.storyY = { me: UH * 0.715, opp: UH * 0.2 };
      L.handY = { me: UH - ch * 0.42, opp: 46 + ch * 0.12 };
      L.pileY = { me: UH * 0.715, opp: UH * 0.2 };
      L.sceneY = { me: UH * 0.79, opp: UH * 0.13 };
      L.storyX0 = cw * 0.38; L.small = 0.42;
      L.pileX = { main: W - cw * 0.45, scene: W - cw * 1.2, retired: W - cw * 1.95 };
      L.sceneX = [cw * 0.35, W - cw * 0.35];
    } else {
      L.slotY = { me: UH * 0.6, opp: UH * 0.31 };
      L.storyY = { me: UH * 0.6, opp: UH * 0.31 };
      L.handY = { me: UH - ch * 0.36, opp: ch * 0.02 };
      L.pileY = { me: UH * 0.83, opp: UH * 0.09 };
      L.sceneY = { me: UH * 0.6, opp: UH * 0.31 };
      L.storyX0 = cw * 0.45; L.small = 0.52;
      const right = cx + gap * 1.6;
      L.pileX = { main: W - cw * 0.65, scene: W - cw * 1.75, retired: W - cw * 2.85 };
      L.sceneX = [right, W - cw * 0.4];
    }
    L.slotX = col => cx + (col - 1) * gap;
    this.drawZones();
    for (const [iid] of this.sprites) this.place(iid, 0);
    this.updatePiles();
  }

  side(owner) { return owner === this.me ? 'me' : 'opp'; }
  col(L) { return this.g.s.first === this.me ? L : 2 - L; }

  drawZones() {
    const g = this.zoneG, L = this.L, cw = this.cw, ch = this.ch, A = this.arena, sm = L.small;
    g.clear(); this.labels.removeChildren();
    const W = this.W, H = this.H;
    // the rectangles each side's spots take up, for the arena's scenery
    const rows = {}, piles = [];
    for (const sd of ['me', 'opp']) {
      const p0 = this.storyPos(sd, -1), p3 = this.storyPos(sd, 3), sw = cw * sm * 0.62;
      const boxes = [
        [L.slotX(0) - cw * 0.5, L.slotY[sd] - ch * 0.5, L.slotX(2) + cw * 0.5, L.slotY[sd] + ch * 0.5],
        [p0.x - cw * sm * 0.55, p0.y - ch * sm * 0.56, p3.x + cw * sm * 0.55, p0.y + ch * sm * 0.56],
        [L.sceneX[0], L.sceneY[sd] - ch * sm * 0.4, L.sceneX[1] + sw * 0.3, L.sceneY[sd] + ch * sm * 0.4],
      ];
      rows[sd] = { l: Math.min(...boxes.map(b => b[0])), t: Math.min(...boxes.map(b => b[1])), r: Math.max(...boxes.map(b => b[2])), b: Math.max(...boxes.map(b => b[3])) };
      for (const kind of ['main', 'scene', 'retired']) piles.push({ x: L.pileX[kind], y: L.pileY[sd], w: cw * sm, h: ch * sm });
    }
    const field = { l: Math.min(rows.me.l, rows.opp.l), t: Math.min(rows.me.t, rows.opp.t), r: Math.max(rows.me.r, rows.opp.r), b: Math.max(rows.me.b, rows.opp.b) };
    const geo = { W, H, cw, ch, field, rows, piles, mid: (L.slotY.me + L.slotY.opp) / 2, portrait: this.portrait };
    const c = document.createElement('canvas'); c.width = Math.round(W); c.height = Math.round(H); A.draw(c.getContext('2d'), geo);
    const old = this.bg.texture; this.bg.texture = PIXI.Texture.from(c); if (old && old !== PIXI.Texture.EMPTY) old.destroy(true);
    this.slotHits.forEach(s => s.destroy()); this.slotHits = [];
    const lab = (str, size) => this.text(str, size, A.label.fill, '800', A.label.stroke);
    for (const sd of ['me', 'opp']) {
      const y = L.slotY[sd], st = A.slot[sd];
      for (let k = 0; k < 3; k++) {
        const sx = L.slotX(k), fill = A.laneTints ? A.laneTints[this.laneOfCol(k)] : st.fill;
        g.roundRect(sx - cw * 0.5, y - ch * 0.5, cw, ch, cw * 0.09).fill({ color: fill, alpha: st.alpha }).stroke({ width: Math.max(2, cw * 0.025), color: st.stroke, alpha: 0.75 });
        const hit = new PIXI.Container(); hit.hitArea = new PIXI.Rectangle(sx - cw * 0.55, y - ch * 0.55, cw * 1.1, ch * 1.1); hit.eventMode = 'static';
        const s2 = sd, kk = k; hit.on('pointertap', () => this.h.onSlot?.(s2 === 'me' ? this.me : 1 - this.me, this.laneOfCol(kk)));
        this.root.addChild(hit); hit.zIndex = 1; this.slotHits.push(hit);
        if (sd === 'me') { const t = lab(`Lane ${this.laneOfCol(k) + 1}`, cw * 0.15); t.alpha = 0.8; t.x = sx; t.y = geo.mid; this.labels.addChild(t); }
      }
      // story track: a strip with a spot for each stage
      const p0 = this.storyPos(sd, -1), p3 = this.storyPos(sd, 3), T = A.track;
      g.roundRect(p0.x - cw * sm * 0.55, p0.y - ch * sm * 0.56, p3.x - p0.x + cw * sm * 1.1, ch * sm * 1.12, cw * 0.1).fill({ color: T.fill, alpha: T.alpha }).stroke({ width: 2, color: T.stroke, alpha: 0.8 });
      for (let k = 0; k < 4; k++) {
        const p = this.storyPos(sd, k);
        g.roundRect(p.x - cw * sm * 0.5, p.y - ch * sm * 0.5, cw * sm, ch * sm, 6).stroke({ width: 1.5, color: T.stroke, alpha: 0.45 });
        const t = lab(['I', 'II', 'III', 'IV'][k], cw * 0.13); t.x = p.x; t.y = p.y + (sd === 'me' ? ch * sm * 0.5 + cw * 0.1 : -ch * sm * 0.5 - cw * 0.1); this.labels.addChild(t);
      }
      // piles
      for (const [kind, label] of [['main', 'Deck'], ['scene', 'Scenes'], ['retired', 'Retired']]) {
        const px = L.pileX[kind], py = L.pileY[sd], P = A.pile;
        g.roundRect(px - cw * sm * 0.56, py - ch * sm * 0.54, cw * sm * 1.12, ch * sm * 1.08, 8).fill({ color: P.fill, alpha: P.alpha }).stroke({ width: 2, color: P.stroke, alpha: 0.6 });
        const t = lab(label, cw * 0.12); t.alpha = 0.9; t.x = px; t.y = py + (sd === 'me' || !this.portrait ? 1 : -1) * (ch * sm * 0.5 + cw * 0.11); this.labels.addChild(t);
      }
    }
  }

  laneOfCol(k) { return this.g.s.first === this.me ? k : 2 - k; }

  storyPos(sd, k) {
    const L = this.L, cw = this.cw, sm = L.small, step = cw * sm * 1.08;
    const x0 = L.storyX0 + cw * sm * 0.5;
    return { x: x0 + (k + 1) * step, y: L.storyY[sd] };
  }

  text(s, size, color = 0xffffff, weight = '700', stroke = 0x3b2a55) {
    const t = new PIXI.Text({ text: s, style: { fontFamily: "'Baloo 2', Nunito, system-ui, sans-serif", fontWeight: weight, fontSize: Math.max(10, Math.round(size)), fill: color, stroke: { color: stroke, width: Math.max(2, Math.round(size * 0.2)) }, align: 'center' } });
    t.anchor.set(0.5); t.resolution = Math.min(2, devicePixelRatio || 1);
    return t;
  }

  updatePiles() {
    const g = this.g; if (!g) return;
    for (const sd of ['me', 'opp']) {
      const P = g.P(sd === 'me' ? this.me : 1 - this.me);
      for (const [kind, arr] of [['main', P.main], ['scene', P.sceneDeck]]) {
        const key = sd + kind;
        let p = this.piles[key];
        if (!p) { p = new PIXI.Container(); for (let i = 0; i < 3; i++) { const s = new PIXI.Sprite(this.T.back); s.anchor.set(0.5); p.addChild(s); } p.count = this.text('', 14); p.addChild(p.count); this.root.addChild(p); this.piles[key] = p; }
        const k = this.k * this.L.small;
        p.x = this.L.pileX[kind]; p.y = this.L.pileY[sd]; p.zIndex = 5;
        p.children.forEach((s, i) => { if (s === p.count) return; s.scale.set(k); s.x = -i * 1.2; s.y = -i * 1.6; s.visible = arr.length > i * 10; });
        p.count.text = String(arr.length); p.count.style.fontSize = Math.round(this.cw * 0.2); p.count.y = 0;
      }
    }
  }

  /* ---------- card sprites ---------- */
  texFor(iid) {
    const d = this.g.D(iid);
    if (this.artTex.has(d.id)) return this.artTex.get(d.id);
    if (!this.faceTex.has(d.id)) {
      this.faceTex.set(d.id, PIXI.Texture.from(faceCanvas(d)));
      loadArt(d, img => {
        let t; try { t = PIXI.Texture.from(artCanvas(img)); } catch (e) { return; } this.artTex.set(d.id, t);
        for (const [x, s] of this.sprites) if (this.g.C(x) && this.g.C(x).id === d.id) { s.front.texture = t; s.front.width = CW; s.front.height = CH; }
      });
    }
    return this.faceTex.get(d.id);
  }

  sprite(iid) {
    let s = this.sprites.get(iid);
    if (s) return s;
    s = new PIXI.Container(); s.iid = iid;
    s.shadow = new PIXI.Sprite(this.T.shadow); s.shadow.anchor.set(0.5); s.shadow.alpha = 0.55; s.addChild(s.shadow);
    s.inner = new PIXI.Container(); s.addChild(s.inner);
    s.glow = new PIXI.Sprite(this.T.glow); s.glow.anchor.set(0.5); s.glow.alpha = 0; s.glow.blendMode = 'add'; s.inner.addChild(s.glow);
    s.back = new PIXI.Sprite(this.T.back); s.back.anchor.set(0.5);
    s.front = new PIXI.Sprite(this.texFor(iid)); s.front.anchor.set(0.5); s.front.width = CW; s.front.height = CH;
    s.inner.addChild(s.back, s.front);
    s.badge = new PIXI.Container(); s.badgeBg = new PIXI.Sprite(this.T.star); s.badgeBg.anchor.set(0.5); s.badgeBg.scale.set(1.05); s.badgeT = this.text('', 36, 0x2a1250, '800'); s.badgeT.style.stroke = { color: 0xfff4c2, width: 5 }; s.badgeT.y = 3;
    s.badge.addChild(s.badgeBg, s.badgeT); s.badge.x = CW / 2 - 36; s.badge.y = CH / 2 - 36; s.badge.visible = false; s.inner.addChild(s.badge);
    s.tok = this.text('', 28, 0xfff3d6); s.tok.anchor.set(0, 0.5); s.tok.x = -CW / 2 + 10; s.tok.y = -CH / 2 + 66; s.tok.visible = false; s.inner.addChild(s.tok);
    s.faceUp = null; s.eventMode = 'static'; s.cursor = 'pointer';
    s.on('pointerdown', e => this.dragStart(s, e));
    s.on('pointertap', () => { if (!this.dragMoved) this.h.onCard?.(iid); });
    s.on('pointerover', e => { if (e.pointerType !== 'mouse') return; this.h.onHover?.(iid); if (this.g.zoneOf(iid) === 'hand' && this.g.C(iid).owner === this.me && !this.drag) { this.handHover = iid; for (const x of this.g.P(this.me).hand) this.place(x, 140); } });
    s.on('pointerout', e => { if (e.pointerType !== 'mouse') return; this.h.onHover?.(null); if (this.handHover === iid) { this.handHover = null; if (this.g.C(iid)) for (const x of this.g.P(this.me).hand) this.place(x, 160); } });
    this.root.addChild(s); this.sprites.set(iid, s);
    // start where the card came from
    const c = this.g.C(iid), sd = this.side(c.owner);
    s.x = this.L.pileX.main; s.y = this.L.pileY[sd]; s.scale.set(this.k * this.L.small);
    this.setFace(s, false);
    return s;
  }

  setFace(s, up) { if (s.faceUp === up) return; s.faceUp = up; s.front.visible = up; s.back.visible = !up; }

  async flip(s, up, d = 220) {
    if (s.faceUp === up) return;
    await tween(s.inner.scale, { x: 0 }, d / 2, 'inQuad');
    if (s.destroyed) return;
    this.setFace(s, up);
    await tween(s.inner.scale, { x: 1 }, d / 2, 'outQuad');
  }

  // Where a card should be right now
  target(iid) {
    const g = this.g, c = g.C(iid), P = g.P(c.owner), sd = this.side(c.owner), L = this.L, cw = this.cw, ch = this.ch, k = this.k;
    const zone = g.zoneOf(iid);
    const t = { x: 0, y: 0, s: k, r: 0, up: true, z: 10, show: true };
    if (zone === 'hand') {
      const n = P.hand.length, i = P.hand.indexOf(iid);
      if (sd === 'me') {
        const maxW = this.portrait ? this.W * 0.82 : Math.min(this.W * 0.44, cw * 7.5);
        const step = n > 1 ? Math.min(cw * 0.78, maxW / (n - 1)) : 0, off = i - (n - 1) / 2;
        const sel = this.handSel === iid, hov = !sel && this.handHover === iid;
        t.x = this.W / 2 + off * step; t.y = L.handY.me + off * off * cw * 0.02 - (sel ? ch * 0.45 : hov ? ch * 0.3 : 0); t.r = sel || hov ? 0 : off * 0.04; t.z = 200 + i + (sel ? 100 : hov ? 80 : 0); t.s = k * (sel ? 1.25 : hov ? 1.15 : 1); t.lift = sel || hov ? 1 : 0.4;
      } else {
        const step = n > 1 ? Math.min(cw * 0.32, (this.portrait ? this.W * 0.5 : cw * 4) / (n - 1)) : 0, off = i - (n - 1) / 2;
        t.x = this.W / 2 + off * step; t.y = L.handY.opp; t.r = Math.PI - off * 0.04; t.s = k * 0.5; t.up = false; t.z = 150 + i;
      }
    } else if (zone === 'adventure') {
      const lane = P.slots.indexOf(iid);
      t.x = L.slotX(this.col(lane)); t.y = L.slotY[sd]; t.s = k * 0.94; t.r = c.tapped ? Math.PI / 2 : 0; t.z = 60;
    } else if (zone === 'item') {
      const h = c.holder, lane = P.slots.indexOf(h);
      t.x = L.slotX(this.col(lane)) + cw * 0.32; t.y = L.slotY[sd] + (sd === 'me' ? ch * 0.3 : -ch * 0.3); t.s = k * 0.5; t.z = 55; t.r = 0.12;
    } else if (zone === 'scenes') {
      const n = P.scenes.length, i = P.scenes.indexOf(iid);
      const [x0, x1] = L.sceneX, sw = cw * L.small * 0.62;
      const step = n > 1 ? Math.min(sw * 1.05, (x1 - x0 - sw) / (n - 1)) : 0;
      const dir = sd === 'me' ? 1 : -1;
      const base = this.portrait ? (sd === 'me' ? x0 + sw / 2 : x1 - sw / 2) : (sd === 'me' ? x0 + sw / 2 : x1 - sw / 2);
      t.x = base + dir * i * step; t.y = L.sceneY[sd] + (this.portrait ? 0 : (sd === 'me' ? ch * 0.36 : -ch * 0.36)); t.s = k * L.small * 0.62;
      t.up = c.faceUp; t.r = c.tapped ? Math.PI / 2 : 0; t.z = 20 + i;
      if (!this.portrait) { t.y = L.sceneY[sd]; }
    } else if (zone === 'plan') {
      const kk = P.plans.indexOf(iid), p = this.storyPos(sd, kk);
      t.x = p.x; t.y = p.y + (sd === 'me' ? -1 : 1) * ch * L.small * 0.22; t.s = k * L.small * 0.92; t.up = false; t.z = 30 + kk;
    } else if (iid === P.mc) {
      const p = this.storyPos(sd, P.stage);
      t.x = p.x; t.y = p.y + (P.stage < 0 ? 0 : (sd === 'me' ? ch * L.small * 0.28 : -ch * L.small * 0.28)); t.s = k * L.small * (P.stage < 0 ? 1 : 0.8); t.z = 45; t.r = P.mcTapped ? Math.PI / 2 : 0;
    } else if (P.story.includes(iid)) {
      const kk = P.story.indexOf(iid), p = this.storyPos(sd, kk);
      t.x = p.x; t.y = p.y; t.s = k * L.small; t.z = 25 + kk;
    } else if (zone === 'retired') {
      const i = P.retired.indexOf(iid);
      t.x = L.pileX.retired; t.y = L.pileY[sd]; t.s = k * L.small; t.z = 6 + Math.min(i, 40) * 0.01; t.show = i >= P.retired.length - 2;
    } else if (zone === 'main' || zone === 'sceneDeck') {
      t.x = zone === 'main' ? L.pileX.main : L.pileX.scene; t.y = L.pileY[sd]; t.s = k * L.small; t.up = false; t.show = false; t.z = 7;
    } else if (zone === 'resolving' || zone === 'revealed') {
      t.x = this.W / 2; t.y = this.UH * 0.46; t.s = k * 1.5; t.z = 900;
    } else t.show = false;
    return t;
  }

  place(iid, d = 260) {
    const c = this.g.C(iid); if (!c) return Promise.resolve();
    const t = this.target(iid);
    let s = this.sprites.get(iid);
    if (!s) { if (!t.show) return Promise.resolve(); s = this.sprite(iid); }
    s.zIndex = t.z;
    const lift = t.lift ?? (t.z >= 900 ? 1.2 : t.z >= 150 ? 0.4 : 0.15);
    s.shadow.visible = t.up || t.z >= 150; s.shadow.x = CW * 0.04 * (1 + lift * 2); s.shadow.y = CH * 0.04 * (1 + lift * 2); s.shadow.alpha = 0.35 + lift * 0.2;
    const ps = [];
    killTweens(s);
    if (d) { ps.push(tween(s, { x: t.x, y: t.y, rotation: t.r }, d, 'outCubic'), tween(s.scale, { x: t.s, y: t.s }, d, 'outCubic')); }
    else { s.x = t.x; s.y = t.y; s.rotation = t.r; s.scale.set(t.s); }
    if (s.faceUp !== t.up) ps.push(d ? this.flip(s, t.up, Math.min(220, d)) : (this.setFace(s, t.up), Promise.resolve()));
    // live inspiration badge on characters in play
    const zone = this.g.zoneOf(iid);
    if (zone === 'adventure') {
      const v = this.g.insp(iid), base = this.g.D(iid).insp || 0;
      s.badge.visible = true; s.badgeT.text = String(v);
      s.badgeT.style.fill = v > base ? 0x14703a : v < base ? 0xa0142e : 0x2a1250;
      const c2 = this.g.C(iid), tk = [c2.treat ? 'Treat' : '', c2.presents && c2.presents.length ? `Gift×${c2.presents.length}` : ''].filter(Boolean).join(' ');
      s.tok.text = tk; s.tok.visible = !!tk;
      s.badge.scale.set(v !== base ? 1.12 : 1);
    } else { s.badge.visible = false; s.tok.visible = false; }
    if (!t.show) return Promise.all(ps).then(() => { if (!s.destroyed && !this.target(iid).show) this.drop(iid); });
    return Promise.all(ps);
  }

  drop(iid) { const s = this.sprites.get(iid); if (s) { killTweens(s); s.destroy({ children: true }); this.sprites.delete(iid); } }

  syncAll(d = 260) {
    const g = this.g, ps = [];
    const visible = new Set();
    for (const p of g.s.players) for (const z of [p.hand, p.scenes, p.slots, p.plans, p.story, [p.mc], p.retired.slice(-2)]) for (const x of z) if (x) visible.add(x);
    for (const c of Object.values(g.s.cards)) { if (c.zone === 'item' || c.zone === 'resolving' || c.zone === 'revealed') visible.add(c.iid); }
    for (const x of visible) ps.push(this.place(x, d));
    for (const x of [...this.sprites.keys()]) if (!visible.has(x)) ps.push(this.place(x, d));
    this.updatePiles();
    return Promise.all(ps);
  }

  /* ---------- highlights and selection ---------- */
  setHighlights(map) {
    for (const [iid] of this.highlight) { const s = this.sprites.get(iid); if (s) s.glow.alpha = 0; }
    this.highlight = new Map(map); this.selected.clear();
  }
  toggleSelected(iid, on) { if (on) this.selected.add(iid); else this.selected.delete(iid); }
  selectHand(iid) { this.handSel = iid; for (const x of this.g.P(this.me).hand) this.place(x, 180); }

  /* ---------- dragging a hand card onto a lane ---------- */
  dragStart(s, e) {
    this.dragMoved = false;
    if (!this.h.canDrag?.(s.iid)) return;
    this.drag = { s, sx: e.global.x, sy: e.global.y, ox: s.x - e.global.x, oy: s.y - e.global.y };
  }
  dragMove(e) {
    const d = this.drag; if (!d) return;
    if (!this.dragMoved && Math.hypot(e.global.x - d.sx, e.global.y - d.sy) > 10) { this.dragMoved = true; killTweens(d.s); d.s.zIndex = 950; d.s.rotation = 0; }
    if (this.dragMoved) { d.s.x = e.global.x + d.ox; d.s.y = e.global.y + d.oy; }
  }
  dragEnd(e) {
    const d = this.drag; this.drag = null; if (!d || !this.dragMoved) return;
    const L = this.L; let lane = null;
    for (let k = 0; k < 3; k++) if (Math.abs(d.s.x - L.slotX(k)) < this.cw * 0.7 && Math.abs(d.s.y - L.slotY.me) < this.ch * 0.7) lane = this.laneOfCol(k);
    const handled = lane != null && this.h.onDrop?.(d.s.iid, lane);
    if (!handled) this.place(d.s.iid, 200);
    setTimeout(() => (this.dragMoved = false), 0);
  }

  /* ---------- flourishes ---------- */
  ring(x, y, col, size = 2.2) {
    const s = new PIXI.Sprite(this.T.ring); s.anchor.set(0.5); s.blendMode = 'add'; s.tint = col; s.x = x; s.y = y;
    const k = this.cw / 128; s.scale.set(k * 0.25); this.fx.addChild(s);
    tween(s.scale, { x: k * size, y: k * size }, 520, 'outCubic'); tween(s, { alpha: 0 }, 520, 'inQuad').then(() => s.destroy());
  }
  shatter(s) {
    if (!s || anim.reduced) return;
    const col = hexN(cardColor(this.g.D(s.iid)));
    burst(this.fx, this.T.shard, s.x, s.y, 26, { colors: [col, 0xfff3d6, 0xb9a8ff], v: 6, g: 0.22, unit: this.cw / 90, life: 900, size: 1.3, jx: this.cw * 0.7 });
  }
  flash(alpha = 0.5, color = 0xfff3d6) {
    if (anim.reduced) return;
    const f = new PIXI.Graphics().rect(0, 0, this.W, this.H).fill({ color }); f.alpha = alpha; f.blendMode = 'add'; this.fx.addChild(f);
    tween(f, { alpha: 0 }, 260, 'outQuad').then(() => f.destroy());
  }
  rays(x, y, dur = 900, scale = 1) {
    if (anim.reduced) return;
    const r = new PIXI.Sprite(this.T.rays); r.anchor.set(0.5); r.x = x; r.y = y; r.blendMode = 'add'; r.alpha = 0; r.scale.set(this.cw / 256 * 2.2 * scale); r.zIndex = -1; this.fx.addChildAt(r, 0);
    tween(r, { alpha: 0.65 }, 200); tween(r, { rotation: 0.6 }, dur, 'linear');
    return wait(dur - 300).then(() => tween(r, { alpha: 0 }, 300)).then(() => r.destroy());
  }
  floatText(x, y, str, color = 0xffffff, size = 1) {
    const t = this.text(str, this.cw * 0.24 * size, color); t.x = x; t.y = y; t.scale.set(0.5); this.fx.addChild(t);
    tween(t.scale, { x: 1, y: 1 }, 300, 'outBack'); tween(t, { y: y - this.cw * 0.6 }, 1100, 'outCubic').then(() => t.destroy()); tween(t, { alpha: 0 }, 350, 'linear', 800);
  }
  async banner(str, color = 0xf5a524) {
    const h = this.cw * 0.7, y = (this.L.slotY.me + this.L.slotY.opp) / 2;
    const band = new PIXI.Graphics();
    band.rect(0, -h / 2, this.W, h).fill({ color, alpha: 0.9 });
    band.rect(0, -h / 2, this.W, 4).fill({ color: 0xffffff, alpha: 0.9 }); band.rect(0, h / 2 - 4, this.W, 4).fill({ color: 0xffffff, alpha: 0.9 });
    band.y = y; band.scale.y = 0; this.fx.addChild(band);
    const dark = ((color >> 17) & 0x7f) << 16 | ((color >> 9) & 0x7f) << 8 | ((color >> 1) & 0x7f);
    const t = this.text(str, this.cw * 0.4, 0xffffff, '800', dark); t.x = this.W / 2; t.y = y; t.alpha = 0; t.scale.set(1.4); this.fx.addChild(t);
    await tween(band.scale, { y: 1 }, 180, 'outCubic');
    await Promise.all([tween(t, { alpha: 1 }, 200), tween(t.scale, { x: 1, y: 1 }, 260, 'outBack')]);
    await wait(420);
    tween(t, { alpha: 0 }, 200); await tween(band.scale, { y: 0 }, 220, 'inQuad'); t.destroy(); band.destroy();
  }

  // Play the engine's events in order, then settle every card where it belongs
  async play(events) {
    this.animating = true;
    const g = this.g;
    for (const e of events) {
      const s = e.iid ? this.sprites.get(e.iid) : null;
      switch (e.type) {
        case 'move': {
          if (e.to === 'hand' && (e.cause === 'deal' || e.cause === 'draw')) { sfx.draw(); this.place(e.iid, 300); await wait(e.cause === 'deal' ? 45 : 140); }
          else if (e.to === 'plan') { this.place(e.iid, 220); await wait(40); }
          else await this.place(e.iid, e.to === 'retired' ? 320 : 280);
          break;
        }
        case 'play': {
          if (e.event) { sfx.event(); await this.place(e.iid, 320); this.rays(this.W / 2, this.UH * 0.46, 1000); this.ring(this.W / 2, this.UH * 0.46, 0xffe08a, 3); burst(this.fx, this.T.spark, this.W / 2, this.UH * 0.46, 24, { colors: [0xffe08a, 0xffffff], v: 4, g: 0, unit: this.cw / 110 }); await wait(500); break; }
          const sp = this.sprites.get(e.iid); if (!sp) break;
          await this.place(e.iid, 280);
          const t = this.target(e.iid);
          await tween(sp.scale, { x: t.s * 1.35, y: t.s * 1.35 }, 140, 'outQuad');
          await tween(sp.scale, { x: t.s, y: t.s }, 110, 'inQuad');
          sfx.place(); shake(this.cw * 0.09); this.ring(t.x, t.y, 0xffe08a, 2.4); this.ring(t.x, t.y, 0xfff3d6, 1.4);
          burst(this.fx, this.T.dot, t.x, t.y + this.ch * 0.4, 18, { colors: [0xffffff, 0xffe08a], v: 4, g: 0.04, up: 1.4, life: 600, jx: this.cw * 0.8, unit: this.cw / 110 });
          break;
        }
        case 'adorn': await this.syncAll(260); break;
        case 'retire': {
          if (s) { sfx.shatter(); this.shatter(s); s.alpha = 0.35; }
          await this.place(e.iid, 360);
          if (s && !s.destroyed) s.alpha = 1;
          break;
        }
        case 'contact': {
          const a = this.sprites.get(e.a), b = this.sprites.get(e.b);
          if (a && b) {
            const ya = a.y, yb = b.y, mid = (ya + yb) / 2;
            this.ring((a.x + b.x) / 2, mid, 0xffffff, 1.4);
            // wind up, away from each other, then close in
            await Promise.all([tween(a, { y: ya - (mid - ya) * 0.12 }, 160, 'outQuad'), tween(b, { y: yb - (mid - yb) * 0.12 }, 160, 'outQuad')]);
            await Promise.all([tween(a, { y: ya + (mid - ya) * 0.3 }, 170, 'inQuad'), tween(b, { y: yb + (mid - yb) * 0.3 }, 170, 'inQuad')]);
          }
          break;
        }
        case 'contactResult': {
          const a = this.sprites.get(e.a), b = this.sprites.get(e.b);
          if (a && b) {
            const mid = (a.y + b.y) / 2, x = (a.x + b.x) / 2;
            this.floatText(a.x - this.cw * 0.35, a.y, String(e.ia), 0xffffff, 1.4); this.floatText(b.x + this.cw * 0.35, b.y, String(e.ib), 0xffffff, 1.4);
            await Promise.all([tween(a, { y: mid + (a.y > mid ? this.ch * 0.08 : -this.ch * 0.08) }, 120, 'inQuad'), tween(b, { y: mid + (b.y > mid ? this.ch * 0.08 : -this.ch * 0.08) }, 120, 'inQuad')]);
            sfx.clash(); this.flash(0.35); shake(this.cw * 0.14); this.ring(x, mid, 0xfff3d6, 2.8); burst(this.fx, this.T.spark, x, mid, 30, { colors: [0xffffff, 0xffe08a, 0xff9ad5], v: 7, g: 0.05, unit: this.cw / 110 });
            await wait(250);
          }
          break;
        }
        case 'buff': if (e.n) sfx.buff(e.n > 0); if (s && e.n) this.floatText(s.x, s.y - this.ch * 0.2, `${e.n > 0 ? '+' : ''}${e.n}`, e.n > 0 ? 0x9dffb0 : 0xff9a9a); else if (s && e.protect) this.floatText(s.x, s.y - this.ch * 0.2, 'Protected', 0x9fffd0); this.place(e.iid, 150); await wait(220); break;
        case 'token': sfx.token(); if (s) { this.floatText(s.x, s.y - this.ch * 0.3, e.removed ? 'Treat removed' : e.token === 'treat' ? 'Treat!' : `${e.kind}'s Present`, 0xffe08a, 0.8); this.ring(s.x, s.y, 0xffe08a, 1.2); } this.place(e.iid, 120); await wait(260); break;
        case 'unwrap': sfx.token(); if (s) { burst(this.fx, this.T.spark, s.x, s.y, 26, { colors: [0xff9ad5, 0xffe08a, 0x9ad8ff, 0xffffff], v: 5, g: 0.06, unit: this.cw / 110 }); this.floatText(s.x, s.y - this.ch * 0.3, 'Unwrapped!', 0xffb3e6, 0.9); } this.place(e.iid, 120); await wait(320); break;
        case 'protected': if (s) { this.ring(s.x, s.y, 0x9fffd0, 1.6); this.floatText(s.x, s.y, 'Saved', 0x9fffd0); } await wait(300); break;
        case 'tap': case 'untap': this.place(e.iid, 160); await wait(e.type === 'tap' ? 60 : 20); break;
        case 'flip': sfx.flip(); await this.place(e.iid, 240); if (e.cause === 'boost' && s) { this.ring(s.x, s.y, 0x9dffb0, 1.2); } break;
        case 'promote': {
          const P = g.P(e.player), sd = this.side(e.player), m = this.sprites.get(P.mc);
          sfx.promote();
          if (m) { const t = this.target(P.mc), y0 = m.y; await tween(m, { x: t.x, y: t.y }, 460, 'inOutCubic', 0, k2 => { m.y = y0 + (t.y - y0) * k2 - Math.sin(k2 * Math.PI) * this.cw * 0.5; }); this.ring(t.x, t.y, sd === 'me' ? 0xffcf5a : 0xff8fd0, 1.5); burst(this.fx, this.T.spark, t.x, t.y, 22, { colors: [0xffffff, 0xffcf5a], v: 4, unit: this.cw / 110 }); }
          this.floatText(this.storyPos(sd, P.stage).x, this.storyPos(sd, P.stage).y - this.ch * 0.4, `Stage ${['I', 'II', 'III', 'IV'][P.stage]}`, 0xffffff, 0.8);
          await wait(250); break;
        }
        case 'reveal': {
          const sp = this.sprites.get(e.iid);
          sfx.reveal();
          if (sp) { this.rays(this.W / 2, this.UH * 0.46, 1200, 1.2); killTweens(sp); sp.zIndex = 950; await Promise.all([tween(sp, { x: this.W / 2, y: this.UH * 0.46, rotation: 0 }, 300), tween(sp.scale, { x: this.k * 1.5, y: this.k * 1.5 }, 300)]); await this.flip(sp, true, 260); await wait(650); }
          break;
        }
        case 'revealTop': await this.syncAll(260); await wait(500); break;
        case 'trigger': if (e.trigger === 'triumph' || e.trigger === 'enlightenment') { sfx.triumph(); if (s) { this.rays(s.x, s.y, 900, 0.7); this.floatText(s.x, s.y - this.ch * 0.35, e.trigger === 'triumph' ? 'Triumph!' : 'Enlightenment!', 0xfff3d6, 0.9); } }
          if (s) { s.glow.tint = 0xffe08a; tween(s.glow, { alpha: 1 }, 120).then(() => tween(s.glow, { alpha: 0 }, 400)); this.ring(s.x, s.y, 0xffe08a, 1.3); } await wait(200); break;
        case 'activate': if (s) { burst(this.fx, this.T.spark, s.x, s.y, 16, { colors: [0xffe08a, 0xffffff], v: 3, g: 0, unit: this.cw / 110 }); } break;
        case 'turn': await this.syncAll(200); sfx.turn(e.player === this.me); this.h.onPhase?.(); await this.banner(e.player === this.me ? 'Your turn' : "Opponent's turn", e.player === this.me ? 0x4fa8e6 : 0xf07aa5); break;
        case 'phase': this.h.onPhase?.(); if (e.phase === 'contact') { sfx.clash(); await this.banner('Contact', 0xf5a524); } break;
        case 'lane': this.laneFlash(e.lane); await wait(160); break;
      }
    }
    await this.syncAll(240);
    this.animating = false; anim.speed = 1;
  }

  laneFlash(lane) {
    const x = this.L.slotX(this.col(lane)), y = (this.L.slotY.me + this.L.slotY.opp) / 2;
    const g = new PIXI.Graphics().roundRect(-this.cw * 0.62, -(this.L.slotY.me - this.L.slotY.opp) / 2 - this.ch * 0.6, this.cw * 1.24, this.L.slotY.me - this.L.slotY.opp + this.ch * 1.2, 12).fill({ color: 0xffffff, alpha: 0.08 }).stroke({ width: 2, color: 0xffe08a, alpha: 0.6 });
    g.x = x; g.y = y; this.fx.addChild(g); tween(g, { alpha: 0 }, 700, 'inQuad', 300).then(() => g.destroy());
  }
}
