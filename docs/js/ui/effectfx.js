// Effect and contact visuals. Every ability that resolves first points at its card (a glow in its
// keyword's colour and a speech bubble with the keyword, card name and text). Then each thing it does
// travels from that card to what it touches, and lands with a look of its own:
//   + Inspiration   gold comet, rising chevrons, gold "+N", the star badge swells
//   − Inspiration   violet comet, falling shards, the card dips, violet "−N"
//   Protected       cyan comet, a hexagon shield closes around the card
//   Retired         red comet, two slashes cut across the card, it shatters
//   to hand         green comet, the card rises on a green trail ("To hand")
//   discarded       the card greys out and drops in a puff of smoke
//   drawn           the deck pulses blue and cards stream off it
//   moved           blue speed streaks behind the card
//   tapped/untapped slate "zz" spiral / a green spinning arrow
//   scene up/down   white starburst / indigo smoke
//   Treat / Present candy pops / ribbons and a bow; unwrapping bursts the token card open
//   adorned         the item flies on, a gold chain-ring snaps round the holder
//   revealed/peeked an eye opens over the deck
// Contact gets its own staging: the lane is spotlit, the two cards meet in the middle with their
// Inspiration in big plates, boosts pour in and tick the plates up, then the winner is crowned and the
// loser shatters (a tie cracks both).
import { tween, wait, killTweens, burst, shake, anim } from './fx.js?v=my9r7yfl';
import { sfx } from './sfx.js?v=my9r7yfl';
import { W as CW, H as CH } from './cardart.js?v=my9r7yfl';

