// The look of the game: Canterlot stained glass at moonrise.
// Everything here is drawn with Canvas2D once per layout, then used as a texture.

export const PAL = {
  night: '#191338',      // the dark behind the glass
  pane: '#3a2c7a',       // lavender glass
  lead: '#f2c14e',       // gold leading between panes
  moon: '#fff3d6',       // text and moonlight
  sky: '#5fd3e6',        // your side
  rose: '#f06aa8',       // the opponent's side
};

// Muted jewel tones for glass panes (the Elements of Harmony gems, darkened)
const GEMS = ['#5b3fa8', '#3c5bb8', '#2f7f9a', '#7a3f9a', '#9a3f72', '#a8743f', '#4a3a8c', '#356a8c'];

function rng(seed) { let a = seed >>> 0; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }

// A round rose window: rings of petals and panes with gold leading
export function roseWindow(x, cx, cy, R, { seed = 7, alpha = 1, glow = 1 } = {}) {
  const r = rng(seed);
  x.save(); x.globalAlpha = alpha;
  // moonlight behind the glass
  const halo = x.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.45);
  halo.addColorStop(0, hexA(PAL.moon, 0.32 * glow)); halo.addColorStop(0.55, hexA('#9a8cff', 0.12 * glow)); halo.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = halo; x.fillRect(cx - R * 1.5, cy - R * 1.5, R * 3, R * 3);
  const rings = [0.18, 0.42, 0.7, 1];
  const counts = [1, 8, 16, 24];
  for (let i = rings.length - 1; i >= 0; i--) {
    const r0 = i ? rings[i - 1] * R : 0, r1 = rings[i] * R, n = counts[i];
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2 - Math.PI / 2, a1 = ((k + 1) / n) * Math.PI * 2 - Math.PI / 2;
      x.beginPath();
      if (i === 0) x.arc(cx, cy, r1, 0, Math.PI * 2);
      else if (i === 1) { // petals
        const am = (a0 + a1) / 2;
        x.moveTo(cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0);
        x.quadraticCurveTo(cx + Math.cos(a0) * r1 * 1.05, cy + Math.sin(a0) * r1 * 1.05, cx + Math.cos(am) * r1, cy + Math.sin(am) * r1);
        x.quadraticCurveTo(cx + Math.cos(a1) * r1 * 1.05, cy + Math.sin(a1) * r1 * 1.05, cx + Math.cos(a1) * r0, cy + Math.sin(a1) * r0);
        x.closePath();
      } else { x.arc(cx, cy, r1, a0, a1); x.arc(cx, cy, r0, a1, a0, true); x.closePath(); }
      const c = GEMS[Math.floor(r() * GEMS.length)];
      const g = x.createRadialGradient(cx, cy, r0, cx, cy, r1 + 1);
      g.addColorStop(0, hexA(c, 0.85)); g.addColorStop(1, hexA(c, 0.55));
      x.fillStyle = i === 0 ? hexA(PAL.moon, 0.85) : g; x.fill();
      x.lineWidth = Math.max(1.5, R * 0.012); x.strokeStyle = hexA(PAL.lead, 0.8); x.stroke();
    }
  }
  // a little star in the centre (Twilight's cutie mark shape, simplified to a 6-point star)
  x.beginPath();
  for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6 - Math.PI / 2, rr = i % 2 ? R * 0.06 : R * 0.15; x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
  x.closePath(); x.fillStyle = '#f7b3e0'; x.fill(); x.lineWidth = Math.max(1, R * 0.008); x.strokeStyle = PAL.lead; x.stroke();
  // outer frame
  x.beginPath(); x.arc(cx, cy, R, 0, Math.PI * 2); x.lineWidth = Math.max(3, R * 0.035); x.strokeStyle = hexA(PAL.lead, 0.9); x.stroke();
  x.restore();
}

// A pointed (Gothic) arch path
export function archPath(x, l, t, w, h) {
  const r = w * 0.62;
  x.beginPath();
  x.moveTo(l, t + h); x.lineTo(l, t + r * 0.55);
  x.quadraticCurveTo(l, t, l + w / 2, t - r * 0.05);
  x.quadraticCurveTo(l + w, t, l + w, t + r * 0.55);
  x.lineTo(l + w, t + h); x.closePath();
}

