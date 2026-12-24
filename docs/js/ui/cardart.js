// Draws readable card faces from the card data, so the game works even where the real card
// images can't load. When images are available (see config.js) they replace these faces.
import { CONFIG } from '../config.js?v=my1ufjyi';
import { roseWindow, PAL } from './glass.js?v=my1ufjyi';

export const W = 300, H = 420;
const cache = new Map();

const CHAR_COLORS = {
  'twilight sparkle': '#8a5cd6', fluttershy: '#f2c94c', 'pinkie pie': '#f07cc3', applejack: '#ef9a2e',
  'rainbow dash': '#46aef0', rarity: '#a99cf0', spike: '#64b85a', discord: '#a0522d', zecora: '#6c8a5a',
  'princess celestia': '#f5c26b', 'princess luna': '#4b5bb8', unicorn: '#b98cff', pegasus: '#6fc8f2', 'earth pony': '#e8a95a',
};
const TYPE_COLORS = { event: '#2aa198', item: '#b07a3c', scene: '#4f9d58', story: '#c9a86a', 'main-character': '#c8324b', token: '#888' };

export function cardColor(d) {
  if (d.type !== 'character') return TYPE_COLORS[d.type] || '#8fa3c7';
  for (const k of [d.name, ...(d.kw || [])]) { const c = CHAR_COLORS[(k || '').toLowerCase()]; if (c) return c; }
  return '#8fa3c7';
}
const TYPE_LABEL = { character: 'Character', event: 'Event', item: 'Item', scene: 'Scene', story: 'Story', 'main-character': 'Main Character', token: 'Token' };
const TRIG_LABEL = { appear: 'Appear', farewell: 'Farewell', passive: 'Adventure', activated: 'Adventure · Tap', preplan: 'Pre-plan', triumph: 'Triumph', leap: 'Leap', replace: 'Replace' };

function rr(x, a, b, w, h, r) { x.beginPath(); x.roundRect(a, b, w, h, r); }
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  r = Math.round(f < 0 ? r * (1 + f) : r + (255 - r) * f); g = Math.round(f < 0 ? g * (1 + f) : g + (255 - g) * f); b = Math.round(f < 0 ? b * (1 + f) : b + (255 - b) * f);
  return `rgb(${r},${g},${b})`;
}
function wrapLines(x, text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let l = '';
    for (const w of para.split(' ')) { const t = l ? l + ' ' + w : w; if (x.measureText(t).width > maxW && l) { out.push(l); l = w; } else l = t; }
    out.push(l);
  }
  return out;
}
function fitText(x, text, bx, by, bw, bh, max = 16, min = 9, weight = 500, color = '#2a1250') {
  let fs = max, lines;
  while (true) { x.font = `${weight} ${fs}px Nunito, system-ui, sans-serif`; lines = wrapLines(x, text, bw); if (lines.length * fs * 1.2 <= bh || fs <= min) break; fs--; }
  x.fillStyle = color; x.textBaseline = 'top'; x.textAlign = 'left';
  lines.forEach((l, i) => { if ((i + 1) * fs * 1.2 <= bh + fs) x.fillText(l, bx, by + i * fs * 1.2); });
}
function fitName(x, text, max, maxW, weight = 700) { let fs = max; x.font = `${weight} ${fs}px Nunito, system-ui, sans-serif`; while (x.measureText(text).width > maxW && fs > 11) { fs--; x.font = `${weight} ${fs}px Nunito, system-ui, sans-serif`; } return fs; }

