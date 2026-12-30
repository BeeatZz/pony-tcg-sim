// The battlefield, drawn with PixiJS on the GPU. It reads the engine's state, works out where
// every card belongs, and tweens cards there. Engine events add the flourishes (slams, clashes,
// banners). Each side is drawn on its player's playmat (mats.js).
import { tween, wait, killTweens, stepAnim, burst, shake, anim } from './fx.js?v=my9p43kr';
import { faceCanvas, backCanvas, officialBack, onBacksLoaded, artCanvas, shadowCanvas, cardColor, loadArt, W as CW, H as CH } from './cardart.js?v=my9p43kr';
import { CONFIG } from '../config.js?v=my9p43kr';
import { loadMat } from './mats.js?v=my9p43kr';
import { EffectFX } from './effectfx.js?v=my9p43kr';
import { sfx } from './sfx.js?v=my9p43kr';
const hexN = h => parseInt(h.replace('#', '').slice(0, 6), 16);

const TAU = Math.PI * 2;
// pastel rainbow for sparkles, rings and banners
const RAINBOW = [0xff7fae, 0xffa95e, 0xffd84f, 0x6fd98a, 0x5ab8f2, 0xa98af0];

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
    this.sprites = new Map(); this.faceTex = new Map(); this.artTex = new Map(); this.wide = new Set(); this.staged = new Set();
    this.highlight = new Map(); this.selected = new Set();
    this.T = {
      back: PIXI.Texture.from(officialBack('main')), sceneBack: PIXI.Texture.from(officialBack('scene')),
      glow: canvasTex(380, 500, x => { x.shadowColor = '#fff'; x.shadowBlur = 34; x.beginPath(); x.roundRect(40, 40, 300, 420, 24); x.fillStyle = '#fff'; x.fill(); x.fill(); }),
      dot: canvasTex(64, 64, x => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(0.35, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }),
      spark: canvasTex(64, 64, x => { x.fillStyle = '#fff'; x.beginPath(); x.moveTo(32, 0); x.quadraticCurveTo(35, 29, 64, 32); x.quadraticCurveTo(35, 35, 32, 64); x.quadraticCurveTo(29, 35, 0, 32); x.quadraticCurveTo(29, 29, 32, 0); x.fill(); }),
      ring: canvasTex(256, 256, x => { x.shadowColor = '#fff'; x.shadowBlur = 18; x.strokeStyle = '#fff'; x.lineWidth = 10; x.beginPath(); x.arc(128, 128, 100, 0, 7); x.stroke(); }),
      ribbon: canvasTex(16, 44, x => { x.fillStyle = '#fff'; x.beginPath(); x.roundRect(2, 2, 12, 40, 4); x.fill(); }),
      beam: canvasTex(256, 1024, x => { const g = x.createLinearGradient(0, 1024, 0, 0); g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(118, 1024); x.lineTo(138, 1024); x.lineTo(256, 0); x.lineTo(0, 0); x.closePath(); x.fill(); }),
      shard: canvasTex(48, 48, x => { x.fillStyle = '#fff'; x.beginPath(); x.moveTo(6, 4); x.lineTo(44, 14); x.lineTo(18, 44); x.closePath(); x.fill(); x.strokeStyle = '#f2c14e'; x.lineWidth = 3; x.stroke(); }),
      rays: canvasTex(512, 512, x => { x.translate(256, 256); for (let i = 0; i < 18; i++) { x.rotate(Math.PI * 2 / 18); const g = x.createLinearGradient(0, 0, 0, -250); g.addColorStop(0, 'rgba(255,243,214,.9)'); g.addColorStop(1, 'rgba(255,243,214,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(0, 0); x.lineTo(-22, -250); x.lineTo(22, -250); x.closePath(); x.fill(); } }),
      shadow: PIXI.Texture.from(shadowCanvas()),
      star: canvasTex(96, 96, x => { const g = x.createRadialGradient(48, 44, 6, 48, 48, 44); g.addColorStop(0, '#fff4c2'); g.addColorStop(1, '#e89a1c'); x.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? 24 : 44; x.lineTo(48 + Math.cos(a) * rr, 50 + Math.sin(a) * rr); } x.closePath(); x.fillStyle = g; x.fill(); x.lineWidth = 5; x.strokeStyle = '#3a2c7a'; x.stroke(); }),
    };
    onBacksLoaded(kind => { const t = kind === 'scene' ? this.T.sceneBack : this.T.back; t.source.update(); });
    this.mats = { me: { id: 'ponyville' }, opp: { id: 'canterlot' } }; this.matImg = {};
    this.trayC = new PIXI.Container(); this.trayC.zIndex = 984; this.trayC.visible = false; this.trayG = new PIXI.Graphics(); this.trayC.addChild(this.trayG); this.root.addChild(this.trayC); this.tray = null;
    this.piles = {};
    this.slotHits = [];
    this.time = 0;
    app.ticker.add(t => {
      const raw = Math.min(t.deltaMS, 50); this.time += raw / 1000;
      stepAnim(raw, this.root, this.cw / 110 || 1);
      for (const [iid, col] of this.highlight) { const s = this.sprites.get(iid); if (s) { s.glow.tint = col; s.glow.alpha = this.selected.has(iid) ? 1 : 0.35 + 0.3 * Math.sin(this.time * 5); } }
    });
    this.stage.eventMode = 'static'; this.stage.hitArea = app.screen;
    this.stage.on('pointertap', e => { if (e.target === this.stage) this.h.onBackground?.(); });
    this.stage.on('globalpointermove', e => { this.dragMove(e); this.trayCheck(e.global); });
    this.stage.on('pointerup', e => this.dragEnd(e)); this.stage.on('pointerupoutside', e => this.dragEnd(e));
    this.stage.on('pointerdown', () => { this.clearBubble?.(); if (this.animating) anim.speed = 5; });   // a click anywhere closes an effect pop-up
    // ... and so does a click on anything else on the page (the choice bar, menus)
    document.addEventListener('pointerdown', ev => { if (this.bubble && ev.target !== app.canvas) this.clearBubble(); }, true);
  }

  // Each player's playmat: { id } or { id: 'custom', data } (a picture's data URL)
  setMats(me, opp) {
    this.mats = { me: me || { id: 'ponyville' }, opp: opp || { id: 'canterlot' } }; this.matImg = {};
    for (const sd of ['me', 'opp']) loadMat(this.mats[sd]).then(img => { this.matImg[sd] = img; if (this.g && this.W) this.drawZones(); });
  }

  attach(game, me) {
    this.spotlit = null; this.iidArt = new Map();
    this.revealSeq = new Map();
    game.on(e => { if (e.type === 'revealTop' && !e.peek) e.iids.forEach((x, i) => this.revealSeq.set(x, i)); });
    this.g = game; this.me = me; this.tray = null; if (this.trayC) this.trayC.visible = false;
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
    const L = this.L = {};
    if (this.portrait) {
      // Phone, upright: the board fills the screen like a pocket card game. Rival at the top, you at the
      // bottom, mirrored; lanes meet in the middle, where the action strip sits; your hand rises from the bottom.
      const cw = Math.min(W / 4.4, UH / 9.2);
      this.cw = cw; this.ch = cw * 1.4; this.k = cw / CW;
      const ch = this.ch, gap = Math.min(cw * 1.22, (W - cw) / 2.4), top = 50;
      L.mid = UH * 0.375;
      L.slotY = { me: L.mid + ch * 0.84, opp: L.mid - ch * 0.84 };
      L.storyY = { me: L.slotY.me + ch * 1.08, opp: Math.max(top + ch * 0.22, L.slotY.opp - ch * 1.16) };
      L.pileY = L.storyY;
      L.sceneY = { me: L.storyY.me + ch * 0.47, opp: L.storyY.opp + ch * 0.4 };
      L.handS = 1.08; L.handY = { me: UH - ch * L.handS * 0.5, opp: -ch * 0.3 };
      L.storyX0 = cw * 0.36; L.small = 0.48; L.pileS = 0.4; L.sceneS = 0.36; L.laneS = 1.12;
      L.pileX = { main: W - cw * 0.3, scene: W - cw * 0.75, retired: W - cw * 1.2 };
      L.sceneX = [cw * 0.25, W - cw * 0.25];
      L.slotX = col => W / 2 + (col - 1) * gap;
    } else {
      // Layout D: big equal lanes in the middle, each player's row along their edge, your hand
      // rising from the bottom edge between your story track and your piles.
      const cw = Math.min(UH * 0.178, W / 9);
      this.cw = cw; this.ch = cw * 1.4; this.k = cw / CW;
      const gap = cw * 1.45;
      L.slotY = { me: UH * 0.603, opp: UH * 0.305 };
      L.mid = UH * 0.454;
      // the rival's story row sits below the top buttons, with room for the Plans that peek out above it
      const oppY = Math.max(UH * 0.115, 54 + this.ch * 0.42 * 0.66), dy = oppY - UH * 0.115;
      L.storyY = { me: UH * 0.87, opp: oppY };
      L.pileY = { me: UH * 0.87, opp: UH * 0.115 + dy };
      L.sceneY = { me: UH * 0.875, opp: UH * 0.11 + dy };
      L.handY = { me: UH + cw * 0.35 - this.ch * 0.47, opp: UH * 0.09 };
      L.storyX0 = Math.max(16, cw * 0.12) + cw * 0.4; L.small = 0.42; L.pileS = 0.36; L.sceneS = { me: 0.52, opp: 0.41 }; L.laneS = 1;
      L.pileX = { main: W - cw * 1.1, scene: W - cw * 0.7, retired: W - cw * 0.3 - 6 };
      L.sceneStack = { right: W - cw * 1.46 - 6, width: cw * 1.03 };
      L.slotX = col => W / 2 + (col - 1) * gap;
      L.leader = { x: W / 2 - gap - cw * 1.55, s: 0.82 };   // the main character, big, beside the lanes
    }
    document.documentElement.style.setProperty('--boardMid', Math.round(L.mid ?? (L.slotY.me + L.slotY.opp) / 2) + 'px');
    this.closeTray(true);
    this.drawZones();
    for (const [iid] of this.sprites) this.place(iid, 0);
    this.updatePiles();
  }

  // The main character also travels along the story track: a small copy of the card stands on
  // the story card it has reached (or before the track, at the start), with a gold frame round it.
  markStage(sd, stage, mcIid) {
    this.stageMarks = this.stageMarks || {};
    let m = this.stageMarks[sd];
    if (!m) {
      m = new PIXI.Container(); m.zIndex = 29.5; m.g = new PIXI.Graphics(); m.addChild(m.g);
      m.mini = new PIXI.Sprite(PIXI.Texture.EMPTY); m.mini.anchor.set(0.5); m.addChild(m.mini);
      this.root.addChild(m); this.stageMarks[sd] = m; m.at = null;
    }
    m.visible = !!this.L.leader; if (!m.visible) return;
    const d = this.g.D(mcIid); m.mini.texture = this.artTex.get(d.id) || this.faceTex.get(d.id) || this.texFor(mcIid);
    const cw = this.cw, ch = this.ch, sm = this.L.small, w = cw * sm * 1.4 + 8, h = ch * sm / 1.4 + 8, ms = this.k * 0.3;
    m.mini.scale.set(ms); m.mini.rotation = this.g.P(sd === 'me' ? this.me : 1 - this.me).mcTapped ? Math.PI / 2 : 0;
    const p = stage >= 0 ? this.storyPos(sd, stage) : { x: this.L.storyX0 - cw * 0.2, y: this.L.storyY[sd] };
    m.g.clear(); if (stage >= 0) m.g.roundRect(-w / 2, -h / 2, w, h, 8).stroke({ width: 4, color: 0xf5c94a }).roundRect(-w / 2 - 3, -h / 2 - 3, w + 6, h + 6, 10).stroke({ width: 2, color: 0xffffff, alpha: 0.9 });
    // the little card stands on the story card's inner edge, toward the lanes
    m.mini.x = 0; m.mini.y = stage >= 0 ? (sd === 'me' ? -1 : 1) * (h / 2) : 0;
    const key = sd + stage + ':' + Math.round(p.x);
    if (m.at && m.at !== key && !anim.reduced) {
      const x0 = m.x, y0 = m.y;
      tween(m, { x: p.x, y: p.y }, 520, 'inOutCubic', 0, k2 => { m.y = y0 + (p.y - y0) * k2 - Math.sin(k2 * Math.PI) * cw * 0.4; });
    } else { m.x = p.x; m.y = p.y; }
    m.at = key;
  }

  /* ---------- scene tray: every scene at a readable size while you point at a stack ---------- */
  trayRect(sd) {
    const P = this.g.P(sd === 'me' ? this.me : 1 - this.me), n = Math.max(1, P.scenes.length), cw = this.cw, ch = this.ch, L = this.L;
    const s = 0.6, tw = cw * s, th = ch * s, gap = cw * 0.07, pad = cw * 0.12, head = cw * 0.26;
    const cols = Math.min(6, n), rows = Math.ceil(n / cols), w = Math.max(cw * 3.4, cols * tw + (cols - 1) * gap + pad * 2), h = head + rows * th + (rows - 1) * gap + pad * 2;
    let r = Math.min(this.W - 14, L.sceneStack.right + cw * 0.3), l = r - w, ss = L.sceneS[sd];
    let t = sd === 'me' ? L.sceneY.me - ch * ss / 2 - 16 - h : L.sceneY.opp + ch * ss / 2 + 16;
    if (this.pinScenes) { l = Math.max(8, (this.W - w) / 2); t = Math.max(8, Math.min(this.UH - h - 8, L.slotY[sd] - h / 2)); }   // choosing: centred over that side's lanes, clear of the side panel
    return { l, t, w, h, s, head, pos: i => ({ x: l + (w - (cols * tw + (cols - 1) * gap)) / 2 + tw / 2 + (i % cols) * (tw + gap), y: t + head + pad + th / 2 + Math.floor(i / cols) * (th + gap) }) };
  }
  openTray(sd) {
    if (this.tray === sd) return;
    this.closeTray(true); this.tray = sd;
    const R = this.trayRect(sd), P = this.g.P(sd === 'me' ? this.me : 1 - this.me);
    this.trayG.clear().roundRect(R.l, R.t, R.w, R.h, this.cw * 0.14).fill({ color: 0xfffaf2, alpha: 0.98 }).stroke({ width: 4, color: 0xffffff });
    this.trayC.children.slice(1).forEach(c => c.destroy());
    const ready = P.scenes.filter(x => !this.g.C(x).tapped).length, boost = P.scenes.filter(x => { const c = this.g.C(x); return c.faceUp && this.g.D(x).boost && c.noBoostTurn !== this.g.s.turn; }).length;
    const t = this.text(`${sd === 'me' ? 'Your' : "Rival's"} scenes · ${ready} of ${P.scenes.length} untapped · ${boost} can boost`, this.cw * 0.12, 0x3b2a55, '800', 0xfffaf2); t.anchor.set(0, 0.5); t.x = R.l + this.cw * 0.12; t.y = R.t + R.head * 0.62; this.trayC.addChild(t);
    this.trayC.visible = true;
    for (const iid of P.scenes) this.place(iid, 160);
  }
  // keep one side's scenes laid out big while you choose among them (null lets the tray close again)
  pinTray(sd) {
    this.pinScenes = !!sd;
    if (sd && !this.portrait) { this.tray = null; this.openTray(sd); } else if (!sd) this.closeTray();
  }
  closeTray(instant) {
    if (!this.tray) return; const sd = this.tray; this.tray = null; this.trayC.visible = false;
    if (this.g) for (const iid of this.g.P(sd === 'me' ? this.me : 1 - this.me).scenes) this.place(iid, instant ? 0 : 160);
  }
  trayCheck(p) {
    if (!this.tray || !this.g || this.pinScenes) return;
    const R = this.trayRect(this.tray), S = this.L.sceneStack, ss = this.L.sceneS[this.tray], y = this.L.sceneY[this.tray];
    const inTray = p.x >= R.l - 10 && p.x <= R.l + R.w + 10 && p.y >= R.t - 10 && p.y <= R.t + R.h + 10;
    const inStack = p.x >= S.right - S.width - 10 && p.x <= S.right + 10 && Math.abs(p.y - y) <= this.ch * ss / 2 + 20;
    const between = p.x >= Math.min(R.l, S.right - S.width) && p.x <= Math.max(R.l + R.w, S.right) && (this.tray === 'me' ? p.y >= R.t + R.h - 10 && p.y <= y : p.y <= R.t + 10 && p.y >= y);
    if (!inTray && !inStack && !between) this.closeTray();
  }

  side(owner) { return owner === this.me ? 'me' : 'opp'; }
  col(L) { return this.g.s.first === this.me ? L : 2 - L; }

  // The table: two playmats on wood, with the zones printed on them as frosted panels
  drawZones() {
    const g = this.zoneG, L = this.L, cw = this.cw, ch = this.ch, sm = L.small;
    g.clear(); this.labels.removeChildren();
    const W = this.W, H = this.H, UH = this.UH, mid = L.mid ?? (L.slotY.me + L.slotY.opp) / 2;
    const rect = { opp: { l: 12, t: 6, r: W - 12, b: mid - 9 }, me: { l: 12, t: mid + 9, r: W - 12, b: UH - 6 } };
    // backdrop: the table and the two mats
    const c = document.createElement('canvas'); c.width = Math.round(W); c.height = Math.round(H); const x = c.getContext('2d');
    const plank = Math.max(70, H / 8);
    for (let i = 0; i * plank < H; i++) { const gr = x.createLinearGradient(0, i * plank, 0, (i + 1) * plank); gr.addColorStop(0, i % 2 ? '#cf9663' : '#c98f5c'); gr.addColorStop(1, '#bd8250'); x.fillStyle = gr; x.fillRect(0, i * plank, W, plank); x.fillStyle = 'rgba(80,45,20,.25)'; x.fillRect(0, i * plank, W, 2); }
    for (const sd of ['opp', 'me']) {
      const r = rect[sd], w = r.r - r.l, h = r.b - r.t, rad = Math.min(26, cw * 0.16), img = this.matImg[sd];
      x.save(); x.shadowColor = 'rgba(60,35,15,.45)'; x.shadowBlur = 24; x.shadowOffsetY = 8; x.beginPath(); x.roundRect(r.l, r.t, w, h, rad); x.fillStyle = '#fffaf2'; x.fill(); x.restore();
      x.save(); x.beginPath(); x.roundRect(r.l, r.t, w, h, rad); x.clip();
      if (img) {
        const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, sc = Math.max(w / iw, h / ih);
        x.translate(r.l + w / 2, r.t + h / 2); if (sd === 'opp') x.rotate(Math.PI);
        x.drawImage(img, -iw * sc / 2, -ih * sc / 2, iw * sc, ih * sc); x.setTransform(1, 0, 0, 1, 0, 0);
        x.fillStyle = 'rgba(255,250,242,.18)'; x.fillRect(r.l, r.t, w, h);   // soften so cards stand out
      }
      x.restore();
      x.lineWidth = 5; x.strokeStyle = 'rgba(255,255,255,.92)'; x.beginPath(); x.roundRect(r.l + 2.5, r.t + 2.5, w - 5, h - 5, rad); x.stroke();
    }
    const old = this.bg.texture; this.bg.texture = PIXI.Texture.from(c); if (old && old !== PIXI.Texture.EMPTY) old.destroy(true);
    // printed zones
    const zone = (cx, cy, w, h, rr = 8) => g.roundRect(cx - w / 2, cy - h / 2, w, h, rr).fill({ color: 0xffffff, alpha: 0.26 }).stroke({ width: 2, color: 0xffffff, alpha: 0.9 });
    const lab = (str, size, xx, yy, al = 0.95) => { const t = this.text(str, size, 0xffffff, '800', 0x3b2a55); t.x = xx; t.y = yy; t.alpha = al; this.labels.addChild(t); return t; };
    this.slotHits.forEach(h => h.destroy()); this.slotHits = [];
    for (const sd of ['me', 'opp']) {
      const y = L.slotY[sd], dir = this.portrait && sd === 'opp' ? -1 : 1;   // labels sit below their cards (above the top bar's reach)
      for (let k = 0; k < 3; k++) {
        const sx = L.slotX(k); zone(sx, y, cw * L.laneS, ch * L.laneS, cw * 0.08);
        const hit = new PIXI.Container(); hit.hitArea = new PIXI.Rectangle(sx - cw * 0.55, y - ch * 0.55, cw * 1.1, ch * 1.1); hit.eventMode = 'static';
        const s2 = sd, kk = k; hit.on('pointertap', () => this.h.onSlot?.(s2 === 'me' ? this.me : 1 - this.me, this.laneOfCol(kk)));
        this.root.addChild(hit); hit.zIndex = 1; this.slotHits.push(hit);
      }
      // story track: the main character's spot, then stages I to IV (sideways cards)
      if (L.leader) { zone(L.leader.x, y, cw * L.leader.s, ch * L.leader.s, cw * 0.07); }
      else { const p0 = this.storyPos(sd, -1); zone(p0.x, p0.y, cw * sm, ch * sm, 6); }
      for (let k = 0; k < 4; k++) { const p = this.storyPos(sd, k); zone(p.x, p.y, cw * sm * 1.4, ch * sm / 1.4, 6); if (!this.portrait) lab(['I', 'II', 'III', 'IV'][k], cw * 0.12, p.x, p.y + dir * (ch * sm / 2.8 + cw * 0.1), 0.85); }
      // piles
      for (const [kind, label] of [['main', 'Deck'], ['scene', 'Scenes'], ['retired', 'Retired']]) {
        const px = L.pileX[kind], py = L.pileY[sd]; zone(px, py, cw * L.pileS + 6, ch * L.pileS + 6, 7);
        const t = !this.portrait && cw >= 80 ? lab(label, cw * 0.085, px, py + dir * (ch * L.pileS / 2 + cw * 0.1), 0.85) : null;
        if (kind === 'retired') {   // the whole spot opens the retirement area, even when it's empty
          (this.retLabel ||= {})[sd] = t;
          const owner = sd === 'me' ? this.me : 1 - this.me, hw = cw * L.pileS + 10, hh = ch * L.pileS + 10;
          const hit = new PIXI.Graphics().rect(px - hw / 2, py - hh / 2, hw, hh).fill({ color: 0xffffff, alpha: 0.001 }); hit.eventMode = 'static'; hit.cursor = 'pointer'; hit.zIndex = 1;
          hit.on('pointertap', () => this.h.onPile?.(owner)); this.root.addChild(hit); this.slotHits.push(hit);
        }
      }
      if (!this.portrait) { const S = L.sceneStack, ss = L.sceneS[sd]; zone(S.right - S.width / 2, L.sceneY[sd], S.width + 8, ch * ss + 8, 8); this.sceneLabel = this.sceneLabel || {}; this.sceneLabel[sd] = lab('Scenes', cw * 0.11, S.right - S.width / 2, L.sceneY[sd] + dir * (ch * ss / 2 + cw * 0.12), 0.85); }
      else {   // upright phones: the counts sit just under each scene row
        const ss = typeof L.sceneS === 'number' ? L.sceneS : L.small * 0.62, t = lab('', Math.max(11, cw * 0.11), sd === 'me' ? 6 : this.W - 6, L.sceneY[sd] + ch * ss / 2 + Math.max(9, cw * 0.1), 0.9);
        t.anchor.set(sd === 'me' ? 0 : 1, 0.5); (this.sceneLabel ||= {})[sd] = t;
      }
    }
    // lane names along the line between the mats
    if (!this.portrait) for (let k = 0; k < 3; k++) lab(`Lane ${this.laneOfCol(k) + 1}`, cw * 0.12, L.slotX(k), mid, 1);
    // contact order: arrows between the lanes point from the lane that contacts first to the next one
    for (let k = 0; k < 2; k++) {
      const fwd = this.laneOfCol(k + 1) > this.laneOfCol(k), x = (L.slotX(k) + L.slotX(k + 1)) / 2, y = mid, r = Math.max(7, cw * 0.075);
      const g = new PIXI.Graphics(), d = fwd ? 1 : -1, len = cw * 0.32;
      g.moveTo(x - d * len / 2, y).lineTo(x + d * (len / 2 - r * 0.6), y).stroke({ width: Math.max(3, cw * 0.028), color: 0x7653bd, alpha: 0.85, cap: 'round' });
      g.moveTo(x + d * len / 2, y).lineTo(x + d * (len / 2 - r * 1.3), y - r).lineTo(x + d * (len / 2 - r * 1.3), y + r).closePath().fill({ color: 0x7653bd, alpha: 0.85 });
      g.eventMode = 'none'; this.labels.addChild(g);
    }
    this.updateSceneLabels?.();
  }

  laneOfCol(k) { return this.g.s.first === this.me ? k : 2 - k; }

  storyPos(sd, k) {
    const L = this.L, cw = this.cw, sm = L.small;
    const mcW = L.leader ? -cw * 0.07 : cw * sm, stW = cw * sm * 1.4, gap = cw * 0.07;
    if (k < 0) return { x: L.storyX0 + Math.max(0, mcW) / 2, y: L.storyY[sd] };
    return { x: L.storyX0 + mcW + gap + stW / 2 + k * (stW + gap), y: L.storyY[sd] };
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
        if (!p) { p = new PIXI.Container(); for (let i = 0; i < 3; i++) { const s = new PIXI.Sprite(kind === 'scene' ? this.T.sceneBack : this.T.back); s.anchor.set(0.5); p.addChild(s); } p.count = this.text('', 14); p.addChild(p.count); this.root.addChild(p); this.piles[key] = p; }
        const k = this.k * this.L.pileS;
        p.x = this.L.pileX[kind]; p.y = this.L.pileY[sd]; p.zIndex = 5;
        p.children.forEach((s, i) => { if (s === p.count) return; s.scale.set(k); s.x = -i * 1.2; s.y = -i * 1.6; s.visible = arr.length > i * 10; });
        p.count.text = String(arr.length); p.count.style.fontSize = Math.round(this.cw * 0.2); p.count.y = 0;
      }
      if (this.sceneLabel && this.sceneLabel[sd]) { const ready = P.scenes.filter(x => !g.C(x).tapped).length, boost = P.scenes.filter(x => { const c = g.C(x); return c.faceUp && g.D(x).boost && c.noBoostTurn !== g.s.turn; }).length; this.sceneLabel[sd].text = P.scenes.length ? `${ready}/${P.scenes.length} untapped · ${boost} boost` : 'Scenes'; this.sceneLabel[sd].style.fontSize = this.portrait ? Math.max(11, Math.round(this.cw * 0.11)) : Math.round(this.cw * (P.scenes.length ? 0.085 : 0.11)); }
    }
  }

  /* ---------- card sprites ---------- */
  // A picture for one card on the table, e.g. the rival's custom leader (null puts the normal art back)
  setIidArt(iid, url) {
    this.iidArt = this.iidArt || new Map();
    if (!url) { this.iidArt.delete(iid); const s = this.sprites.get(iid); if (s) { s.front.texture = this.texFor(iid); s.front.width = CW; s.front.height = CH; } return; }
    const im = new Image(), web = /^https?:/.test(url);
    if (web) im.crossOrigin = 'anonymous';   // another printing's picture: through the same image cache as the rest of the table
    im.onload = () => { let t; try { t = PIXI.Texture.from(artCanvas(im)); } catch (e) { return; } if (this.g && this.g.C(iid) && img0 === this.g) { this.iidArt.set(iid, t); const s = this.sprites.get(iid); if (s) { s.front.texture = t; s.front.width = CW; s.front.height = CH; } } };
    const img0 = this.g;
    im.src = web && CONFIG.useCardImages ? (CONFIG.boardImageUrl || CONFIG.imageUrl)({ img: url }) : url;
  }
  forgetArt(id) { this.artTex.delete(id); this.faceTex.delete(id); }
  texFor(iid) {
    if (this.iidArt && this.iidArt.has(iid)) return this.iidArt.get(iid);
    const d = this.g.D(iid);
    if (this.artTex.has(d.id)) return this.artTex.get(d.id);
    if (!this.faceTex.has(d.id)) {
      this.faceTex.set(d.id, PIXI.Texture.from(faceCanvas(d)));
      loadArt(d, img => {
        let t; try { t = PIXI.Texture.from(artCanvas(img)); } catch (e) { return; } this.artTex.set(d.id, t);
        if (img.width > img.height) this.wide.add(d.id);
        for (const [x, s] of this.sprites) if (this.g.C(x) && this.g.C(x).id === d.id) { s.front.texture = t; s.front.width = CW; s.front.height = CH; if (this.wide.has(d.id)) this.place(x, 0); }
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
    s.back = new PIXI.Sprite(this.g.D(iid).type === 'scene' ? this.T.sceneBack : this.T.back); s.back.anchor.set(0.5);
    s.front = new PIXI.Sprite(this.texFor(iid)); s.front.anchor.set(0.5); s.front.width = CW; s.front.height = CH;
    s.inner.addChild(s.back, s.front);
    s.toks = new PIXI.Container(); s.inner.addChild(s.toks); s.tokKey = '';   // Treat / Present token cards resting on the card
    s.tag = new PIXI.Container(); s.tagBg = new PIXI.Graphics(); s.tagT = this.text('', 40, 0xffffff, '800'); s.tag.addChild(s.tagBg, s.tagT); s.tag.y = CH / 2 - 44; s.tag.visible = false; s.inner.addChild(s.tag);   // scene state: Ready, Tapped, Boost, Face-down
    s.badge = new PIXI.Container(); s.badgeBg = new PIXI.Sprite(this.T.star); s.badgeBg.anchor.set(0.5); s.badgeBg.scale.set(1.05); s.badgeT = this.text('', 36, 0x2a1250, '800'); s.badgeT.style.stroke = { color: 0xfff4c2, width: 5 }; s.badgeT.y = 3;
    s.badgeT.style.fontSize = 50; s.badgeBg.scale.set(1.45); s.badge.addChild(s.badgeBg, s.badgeT); s.badge.x = CW / 2 - 50; s.badge.y = CH / 2 - 50; s.badge.visible = false; s.inner.addChild(s.badge);
    s.cost = new PIXI.Container(); s.costBg = new PIXI.Graphics().circle(0, 0, 42).fill({ color: 0xf07aa5 }).stroke({ width: 7, color: 0xffffff }); s.costT = this.text('', 52, 0xffffff, '800', 0xa8355f); s.costT.y = 2;
    s.cost.addChild(s.costBg, s.costT); s.cost.x = -CW / 2 + 46; s.cost.y = -CH / 2 + 46; s.cost.visible = false; s.inner.addChild(s.cost);
    s.tok = this.text('', 28, 0xfff3d6); s.tok.anchor.set(0, 0.5); s.tok.x = -CW / 2 + 10; s.tok.y = -CH / 2 + 66; s.tok.visible = false; s.inner.addChild(s.tok);
    s.faceUp = null; s.eventMode = 'static'; s.cursor = 'pointer';
    s.on('pointerdown', e => this.dragStart(s, e));
    s.on('pointertap', e => { if (this.dragMoved) return; if (this.longFired) { this.longFired = false; return; } if (e.button === 2) return; sfx.cardTap(); this.h.onCard?.(iid); });
    // right-click, or press and hold on touch, always opens the card's details (handy while choosing targets)
    s.on('rightclick', () => this.h.onInfo?.(iid));
    s.on('pointerdown', e => { if (e.pointerType !== 'touch') return; clearTimeout(this.longT); this.longT = setTimeout(() => { if (!this.dragMoved) { this.longFired = true; this.h.onInfo?.(iid); } }, 520); });
    s.on('pointerup', () => clearTimeout(this.longT)); s.on('pointerupoutside', () => clearTimeout(this.longT));
    s.on('pointerover', e => { if (e.pointerType !== 'mouse') return; this.h.onHover?.(iid);
      if (this.g.zoneOf(iid) === 'hand' && this.g.C(iid).owner === this.me && !this.drag) { const now = performance.now(); if (now - (this.lastFwip || 0) > 55) { this.lastFwip = now; sfx.cardHover(); } }
      if (!this.portrait && this.g.zoneOf(iid) === 'scenes' && !this.drag) this.openTray(this.side(this.g.C(iid).owner)); if (this.g.zoneOf(iid) === 'hand' && this.g.C(iid).owner === this.me && !this.drag) { this.handHover = iid; for (const x of this.g.P(this.me).hand) this.place(x, 140); } });
    s.on('pointerout', e => { if (e.pointerType !== 'mouse') return; this.h.onHover?.(null); if (this.handHover === iid) { this.handHover = null; if (this.g.C(iid)) for (const x of this.g.P(this.me).hand) this.place(x, 160); } });
    this.root.addChild(s); this.sprites.set(iid, s);
    // start where the card came from
    const c = this.g.C(iid), sd = this.side(c.owner);
    s.x = this.L.pileX.main; s.y = this.L.pileY[sd]; s.scale.set(this.k * this.L.pileS);
    this.setFace(s, false);
    return s;
  }

  // A face-down card normally shows its back; your own face-down scenes show their front, dimmed, so you know what they are
  setFace(s, up) {
    const peek = !up && this.peekable(s.iid);
    if (s.faceUp === up && s.peek === peek) return; s.faceUp = up; s.peek = peek;
    s.front.visible = up || peek; s.back.visible = !up && !peek; s.front.alpha = peek ? 0.55 : 1; s.front.tint = peek ? 0x9aa6ff : 0xffffff;
  }
  peekable(iid) { const g = this.g; if (!g || iid == null || !g.C(iid)) return false; const c = g.C(iid); return c.owner === this.me && g.zoneOf(iid) === 'scenes' && !c.faceUp; }
  tokenTex(id) {
    this.tokTex = this.tokTex || new Map(); if (this.tokTex.has(id)) return this.tokTex.get(id);
    const d = this.g.db.get(id); if (!d) return null;
    const t = { tex: PIXI.Texture.from(faceCanvas(d)) }; this.tokTex.set(id, t);
    loadArt(d, img => { try { t.tex = PIXI.Texture.from(artCanvas(img)); } catch (e) { return; } for (const [, sp] of this.sprites) if (sp.tokKey) { sp.tokKey = ''; this.drawTokens(sp); } });
    return t;
  }
  tokenId(kind) { if (kind === 'treat') return 'TK01'; for (const [id, d] of this.g.db) if (d.type === 'token' && d.name === `${kind}'s Present`) return id; return null; }
  // the Treat and each Present as small token cards in a row along the bottom edge, shrinking so they never overlap
  drawTokens(s) {
    const c = this.g.C(s.iid), on = c && this.g.zoneOf(s.iid) === 'adventure', kinds = on ? [...(c.treat ? ['treat'] : []), ...(c.presents || [])] : [];
    const key = kinds.join('|'); if (key === s.tokKey) return; s.tokKey = key;
    s.toks.removeChildren().forEach(x => x.destroy());
    if (!kinds.length) return;
    const n = kinds.length, gap = CW * 0.03, maxW = CW * 0.36, w = Math.min(maxW, (CW * 0.7 - gap * (n - 1)) / n), h = w * CH / CW, total = n * w + (n - 1) * gap, cx = -CW * 0.13;   // clear of the Inspiration star
    kinds.forEach((k, i) => {
      const id = this.tokenId(k), t = id && this.tokenTex(id); if (!t) return;
      const sp = new PIXI.Sprite(t.tex); sp.anchor.set(0.5); sp.width = w; sp.height = h;
      const fr = new PIXI.Graphics().roundRect(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8, 10).fill({ color: 0xffffff }).stroke({ width: 3, color: k === 'treat' ? 0xef6a2c : 0x2f6fd0 });
      const one = new PIXI.Container(); one.addChild(fr, sp); one.x = cx - total / 2 + w / 2 + i * (w + gap); one.y = CH / 2 - h * 0.42; one.rotation = (i - (n - 1) / 2) * 0.04;
      s.toks.addChild(one);
    });
  }
  setTag(s, text, color) {
    if (!text) { s.tag.visible = false; return; }
    if (s.tagT.text !== text || s.tagColor !== color) { s.tagT.text = text; s.tagColor = color; const w = s.tagT.width + 34, h = 58; s.tagBg.clear().roundRect(-w / 2, -h / 2, w, h, h / 2).fill({ color }).stroke({ width: 4, color: 0xffffff }); }
    s.tag.visible = true;
  }

  async flip(s, up, d = 220) {
    if (s.faceUp === up) { this.setFace(s, up); return; }
    await tween(s.inner.scale, { x: 0 }, d / 2, 'inQuad');
    if (s.destroyed) return;
    this.setFace(s, up);
    await tween(s.inner.scale, { x: 1 }, d / 2, 'outQuad');
  }

  // With the mouse on a hand card, the cards to its right slide over so the raised card no longer
  // covers the next one, and the raised card and those to its left slide the other way by the same amount.
  handSpread(hand, i, cardW, step, grow, cx, left, right) {
    const h = this.handHover != null && this.handSel == null ? hand.indexOf(this.handHover) : -1;
    if (h < 0) return 0;
    const n = hand.length, need = Math.max(0, cardW * grow / 2 + cardW / 2 - step + 6) / 2;
    // keep the whole fan inside its space: slide it back if either end would spill over
    const lo = cx - (n - 1) / 2 * step - (h > 0 ? need : need) - cardW / 2, hi = cx + (n - 1) / 2 * step + (h < n - 1 ? need : -need) + cardW / 2;
    const fix = hi > right ? right - hi : lo < left ? left - lo : 0;
    return (i > h ? need : -need) + fix;
  }

  // Where a card should be right now
  target(iid) {
    const g = this.g, c = g.C(iid), P = g.P(c.owner), sd = this.side(c.owner), L = this.L, cw = this.cw, ch = this.ch, k = this.k;
    const zone = g.zoneOf(iid);
    const t = { x: 0, y: 0, s: k, r: 0, up: true, z: 10, show: true };
    if (zone === 'hand') {
      const n = P.hand.length, i = P.hand.indexOf(iid);
      if (sd === 'me' && !this.portrait) {
        // a big fan rising from the bottom edge, between your story track and your scenes
        const left = this.storyPos('me', 3).x + cw * L.small * 0.7 + cw * 0.15, right = L.sceneStack.right - L.sceneStack.width - cw * 0.15;
        const cs = 0.94, cardW = cw * cs, span = Math.max(0, right - left - cardW);
        const step = n > 1 ? Math.min(cw * 0.7, span / (n - 1)) : 0, off = i - (n - 1) / 2;
        const sel = this.handSel === iid, hov = !sel && this.handHover === iid;
        t.x = (left + right) / 2 + off * step + this.handSpread(P.hand, i, cardW, step, 1.08, (left + right) / 2, left, right); t.r = sel || hov ? 0 : Math.max(-0.2, Math.min(0.2, off * 0.06));
        t.y = sel || hov ? this.UH - ch * cs * 0.56 - 8 : L.handY.me + Math.abs(off) * cw * 0.03;
        t.s = k * cs * (sel ? 1.12 : hov ? 1.08 : 1); t.z = 200 + i + (sel ? 100 : hov ? 80 : 0); t.lift = sel || hov ? 1 : 0.4;
      } else if (sd === 'opp' && !this.portrait) {
        const step = n > 1 ? Math.min(cw * 0.2, cw * 1.6 / (n - 1)) : 0, off = i - (n - 1) / 2;
        t.x = this.W / 2 + off * step; t.y = L.handY.opp + Math.abs(off) * cw * 0.02; t.r = Math.PI - Math.max(-0.25, Math.min(0.25, off * 0.07)); t.s = k * 0.36; t.up = false; t.z = 150 + i;
      } else if (sd === 'me') {
        const hs = L.handS || 1, maxW = this.portrait ? this.W - cw * hs * 1.12 - 10 : Math.min(this.W * 0.44, cw * 7.5);   // upright: the outer cards stay on screen, fan tilt included
        const step = n > 1 ? Math.min(cw * hs * 0.78, maxW / (n - 1)) : 0, off = i - (n - 1) / 2;
        const sel = this.handSel === iid, hov = !sel && this.handHover === iid;
        t.x = this.W / 2 + off * step + this.handSpread(P.hand, i, cw * hs, step, 1.1, this.W / 2, 4, this.W - 4); t.y = L.handY.me + off * off * cw * 0.015 - (sel ? ch * 0.5 : hov ? ch * 0.3 : 0); t.r = sel || hov ? 0 : off * 0.035; t.z = 200 + i + (sel ? 100 : hov ? 80 : 0); t.s = k * hs * (sel ? 1.2 : hov ? 1.1 : 1); t.lift = sel || hov ? 1 : 0.4;
      } else {
        const step = n > 1 ? Math.min(cw * 0.22, (this.portrait ? this.W * 0.35 : cw * 4) / (n - 1)) : 0, off = i - (n - 1) / 2;
        t.x = this.W / 2 + off * step; t.y = L.handY.opp; t.r = Math.PI - off * 0.04; t.s = k * 0.45; t.up = false; t.z = 150 + i;
      }
    } else if (zone === 'adventure') {
      const lane = P.slots.indexOf(iid);
      t.x = L.slotX(this.col(lane)); t.y = L.slotY[sd]; t.s = k * L.laneS; t.r = c.tapped ? Math.PI / 2 : 0; t.z = 60;
    } else if (zone === 'item') {
      const h = c.holder, lane = P.slots.indexOf(h);
      // tucked behind its holder but sticking well out to the side, so the item is easy to spot and click
      t.x = L.slotX(this.col(lane)) + cw * 0.46; t.y = L.slotY[sd] + (sd === 'me' ? ch * 0.22 : -ch * 0.22); t.s = k * 0.6; t.z = 55; t.r = 0.16;
    } else if (zone === 'scenes' && !this.portrait) {
      const n = P.scenes.length, i = P.scenes.indexOf(iid);
      t.up = c.faceUp; t.r = c.tapped ? Math.PI / 2 : 0;
      if (this.tray === sd) { const R = this.trayRect(sd), p = R.pos(i); t.x = p.x; t.y = p.y; t.s = k * R.s * (c.tapped ? 0.78 : 1); t.z = 986 + i; t.r = c.tapped ? Math.PI / 2 : 0; t.lift = 1; }
      else {
        const S = L.sceneStack, ss = L.sceneS[sd], sw = cw * ss, step = n > 1 ? Math.min(cw * 0.25, (S.width - sw) / (n - 1)) : 0;
        t.x = S.right - S.width + sw / 2 + i * step; t.y = L.sceneY[sd]; t.s = k * ss; t.z = 20 + i;
      }
    } else if (zone === 'scenes') {
      const n = P.scenes.length, i = P.scenes.indexOf(iid);
      const [x0, x1] = L.sceneX, ss = typeof L.sceneS === 'number' ? L.sceneS : L.small * 0.62, sw = cw * ss;
      const step = n > 1 ? Math.min(sw * 0.75, (x1 - x0 - sw) / (n - 1)) : 0;
      const dir = sd === 'me' ? 1 : -1;
      const base = sd === 'me' ? x0 + sw / 2 : x1 - sw / 2;
      t.x = base + dir * i * step; t.y = L.sceneY[sd] + (this.portrait ? 0 : (sd === 'me' ? ch * 0.36 : -ch * 0.36)); t.s = k * ss;
      t.up = c.faceUp; t.r = c.tapped ? Math.PI / 2 : 0; t.z = 20 + i;
      if (!this.portrait) { t.y = L.sceneY[sd]; }
    } else if (zone === 'plan') {
      const kk = P.plans.indexOf(iid), p = this.storyPos(sd, kk);
      t.x = p.x; t.y = p.y + (sd === 'me' ? 1 : -1) * ch * L.small * 0.36; t.s = k * L.small * 0.92; t.up = false; t.z = 30 + kk; t.r = Math.PI / 2;   // lying over the outer edge of its story stage, labelled (see place)
    } else if (iid === P.mc && L.leader) {
      t.x = L.leader.x; t.y = L.slotY[sd]; t.s = k * L.leader.s; t.z = 45; t.r = P.mcTapped ? Math.PI / 2 : 0;
      this.markStage(sd, P.stage, iid);
    } else if (iid === P.mc) {
      const p = this.storyPos(sd, P.stage);
      t.x = p.x; t.y = p.y + (P.stage < 0 ? 0 : (sd === 'me' ? -ch * L.small * 0.32 : ch * L.small * 0.32)); t.s = k * L.small * (P.stage < 0 ? 1 : 0.62); t.z = 45; t.r = P.mcTapped ? Math.PI / 2 : 0;
    } else if (P.story.includes(iid)) {
      const kk = P.story.indexOf(iid), p = this.storyPos(sd, kk);
      t.x = p.x; t.y = p.y; t.z = 25 + kk;
      t.s = k * L.small * (this.wide.has(this.g.D(iid).id) ? 1 : 0.72);   // drawn faces are upright: shrink them to fit the sideways spot
    } else if (zone === 'retired') {
      const i = P.retired.indexOf(iid);
      t.x = L.pileX.retired; t.y = L.pileY[sd]; t.s = k * L.pileS; t.z = 6 + Math.min(i, 40) * 0.01; t.show = i >= P.retired.length - 2;
    } else if (zone === 'main' || zone === 'sceneDeck') {
      t.x = zone === 'main' ? L.pileX.main : L.pileX.scene; t.y = L.pileY[sd]; t.s = k * L.pileS; t.up = false; t.show = false; t.z = 7;
    } else if (zone === 'resolving' || zone === 'revealed') {
      if (this.choosing && zone === 'resolving') { const d = this.dockPos(); t.x = d.x; t.y = d.y; t.s = d.s; t.z = 900; }   // out of the way while you pick targets
      else {
        // several cards revealed at once (e.g. Twilight Sparkle's Present) sit side by side instead of on top of each other
        // in the order they were revealed, top card on the left: the same order the choice window lists them in
        const seq = this.revealSeq || new Map();
        const row = Object.values(g.s.cards).filter(x => x.zone === zone).map(x => x.iid).sort((a, b) => (seq.get(a) ?? 99) - (seq.get(b) ?? 99)), n = row.length, i = Math.max(0, row.indexOf(iid));
        const bs = this.bigScale() * (n > 1 ? Math.min(1, 0.92 * this.W / (n * CW * this.bigScale() * 1.08)) : 1), step = CW * bs * 1.08;
        t.x = this.W / 2 + (i - (n - 1) / 2) * step; t.y = this.UH * 0.46; t.s = bs; t.z = 900 + i;
      }
    } else t.show = false;
    if (this.duel && (iid === this.duel.a || iid === this.duel.b) && zone === "adventure") { t.y += (this.duel.mid - t.y) * 0.22; t.z = 960; }   // contestants stay drawn in while a contact plays out
    return t;
  }

  place(iid, d = 260) {
    if (iid === this.spotlit) return Promise.resolve();   // held centre stage by the victory animation
    const c = this.g.C(iid); if (!c) return Promise.resolve();
    const t = this.target(iid);
    if (this.staged.has(iid)) t.up = false;
    if (this.wide.has(this.g.D(iid).id) && !(this.g.zoneOf(iid) === 'plan')) t.r += Math.PI / 2;
    // the rival's cards on the table face them (turned round), but their numbers stay upright for you
    const zn = this.g.zoneOf(iid), turned = this.side(c.owner) === 'opp' && zn !== 'hand' && t.z < 850;
    if (turned) t.r += Math.PI;
    let s = this.sprites.get(iid);
    if (!s) { if (!t.show) return Promise.resolve(); s = this.sprite(iid); }
    if (s.turned !== turned) {
      s.turned = turned; const q = turned ? -1 : 1;
      s.badge.rotation = s.tok.rotation = turned ? Math.PI : 0;
      s.badge.x = q * (CW / 2 - 50); s.badge.y = q * (CH / 2 - 50);
      s.tok.anchor.set(turned ? 1 : 0, 0.5); s.tok.x = q * (-CW / 2 + 10); s.tok.y = q * (-CH / 2 + 66);
    }
    s.zIndex = t.z;
    const lift = t.lift ?? (t.z >= 900 ? 1.2 : t.z >= 150 ? 0.4 : 0.15);
    s.shadow.visible = t.up || t.z >= 150; s.shadow.x = CW * 0.04 * (1 + lift * 2); s.shadow.y = CH * 0.04 * (1 + lift * 2); s.shadow.alpha = 0.35 + lift * 0.2;
    const ps = [];
    killTweens(s);
    if (d) { ps.push(tween(s, { x: t.x, y: t.y, rotation: t.r }, d, 'outCubic'), tween(s.scale, { x: t.s, y: t.s }, d, 'outCubic')); }
    else { s.x = t.x; s.y = t.y; s.rotation = t.r; s.scale.set(t.s); }
    if (s.faceUp !== t.up) ps.push(d ? this.flip(s, t.up, Math.min(220, d)) : (this.setFace(s, t.up), Promise.resolve()));
    else this.setFace(s, t.up);
    // live inspiration badge on characters in play
    const zone = this.g.zoneOf(iid);
    if (zone === 'adventure') {
      const v = this.g.insp(iid), base = this.g.D(iid).insp || 0;
      s.badge.visible = true; s.badgeT.text = String(v);
      s.badgeT.style.fill = v > base ? 0x14703a : v < base ? 0xa0142e : 0x2a1250;
      s.tok.visible = false;
      s.badge.scale.set(v !== base ? 1.12 : 1);
    } else { s.badge.visible = false; s.tok.visible = false; }
    this.drawTokens(s);
    // scenes: say what each one can do right now (shown when they're big enough to read: in the tray or a row)
    if (zone === 'scenes' && (this.tray === this.side(c.owner) || this.pinScenes)) {
      const d1 = this.g.D(iid), canBoost = c.faceUp && d1.boost && c.noBoostTurn !== this.g.s.turn;
      if (!c.faceUp) this.setTag(s, c.owner === this.me ? 'Face-down' : '', 0x5b4f8a);
      else if (c.tapped) this.setTag(s, canBoost ? 'Tapped · Boost' : 'Tapped', 0x8a8098);
      else this.setTag(s, canBoost ? 'Ready · Boost' : 'Ready', 0x2aa37b);
    } else this.setTag(s, '');
    s.tag.rotation = zone === 'scenes' && c.tapped && this.tray === this.side(c.owner) ? -Math.PI / 2 : 0;   // keep the tag upright on a turned card
    s.tag.scale.set(1); s.tag.y = CH / 2 - 44;
    if (zone === 'plan' && !c.faceUp) {
      // Plans: a readable label on the small face-down card (not once it's turned over)
      this.setTag(s, 'Plan', 0x6b5a8e);
      s.tag.y = 0; s.tag.scale.set(2.3); s.tag.rotation = -t.r;   // big enough to read on the small card, upright for you
    }
    // cost bubble on cards in your hand, and Inspiration on characters in your hand
    const inHand = zone === 'hand' && c.owner === this.me, d0 = this.g.D(iid);
    s.cost.visible = inHand && d0.cost != null; if (s.cost.visible) s.costT.text = String(this.g.cost ? this.g.cost(iid) : d0.cost);
    if (inHand && d0.type === 'character' && d0.insp != null) { s.badge.visible = true; s.badgeT.text = String(d0.insp); s.badgeT.style.fill = 0x2a1250; s.badge.scale.set(1); }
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
    this.highlight = new Map(map); this.selected.clear(); this.drawPicks();
    const was = this.choosing; this.choosing = this.highlight.size > 0;
    if (was !== this.choosing) for (const c of Object.values(this.g.s.cards)) if (c.zone === 'resolving' || c.zone === 'revealed') this.place(c.iid, 280);
  }
  // Where a resolving card waits while you choose: beside the lanes, clear of every slot and of the side panel
  dockPos() {
    const L = this.L, cw = this.cw;
    if (this.portrait) {   // just above your hand, at the right edge (the bar covers the middle row)
      const handTop = L.handY.me - this.ch * (L.handS || 1) * 0.5, s = Math.min(this.ch * 0.8 / CH, cw * 0.8 / CW);
      return { x: this.W - CW * s / 2 - 8, y: handTop - CH * s / 2 - 6, s };
    }
    const bar = typeof document !== 'undefined' && document.getElementById('bar'), br = bar && !bar.hidden ? bar.getBoundingClientRect() : null;
    const laneR = L.slotX(2) + cw * (L.laneS || 1) / 2, barL = br && br.width ? br.left : this.W - 284, room = Math.max(60, barL - laneR - 16);
    const s = Math.min(room / CW, this.UH * 0.3 / CH);
    return { x: Math.min(laneR + 8 + CW * s / 2, this.W - CW * s / 2 - 8), y: L.mid ?? this.UH * 0.45, s };
  }
  // A chosen target is dyed pink with a numbered check, so several picks read at a glance
  toggleSelected(iid, on) {
    if (on) this.selected.add(iid); else this.selected.delete(iid);
    this.drawPicks();
  }
  drawPicks() {
    let n = 0;
    for (const [iid, s] of this.sprites) {
      if (s.destroyed) continue;
      const on = this.selected.has(iid);
      if (on && !s.pick) {
        const c = new PIXI.Container(), dye = new PIXI.Graphics().roundRect(-CW / 2, -CH / 2, CW, CH, 22).fill({ color: 0xff4fa8, alpha: 0.34 }).stroke({ width: 14, color: 0xff4fa8 });
        const dot = new PIXI.Graphics().circle(0, 0, 46).fill({ color: 0xff4fa8 }).stroke({ width: 8, color: 0xffffff });
        const t = this.text('✓', 52, 0xffffff, '800', 0xc2185b); dot.x = t.x = CW / 2 - 40; dot.y = t.y = -CH / 2 + 40;
        c.addChild(dye, dot, t); c.num = t; s.inner.addChild(c); s.pick = c; c.scale.set(0.7); tween(c.scale, { x: 1, y: 1 }, 180, 'outBack');
      } else if (!on && s.pick) { s.pick.destroy({ children: true }); s.pick = null; }
    }
    // number them in the order they were chosen when more than one can be picked
    const order = [...this.selected];
    if (order.length > 1) order.forEach((iid, i) => { const s = this.sprites.get(iid); if (s && s.pick) s.pick.num.text = String(i + 1); });
    else order.forEach(iid => { const s = this.sprites.get(iid); if (s && s.pick) s.pick.num.text = '✓'; });
    void n;
  }
  selectHand(iid) { this.handSel = iid; for (const x of this.g.P(this.me).hand) this.place(x, 180); }

  /* ---------- dragging a hand card onto a lane ---------- */
  dragStart(s, e) {
    this.dragMoved = false;
    if (!this.h.canDrag?.(s.iid)) return;
    this.drag = { s, sx: e.global.x, sy: e.global.y, ox: s.x - e.global.x, oy: s.y - e.global.y };
  }
  dragMove(e) {
    const d = this.drag; if (!d) return;
    if (!this.dragMoved && Math.hypot(e.global.x - d.sx, e.global.y - d.sy) > 10) { this.dragMoved = true; killTweens(d.s); d.s.zIndex = 950; d.s.rotation = 0; sfx.cardPick(); }
    if (this.dragMoved) { d.s.x = e.global.x + d.ox; d.s.y = e.global.y + d.oy; }
  }
  dragEnd(e) {
    const d = this.drag; this.drag = null; if (!d || !this.dragMoved) return;
    const L = this.L; let lane = null;
    for (let k = 0; k < 3; k++) if (Math.abs(d.s.x - L.slotX(k)) < this.cw * 0.7 && Math.abs(d.s.y - L.slotY.me) < this.ch * 0.7) lane = this.laneOfCol(k);
    // events (and anything else that needs no lane) can be dropped anywhere above your hand
    const aboveHand = d.s.y < L.handY.me - this.ch * 0.35;
    const handled = (lane != null || aboveHand) && this.h.onDrop?.(d.s.iid, lane);
    if (!handled) sfx.cardTap();
    if (!handled) this.place(d.s.iid, 200);
    setTimeout(() => (this.dragMoved = false), 0);
  }

  /* ---------- flourishes ---------- */
  // A Preplan going off: the grandest effect in the game. The card is centre stage; behind it light
  // rays turn and rainbow rings burst, the screen shakes, and sparkles shower from its edges.
  async preplanFx(iid) {
    sfx.preplan();
    const sp = this.sprites.get(iid), x = this.W / 2, y = this.UH * 0.46;
    const wide = this.wide.has(this.g.D(iid).id), bs = (wide ? Math.min(this.W * 0.5 / CH, this.UH * 0.5 / CW) : this.bigScale() * 0.9), w = (wide ? CH : CW) * bs, h = (wide ? CW : CH) * bs;
    if (sp) { killTweens(sp); sp.zIndex = 950; await Promise.all([tween(sp, { x, y, rotation: wide ? Math.PI / 2 : 0 }, 260), tween(sp.scale, { x: bs, y: bs }, 260, 'outBack')]); if (!sp.faceUp) await this.flip(sp, true, 200); }
    const dim = new PIXI.Graphics().rect(0, 0, this.W, this.H).fill({ color: 0x1e1230, alpha: 0.5 }); dim.zIndex = 930; dim.alpha = 0; this.root.addChild(dim); tween(dim, { alpha: 1 }, 200);
    if (!anim.reduced) {
      const r = new PIXI.Sprite(this.T.rays); r.anchor.set(0.5); r.x = x; r.y = y; r.zIndex = 940; r.alpha = 0; r.tint = 0xfff1a8; r.scale.set(Math.max(w, h) / 256 * 1.6); this.root.addChild(r);
      tween(r, { alpha: 0.9 }, 220); tween(r, { rotation: 0.9 }, 1800, 'linear'); wait(1400).then(() => tween(r, { alpha: 0 }, 400)).then(() => r.destroy());
    }
    shake(this.cw * 0.22); this.flash(0.3, 0xffffff);
    this.halo(x, y, w, h); wait(380).then(() => this.halo(x, y, w, h));
    for (let i = 0; i < 3; i++) wait(i * 160).then(() => this.ring(x, y, RAINBOW[i * 2], 4 + i * 0.8, 3, true));
    this.edgeSparkles(x, y, w, h); wait(250).then(() => this.edgeSparkles(x, y, w, h));
    burst(this.fx, this.T.spark, x, y - h * 0.55, 30, { colors: RAINBOW, v: 6, g: 0.12, up: 3, unit: this.cw / 90, life: 1200, jx: w });
    this.floatText(x, y - h / 2 - this.cw * 0.25, 'Preplan!', 0xffffff, 1.3);
    await wait(1600);
    tween(dim, { alpha: 0 }, 300).then(() => dim.destroy());
  }

  // You won: your leader card flies to centre stage, spotlights sweep, streamers rain down and a
  // fanfare plays. About two and a half seconds, then the results window takes over.
  async victory(iid) {
    sfx.fanfare();
    const W = this.W, H = this.H, x = W / 2, y = this.UH * 0.5;
    const dim = new PIXI.Graphics().rect(0, 0, W, H).fill({ color: 0x1e1230, alpha: 0.55 }); dim.zIndex = 930; dim.alpha = 0; this.root.addChild(dim); tween(dim, { alpha: 1 }, 250);
    const sp = this.sprites.get(iid), bs = this.bigScale() * 0.92;
    this.spotlit = iid;
    const extra = [];
    if (!anim.reduced) {
      // spotlights from the bottom corners, swaying across the card
      for (const [bx, dir] of [[W * 0.08, 1], [W * 0.92, -1], [W * 0.5, 0]]) {
        const b = new PIXI.Sprite(this.T.beam); b.anchor.set(0.5, 1); b.x = bx; b.y = H + 10; b.zIndex = 935; b.blendMode = 'add';
        b.tint = dir === 0 ? 0xfff1a8 : dir > 0 ? 0xffc2e2 : 0xc7b5ff; b.alpha = 0; b.scale.set(H / 1024 * 0.42, H / 1024 * 1.25);
        b.rotation = dir * 0.62; this.root.addChild(b); extra.push(b);
        tween(b, { alpha: dir === 0 ? 0.35 : 0.5 }, 300);
        const sway = async () => { for (let k = 0; k < 3 && !b.destroyed; k++) { await tween(b, { rotation: dir * 0.62 + (k % 2 ? 0.22 : -0.22) * (dir || 1) }, 520, 'inOutCubic'); } };
        sway();
      }
      const r = new PIXI.Sprite(this.T.rays); r.anchor.set(0.5); r.x = x; r.y = y; r.zIndex = 940; r.alpha = 0; r.tint = 0xfff1a8; r.scale.set(this.UH / 256 * 0.9); this.root.addChild(r); extra.push(r);
      tween(r, { alpha: 0.8 }, 300); tween(r, { rotation: 1.2 }, 2600, 'linear');
    }
    if (sp) {
      killTweens(sp); sp.zIndex = 950; if (!sp.faceUp) this.flip(sp, true, 200);
      sp.rotation = -0.3;
      await Promise.all([tween(sp, { x, y, rotation: 0 }, 420, 'outBack'), tween(sp.scale, { x: bs, y: bs }, 420, 'outBack')]);
    }
    const w = CW * bs, h = CH * bs;
    shake(this.cw * 0.14); this.flash(0.35, 0xffffff);
    this.halo(x, y, w, h);
    for (let i = 0; i < 3; i++) wait(i * 150).then(() => this.ring(x, y, RAINBOW[i * 2], 2.4 + i * 0.5, 2, true));
    this.edgeSparkles(x, y, w, h);
    this.floatText(x, y - h / 2 - this.cw * 0.28, 'Victory!', 0xffffff, 1.6);
    // confetti cannons from the bottom corners, then streamers drifting down from the top
    burst(this.fx, this.T.ribbon, 0, H, 40, { colors: RAINBOW, v: 7, up: 11, g: 0.2, unit: this.cw / 80, life: 1800, size: 1.2 });
    burst(this.fx, this.T.ribbon, W, H, 40, { colors: RAINBOW, v: 7, up: 11, g: 0.2, unit: this.cw / 80, life: 1800, size: 1.2 });
    for (let k = 0; k < 6; k++) wait(k * 170).then(() => burst(this.fx, this.T.ribbon, W / 2, -20, 22, { colors: RAINBOW, v: 1.6, up: -2.4, g: 0.035, unit: this.cw / 85, life: 2600, size: 1.3, jx: W }));
    await wait(2100);
    extra.forEach(e => tween(e, { alpha: 0 }, 350).then(() => e.destroy()));
    tween(dim, { alpha: 0 }, 350).then(() => dim.destroy());
  }

  // the size a card is shown at when it takes centre stage (reveals, resolving events)
  bigScale() { return Math.min(this.UH * (this.portrait ? 0.42 : 0.62) / CH, this.W * (this.portrait ? 0.62 : 0.3) / CW); }
  // rainbow outlines that pulse outward from behind a card without covering it
  halo(x, y, w, h) {
    if (anim.reduced) return;
    RAINBOW.forEach((c, i) => {
      const g = new PIXI.Graphics().roundRect(-w / 2, -h / 2, w, h, w * 0.07).stroke({ width: Math.max(4, w * 0.025), color: c });
      g.x = x; g.y = y; g.zIndex = 945; g.alpha = 0; this.root.addChild(g);
      const d = i * 110;
      tween(g, { alpha: 1 }, 120, 'linear', d); tween(g.scale, { x: 1.18, y: 1.12 }, 900, 'outCubic', d);
      tween(g, { alpha: 0 }, 700, 'inQuad', d + 250).then(() => g.destroy());
    });
  }
  // sparkles that fly outward from the edges of a card
  edgeSparkles(x, y, w, h) {
    if (anim.reduced) return;
    for (let i = 0; i < 28; i++) {
      const side = i % 4, f = Math.random() - 0.5;
      const px = side < 2 ? x + f * w : x + (side === 2 ? -w / 2 : w / 2), py = side < 2 ? y + (side === 0 ? -h / 2 : h / 2) : y + f * h;
      burst(this.fx, this.T.spark, px, py, 1, { colors: [RAINBOW[i % 6]], v: 3.5, g: 0, unit: this.cw / 100, life: 800 });
    }
  }
  // how grand a card is: cost and rarity, from 0 to 1
  power(iid) {
    const d = this.g.D(iid), R = { C: 0, TK: 0, U: 0.1, R: 0.2, RR: 0.3, '※RR': 0.3, SPR: 0.35, PR: 0.35, SR: 0.4, ER: 0.45, GR: 0.5, CR: 0.5 };
    return Math.max(0, Math.min(1, Math.min(d.cost || 0, 7) / 7 * 0.5 + (R[d.rarity] ?? 0.1)));
  }
  ring(x, y, col, size = 2.2, n = 3, under = false) {
    const k = this.cw / 128, start = Math.floor(Math.random() * 6);
    [col, RAINBOW[start], RAINBOW[(start + 2) % 6]].slice(0, n).forEach((c, i) => {
      const s = new PIXI.Sprite(this.T.ring); s.anchor.set(0.5); s.tint = c; s.x = x; s.y = y;
      s.scale.set(k * 0.25); if (under) { s.zIndex = 944; this.root.addChild(s); } else this.fx.addChild(s);
      const sz = size * (1 - i * 0.18);
      tween(s.scale, { x: k * sz, y: k * sz }, 560, 'outCubic', i * 70); tween(s, { alpha: 0 }, 560, 'inQuad', i * 70).then(() => s.destroy());
    });
  }
  shatter(s) {
    if (!s || anim.reduced) return;
    const col = hexN(cardColor(this.g.D(s.iid)));
    burst(this.fx, this.T.shard, s.x, s.y, 26, { colors: [col, ...RAINBOW], v: 6, g: 0.22, unit: this.cw / 90, life: 900, size: 1.3, jx: this.cw * 0.7 });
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
    const t = this.text(str, this.cw * 0.3 * size, color, '800', RAINBOW[Math.floor(Math.random() * 6)] & 0x7f7f7f); t.x = x; t.y = y; t.scale.set(0.5); this.fx.addChild(t);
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
    if (this.bubble && performance.now() - this.bubbleAt > 1600) this.clearBubble();
    for (let ei = 0; ei < events.length; ei++) {
      const e = events[ei], nx = events[ei + 1];
      const s = e.iid ? this.sprites.get(e.iid) : null;
      switch (e.type) {
        case 'ability': await this.abilityFx(e); if (e.kind === 'boost' && e.contactChar != null) await this.boostPour(e.src, e.contactChar); break;
        case 'move': {
          if (e.to === 'retired' && nx && nx.type === 'retire' && nx.iid === e.iid) break;   // the retire event that follows shows it, where the card stands
          if (e.to === 'hand' && (e.cause === 'deal' || e.cause === 'draw')) { sfx.draw(); this.drawPulse(e.owner); this.place(e.iid, 300); await wait(e.cause === 'deal' ? 45 : 140); }
          else if (e.to === 'hand' && e.cause !== 'mulligan') await this.toHandFx(e);
          else if (e.to === 'retired' && (e.from === 'hand' || e.cause === 'discard')) await this.discardFx(e);
          else if (e.from === 'adventure' && e.to === 'adventure') await this.moveFx(e);
          else if (e.to === 'plan') { this.place(e.iid, 220); await wait(40); }
          else await this.place(e.iid, e.to === 'retired' ? 320 : 280);
          break;
        }
        case 'play': {
          const pw = this.power(e.iid);   // 0 for a cheap common, 1 for a costly rare: sets how big the fuss is
          if (e.event) {
            sfx.event(pw); await this.place(e.iid, 320);
            if (pw > 0.45) this.rays(this.W / 2, this.UH * 0.46, 1000, 0.6 + pw * 0.5);
            this.ring(this.W / 2, this.UH * 0.46, 0xffe08a, 1.6 + pw * 1.6, pw > 0.3 ? 3 : 1);
            burst(this.fx, this.T.spark, this.W / 2, this.UH * 0.46, Math.round(6 + pw * 22), { colors: RAINBOW, v: 3 + pw * 2, g: 0, unit: this.cw / 110 });
            // the rival's Event resolves at once: keep it up long enough to read
            if (e.player !== this.me) { const cap = this.caption(`${g.P(e.player).name} plays ${g.name(e.iid)}`); await wait(1400); this.uncaption(cap); } else await wait(500);
            break;
          }
          const sp = this.sprites.get(e.iid); if (!sp) break;
          await this.place(e.iid, 280);
          const t = this.target(e.iid), pop = 1.1 + pw * 0.3;
          await tween(sp.scale, { x: t.s * pop, y: t.s * pop }, 140, 'outQuad');
          await tween(sp.scale, { x: t.s, y: t.s }, 110, 'inQuad');
          sfx.place(pw); if (pw > 0.25) shake(this.cw * 0.04 * (1 + pw * 2));
          this.ring(t.x, t.y, 0xffe08a, 1.3 + pw * 1.3, pw > 0.3 ? 3 : 1);
          burst(this.fx, this.T.dot, t.x, t.y + this.ch * 0.4, Math.round(4 + pw * 18), { colors: RAINBOW, v: 3 + pw * 2, g: 0.04, up: 1.4, life: 600, jx: this.cw * 0.8, unit: this.cw / 110 });
          if (pw > 0.6) { this.rays(t.x, t.y, 800, 0.5 + pw * 0.3); burst(this.fx, this.T.spark, t.x, t.y, Math.round(pw * 16), { colors: RAINBOW, v: 4, g: 0, unit: this.cw / 110 }); }
          break;
        }
        case 'adorn': await this.adornFx(e); break;
        case 'retire': if (e.cause === 'contact') await this.duelLoserFx(e); else await this.killFx(e); break;
        case 'skip': await this.skipFx(e); break;
        case 'contact': if (this.fxNew !== false) { await this.duelStart(e); break; } {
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
        case 'contactResult': if (this.fxNew !== false) { await this.duelResult(e); break; } {
          const a = this.sprites.get(e.a), b = this.sprites.get(e.b);
          if (a && b) {
            const mid = (a.y + b.y) / 2, x = (a.x + b.x) / 2;
            this.floatText(a.x - this.cw * 0.35, a.y, String(e.ia), 0xffffff, 1.4); this.floatText(b.x + this.cw * 0.35, b.y, String(e.ib), 0xffffff, 1.4);
            await Promise.all([tween(a, { y: mid + (a.y > mid ? this.ch * 0.08 : -this.ch * 0.08) }, 120, 'inQuad'), tween(b, { y: mid + (b.y > mid ? this.ch * 0.08 : -this.ch * 0.08) }, 120, 'inQuad')]);
            sfx.clash(); this.flash(0.35); shake(this.cw * 0.14); this.ring(x, mid, 0xfff3d6, 2.8); burst(this.fx, this.T.spark, x, mid, 30, { colors: RAINBOW, v: 7, g: 0.05, unit: this.cw / 110 });
            await wait(250);
          }
          break;
        }
        case 'buff': if (e.protect) { await this.shieldFx(e); break; } if (e.n) { await this.buffFx(e); break; } if (e.n) sfx.buff(e.n > 0); if (s && e.n) this.floatText(s.x, s.y - this.ch * 0.2, `${e.n > 0 ? '+' : ''}${e.n}`, e.n > 0 ? 0x9dffb0 : 0xff9a9a); else if (s && e.protect) this.floatText(s.x, s.y - this.ch * 0.2, 'Protected', 0x9fffd0); this.place(e.iid, 150); await wait(220); break;
        case 'token': await this.tokenFx(e); break; case 'tokenOld': sfx.token(); if (s) { this.floatText(s.x, s.y - this.ch * 0.3, e.removed ? 'Treat removed' : e.token === 'treat' ? 'Treat!' : `${e.kind}'s Present`, 0xffe08a, 0.8); this.ring(s.x, s.y, 0xffe08a, 1.2); } this.place(e.iid, 120); await wait(260); break;
        case 'unwrap': await this.unwrapFx(e); break; case 'unwrapOld': sfx.token(); if (s) { burst(this.fx, this.T.spark, s.x, s.y, 26, { colors: RAINBOW, v: 5, g: 0.06, unit: this.cw / 110 }); this.floatText(s.x, s.y - this.ch * 0.3, 'Unwrapped!', 0xffb3e6, 0.9); } this.place(e.iid, 120); await wait(320); break;
        case 'protected': await this.shieldFx(e, true); break; case 'protectedOld': if (s) { this.ring(s.x, s.y, 0x9fffd0, 1.6); this.floatText(s.x, s.y, 'Saved', 0x9fffd0); } await wait(300); break;
        case 'tap': case 'untap': await this.tapFx(e, e.type === 'untap'); break;
        case 'flip': await this.flipFx(e); break;
        case 'promote': {
          const P = g.P(e.player), sd = this.side(e.player), m = this.sprites.get(P.mc);
          sfx.promote();
          if (m) { const t = this.target(P.mc), y0 = m.y; await tween(m, { x: t.x, y: t.y }, 460, 'inOutCubic', 0, k2 => { m.y = y0 + (t.y - y0) * k2 - Math.sin(k2 * Math.PI) * this.cw * 0.5; }); this.ring(t.x, t.y, sd === 'me' ? 0xffcf5a : 0xff8fd0, 1.5); burst(this.fx, this.T.spark, t.x, t.y, 22, { colors: RAINBOW, v: 4, unit: this.cw / 110 }); }
          this.floatText(this.storyPos(sd, P.stage).x, this.storyPos(sd, P.stage).y - this.ch * 0.4, `Stage ${['I', 'II', 'III', 'IV'][P.stage]}`, 0xffffff, 0.8);
          await wait(250); break;
        }
        case 'reveal': {
          // a Plan turned over by Intervene: the card comes forward big, on a soft dim backdrop,
          // with rainbow outlines pulsing out from behind it and sparkles from its edges
          const sp = this.sprites.get(e.iid);
          if (sp) { this.setTag(sp, ''); sp.tag.scale.set(1); sp.tag.rotation = 0; }   // the "Plan" label is for face-down Plans only
          sfx.reveal();
          if (sp) {
            const x = this.W / 2, y = this.UH * 0.46, wide = this.wide.has(this.g.D(e.iid).id);
            const bs = wide ? Math.min(this.W * 0.5 / CH, this.UH * 0.5 / CW) : this.bigScale(), w = (wide ? CH : CW) * bs, h = (wide ? CW : CH) * bs;
            killTweens(sp); sp.zIndex = 950;
            const dim = new PIXI.Graphics().rect(0, 0, this.W, this.H).fill({ color: 0x1e1230, alpha: 0.45 }); dim.zIndex = 940; dim.alpha = 0; this.root.addChild(dim); tween(dim, { alpha: 1 }, 250);
            await Promise.all([tween(sp, { x, y, rotation: wide ? Math.PI / 2 : 0 }, 320, 'outCubic'), tween(sp.scale, { x: bs, y: bs }, 320, 'outBack')]);
            await this.flip(sp, true, 260);
            this.halo(x, y, w, h);
            this.edgeSparkles(x, y, w, h);
            this.floatText(x, y - h / 2 - this.cw * 0.2, 'Plan revealed!', 0xffffff, 0.9);
            await wait(1100);
            tween(dim, { alpha: 0 }, 260).then(() => dim.destroy());
          }
          break;
        }
        case 'revealTop': {
          const rival = e.player !== this.me, n = e.iids.length;
          const who = rival ? `${this.g.P(e.player).name} reveals` : 'You reveal';
          const src = e.src && this.g.s.cards[e.src] ? ` · ${this.g.name(e.src)}` : '';
          if (e.peek) { await this.showcaseFx(e.iids, who + src, rival ? 2000 + 450 * (n - 1) : 1100); break; }
          // revealed to choose from: they line up in the middle; give the other player time to read them
          await this.syncAll(260);
          const cap = this.caption(`${who} ${n > 1 ? `the top ${n} cards` : 'the top card'}${src}`);
          await wait(rival ? 1500 + 350 * (n - 1) : 450);
          this.uncaption(cap);
          break;
        }
        case 'trigger': if (e.trigger === 'preplan') { await this.preplanFx(e.iid); break; }
          if (e.trigger === 'triumph' || e.trigger === 'enlightenment') { sfx.triumph(); if (s) { this.rays(s.x, s.y, 900, 0.7); this.floatText(s.x, s.y - this.ch * 0.35, e.trigger === 'triumph' ? 'Triumph!' : 'Enlightenment!', 0xfff3d6, 0.9); } }
          await wait(60); break;
        case 'activate': break;   // the ability's own callout follows
        case 'turn': this.duelEnd(); this.clearBubble(); await this.syncAll(200); sfx.turn(e.player === this.me); this.h.onPhase?.(); await this.banner(e.player === this.me ? 'Your turn' : "Opponent's turn", e.player === this.me ? 0x4fa8e6 : 0xf07aa5); break;
        case 'phase': this.duelEnd(); this.h.onPhase?.(); if (e.phase === 'contact') { sfx.clash(); await this.banner('Contact', 0xf5a524); } break;
        case 'lane': this.duelEnd(); this.laneFlash(e.lane); await wait(160); break;
      }
    }
    await this.syncAll(240);
    // the last callout fades a little after things settle, unless a choice for it is open
    const bub = this.bubble; if (bub) setTimeout(() => { if (this.bubble === bub && !this.choosing) this.clearBubble(); }, 1500);
    this.animating = false; anim.speed = 1;
  }

  // A caption pill above the middle of the table ("Rival reveals the top 3 cards · Card name")
  caption(str) {
    const c = new PIXI.Container(), t = this.text(str, Math.max(15, this.cw * 0.13), 0xffffff, '800', 0x2a1250);
    t.anchor.set(0.5);
    const w = t.width + this.cw * 0.4, h = t.height + this.cw * 0.14;
    const bg = new PIXI.Graphics().roundRect(-w / 2, -h / 2, w, h, h / 2).fill({ color: 0x2a1250, alpha: 0.88 }).stroke({ width: 2, color: 0xffd84d, alpha: 0.9 });
    c.addChild(bg, t); c.x = this.W / 2; c.y = Math.max(h, this.UH * 0.46 - CH * this.bigScale() / 2 - h * 0.9); c.zIndex = 990; c.alpha = 0;
    this.root.addChild(c); tween(c, { alpha: 1 }, 180);
    return c;
  }
  uncaption(c) { if (c && !c.destroyed) tween(c, { alpha: 0 }, 220).then(() => c.destroy({ children: true })); }

  // A card (or a few) shown big and face-up in the middle of the table, then put back where it belongs.
  // Used when an effect reveals cards that stay where they are (the top of a deck, cards in a hand).
  async showcaseFx(iids, str, hold) {
    const list = iids.filter(x => this.g.s.cards[x]); if (!list.length) return;
    sfx.reveal?.();
    const n = list.length, bs = this.bigScale() * (n > 1 ? Math.min(1, 0.92 * this.W / (n * CW * this.bigScale() * 1.08)) : 1), step = CW * bs * 1.08;
    const dim = new PIXI.Graphics().rect(0, 0, this.W, this.H).fill({ color: 0x1e1230, alpha: 0.4 }); dim.zIndex = 940; dim.alpha = 0; this.root.addChild(dim); tween(dim, { alpha: 1 }, 220);
    const cap = this.caption(str);
    await Promise.all(list.map((iid, i) => {
      let sp = this.sprites.get(iid);
      if (!sp) { sp = this.sprite(iid); const t = this.target(iid); sp.x = t.x; sp.y = t.y; sp.scale.set(t.s || 0.3); this.setFace(sp, false); }   // a hidden card: starts from its deck or hand
      killTweens(sp); sp.visible = true; sp.zIndex = 950 + i; sp.rotation = 0;
      const x = this.W / 2 + (i - (n - 1) / 2) * step, y = this.UH * 0.46;
      return Promise.all([tween(sp, { x, y, rotation: 0 }, 320, 'outCubic'), tween(sp.scale, { x: bs, y: bs }, 320, 'outBack')]).then(() => this.flip(sp, true, 240));
    }));
    await wait(hold);
    this.uncaption(cap);
    tween(dim, { alpha: 0 }, 240).then(() => dim.destroy());
    await Promise.all(list.map(iid => this.place(iid, 320)));
  }

  laneFlash(lane) {
    const x = this.L.slotX(this.col(lane)), y = (this.L.slotY.me + this.L.slotY.opp) / 2;
    const g = new PIXI.Graphics().roundRect(-this.cw * 0.62, -(this.L.slotY.me - this.L.slotY.opp) / 2 - this.ch * 0.6, this.cw * 1.24, this.L.slotY.me - this.L.slotY.opp + this.ch * 1.2, 12).fill({ color: 0xffffff, alpha: 0.08 }).stroke({ width: 2, color: 0xffe08a, alpha: 0.6 });
    g.x = x; g.y = y; this.fx.addChild(g); tween(g, { alpha: 0 }, 700, 'inQuad', 300).then(() => g.destroy());
  }
}

Object.assign(Board.prototype, EffectFX);