// Fill an area with irregular leaded panes (a quick jittered grid, good enough to read as glass)
function leadedPanes(x, l, t, w, h, cell, seed, tintA, tintB, alpha) {
  const r = rng(seed), cols = Math.max(2, Math.round(w / cell)), rows = Math.max(2, Math.round(h / cell));
  const pts = [];
  for (let j = 0; j <= rows; j++) { pts.push([]); for (let i = 0; i <= cols; i++) {
    const edgeX = i === 0 || i === cols, edgeY = j === 0 || j === rows;
    pts[j].push([l + (i / cols) * w + (edgeX ? 0 : (r() - 0.5) * cell * 0.6), t + (j / rows) * h + (edgeY ? 0 : (r() - 0.5) * cell * 0.6)]);
  } }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = pts[j][i], b = pts[j][i + 1], c = pts[j + 1][i + 1], d = pts[j + 1][i];
    const split = r() < 0.5;
    const tris = split ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]];
    for (const tri of tris) {
      x.beginPath(); x.moveTo(...tri[0]); x.lineTo(...tri[1]); x.lineTo(...tri[2]); x.closePath();
      const k = r(); x.fillStyle = hexA(k < 0.5 ? tintA : tintB, alpha * (0.45 + r() * 0.55)); x.fill();
      x.lineWidth = 1.2; x.strokeStyle = hexA(PAL.lead, 0.35); x.stroke();
    }
  }
}

// The whole battlefield backdrop. L is the board layout (lane x positions, rows, card size).
export function boardBackdrop(W, H, L) {
  const c = document.createElement('canvas'); c.width = Math.ceil(W); c.height = Math.ceil(H);
  const x = c.getContext('2d');
  // night
  const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#120c2e'); bg.addColorStop(0.5, PAL.night); bg.addColorStop(1, '#0d0824');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  // a big rose window behind the middle of the field, dimmed so cards stay readable
  const midY = (L.slotY.me + L.slotY.opp) / 2, cx = L.slotX(1);
  const R = Math.min(W * 0.48, (L.slotY.me - L.slotY.opp) * 1.25);
  roseWindow(x, cx, midY, R, { seed: 11, alpha: 0.34, glow: 1.2 });
  // three tall arched lane windows, one per lane, split between the two sides
  const cw = L.cw, ch = L.ch;
  for (let k = 0; k < 3; k++) {
    const lx = L.slotX(k) - cw * 0.66, lw = cw * 1.32;
    const top = L.slotY.opp - ch * 0.78, bottom = L.slotY.me + ch * 0.66;
    x.save(); archPath(x, lx, top, lw, bottom - top); x.clip();
    x.fillStyle = 'rgba(10,6,30,.55)'; x.fillRect(lx, top - cw, lw, bottom - top + cw * 2);
    leadedPanes(x, lx, top - cw * 0.3, lw, midY - top + cw * 0.3, cw * 0.42, 100 + k, PAL.rose, '#7a3f9a', 0.32);
    leadedPanes(x, lx, midY, lw, bottom - midY, cw * 0.42, 200 + k, PAL.sky, '#3c5bb8', 0.32);
    // moonlight falling down the window
    const shaft = x.createLinearGradient(0, top, 0, bottom); shaft.addColorStop(0, hexA(PAL.moon, 0.16)); shaft.addColorStop(1, hexA(PAL.moon, 0.02));
    x.fillStyle = shaft; x.fillRect(lx, top, lw, bottom - top);
    x.restore();
    archPath(x, lx, top, lw, bottom - top); x.lineWidth = Math.max(2.5, cw * 0.035); x.strokeStyle = hexA(PAL.lead, 0.75); x.stroke();
    // the transom bar between the two sides
    x.fillStyle = hexA(PAL.lead, 0.7); x.fillRect(lx, midY - 1.5, lw, 3);
  }
  // soft vignette
  const vg = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(4,2,14,.7)');
  x.fillStyle = vg; x.fillRect(0, 0, W, H);
  return c;
}

// A slot frame drawn on top of the lane window (kept separate so it can glow when targetable)
export function slotFrame(cw, ch, color) {
  const pad = 10, c = document.createElement('canvas'); c.width = Math.ceil(cw + pad * 2); c.height = Math.ceil(ch + pad * 2);
  const x = c.getContext('2d');
  x.beginPath(); x.roundRect(pad, pad, cw, ch, cw * 0.07);
  x.fillStyle = 'rgba(8,4,24,.45)'; x.fill();
  x.setLineDash([cw * 0.06, cw * 0.04]); x.lineWidth = 2; x.strokeStyle = hexA(color, 0.55); x.stroke();
  return c;
}

// Full-screen backdrop for menus (a rose window rising over the horizon)
export function menuBackdrop(W, H) {
  const c = document.createElement('canvas'); c.width = Math.ceil(W); c.height = Math.ceil(H);
  const x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0e0a26'); bg.addColorStop(1, '#231a52');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  const r = rng(3);
  for (let i = 0; i < 140; i++) { x.fillStyle = hexA(PAL.moon, 0.2 + r() * 0.6); const s = r() * 1.8 + 0.4; x.fillRect(r() * W, r() * H * 0.8, s, s); }
  roseWindow(x, W * 0.5, H * 0.58, Math.min(W, H) * 0.55, { seed: 5, alpha: 0.5, glow: 1.4 });
  const vg = x.createLinearGradient(0, H * 0.55, 0, H); vg.addColorStop(0, 'rgba(14,10,38,0)'); vg.addColorStop(1, 'rgba(14,10,38,.95)');
  x.fillStyle = vg; x.fillRect(0, 0, W, H);
  return c;
}
