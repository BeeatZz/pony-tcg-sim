// Arenas: the scenery a duel is played on. Each one paints the backdrop (scenery plus the field the
// cards sit on) onto a canvas, and gives the colours for card spots, labels and drifting particles.
// The field itself is flat, like a card-game table: the rival's row on top, yours below, piles at the sides.

const rng = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const rr = (x, l, t, w, h, r) => { x.beginPath(); x.roundRect(l, t, w, h, r); };

// One puffy cloud made of overlapping circles along a rounded bar
function cloud(x, l, t, w, h, fill, shade) {
  const r = h * 0.5, n = Math.max(3, Math.round(w / (h * 0.75)));
  const blob = dy => { x.beginPath(); x.roundRect(l, t + h * 0.35 + dy, w, h * 0.65, h * 0.32); for (let i = 0; i < n; i++) { const cx = l + r * 0.9 + (w - r * 1.8) * (i / (n - 1)), rad = r * (0.75 + 0.35 * Math.abs(Math.sin(i * 2.3 + w))); x.moveTo(cx + rad, t + h * 0.55 + dy); x.arc(cx, t + h * 0.55 + dy, rad, 0, Math.PI * 2); } };
  if (shade) { x.fillStyle = shade; blob(h * 0.12); x.fill(); }
  x.fillStyle = fill; blob(0); x.fill();
}

// The field rectangles every arena works from (worked out by the board)
//   geo = { W, H, cw, ch, field:{l,t,r,b}, rows:{me:{l,t,r,b}, opp:{...}}, mid, piles:[{x,y,w,h}], portrait }