// ---- keyword badges, coloured like the printed cards ----
const KW_CLASS = {
  appear: 'appear', farewell: 'farewell', adventure: 'adventure', tap: 'tap', 'pre-plan': 'preplan', preplan: 'preplan',
  revelation: 'revelation', enlightenment: 'revelation', leap: 'leap', triumph: 'triumph', replace: 'replace',
  'inspo boost': 'boost', explore: 'explore', 'treat for you!': 'treat', 'treat for me!': 'treat', treat: 'treat',
  'deliver present': 'present', 'unwrap present': 'present',
};
const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function kwBadge(name) {
  const k = KW_CLASS[String(name).trim().toLowerCase()] || (/'s present$/i.test(name) ? 'gift' : 'other');
  return `<b class="kwb kw-${k}">${escH(name === 'Preplan' ? 'Pre-plan' : name)}</b>`;
}
// One line of card text as HTML: a leading "Label:" from bodyText, {Keyword} and <Token> marks, and [Card names]
export function richText(t) {
  let s = String(t ?? ''), lead = '';
  const m = s.match(/^([A-Z][^:·]*(?: · [^:·]+)*): /);
  if (m && KW_CLASS[m[1].split(' · ')[0].toLowerCase()]) { lead = m[1].split(' · ').map(t => KW_CLASS[t.toLowerCase()] ? kwBadge(t) : `<b class="kwb kw-tap kw-cost">${escH(t)}</b>`).join('') + ' '; s = s.slice(m[0].length); }
  const parts = s.split(/(\{[^}]+\}|<[^>]+>)/);
  return lead + parts.map(p => /^\{.+\}$/.test(p) || /^<.+>$/.test(p) ? kwBadge(p.slice(1, -1)) : escH(p).replace(/\[([^\]]+)\]/g, '<span class="cvkw">$1</span>')).join('');
}

// Abilities printed with no keyword: they work from the Hand (cost cuts, gaining Leap) – plus one odd printing
const NO_LABEL = /this Character (?:gets -\d+ Cost of Force of Harmony when played from Hand|gains \{Leap\})/i;
const NO_LABEL_IDS = { 'BP02-CR11': 'When this Character Moves' };
export function bodyText(d) {
  const parts = [];
  for (const a of d.abilities || []) {
    const mech = a.mech ? [a.mech] : [];
    if (a.trigger === 'passive' && (NO_LABEL.test(a.text) || (NO_LABEL_IDS[d.id] && a.text.startsWith(NO_LABEL_IDS[d.id])))) { parts.push(mech.length ? `${mech.join(' · ')}: ${a.text}` : a.text); continue; }
    if (a.trigger === 'activated') {   // the cost is printed as its own tag after Adventure: Tap, or the words of the cost
      const cs = String(a.cost || '').split(/,\s*/).filter(Boolean).map(c => /^tap$/i.test(c) ? 'Tap' : c[0].toUpperCase() + c.slice(1));
      parts.push(`${[...mech, 'Adventure', ...cs].join(' · ')}: ${a.text}`); continue;
    }
    const lab = /^(?:at the end of|when |whenever |each time |while |if )/i.test(a.text) && a.trigger === 'passive' ? 'Adventure' : TRIG_LABEL[a.trigger] || a.trigger;
    parts.push(`${[...mech, lab].join(' · ')}: ${a.text}`);
  }
  if (d.text) parts.push(d.text);
  if (d.story) parts.push(d.story);
  if (d.boost) parts.push(`Inspo Boost: ${d.boost}`);
  if (d.explore) parts.push(`Explore: ${d.explore}`);
  return parts.join('\n');
}

