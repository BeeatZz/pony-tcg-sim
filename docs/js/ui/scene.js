// Animated home backdrop: a soft, sunny Equestria morning.
// Layers, back to front: sky, sun glow, far mountains with a castle, rolling hills, trees,
// drifting clouds and a few sparkles. Colors are kept pastel and low-contrast so the
// menus on top stay easy to read. Respects reduced motion (draws one still frame).

const C = {
  skyTop: '#9fd0ee', skyMid: '#cfe8f6', skyLow: '#fbe3ec',
  sun: '#fff3c9',
  far: '#b9c6ea', farShade: '#a8b6e0', castle: '#d9d2f2', castleRoof: '#b7a3e6',
  hillBack: '#a9dcb8', hillMid: '#92cfa4', hillFront: '#7fc193',
  tree: '#6fb487', trunk: '#b58a6a',
  cloud: '#ffffff',
};

function rng(seed) { let a = seed >>> 0; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

export class HomeScene {
  constructor(canvas) {
    this.c = canvas; this.x = canvas.getContext('2d');
    this.t = 0; this.running = false; this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const r = rng(9);
    this.clouds = Array.from({ length: 7 }, (_, i) => ({ x: r(), y: 0.06 + r() * 0.3, s: 0.6 + r() * 0.8, v: 0.004 + r() * 0.006, seed: i * 7 + 1 }));
    this.sparks = Array.from({ length: 22 }, () => ({ x: r(), y: 0.15 + r() * 0.6, p: r() * 6.28, s: 0.5 + r() }));
    this.birds = Array.from({ length: 3 }, () => ({ x: r(), y: 0.12 + r() * 0.15, v: 0.012 + r() * 0.01, p: r() * 6 }));
    this.resize(); addEventListener('resize', () => this.resize());
  }

  resize() {
    const k = Math.min(devicePixelRatio || 1, 2);
    this.W = innerWidth; this.H = innerHeight;
    this.c.width = Math.round(this.W * k); this.c.height = Math.round(this.H * k);
    this.x.setTransform(k, 0, 0, k, 0, 0);
    this.static = null;                 // the still layers are re-drawn once at the new size
    if (!this.running) this.frame(0);
  }

  start() { if (this.running) return; this.running = true; let last = performance.now();
    const loop = now => { if (!this.running) return; const dt = Math.min(50, now - last); last = now; this.frame(this.reduced ? 0 : dt); requestAnimationFrame(loop); };
    requestAnimationFrame(loop); }
  stop() { this.running = false; }

  // Sky, sun, mountains, castle and hills don't move: drawn once into an offscreen canvas
  drawStatic() {
    const W = this.W, H = this.H, k = Math.min(devicePixelRatio || 1, 2);
    const off = document.createElement('canvas'); off.width = Math.round(W * k); off.height = Math.round(H * k);
    const x = off.getContext('2d'); x.setTransform(k, 0, 0, k, 0, 0);
    const sky = x.createLinearGradient(0, 0, 0, H * 0.75); sky.addColorStop(0, C.skyTop); sky.addColorStop(0.55, C.skyMid); sky.addColorStop(1, C.skyLow);
    x.fillStyle = sky; x.fillRect(0, 0, W, H);
    // sun glow, upper right
    const sx = W * 0.78, sy = H * 0.2, sr = Math.min(W, H) * 0.5;
    const sun = x.createRadialGradient(sx, sy, 0, sx, sy, sr); sun.addColorStop(0, 'rgba(255,246,214,.95)'); sun.addColorStop(0.12, 'rgba(255,243,201,.7)'); sun.addColorStop(1, 'rgba(255,243,201,0)');
    x.fillStyle = sun; x.fillRect(0, 0, W, H);
    // far mountains
    const base = H * 0.62;
    x.fillStyle = C.far; x.beginPath(); x.moveTo(0, base);
    const peaks = [[0, 0.5], [0.12, 0.42], [0.26, 0.5], [0.4, 0.44], [0.54, 0.5], [0.68, 0.42], [0.8, 0.34], [0.92, 0.46], [1.05, 0.44]];
    x.lineTo(0, peaks[0][1] * H);
    for (let i = 0; i < peaks.length - 1; i++) {          // rounded tops, like the show's soft hills
      const [ax, ay] = peaks[i], [bx, by] = peaks[i + 1], mx = (ax + bx) / 2;
      x.quadraticCurveTo(ax * W, ay * H, mx * W, ((ay + by) / 2) * H);
    }
    x.lineTo(W, peaks[peaks.length - 1][1] * H);
    x.lineTo(W, base); x.closePath(); x.fill();
    // castle on the tallest peak (towers and spires, softly tinted)
    const cx = W * 0.8, cy = H * 0.37, u = Math.min(W, H) * 0.012;
    const tower = (ox, w, h, roof) => {
      x.fillStyle = C.castle; x.fillRect(cx + ox * u - w * u / 2, cy - h * u, w * u, h * u + 2 * u);
      x.fillStyle = C.castleRoof; x.beginPath(); x.moveTo(cx + ox * u - w * u * 0.65, cy - h * u); x.lineTo(cx + ox * u, cy - (h + roof) * u); x.lineTo(cx + ox * u + w * u * 0.65, cy - h * u); x.closePath(); x.fill();
    };
    tower(-4, 1.6, 4, 2.5); tower(4, 1.6, 4.5, 2.5); tower(-1.6, 2, 6.5, 3.5); tower(1.8, 2, 7.5, 4); tower(0, 2.6, 10, 5);
    x.fillStyle = C.castle; x.fillRect(cx - 5 * u, cy - 2.5 * u, 10 * u, 4 * u);
    // hills, three bands
    const hill = (y0, amp, color, seed) => {
      const r = rng(seed); x.fillStyle = color; x.beginPath(); x.moveTo(0, H);
      const n = 6, pts = Array.from({ length: n + 1 }, (_, i) => [i / n * W, y0 + (r() - 0.5) * amp]);
      x.lineTo(pts[0][0], pts[0][1]);
      for (let i = 0; i < n; i++) { const [ax, ay] = pts[i], [bx, by] = pts[i + 1]; x.quadraticCurveTo(ax + (bx - ax) / 2, Math.min(ay, by) - amp * 0.35, bx, by); }
      x.lineTo(W, H); x.closePath(); x.fill();
    };
    hill(H * 0.6, H * 0.06, C.hillBack, 3);
    hill(H * 0.7, H * 0.07, C.hillMid, 5);
    // a few round trees on the middle hills
    const r = rng(12);
    for (let i = 0; i < 9; i++) {
      const tx = r() * W, ty = H * (0.66 + r() * 0.08), s = Math.min(W, H) * (0.018 + r() * 0.012);
      x.fillStyle = C.trunk; x.fillRect(tx - s * 0.12, ty, s * 0.24, s * 0.9);
      x.fillStyle = C.tree; x.beginPath(); x.arc(tx, ty, s, 0, 6.29); x.arc(tx - s * 0.6, ty + s * 0.3, s * 0.7, 0, 6.29); x.arc(tx + s * 0.6, ty + s * 0.3, s * 0.7, 0, 6.29); x.fill();
    }
    hill(H * 0.82, H * 0.05, C.hillFront, 8);
    this.static = off;
  }

  cloud(x, cx, cy, s) {
    const u = Math.min(this.W, this.H) * 0.05 * s;
    x.beginPath();
    x.arc(cx, cy, u, 0, 6.29); x.arc(cx + u * 1.1, cy - u * 0.35, u * 1.2, 0, 6.29); x.arc(cx + u * 2.3, cy, u * 0.95, 0, 6.29);
    x.roundRect(cx - u * 0.2, cy - u * 0.1, u * 2.7, u * 1.05, u * 0.5);
    x.fill();
  }

  frame(dt) {
    const x = this.x, W = this.W, H = this.H;
    this.t += dt / 1000;
    if (!this.static) this.drawStatic();
    x.drawImage(this.static, 0, 0, W, H);
    // clouds drift right and wrap around
    x.fillStyle = 'rgba(255,255,255,.85)';
    for (const c of this.clouds) {
      c.x += c.v * dt / 1000 * 0.35; if (c.x > 1.15) c.x = -0.25;
      this.cloud(x, c.x * W, c.y * H, c.s);
    }
    // birds: tiny "v" shapes flapping slowly
    x.strokeStyle = 'rgba(80,70,120,.45)'; x.lineWidth = 1.6; x.lineCap = 'round';
    for (const b of this.birds) {
      b.x += b.v * dt / 1000; if (b.x > 1.1) b.x = -0.1;
      const bx = b.x * W, by = b.y * H + Math.sin(this.t * 0.8 + b.p) * 6, w = Math.min(W, H) * 0.012, f = Math.sin(this.t * 6 + b.p) * w * 0.5;
      x.beginPath(); x.moveTo(bx - w, by - f); x.quadraticCurveTo(bx - w * 0.4, by - w * 0.2, bx, by); x.quadraticCurveTo(bx + w * 0.4, by - w * 0.2, bx + w, by - f); x.stroke();
    }
    // soft twinkles of magic in the air
    for (const s of this.sparks) {
      const a = 0.25 + 0.35 * Math.sin(this.t * 1.6 + s.p);
      if (a <= 0.05) continue;
      const px = s.x * W + Math.sin(this.t * 0.3 + s.p) * 12, py = s.y * H - ((this.t * 4 * s.s) % 40);
      const r = 2.2 * s.s;
      x.fillStyle = `rgba(255,255,255,${a})`;
      x.beginPath(); x.moveTo(px, py - r * 2); x.quadraticCurveTo(px, py, px + r * 2, py); x.quadraticCurveTo(px, py, px, py + r * 2); x.quadraticCurveTo(px, py, px - r * 2, py); x.quadraticCurveTo(px, py, px, py - r * 2); x.fill();
    }
  }
}