const RAINBOW = [0xff6b9d, 0xffa94d, 0xffe066, 0x69db7c, 0x4dabf7, 0xb197fc];
export const KIND = {
  appear: ['Appear', 0xe3263a], farewell: ['Farewell', 0x2f8fd8], passive: ['Adventure', 0x2a2236], activated: ['Adventure', 0x2a2236],
  preplan: ['Pre-plan', 0xd8202f], triumph: ['Triumph', 0xe8a800], leap: ['Leap', 0x3f9fde], replace: ['Replace', 0x2f9d44],
  enlightenment: ['Revelation', 0xc8233a], revelation: ['Revelation', 0xc8233a], boost: ['Inspo Boost', 0xf08a1c], explore: ['Explore', 0x2f9a52],
  event: ['Event', 0x8e6ccf], item: ['Item', 0xb0752f], story: ['Story', 0x6a4fb0], present: ['Present', 0x2f6fd0],
  promote: ['Promote', 0x7653bd], intervene: ['Intervene', 0x7653bd], retired: ['Adventure', 0x2a2236],
};
const C = { up: 0xffd84d, down: 0xb37dff, shield: 0x6ff0ff, kill: 0xff4d5e, hand: 0x6ee69a, move: 0x6cc4ff, untap: 0x7dffb5, tap: 0x9aa4c0, treat: 0xff8a3d, present: 0x5b8cff, adorn: 0xffcf5a, eye: 0xe0d0ff, boost: 0xffa040 };

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); return PIXI.Texture.from(c); }
function textures() {
  return {
    chevron: canvasTex(64, 48, x => { x.strokeStyle = '#fff'; x.lineWidth = 11; x.lineCap = 'round'; x.lineJoin = 'round'; x.beginPath(); x.moveTo(8, 40); x.lineTo(32, 12); x.lineTo(56, 40); x.stroke(); }),
    hex: canvasTex(256, 256, x => { x.translate(128, 128); x.shadowColor = '#fff'; x.shadowBlur = 16; x.strokeStyle = '#fff'; x.lineWidth = 9; x.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i - Math.PI / 2; x.lineTo(Math.cos(a) * 108, Math.sin(a) * 108); } x.closePath(); x.stroke(); x.globalAlpha = 0.16; x.fillStyle = '#fff'; x.fill(); }),
    candy: canvasTex(64, 40, x => { x.fillStyle = '#fff'; x.beginPath(); x.arc(32, 20, 12, 0, 7); x.fill(); x.beginPath(); x.moveTo(20, 20); x.lineTo(4, 8); x.lineTo(4, 32); x.closePath(); x.fill(); x.beginPath(); x.moveTo(44, 20); x.lineTo(60, 8); x.lineTo(60, 32); x.closePath(); x.fill(); }),
    bow: canvasTex(72, 48, x => { x.fillStyle = '#fff'; x.beginPath(); x.ellipse(20, 22, 18, 12, -0.4, 0, 7); x.fill(); x.beginPath(); x.ellipse(52, 22, 18, 12, 0.4, 0, 7); x.fill(); x.beginPath(); x.arc(36, 24, 8, 0, 7); x.fill(); }),
    eye: canvasTex(128, 80, x => { x.fillStyle = '#fff'; x.beginPath(); x.moveTo(4, 40); x.quadraticCurveTo(64, -14, 124, 40); x.quadraticCurveTo(64, 94, 4, 40); x.fill(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(64, 40, 20, 0, 7); x.fill(); x.globalCompositeOperation = 'source-over'; x.beginPath(); x.arc(64, 40, 11, 0, 7); x.fill(); }),
    puff: canvasTex(96, 96, x => { const g = x.createRadialGradient(48, 48, 4, 48, 48, 46); g.addColorStop(0, 'rgba(255,255,255,.85)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.beginPath(); x.arc(48, 48, 46, 0, 7); x.fill(); }),
    streak: canvasTex(128, 16, x => { const g = x.createLinearGradient(0, 0, 128, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,1)'); x.fillStyle = g; x.beginPath(); x.roundRect(0, 4, 128, 8, 4); x.fill(); }),
    arrow: canvasTex(128, 128, x => { x.translate(64, 64); x.strokeStyle = '#fff'; x.lineWidth = 12; x.lineCap = 'round'; x.beginPath(); x.arc(0, 0, 44, -2.6, 2.2); x.stroke(); x.fillStyle = '#fff'; x.rotate(2.2); x.beginPath(); x.moveTo(30, 6); x.lineTo(58, 6); x.lineTo(44, 30); x.closePath(); x.fill(); }),
    crown: canvasTex(128, 96, x => { x.fillStyle = '#fff'; x.beginPath(); x.moveTo(8, 84); x.lineTo(14, 22); x.lineTo(40, 52); x.lineTo(64, 10); x.lineTo(88, 52); x.lineTo(114, 22); x.lineTo(120, 84); x.closePath(); x.fill(); }),
  };
}
const plain = t => String(t || '').replace(/[{}<>]/g, '').replace(/\s+/g, ' ').trim();
const short = (t, n) => (t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t);

export const EffectFX = {
  fxInit() { if (!this.X) this.X = textures(); },
  posOf(iid) { const s = iid != null && this.sprites.get(iid); return s && !s.destroyed && s.visible !== false ? { x: s.x, y: s.y, s } : null; },
  num(str, x, y, color, size = 1, dir = -1) {   // a big outlined number that pops and drifts
    const t = this.text(str, this.cw * 0.46 * size, color, '800', 0x2a1250); t.x = x; t.y = y; t.scale.set(0.2); t.zIndex = 990; this.fx.addChild(t);
    tween(t.scale, { x: 1.15, y: 1.15 }, 220, 'outBack').then(() => tween(t.scale, { x: 1, y: 1 }, 120));
    tween(t, { y: y + dir * this.cw * 0.55 }, 1000, 'outCubic', 150); tween(t, { alpha: 0 }, 300, 'linear', 950).then(() => t.destroy());
  },
  label(str, x, y, color) {   // a small pill label ("To hand", "Protected"...)
    const t = this.text(str, this.cw * 0.13, 0xffffff, '800', 0x2a1250); const w = t.width + this.cw * 0.18, h = t.height + this.cw * 0.05;
    const g = new PIXI.Graphics().roundRect(-w / 2, -h / 2, w, h, h / 2).fill({ color }).stroke({ width: Math.max(2, this.cw * 0.02), color: 0xffffff });
    const c = new PIXI.Container(); c.addChild(g, t); c.x = x; c.y = y; c.scale.set(0.3); this.fx.addChild(c);
    tween(c.scale, { x: 1, y: 1 }, 220, 'outBack'); tween(c, { y: y - this.cw * 0.25 }, 900, 'outCubic', 200); tween(c, { alpha: 0 }, 260, 'linear', 950).then(() => c.destroy());
  },

  /* ---------- who is acting ---------- */
  async abilityFx(e) {
    this.fxInit();
    const p = this.posOf(e.src); if (!p) return;
    const [name, col] = e.kind === 'present' ? [`${e.present || ''}'s Present`, KIND.present[1]] : KIND[e.kind] || ['Effect', 0x7653bd];
    this.clearBubble();
    // the card itself: pulse and glow in its keyword's colour
    const s = p.s; s.glow.tint = col; killTweens(s.glow); s.glow.alpha = 0; tween(s.glow, { alpha: 1 }, 160);
    const base = s.scale.x; tween(s.scale, { x: base * 1.08, y: base * 1.08 }, 160, 'outQuad').then(() => tween(s.scale, { x: base, y: base }, 200));
    if (!anim.reduced) { const r = new PIXI.Sprite(this.T.ring); r.anchor.set(0.5); r.tint = col; r.x = p.x; r.y = p.y; r.scale.set(this.cw / 512); this.fx.addChild(r); tween(r.scale, { x: this.cw / 80, y: this.cw / 80 }, 520, 'outCubic'); tween(r, { alpha: 0 }, 520, 'inQuad').then(() => r.destroy()); }
    if (!anim.tips) { await wait(e.kind === 'boost' ? 200 : 320); return; }   // pop-ups switched off: just the glow
    // speech bubble: keyword tag, card name, the effect's words
    const maxW = Math.min(this.W * (this.portrait ? 0.9 : 0.3), this.cw * 3), pad = this.cw * 0.09;
    const tag = this.text(name, this.cw * 0.12, 0xffffff, '800', 0x000000); tag.style.stroke = { width: 0 };
    const tagW = tag.width + pad * 1.4, tagH = tag.height + pad * 0.5;
    const who = this.text(this.g.name(e.src), this.cw * 0.13, 0x3b2a55, '800', 0xffffff); who.style.stroke = { width: 0 };
    const body = this.text(short(plain(e.text), 150), this.cw * 0.11, 0x4a3a66, '600', 0xffffff); body.style.stroke = { width: 0 }; body.style.wordWrap = true; body.style.wordWrapWidth = maxW - pad * 2; body.style.align = 'left'; body.style.lineHeight = this.cw * 0.145;
    for (const t of [tag, who, body]) t.anchor.set(0, 0);
    const M = body.text ? PIXI.CanvasTextMetrics.measureText(body.text, body.style) : null;
    const bodyH = M ? M.lines.length * body.style.lineHeight + body.style.fontSize * 0.45 : 0, bodyW = M ? M.width : 0;
    const bw = Math.min(maxW, Math.max(tagW + who.width + pad * 3, bodyW + pad * 2)), bh = pad + tagH + (body.text ? pad * 0.6 + bodyH : 0) + pad;
    const bub = new PIXI.Container(), bg = new PIXI.Graphics();
    // beside the card when there is room (keeps the middle strip and the lanes clear), else above or below it
    const cardW = this.cw * (s.scale.x / (this.cw / CW)), cardH = this.ch * (s.scale.x / (this.cw / CW)), sg = this.cw * 0.14;
    const right = this.W - (p.x + cardW / 2 + sg) > bw + 8, left = p.x - cardW / 2 - sg > bw + 8;
    let bx, by, tip;
    if (right || left) {
      bx = right ? p.x + cardW / 2 + sg : p.x - cardW / 2 - sg - bw; by = Math.max(8, Math.min(this.UH - bh - 8, p.y - bh / 2));
      tip = { side: right ? 'l' : 'r', at: Math.max(14, Math.min(bh - 14, p.y - by)) };
    } else {
      const below = p.y < this.UH * 0.5, gap = cardH * 0.55 + this.cw * 0.12;
      bx = Math.max(8, Math.min(this.W - bw - 8, p.x - bw / 2)); by = Math.max(8, Math.min(this.UH - bh - 8, below ? p.y + gap : p.y - gap - bh));
      tip = { side: below ? 't' : 'b', at: Math.max(16, Math.min(bw - 16, p.x - bx)) };
    }
    bg.roundRect(0, 0, bw, bh, this.cw * 0.1).fill({ color: 0xfffaf2 }).stroke({ width: Math.max(2, this.cw * 0.025), color: col });
    const T = tip.at, sw = Math.max(2, this.cw * 0.025);
    if (tip.side === 'l') bg.moveTo(0, T - 10).lineTo(-14, T).lineTo(0, T + 10).fill({ color: 0xfffaf2 }).moveTo(0, T - 10).lineTo(-14, T).lineTo(0, T + 10).stroke({ width: sw, color: col });
    if (tip.side === 'r') bg.moveTo(bw, T - 10).lineTo(bw + 14, T).lineTo(bw, T + 10).fill({ color: 0xfffaf2 }).moveTo(bw, T - 10).lineTo(bw + 14, T).lineTo(bw, T + 10).stroke({ width: sw, color: col });
    if (tip.side === 't') bg.moveTo(T - 10, 0).lineTo(T, -14).lineTo(T + 10, 0).fill({ color: 0xfffaf2 }).moveTo(T - 10, 0).lineTo(T, -14).lineTo(T + 10, 0).stroke({ width: sw, color: col });
    if (tip.side === 'b') bg.moveTo(T - 10, bh).lineTo(T, bh + 14).lineTo(T + 10, bh).fill({ color: 0xfffaf2 }).moveTo(T - 10, bh).lineTo(T, bh + 14).lineTo(T + 10, bh).stroke({ width: sw, color: col });
    const tipD = tip.side === 't' ? -1 : tip.side === 'b' ? 1 : 0, tipX = tip.side === 'l' ? -1 : tip.side === 'r' ? 1 : 0;
    const tagG = new PIXI.Graphics().roundRect(0, 0, tagW, tagH, e.kind === 'preplan' ? 4 : tagH / 2).fill({ color: col });
    tagG.x = pad; tagG.y = pad; tag.x = pad + pad * 0.7; tag.y = pad + pad * 0.25;
    who.x = pad * 2 + tagW; who.y = pad + (tagH - who.height) / 2;
    body.x = pad; body.y = pad + tagH + pad * 0.6;
    bub.addChild(bg, tagG, tag, who, body); bub.x = bx; bub.y = by; bub.alpha = 0; bub.zIndex = 995;
    bub.eventMode = 'static'; bub.cursor = 'pointer'; bub.on('pointerdown', ev => { ev.stopPropagation(); this.clearBubble(); });   // tap it away
    this.fx.addChild(bub); this.bubble = bub; this.bubbleSrc = e.src; this.bubbleAt = performance.now();
    tween(bub, { alpha: 1 }, 160); bub.y = by + tipD * 10; bub.x = bx + tipX * 10; tween(bub, { y: by, x: bx }, 220, 'outBack');
    sfx.hover?.();
    await wait(e.kind === 'boost' ? 260 : 420);
  },
  clearBubble() {
    const b = this.bubble; if (!b) return; this.bubble = null;
    const s = this.sprites.get(this.bubbleSrc); if (s && !s.destroyed) tween(s.glow, { alpha: 0 }, 300);
    tween(b, { alpha: 0 }, 220).then(() => b.destroy());
  },

  /* ---------- the trail from source to target ---------- */
  async zap(src, iid, color) {
    const a = this.posOf(src), b = this.posOf(iid);
    if (!a || !b || src === iid || anim.reduced) return;
    const head = new PIXI.Sprite(this.T.dot); head.anchor.set(0.5); head.tint = color; head.blendMode = 'add'; head.scale.set(this.cw / 90); head.x = a.x; head.y = a.y; this.fx.addChild(head);
    const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.18, my = (a.y + b.y) / 2 - Math.abs(b.x - a.x) * 0.12 - this.cw * 0.3;
    let k = 0;
    await tween({ t: 0 }, { t: 1 }, 300, 'inOutCubic', 0, t => {
      const u = 1 - t; head.x = u * u * a.x + 2 * u * t * mx + t * t * b.x; head.y = u * u * a.y + 2 * u * t * my + t * t * b.y;
      if (k++ % 2 === 0) burst(this.fx, this.T.dot, head.x, head.y, 1, { colors: [color, 0xffffff], v: 0.6, g: 0, unit: this.cw / 120, life: 380, add: true });
    });
    head.destroy();
  },

  /* ---------- one per effect ---------- */
  async buffFx(e) {
    const p = this.posOf(e.iid); if (!p) return;
    const up = e.n > 0, col = up ? C.up : C.down;
    if (e.src != null && e.src !== e.iid && !(this.duel && this.g.zoneOf(e.src) === 'scenes')) await this.zap(e.src, e.iid, col);
    sfx.buff(up);
    const s = p.s;
    if (up) {
      for (let i = 0; i < 7; i++) wait(i * 60).then(() => { if (anim.reduced) return; const c = new PIXI.Sprite(this.X.chevron); c.anchor.set(0.5); c.tint = col; c.blendMode = 'add'; c.scale.set(this.cw / 200); c.x = p.x + (Math.random() - 0.5) * this.cw * 0.7; c.y = p.y + this.ch * 0.3; this.fx.addChild(c); tween(c, { y: c.y - this.ch * 0.9 }, 700, 'outCubic'); tween(c, { alpha: 0 }, 300, 'linear', 450).then(() => c.destroy()); });
      burst(this.fx, this.T.star || this.T.spark, p.x, p.y, 10, { colors: [col, 0xfff4c2], v: 3, g: -0.02, unit: this.cw / 130, life: 700 });
      tween(s, { y: s.y - this.ch * 0.05 }, 140, 'outQuad').then(() => this.place(e.iid, 220));
    } else {
      for (let i = 0; i < 9; i++) wait(i * 40).then(() => burst(this.fx, this.T.shard, p.x + (Math.random() - 0.5) * this.cw * 0.8, p.y - this.ch * 0.3, 1, { colors: [col, 0x6b3fb5], v: 0.6, g: 0.25, unit: this.cw / 110, life: 700 }));
      const x0 = s.x; tween(s, { y: s.y + this.ch * 0.05 }, 120, 'outQuad').then(() => { for (let i = 0; i < 4; i++) wait(i * 40).then(() => { if (!s.destroyed) s.x = x0 + (i % 2 ? -1 : 1) * this.cw * 0.03; }); return wait(170); }).then(() => this.place(e.iid, 200));
      if (s.front) { s.front.tint = 0xcdb6ff; wait(450).then(() => { if (!s.destroyed) s.front.tint = s.peek ? 0x9aa6ff : 0xffffff; }); }
    }
    if (s.badge && s.badge.visible) { const b0 = s.badge.scale.x || 1; tween(s.badge.scale, { x: b0 * 1.6, y: b0 * 1.6 }, 150, 'outQuad').then(() => tween(s.badge.scale, { x: b0, y: b0 }, 260, 'outBack')); }
    this.num(`${up ? '+' : '−'}${Math.abs(e.n)}`, p.x, p.y - this.ch * (up ? 0.15 : 0.05), col, 0.9, up ? -1 : 1);
    if (this.duel) this.duelBump(e.iid);
    await wait(380);
  },
  async shieldFx(e, saved) {
    const p = this.posOf(e.iid); if (!p) return;
    if (e.src != null && e.src !== e.iid) await this.zap(e.src, e.iid, C.shield);
    sfx.token?.();
    if (!anim.reduced) {
      const h = new PIXI.Sprite(this.X.hex); h.anchor.set(0.5); h.tint = C.shield; h.x = p.x; h.y = p.y; h.alpha = 0; h.scale.set(this.ch / 256 * 1.6); this.fx.addChild(h);
      tween(h, { alpha: 1 }, 140); await tween(h.scale, { x: this.ch / 256 * 0.85, y: this.ch / 256 * 0.85 }, 260, 'outBack');
      burst(this.fx, this.T.spark, p.x, p.y, 10, { colors: [C.shield, 0xffffff], v: 3, g: 0, unit: this.cw / 120 });
      tween(h, { rotation: 0.5 }, 700, 'linear'); tween(h, { alpha: 0 }, 300, 'linear', 450).then(() => h.destroy());
    }
    this.label(saved ? 'Saved!' : 'Protected', p.x, p.y - this.ch * 0.45, 0x2aa3b5);
    await wait(380);
  },
  async killFx(e) {   // retired by an effect or a cost (contact has its own)
    const p = this.posOf(e.iid);
    if (p) {
      if (e.src != null && e.src !== e.iid && e.cause !== 'cost') await this.zap(e.src, e.iid, C.kill);
      if (!anim.reduced) {
        const w = this.cw * 0.9, h = this.ch * 0.9;
        for (const [k, dir] of [[0, 1], [1, -1]]) wait(k * 110).then(() => { const g = new PIXI.Graphics(); g.x = p.x; g.y = p.y; this.fx.addChild(g); return tween({ t: 0 }, { t: 1 }, 140, 'outQuad', 0, t => { g.clear().moveTo(-w / 2 * dir, -h / 2).lineTo((-w / 2 + w * t) * dir, -h / 2 + h * t).stroke({ width: this.cw * 0.06, color: 0xffffff }).moveTo(-w / 2 * dir, -h / 2).lineTo((-w / 2 + w * t) * dir, -h / 2 + h * t).stroke({ width: this.cw * 0.03, color: C.kill }); }).then(() => tween(g, { alpha: 0 }, 300, 'linear', 200)).then(() => g.destroy()); });
        await wait(260);
      }
      sfx.shatter(); this.shatter(p.s); p.s.alpha = 0.3; shake(this.cw * 0.06);
      this.label(e.cause === 'cost' ? 'Retired (cost)' : 'Retired', p.x, p.y - this.ch * 0.4, 0xc23a4a);
    }
    await this.place(e.iid, 360); const s = this.sprites.get(e.iid); if (s && !s.destroyed) s.alpha = 1;
  },
  async toHandFx(e) {   // from the retirement area, a reveal or the deck back to hand
    const p = this.posOf(e.iid);
    if (p && !anim.reduced) { burst(this.fx, this.T.spark, p.x, p.y, 10, { colors: [C.hand, 0xffffff], v: 2.5, g: -0.04, unit: this.cw / 120, life: 700 }); this.label('To hand', p.x, p.y - this.ch * 0.45, 0x2a9d62); }
    sfx.draw();
    // a public card the rival takes (from a reveal, a retirement area, the table): let it be seen before it goes
    if (p && this.g.C(e.iid).owner !== this.me && ['revealed', 'retired', 'adventure', 'plan', 'resolving'].includes(e.from)) await wait(e.from === 'revealed' ? 900 : 700);
    const s = this.sprites.get(e.iid); let k = 0;
    await this.place(e.iid, 420);
    if (s && !s.destroyed && !anim.reduced) burst(this.fx, this.T.dot, s.x, s.y, 8, { colors: [C.hand], v: 2, g: -0.03, unit: this.cw / 110, life: 500, add: true });
    void k;
  },
  async discardFx(e) {
    const s = this.sprites.get(e.iid), p = this.posOf(e.iid);
    if (s && s.front) s.front.tint = 0x9a94a8;
    if (p && !anim.reduced) burst(this.fx, this.X.puff, p.x, p.y, 6, { colors: [0xb8b0c8, 0xe0d8ee], v: 1.2, g: -0.02, unit: this.cw / 70, life: 700 });
    await this.place(e.iid, 340);
    if (s && !s.destroyed) { const q = this.posOf(e.iid); if (q && !anim.reduced) burst(this.fx, this.X.puff, q.x, q.y, 5, { colors: [0xb8b0c8], v: 1, g: -0.02, unit: this.cw / 80, life: 600 }); if (s.front) s.front.tint = 0xffffff; }
  },
  async moveFx(e) {   // switching slots in the Adventure Area
    const s = this.sprites.get(e.iid); if (!s) return;
    sfx.flip?.();
    const done = this.place(e.iid, 380);
    if (!anim.reduced) for (let i = 0; i < 8; i++) wait(i * 40).then(() => { if (s.destroyed) return; const st = new PIXI.Sprite(this.X.streak); st.anchor.set(1, 0.5); st.tint = C.move; st.blendMode = 'add'; st.x = s.x; st.y = s.y + (Math.random() - 0.5) * this.ch * 0.6; st.scale.set(this.cw / 160, this.cw / 260); this.fx.addChild(st); tween(st, { alpha: 0 }, 360).then(() => st.destroy()); });
    await done;
  },
  async tapFx(e, untap) {
    const p = this.posOf(e.iid);
    this.place(e.iid, 220);
    if (!p || e.src == null || anim.reduced) { await wait(untap ? 30 : 60); return; }
    if (e.src !== e.iid) await this.zap(e.src, e.iid, untap ? C.untap : C.tap);
    if (untap) { const a = new PIXI.Sprite(this.X.arrow); a.anchor.set(0.5); a.tint = C.untap; a.x = p.x; a.y = p.y; a.scale.set(this.cw / 140); this.fx.addChild(a); tween(a, { rotation: -Math.PI * 2 }, 600, 'outCubic'); tween(a, { alpha: 0 }, 250, 'linear', 450).then(() => a.destroy()); this.label('Untapped', p.x, p.y - this.ch * 0.4, 0x2a9d62); }
    else { for (let i = 0; i < 3; i++) wait(i * 120).then(() => { const z = this.text('z', this.cw * (0.16 + i * 0.05), 0xe8ecff, '800', 0x5a6280); z.x = p.x + this.cw * (0.2 + i * 0.12); z.y = p.y - this.ch * 0.2; this.fx.addChild(z); tween(z, { y: z.y - this.ch * 0.4, x: z.x + this.cw * 0.15 }, 700, 'outCubic'); tween(z, { alpha: 0 }, 250, 'linear', 450).then(() => z.destroy()); }); this.label('Tapped', p.x, p.y - this.ch * 0.4, 0x6a7190); }
    await wait(300);
  },
  async flipFx(e) {
    sfx.flip();
    await this.place(e.iid, 240);
    const p = this.posOf(e.iid); if (!p || anim.reduced) return;
    if (e.cause === 'boost') return;   // contact staging shows the boost itself
    if (e.faceUp) { const r = new PIXI.Sprite(this.T.rays); r.anchor.set(0.5); r.blendMode = 'add'; r.x = p.x; r.y = p.y; r.alpha = 0; r.scale.set(this.cw / 256 * 1.1); this.fx.addChild(r); tween(r, { alpha: 0.8 }, 120); tween(r, { rotation: 0.5 }, 600, 'linear'); tween(r, { alpha: 0 }, 260, 'linear', 340).then(() => r.destroy()); burst(this.fx, this.T.spark, p.x, p.y, 10, { colors: [0xffffff, 0xfff4c2], v: 3, g: 0, unit: this.cw / 130 }); }
    else burst(this.fx, this.X.puff, p.x, p.y, 7, { colors: [0x4b3d8a, 0x6a5bb0], v: 1.1, g: -0.015, unit: this.cw / 75, life: 750 });
    await wait(160);
  },
  async tokenFx(e) {
    const p = this.posOf(e.iid);
    if (p && e.src != null && e.src !== e.iid && !e.removed) await this.zap(e.src, e.iid, e.token === 'treat' ? C.treat : C.present);
    sfx.token();
    this.place(e.iid, 140);
    if (!p) { await wait(200); return; }
    if (e.removed) { burst(this.fx, this.T.dot, p.x, p.y + this.ch * 0.3, 14, { colors: [0xd88a4a, 0xf0c090], v: 1.4, g: 0.18, unit: this.cw / 160, life: 700 }); this.label('Treat eaten', p.x, p.y - this.ch * 0.4, 0xc06a2c); }
    else if (e.token === 'treat') { burst(this.fx, this.X.candy, p.x, p.y, 10, { colors: [C.treat, 0xffd34d, 0xff6b9d], v: 3.5, g: 0.1, up: 1.5, unit: this.cw / 120, life: 800 }); this.label('Treat!', p.x, p.y - this.ch * 0.45, 0xef6a2c); }
    else { burst(this.fx, this.X.bow, p.x, p.y, 6, { colors: [C.present, 0x9ab8ff], v: 2.5, g: 0.06, up: 1, unit: this.cw / 120, life: 800 }); burst(this.fx, this.T.ribbon, p.x, p.y, 10, { colors: [C.present, 0xffffff, 0xffd34d], v: 3, g: 0.12, up: 1.5, unit: this.cw / 110, life: 800 }); this.label(`${e.kind}'s Present`, p.x, p.y - this.ch * 0.45, 0x2f6fd0); }
    await wait(300);
  },
  async unwrapFx(e) {
    const p = this.posOf(e.iid); sfx.token(); this.place(e.iid, 120);
    if (!p) { await wait(250); return; }
    if (!anim.reduced) {
      // the present's token card pops up big over the character, then bursts into confetti
      const id = this.tokenId && this.tokenId(e.kind), t = id && this.tokenTex(id);
      if (t) { const sp = new PIXI.Sprite(t.tex); sp.anchor.set(0.5); sp.width = this.cw * 0.4; sp.height = this.ch * 0.4; sp.x = p.x; sp.y = p.y; this.fx.addChild(sp); const k = sp.scale.x; await tween(sp.scale, { x: k * 2.2, y: k * 2.2 }, 260, 'outBack'); sp.rotation = 0; for (let i = 0; i < 4; i++) { await tween(sp, { rotation: i % 2 ? -0.12 : 0.12 }, 60); } this.flash(0.18, 0xdfe8ff); tween(sp.scale, { x: k * 3, y: k * 3 }, 180); await tween(sp, { alpha: 0 }, 180); sp.destroy(); }
      burst(this.fx, this.T.ribbon, p.x, p.y, 30, { colors: RAINBOW, v: 6, g: 0.14, up: 2, unit: this.cw / 100, life: 1000 });
      burst(this.fx, this.X.bow, p.x, p.y, 4, { colors: [C.present], v: 4, g: 0.1, up: 2, unit: this.cw / 110, life: 900 });
    }
    this.label('Unwrapped!', p.x, p.y - this.ch * 0.45, 0x2f6fd0);
    await wait(300);
  },
  async adornFx(e) {
    const it = this.sprites.get(e.iid);
    await this.syncAll(320);
    const p = this.posOf(e.holder); if (!p) return;
    sfx.place?.(0.4);
    if (!anim.reduced) { const r = new PIXI.Sprite(this.T.ring); r.anchor.set(0.5); r.tint = C.adorn; r.x = p.x; r.y = p.y; r.scale.set(this.cw / 60); this.fx.addChild(r); tween(r.scale, { x: this.cw / 200, y: this.cw / 200 }, 300, 'inQuad').then(() => { burst(this.fx, this.T.spark, p.x, p.y, 14, { colors: [C.adorn, 0xffffff], v: 4, g: 0, unit: this.cw / 120 }); r.destroy(); }); }
    this.label('Adorned', p.x, p.y - this.ch * 0.45, 0xb0752f);
    void it; await wait(360);
  },
  async peekFx(e) {   // looking at the top of a deck
    const sd = this.side(e.player), x = this.L.pileX.main, y = this.L.pileY[sd];
    if (!anim.reduced) { const eye = new PIXI.Sprite(this.X.eye); eye.anchor.set(0.5); eye.tint = C.eye; eye.x = x; eye.y = y - this.ch * 0.1; eye.scale.set(this.cw / 260, 0.05); this.fx.addChild(eye); await tween(eye.scale, { y: this.cw / 260 }, 200, 'outBack'); tween(eye, { alpha: 0 }, 300, 'linear', 500).then(() => eye.destroy()); }
    sfx.reveal?.();
  },
  drawPulse(owner) {   // the deck glows as cards come off it
    if (anim.reduced || this.drawPulsed === owner) return; this.drawPulsed = owner; wait(400).then(() => { if (this.drawPulsed === owner) this.drawPulsed = null; });
    const sd = this.side(owner), x = this.L.pileX.main, y = this.L.pileY[sd];
    const r = new PIXI.Sprite(this.T.ring); r.anchor.set(0.5); r.tint = 0x6cc4ff; r.x = x; r.y = y; r.scale.set(this.cw / 300); this.fx.addChild(r); tween(r.scale, { x: this.cw / 110, y: this.cw / 110 }, 420, 'outCubic'); tween(r, { alpha: 0 }, 420).then(() => r.destroy());
  },

  /* ---------- contact staging ---------- */
  async duelStart(e) {
    this.fxInit();
    const a = this.sprites.get(e.a), b = this.sprites.get(e.b); if (!a || !b) return;
    sfx.clash();
    const x = this.L.slotX(this.col(e.lane)), mid = (this.L.slotY.me + this.L.slotY.opp) / 2;
    // spotlight: everything but this lane dims
    const dim = new PIXI.Graphics(), lw = this.cw * 1.5, top = this.L.slotY.opp - this.ch * 0.75, bot = this.L.slotY.me + this.ch * 0.75;
    dim.rect(0, 0, this.W, this.H).fill({ color: 0x140a24, alpha: 0.5 }).rect(x - lw / 2, top, lw, bot - top).cut(); dim.zIndex = 880; dim.eventMode = 'none'; dim.alpha = 0; this.root.addChild(dim); tween(dim, { alpha: 1 }, 220);
    const vs = new PIXI.Container(), vsBg = new PIXI.Graphics().circle(0, 0, this.cw * 0.2).fill({ color: 0x2a1250 }).stroke({ width: this.cw * 0.03, color: 0xffd84d });
    const vsT = this.text('VS', this.cw * 0.17, 0xffd84d, '800', 0x2a1250); vs.addChild(vsBg, vsT); vs.x = x; vs.y = mid; vs.scale.set(0); vs.zIndex = 975; this.root.addChild(vs);
    this.duel = { a: e.a, b: e.b, dim, vs, x, mid, plates: {} };
    // the two cards come in towards the middle
    const ya = a.y, yb = b.y;
    a.zIndex = b.zIndex = 960;
    await Promise.all([tween(a, { y: ya + (mid - ya) * 0.22 }, 260, 'outCubic'), tween(b, { y: yb + (mid - yb) * 0.22 }, 260, 'outCubic'), tween(vs.scale, { x: 1, y: 1 }, 300, 'outBack')]);
    for (const iid of [e.a, e.b]) this.duelPlate(iid);
    await wait(260);
  },
  duelPlate(iid) {   // the big Inspiration plate beside a contestant
    const d = this.duel, s = this.sprites.get(iid); if (!d || !s) return;
    const mine = this.g.C(iid).owner === this.me, col = mine ? 0x4fa8e6 : 0xf07aa5;
    const c = new PIXI.Container(), r = this.cw * 0.24, g = new PIXI.Graphics().roundRect(-r, -r * 0.72, r * 2, r * 1.44, r * 0.4).fill({ color: 0xfffaf2 }).stroke({ width: this.cw * 0.035, color: col });
    const t = this.text(String(this.g.insp(iid)), this.cw * 0.28, 0x2a1250, '800', 0xfff4c2);
    c.addChild(g, t); c.x = Math.max(r + 6, Math.min(this.W - r - 6, d.x + (mine ? -1 : 1) * this.cw * 0.95)); c.y = s.y; c.zIndex = 976; c.scale.set(0); this.root.addChild(c); tween(c.scale, { x: 1, y: 1 }, 260, 'outBack');
    d.plates[iid] = { c, t, g, v: this.g.insp(iid) };
  },
  duelBump(iid) {   // a plate ticks up (or down) to the card's new Inspiration
    const d = this.duel, P = d && d.plates[iid]; if (!P) return;
    const v = this.g.insp(iid); if (v === P.v) return;
    const from = P.v; P.v = v;
    tween({ n: from }, { n: v }, 360, 'outCubic', 0, k => { P.t.text = String(Math.round(from + (v - from) * k)); });
    tween(P.c.scale, { x: 1.35, y: 1.35 }, 140, 'outQuad').then(() => tween(P.c.scale, { x: 1, y: 1 }, 260, 'outBack'));
    if (!anim.reduced) burst(this.fx, this.T.spark, P.c.x, P.c.y, 8, { colors: [v > from ? C.up : C.down, 0xffffff], v: 2.5, g: 0, unit: this.cw / 130 });
  },
  async boostPour(scene, char) {   // a boost scene sends its power into the contestant
    const a = this.posOf(scene), b = this.posOf(char); if (!a || !b || anim.reduced) return;
    this.ring(a.x, a.y, C.boost, 1.2, 1);
    await this.zap(scene, char, C.boost);
    burst(this.fx, this.T.spark, b.x, b.y, 10, { colors: [C.boost, 0xffe066], v: 3, g: 0, unit: this.cw / 120 });
  },
  async duelResult(e) {
    const d = this.duel; if (!d) return;
    const A = this.sprites.get(e.a), B = this.sprites.get(e.b);
    // both plates show the final numbers, then the cards clash
    for (const iid of [e.a, e.b]) { const P = d.plates[iid]; if (P) { P.v = iid === e.a ? e.ia : e.ib; P.t.text = String(P.v); } }
    if (A && B) {
      await Promise.all([tween(A, { y: d.mid + (A.y > d.mid ? this.ch * 0.1 : -this.ch * 0.1) }, 130, 'inQuad'), tween(B, { y: d.mid + (B.y > d.mid ? this.ch * 0.1 : -this.ch * 0.1) }, 130, 'inQuad')]);
      sfx.clash(); this.flash(0.35); shake(this.cw * 0.16); this.ring(d.x, d.mid, 0xfff3d6, 3, 3);
      burst(this.fx, this.T.spark, d.x, d.mid, 34, { colors: RAINBOW, v: 7, g: 0.05, unit: this.cw / 110 });
      tween(d.vs, { alpha: 0 }, 200);
    }
    const tie = e.ia === e.ib, win = tie ? null : e.ia > e.ib ? e.a : e.b, lose = tie ? [e.a, e.b] : [e.ia > e.ib ? e.b : e.a];
    await wait(160);
    if (win) {
      const P = d.plates[win], s = this.sprites.get(win);
      if (P) { P.g.tint = 0xffe58a; tween(P.c.scale, { x: 1.5, y: 1.5 }, 220, 'outBack'); }
      if (s && !anim.reduced) {
        const cr = new PIXI.Sprite(this.X.crown); cr.anchor.set(0.5); cr.tint = 0xffd84d; cr.x = s.x; cr.y = s.y - this.ch * 0.62; cr.scale.set(0); cr.zIndex = 980; this.root.addChild(cr);
        tween(cr.scale, { x: this.cw / 200, y: this.cw / 200 }, 300, 'outBack'); tween(cr, { alpha: 0 }, 300, 'linear', 1000).then(() => cr.destroy());
        this.rays(s.x, s.y, 900, 0.6); burst(this.fx, this.T.star || this.T.spark, s.x, s.y - this.ch * 0.4, 14, { colors: [0xffd84d, 0xfff4c2], v: 4, g: 0.05, up: 2, unit: this.cw / 120, life: 900 });
      }
      sfx.triumph?.();
    }
    for (const x of lose) { const P = d.plates[x]; if (P) { P.g.tint = 0x9a94a8; tween(P.c, { rotation: x === e.a ? -0.3 : 0.3, alpha: 0.6 }, 260); } }
    if (tie) { this.label('Tie: both retire', d.x, d.mid, 0x6a6080); }
    await wait(520);
  },
  async duelLoserFx(e) {   // retired in contact: heavier than an effect's retire
    const p = this.posOf(e.iid);
    if (p) { sfx.shatter(); this.shatter(p.s); this.shatter(p.s); this.flash(0.15, 0xff9a9a); shake(this.cw * 0.12); p.s.alpha = 0.25; }
    await this.place(e.iid, 380); const s = this.sprites.get(e.iid); if (s && !s.destroyed) s.alpha = 1;
  },
  duelEnd() {
    const d = this.duel; if (!d) return; this.duel = null;
    tween(d.dim, { alpha: 0 }, 260).then(() => d.dim.destroy());
    d.vs.destroy();
    for (const P of Object.values(d.plates)) tween(P.c, { alpha: 0 }, 220).then(() => P.c.destroy());
    for (const iid of [d.a, d.b]) if (this.g.C(iid) && this.sprites.get(iid)) this.place(iid, 260);   // back to their slots
  },
  async skipFx(e) {   // a lane with nobody to contact
    const x = this.L.slotX(this.col(e.lane)), y = (this.L.slotY.me + this.L.slotY.opp) / 2;
    this.label('Empty lane', x, y, 0x6a6080); await wait(220);
  },
};
