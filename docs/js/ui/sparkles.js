// Soft floating sparkles, hearts and stars in pastel rainbow colors for the main menu.
const COLORS = ['#ffb3d1', '#ffd0a1', '#fff0a6', '#bdf0b8', '#aee3fa', '#cdbdf7'];

export class Sparkles {
  constructor(canvas, n = 42) {
    this.c = canvas; this.x = canvas.getContext('2d'); this.run = false;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.p = Array.from({ length: n }, () => this.spawn(true));
    this.em = []; this.emitters = null;      // short-lived sparkles that drift off text on screen
    addEventListener('resize', () => this.size()); this.size();
  }
  size() { const k = Math.min(devicePixelRatio || 1, 2); this.W = innerWidth; this.H = innerHeight; this.c.width = this.W * k; this.c.height = this.H * k; this.x.setTransform(k, 0, 0, k, 0, 0); }
  spawn(anywhere) {
    const r = Math.random;
    return { x: r(), y: anywhere ? r() : 1.05, s: 3 + r() * 6, v: 0.012 + r() * 0.025, sway: r() * 6.28, spin: (r() - 0.5) * 0.8, a: r() * 6.28,
      kind: r() < 0.55 ? 'spark' : r() < 0.75 ? 'heart' : 'dot', col: COLORS[Math.floor(r() * COLORS.length)], tw: r() * 6.28 };
  }
  start() { if (this.run || this.reduced) { this.draw(0); return; } this.run = true; let last = performance.now();
    const f = now => { if (!this.run) return; this.draw(Math.min(50, now - last) / 1000); last = now; requestAnimationFrame(f); }; requestAnimationFrame(f); }
  stop() { this.run = false; }
  emit(dt) {
    if (!this.emitters || !dt) return;
    for (const { r, rate } of this.emitters()) {
      let n = rate * dt; while (n > 0) { if (n < 1 && Math.random() > n) break; n--;
        const top = Math.random() < 0.7;
        const s = this.spawn(false);
        s.x = (r.left + Math.random() * r.width) / this.W; s.y = (top ? r.top + r.height * (0.1 + Math.random() * 0.4) : r.top + Math.random() * r.height) / this.H;
        s.v = 0.03 + Math.random() * 0.04; s.s = 2 + Math.random() * 3.5; s.life = 0; s.max = 1 + Math.random() * 1.2; s.kind = Math.random() < 0.75 ? 'spark' : 'dot';
        this.em.push(s);
      }
    }
    if (this.em.length > 160) this.em.splice(0, this.em.length - 160);
  }
  // a quick shower of sparkles from a box on screen (used when the daily challenge is rerolled)
  burst(r, n = 36) {
    for (let i = 0; i < n; i++) {
      const s = this.spawn(false), edge = Math.random();
      s.x = (r.left + Math.random() * r.width) / this.W; s.y = (r.top + (edge < 0.5 ? Math.random() * r.height : r.height * 0.5)) / this.H;
      s.v = 0.08 + Math.random() * 0.12; s.s = 3 + Math.random() * 4; s.life = 0; s.max = 0.8 + Math.random() * 0.9; s.kind = Math.random() < 0.6 ? 'spark' : 'heart';
      this.em.push(s);
    }
    if (!this.run) this.start();
  }
  // a click: an expanding ring and sparkles flung outwards from one point
  poof(px, py, n = 14) {
    this.rings = this.rings || [];
    this.rings.push({ x: px, y: py, life: 0, max: 0.55, col: COLORS[Math.floor(Math.random() * COLORS.length)] });
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28 + Math.random() * 0.4, sp = 90 + Math.random() * 140, s = this.spawn(false);
      Object.assign(s, { x: px / this.W, y: py / this.H, dx: Math.cos(a) * sp, dy: Math.sin(a) * sp, v: 0, s: 2.5 + Math.random() * 3, life: 0, max: 0.6 + Math.random() * 0.5, kind: Math.random() < 0.7 ? 'spark' : 'heart' });
      this.em.push(s);
    }
    if (!this.run) this.start();
  }
  // one sparkle left behind while dragging
  trail(px, py) {
    const s = this.spawn(false), a = Math.random() * 6.28;
    Object.assign(s, { x: px / this.W, y: py / this.H, dx: Math.cos(a) * 25, dy: Math.sin(a) * 25 - 15, v: 0, s: 2 + Math.random() * 3, life: 0, max: 0.5 + Math.random() * 0.5, kind: Math.random() < 0.8 ? 'spark' : 'dot' });
    this.em.push(s); if (this.em.length > 220) this.em.splice(0, this.em.length - 220);
  }
  draw(dt) {
    const x = this.x, W = this.W, H = this.H; x.clearRect(0, 0, W, H);
    this.emit(dt);
    if (this.rings) for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.life += dt; const k = r.life / r.max; if (k >= 1) { this.rings.splice(i, 1); continue; }
      const e = 1 - (1 - k) ** 3;
      x.save(); x.globalAlpha = (1 - k) * 0.9; x.strokeStyle = r.col; x.shadowColor = r.col; x.shadowBlur = 10; x.lineWidth = 5 * (1 - k) + 1;
      x.beginPath(); x.arc(r.x, r.y, 6 + e * 44, 0, 6.29); x.stroke();
      x.globalAlpha = (1 - k) * 0.6; x.strokeStyle = '#fff'; x.lineWidth = 2 * (1 - k) + 0.5; x.beginPath(); x.arc(r.x, r.y, 4 + e * 30, 0, 6.29); x.stroke(); x.restore();
    }
    for (let i = this.em.length - 1; i >= 0; i--) {
      const p = this.em[i]; p.life += dt; if (p.life > p.max) { this.em.splice(i, 1); continue; }
      p.y -= p.v * dt; p.sway += dt * 2; p.a += p.spin * dt * 2;
      if (p.dx !== undefined) { p.x += p.dx * dt / W; p.y += p.dy * dt / H; const f = Math.exp(-4 * dt); p.dx *= f; p.dy = p.dy * f + 30 * dt; }
      const k = p.life / p.max, px = p.x * W + Math.sin(p.sway) * 6, py = p.y * H, sz = p.s * (1 - k * 0.5);
      x.save(); x.translate(px, py); x.rotate(p.a); x.globalAlpha = (1 - k) * 0.95; x.fillStyle = p.col; x.shadowColor = p.col; x.shadowBlur = sz * 2;
      x.beginPath();
      if (p.kind === 'spark') { x.moveTo(0, -sz * 1.6); x.quadraticCurveTo(0, 0, sz * 1.6, 0); x.quadraticCurveTo(0, 0, 0, sz * 1.6); x.quadraticCurveTo(0, 0, -sz * 1.6, 0); x.quadraticCurveTo(0, 0, 0, -sz * 1.6); }
      else if (p.kind === 'heart') { const h = sz * 0.9; x.moveTo(0, h * 0.9); x.bezierCurveTo(-h * 1.6, -h * 0.2, -h * 0.6, -h * 1.3, 0, -h * 0.4); x.bezierCurveTo(h * 0.6, -h * 1.3, h * 1.6, -h * 0.2, 0, h * 0.9); }
      else x.arc(0, 0, sz * 0.5, 0, 6.29);
      x.fill(); x.restore();
    }
    for (let i = 0; i < this.p.length; i++) {
      const p = this.p[i];
      p.y -= p.v * dt; p.sway += dt * 0.8; p.a += p.spin * dt; p.tw += dt * 2.2;
      if (p.y < -0.05) this.p[i] = this.spawn(false);
      const px = p.x * W + Math.sin(p.sway) * 14, py = p.y * H, s = p.s, al = 0.45 + 0.4 * Math.sin(p.tw);
      x.save(); x.translate(px, py); x.rotate(p.a); x.globalAlpha = Math.max(0, al); x.fillStyle = p.col;
      x.shadowColor = p.col; x.shadowBlur = s * 1.5;
      x.beginPath();
      if (p.kind === 'spark') { x.moveTo(0, -s * 1.6); x.quadraticCurveTo(0, 0, s * 1.6, 0); x.quadraticCurveTo(0, 0, 0, s * 1.6); x.quadraticCurveTo(0, 0, -s * 1.6, 0); x.quadraticCurveTo(0, 0, 0, -s * 1.6); }
      else if (p.kind === 'heart') { const h = s * 0.9; x.moveTo(0, h * 0.9); x.bezierCurveTo(-h * 1.6, -h * 0.2, -h * 0.6, -h * 1.3, 0, -h * 0.4); x.bezierCurveTo(h * 0.6, -h * 1.3, h * 1.6, -h * 0.2, 0, h * 0.9); }
      else x.arc(0, 0, s * 0.45, 0, 6.29);
      x.fill(); x.restore();
    }
  }
}