export function faceCanvas(d) {
  if (cache.has(d.id)) return cache.get(d.id);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), col = cardColor(d);
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, shade(col, 0.35)); g.addColorStop(1, shade(col, -0.35));
  rr(x, 0, 0, W, H, 20); x.fillStyle = g; x.fill();
  rr(x, 8, 8, W - 16, H - 16, 14); x.fillStyle = shade(col, -0.55); x.fill();
  // art window: a soft emblem in the card's colour (real art replaces the whole face when available)
  const ag = x.createLinearGradient(0, 48, 0, 200); ag.addColorStop(0, shade(col, 0.25)); ag.addColorStop(1, shade(col, -0.25));
  x.save(); rr(x, 18, 50, W - 36, 150, 10); x.clip(); x.fillStyle = ag; x.fillRect(18, 50, W - 36, 150);
  x.globalAlpha = 0.22; x.fillStyle = '#fff'; x.font = '700 120px Nunito, system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(d.type === 'story' ? (d.stage || '') : (d.name || '?').slice(0, 1), W / 2, 128); x.globalAlpha = 1; x.restore();
  // name
  const nameW = d.cost != null ? 200 : 250;
  const fs = fitName(x, d.name, 22, nameW);
  x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.textAlign = 'left'; x.shadowColor = '#0009'; x.shadowBlur = 4;
  x.fillText(d.name, d.cost != null ? 64 : 22, 29); x.shadowBlur = 0;
  if (d.cost != null) {
    x.save(); x.translate(34, 29); x.rotate(Math.PI / 4); rr(x, -16, -16, 32, 32, 6);
    const cg = x.createLinearGradient(-16, -16, 16, 16); cg.addColorStop(0, '#ffd1f0'); cg.addColorStop(1, '#c43f92'); x.fillStyle = cg; x.fill(); x.lineWidth = 3; x.strokeStyle = '#fff'; x.stroke(); x.restore();
    x.font = '700 21px Nunito, system-ui, sans-serif'; x.textAlign = 'center'; x.fillStyle = '#fff'; x.fillText(d.cost, 34, 30);
  }
  // type line
  x.font = '600 13px Nunito, system-ui, sans-serif'; x.textAlign = 'left'; x.fillStyle = '#ffffffd8';
  const tl = d.type === 'story' ? `${d.title || 'Story'} · ${d.stage || ''}` : [TYPE_LABEL[d.type], ...(d.kw || [])].join(' · ');
  x.fillText(tl.length > 44 ? tl.slice(0, 43) + '…' : tl, 20, 214);
  x.textAlign = 'right'; x.fillStyle = '#fff9'; x.fillText(d.id, W - 20, 214);
  // text box
  rr(x, 18, 226, W - 36, 176, 10); x.fillStyle = '#fff7ea'; x.fill();
  const body = d.type === 'story' ? `${d.subtitle ? d.subtitle + '\n' : ''}${d.story || ''}` : bodyText(d) || (d.type === 'character' ? 'No ability.' : '');
  fitText(x, body, 28, 236, d.insp != null ? W - 92 : W - 56, d.insp != null ? 156 : 156, 16, 9);
  if (d.insp != null) {
    x.textBaseline = 'middle'; x.textAlign = 'center';
    const ig = x.createRadialGradient(W - 40, H - 40, 4, W - 40, H - 40, 28); ig.addColorStop(0, '#fff2b0'); ig.addColorStop(1, '#f0a020');
    x.beginPath(); for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8 - Math.PI / 2, r = i % 2 ? 21 : 28; x.lineTo(W - 40 + Math.cos(a) * r, H - 40 + Math.sin(a) * r); } x.closePath();
    x.fillStyle = ig; x.fill(); x.lineWidth = 2.5; x.strokeStyle = '#fff'; x.stroke();
    x.font = '700 22px Nunito, system-ui, sans-serif'; x.fillStyle = '#5a2a00'; x.fillText(d.insp, W - 40, H - 39);
  }
  cache.set(d.id, c);
  return c;
}

// The official card backs (main deck and scene deck). Each starts as the drawn pastel back and is
// repainted with the real image once it loads; listeners are told so textures can refresh.
const realBacks = {}, backListeners = [];
export function onBacksLoaded(fn) { backListeners.push(fn); }
export function officialBack(kind = 'main') {
  if (realBacks[kind]) return realBacks[kind];
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.drawImage(backCanvas(), 0, 0); realBacks[kind] = c;
  const img = new Image();
  img.onload = () => { x.clearRect(0, 0, W, H); x.save(); rr(x, 0, 0, W, H, 22); x.clip(); x.drawImage(img, 0, 0, W, H); x.restore(); backListeners.forEach(f => f(kind, c)); };
  img.src = new URL(`../../assets/backs/${kind}.webp?v=1`, import.meta.url).href;
  return c;
}

