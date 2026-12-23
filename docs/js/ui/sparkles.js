// Soft floating sparkles, hearts and stars in pastel rainbow colors for the main menu.
const COLORS = ['#ffb3d1', '#ffd0a1', '#fff0a6', '#bdf0b8', '#aee3fa', '#cdbdf7'];

export class Sparkles {
  constructor(canvas, n = 42) {
    this.c = canvas; this.x = canvas.getContext('2d'); this.run = false;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.p = Array.from({ length: n }, () => this.spawn(true));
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
  draw(dt) {
    const x = this.x, W = this.W, H = this.H; x.clearRect(0, 0, W, H);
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