export const ARENAS = {
  picnic: {
    id: 'picnic', name: 'Picnic',
    slot: { me: { fill: 0xfffaf2, alpha: 0.82, stroke: 0xf07aa5 }, opp: { fill: 0xfffaf2, alpha: 0.82, stroke: 0x9a86d8 } },
    track: { fill: 0xfffaf2, alpha: 0.6, stroke: 0xe8b04a },
    pile: { fill: 0xd9a066, alpha: 0.55, stroke: 0x9b6a3a },
    label: { fill: 0x5b3f2a, stroke: 0xfffaf2 },
    motes: { tints: [0xffc2d6, 0xffffff, 0xffe3a3], mode: 'fall', size: 1 },
    draw(x, g) {
      const { W, H, field: f } = g, R = rng(11);
      let gr = x.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#b9e39a'); gr.addColorStop(1, '#93cf7c'); x.fillStyle = gr; x.fillRect(0, 0, W, H);
      // grass tufts and tiny flowers, kept faint so the cards stay the focus
      x.lineCap = 'round';
      for (let i = 0; i < W * H / 2600; i++) { const px = R() * W, py = R() * H, l = 5 + R() * 7; x.strokeStyle = R() < 0.5 ? 'rgba(80,150,70,.25)' : 'rgba(220,250,190,.35)'; x.lineWidth = 2; x.beginPath(); x.moveTo(px, py); x.lineTo(px + (R() - 0.5) * 5, py - l); x.stroke(); }
      for (let i = 0; i < W * H / 26000; i++) { const px = R() * W, py = R() * H, c = ['#fff', '#ffe27a', '#ffb3cc', '#d6c4ff'][i % 4]; x.fillStyle = c; for (let k = 0; k < 5; k++) { const a = k * 1.2566; x.beginPath(); x.arc(px + Math.cos(a) * 3.2, py + Math.sin(a) * 3.2, 2.6, 0, 7); x.fill(); } x.fillStyle = '#f5b83d'; x.beginPath(); x.arc(px, py, 2, 0, 7); x.fill(); }
      // the blanket: soft pink gingham with a stitched edge
      const pad = g.cw * 0.18, l = f.l - pad, t = f.t - pad, w = f.r - f.l + pad * 2, h = f.b - f.t + pad * 2, rad = g.cw * 0.22;
      x.save(); x.shadowColor = 'rgba(60,90,40,.35)'; x.shadowBlur = g.cw * 0.4; x.shadowOffsetY = g.cw * 0.08; rr(x, l, t, w, h, rad); x.fillStyle = '#fff3ec'; x.fill(); x.restore();
      x.save(); rr(x, l, t, w, h, rad); x.clip();
      const s = Math.max(14, g.cw * 0.28);
      x.fillStyle = 'rgba(244,128,165,.2)';
      for (let yy = t; yy < t + h; yy += s * 2) x.fillRect(l, yy, w, s);
      for (let xx = l; xx < l + w; xx += s * 2) x.fillRect(xx, t, s, h);
      x.restore();
      x.setLineDash([g.cw * 0.09, g.cw * 0.07]); x.lineWidth = Math.max(2, g.cw * 0.025); x.strokeStyle = 'rgba(255,255,255,.95)';
      rr(x, l + pad * 0.45, t + pad * 0.45, w - pad * 0.9, h - pad * 0.9, rad * 0.7); x.stroke(); x.setLineDash([]);
      // a ribbon across the middle, between the two sides
      x.fillStyle = 'rgba(255,255,255,.55)'; x.fillRect(l, g.mid - g.cw * 0.035, w, g.cw * 0.07);
    },
  },

  storybook: {
    id: 'storybook', name: 'Storybook',
    slot: { me: { fill: 0xfff8e8, alpha: 0.9, stroke: 0xd98a5f }, opp: { fill: 0xfff8e8, alpha: 0.9, stroke: 0x8f7ccf } },
    laneTints: [0xdff5e6, 0xffe6d3, 0xece2fb],
    track: { fill: 0xfdf0d2, alpha: 0.9, stroke: 0xc99a4b },
    pile: { fill: 0x8a5a3a, alpha: 0.35, stroke: 0x6b4426 },
    label: { fill: 0x5b3f2a, stroke: 0xfdf6e6 },
    motes: { tints: [0xffe08a, 0xffffff, 0xf7c873], mode: 'rise', size: 0.8 },
    draw(x, g) {
      const { W, H, field: f } = g, R = rng(23);
      // a warm wooden table
      const plank = Math.max(60, H / 7);
      for (let i = 0; i * plank < H; i++) {
        const gr = x.createLinearGradient(0, i * plank, 0, (i + 1) * plank); const b = R() * 10;
        gr.addColorStop(0, `hsl(28,48%,${62 + b * 0.4}%)`); gr.addColorStop(1, `hsl(26,46%,${55 + b * 0.4}%)`);
        x.fillStyle = gr; x.fillRect(0, i * plank, W, plank);
        x.strokeStyle = 'rgba(90,50,20,.18)'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, i * plank); x.lineTo(W, i * plank); x.stroke();
        x.strokeStyle = 'rgba(110,60,25,.08)'; x.lineWidth = 1.5;
        for (let k = 0; k < 5; k++) { const yy = i * plank + plank * (0.15 + 0.7 * R()); x.beginPath(); x.moveTo(0, yy); for (let xx = 0; xx <= W; xx += 80) x.lineTo(xx, yy + Math.sin(xx / 140 + k) * 3); x.stroke(); }
      }
      // a sheet of storybook paper with a doodled border
      const pad = g.cw * 0.22, l = f.l - pad, t = f.t - pad, w = f.r - f.l + pad * 2, h = f.b - f.t + pad * 2, rad = g.cw * 0.12;
      x.save(); x.shadowColor = 'rgba(70,35,10,.4)'; x.shadowBlur = g.cw * 0.45; x.shadowOffsetY = g.cw * 0.1; rr(x, l, t, w, h, rad); x.fillStyle = '#fbf1dc'; x.fill(); x.restore();
      x.save(); rr(x, l, t, w, h, rad); x.clip();
      const vg = x.createRadialGradient(l + w / 2, t + h / 2, Math.min(w, h) * 0.3, l + w / 2, t + h / 2, Math.max(w, h) * 0.7); vg.addColorStop(0, 'rgba(255,255,255,0)'); vg.addColorStop(1, 'rgba(201,154,75,.22)'); x.fillStyle = vg; x.fillRect(l, t, w, h);
      x.restore();
      x.setLineDash([g.cw * 0.05, g.cw * 0.06]); x.lineWidth = Math.max(1.5, g.cw * 0.02); x.strokeStyle = 'rgba(143,124,207,.55)';
      rr(x, l + pad * 0.4, t + pad * 0.4, w - pad * 0.8, h - pad * 0.8, rad * 0.6); x.stroke(); x.setLineDash([]);
      // little star doodles in the corners
      const star = (cx, cy, r, col) => { x.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? r * 0.45 : r; x.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } x.closePath(); x.fillStyle = col; x.fill(); };
      const sr = g.cw * 0.09;
      star(l + pad * 0.4, t + pad * 0.4, sr, '#f5c94a'); star(l + w - pad * 0.4, t + pad * 0.4, sr, '#f48fb1'); star(l + pad * 0.4, t + h - pad * 0.4, sr, '#8fcff2'); star(l + w - pad * 0.4, t + h - pad * 0.4, sr, '#9fdcae');
      // a dotted line between the sides
      x.setLineDash([2, g.cw * 0.09]); x.lineCap = 'round'; x.lineWidth = Math.max(3, g.cw * 0.035); x.strokeStyle = 'rgba(201,154,75,.5)';
      x.beginPath(); x.moveTo(l + pad, g.mid); x.lineTo(l + w - pad, g.mid); x.stroke(); x.setLineDash([]);
    },
  },

  clouds: {
    id: 'clouds', name: 'Cloud arena',
    slot: { me: { fill: 0xffffff, alpha: 0.6, stroke: 0x4fa8e6 }, opp: { fill: 0xffffff, alpha: 0.6, stroke: 0xf07aa5 } },
    track: { fill: 0xffffff, alpha: 0.5, stroke: 0x8fc6ec },
    pile: { fill: 0xffffff, alpha: 0.45, stroke: 0x8fc6ec },
    label: { fill: 0x3b4f7a, stroke: 0xffffff },
    motes: { tints: [0xffffff, 0xe8f6ff], mode: 'drift', size: 1.6 },
    draw(x, g) {
      const { W, H, field: f } = g, R = rng(5);
      let gr = x.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#86c8f2'); gr.addColorStop(0.55, '#c6e6fb'); gr.addColorStop(1, '#fbe1ec'); x.fillStyle = gr; x.fillRect(0, 0, W, H);
      const sun = x.createRadialGradient(W * 0.86, H * 0.08, 0, W * 0.86, H * 0.08, Math.max(W, H) * 0.35); sun.addColorStop(0, 'rgba(255,248,214,.9)'); sun.addColorStop(1, 'rgba(255,248,214,0)'); x.fillStyle = sun; x.fillRect(0, 0, W, H);
      // faraway clouds
      for (let i = 0; i < 9; i++) { const w = W * (0.12 + R() * 0.16), h = w * 0.32; x.globalAlpha = 0.35 + R() * 0.25; cloud(x, R() * W - w * 0.3, R() * H * 0.95 - h * 0.5, w, h, '#ffffff'); }
      x.globalAlpha = 1;
      // a soft rainbow road between the two sides
      const band = g.cw * 0.42, cols = ['#ffb3c7', '#ffd59e', '#fff2a6', '#bff0c4', '#aee0ff', '#d6c4ff'];
      x.globalAlpha = 0.55; cols.forEach((c, i) => { x.fillStyle = c; x.fillRect(f.l - g.cw * 0.4, g.mid - band / 2 + i * band / 6, f.r - f.l + g.cw * 0.8, band / 6 + 0.5); }); x.globalAlpha = 1;
      // each side stands on a long fluffy cloud
      for (const sd of ['opp', 'me']) {
        const r = g.rows[sd], pad = g.cw * 0.3;
        cloud(x, r.l - pad, r.t - pad * 0.7, r.r - r.l + pad * 2, r.b - r.t + pad * 1.4, '#ffffff', 'rgba(120,170,215,.35)');
      }
    },
  },
};
export const ARENA_LIST = Object.values(ARENAS);
export function pickArena(choice) {
  if (choice && ARENAS[choice]) return ARENAS[choice];
  return ARENA_LIST[Math.floor(Math.random() * ARENA_LIST.length)];
}