let backC = null;
// Card back: a pastel card with a rainbow ring and a golden star, to match the light tables
export function backCanvas() {
  if (backC) return backC;
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  const fr = x.createLinearGradient(0, 0, W, H); fr.addColorStop(0, '#ffb3cf'); fr.addColorStop(1, '#b49af0');
  rr(x, 0, 0, W, H, 22); x.fillStyle = fr; x.fill();
  rr(x, 12, 12, W - 24, H - 24, 15); x.fillStyle = '#fffaf2'; x.fill();
  const inner = x.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, H * 0.55); inner.addColorStop(0, '#fff7ee'); inner.addColorStop(1, '#efe3fb');
  rr(x, 20, 20, W - 40, H - 40, 11); x.fillStyle = inner; x.fill();
  // faint polka dots
  x.save(); rr(x, 20, 20, W - 40, H - 40, 11); x.clip(); x.fillStyle = 'rgba(180,154,240,.18)';
  for (let yy = 34, r = 0; yy < H - 20; yy += 26, r++) for (let xx = 34 + (r % 2) * 13; xx < W - 20; xx += 26) { x.beginPath(); x.arc(xx, yy, 3.2, 0, 7); x.fill(); }
  x.restore();
  // rainbow ring
  const cx = W / 2, cy = H / 2, cols = ['#ff9fbf', '#ffc27a', '#f9df6a', '#8fd89a', '#7fc8f2', '#b49af0'];
  cols.forEach((col, i) => { x.beginPath(); x.arc(cx, cy, 96 - i * 7, 0, Math.PI * 2); x.lineWidth = 7.5; x.strokeStyle = col; x.stroke(); });
  x.beginPath(); x.arc(cx, cy, 56, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill();
  // golden star in the middle
  x.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? 20 : 44; x.lineTo(cx + Math.cos(a) * q, cy + 2 + Math.sin(a) * q); } x.closePath();
  const sg = x.createLinearGradient(0, cy - 44, 0, cy + 44); sg.addColorStop(0, '#ffe58a'); sg.addColorStop(1, '#f2a922');
  x.fillStyle = sg; x.fill(); x.lineJoin = 'round'; x.lineWidth = 5; x.strokeStyle = '#fff'; x.stroke();
  // little hearts in the corners
  const heart = (hx, hy, s, col) => { x.beginPath(); x.moveTo(hx, hy + s * 0.9); x.bezierCurveTo(hx - s * 1.6, hy - s * 0.2, hx - s * 0.6, hy - s * 1.3, hx, hy - s * 0.4); x.bezierCurveTo(hx + s * 0.6, hy - s * 1.3, hx + s * 1.6, hy - s * 0.2, hx, hy + s * 0.9); x.fillStyle = col; x.fill(); };
  heart(44, 48, 9, '#ff9fbf'); heart(W - 44, 48, 9, '#b49af0'); heart(44, H - 44, 9, '#7fc8f2'); heart(W - 44, H - 44, 9, '#f9b84a');
  return (backC = c);
}

// The real card picture, with rounded corners and a thin gold rim, ready to become a texture
// Wide pictures (story cards) are drawn turned a quarter-turn anticlockwise, so the board can
// show them sideways by turning the sprite back (see Board.place).
export function artCanvas(img) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.save(); rr(x, 0, 0, W, H, 16); x.clip();
  if (img.width > img.height) { x.translate(0, H); x.rotate(-Math.PI / 2); x.drawImage(img, 0, 0, H, W); }
  else x.drawImage(img, 0, 0, W, H);
  x.restore();
  rr(x, 1.5, 1.5, W - 3, H - 3, 15); x.lineWidth = 3; x.strokeStyle = 'rgba(255,231,163,.85)'; x.stroke();
  return c;
}

// A soft shadow to sit under cards (one texture shared by all)
let shadowC = null;
export function shadowCanvas() {
  if (shadowC) return shadowC;
  const c = document.createElement('canvas'); c.width = W + 80; c.height = H + 80; const x = c.getContext('2d');
  x.shadowColor = 'rgba(0,0,0,.9)'; x.shadowBlur = 28; x.fillStyle = 'rgba(0,0,0,.75)'; rr(x, 40, 40, W, H, 20); x.fill();
  return (shadowC = c);
}

// Real card art: tried once per card; falls back to the drawn face if it can't load
const imgState = new Map();
// forget a card's loaded art (after the player picks a different art for it)
export function forgetArt(id) { imgState.delete(id); imgState.delete(id + ':cb'); }
export function loadArt(d, onReady) {
  if (!CONFIG.useCardImages || !d.img) return;
  const st = imgState.get(d.id);
  if (st === 'fail') return;
  if (st instanceof HTMLImageElement) { onReady(st); return; }
  if (st === 'loading') { (imgState.get(d.id + ':cb') || imgState.set(d.id + ':cb', []).get(d.id + ':cb')).push(onReady); return; }
  imgState.set(d.id, 'loading');
  const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async';
  im.onload = () => { imgState.set(d.id, im); onReady(im); (imgState.get(d.id + ':cb') || []).forEach(f => f(im)); };
  im.onerror = () => imgState.set(d.id, 'fail');
  im.src = (CONFIG.boardImageUrl || CONFIG.imageUrl)(d);
}
