// Animation helpers shared by the board: tweens, particles, screen shake.
export const E = {
  linear: t => t, outCubic: t => 1 - (1 - t) ** 3, inQuad: t => t * t, outQuad: t => 1 - (1 - t) * (1 - t),
  inOutCubic: t => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2),
  outBack: t => { const c = 1.70158, c3 = c + 1; return 1 + c3 * ((t - 1) ** 3) + c * ((t - 1) ** 2); },
};

const animPref = (() => { try { return localStorage.getItem('ponytcg.anim'); } catch (e) { return null; } })();   // 'off', 'on' or unset (follow the system)
export const anim = { speed: 1, tweens: [], parts: [], shakeA: 0, reduced: animPref === 'off' || (animPref !== 'on' && matchMedia('(prefers-reduced-motion: reduce)').matches) };
// Pace of every animation: 0.5 slow, 0.75 relaxed, 1 normal, 1.4 fast (tap-to-speed-up multiplies on top)
export const PACES = [['Slow', 0.5], ['Relaxed', 0.75], ['Normal', 1], ['Fast', 1.4]];
anim.pace = (() => { try { const v = parseFloat(localStorage.getItem('ponytcg.animPace')); return PACES.some(p => p[1] === v) ? v : 1; } catch (e) { return 1; } })();
export function setPace(v) { anim.pace = v; try { localStorage.setItem('ponytcg.animPace', String(v)); } catch (e) { /* private mode */ } }
// Effect pop-ups: the speech bubble with an effect's text when a card's ability goes off (the log has it all too)
anim.tips = (() => { try { return localStorage.getItem('ponytcg.effectTips') !== 'off'; } catch (e) { return true; } })();
export function setTips(on) { anim.tips = !!on; try { localStorage.setItem('ponytcg.effectTips', on ? 'on' : 'off'); } catch (e) { /* private mode */ } }
export function setAnimations(on) { anim.reduced = !on; try { localStorage.setItem('ponytcg.anim', on ? 'on' : 'off'); } catch (e) { /* private mode */ } }

export function tween(o, to, dur = 300, ease = 'outCubic', delay = 0, upd = null) {
  if (anim.reduced || document.hidden) { Object.assign(o, to); if (upd) upd(1); return Promise.resolve(); }   // hidden tabs don't animate, so skip
  return new Promise(res => anim.tweens.push({ o, to, dur: Math.max(1, dur), ease: E[ease], delay, t: 0, from: null, res, upd }));
}
export const wait = ms => tween({ v: 0 }, { v: 1 }, ms, 'linear');

export function killTweens(o) {
  for (let i = anim.tweens.length - 1; i >= 0; i--) { const w = anim.tweens[i]; if (w.o === o || w.o === o.scale) { anim.tweens.splice(i, 1); w.res(); } }
}

export function stepAnim(raw, root, unit) {
  const dt = raw * anim.speed * (anim.pace || 1);
  for (let i = anim.tweens.length - 1; i >= 0; i--) {
    const w = anim.tweens[i]; if (!w) continue;
    if (w.o.destroyed) { anim.tweens.splice(i, 1); w.res(); continue; }
    if (w.delay > 0) { w.delay -= dt; continue; }
    if (!w.from) { w.from = {}; for (const k in w.to) w.from[k] = w.o[k]; }
    w.t += dt; const p = Math.min(1, w.t / w.dur), e = w.ease(p);
    for (const k in w.to) w.o[k] = w.from[k] + (w.to[k] - w.from[k]) * e;
    if (w.upd) w.upd(e);
    if (p >= 1) { const j = anim.tweens.indexOf(w); if (j >= 0) anim.tweens.splice(j, 1); w.res(); }
  }
  const f = dt / 16.67;
  for (let i = anim.parts.length - 1; i >= 0; i--) {
    const p = anim.parts[i]; if (p.s.destroyed) { anim.parts.splice(i, 1); continue; } p.life += dt; p.vy += p.g * f; p.s.x += p.vx * f * unit; p.s.y += p.vy * f * unit; p.s.rotation += p.spin * f;
    const k = 1 - p.life / p.max; p.s.alpha = Math.max(0, Math.min(1, k * 1.5));
    if (k <= 0) { p.s.destroy(); anim.parts.splice(i, 1); }
  }
  if (anim.shakeA > 0.3) { root.x = (Math.random() - 0.5) * anim.shakeA * 2; root.y = (Math.random() - 0.5) * anim.shakeA * 2; anim.shakeA *= Math.pow(0.85, raw / 16.7); }
  else { root.x = root.y = 0; anim.shakeA = 0; }
}

export function burst(layer, tex, x, y, n, o = {}) {
  if (anim.reduced) return;
  if (anim.parts.length > 600) n = Math.min(n, 6);
  for (let i = 0; i < n; i++) {
    const s = new PIXI.Sprite(tex); s.anchor.set(0.5); s.blendMode = o.add ? 'add' : 'normal';
    s.tint = o.colors ? o.colors[i % o.colors.length] : 0xffffff;
    const a = Math.random() * Math.PI * 2, v = (o.v || 4) * (0.35 + Math.random());
    s.x = x + (o.jx ? (Math.random() - 0.5) * o.jx : 0); s.y = y; s.scale.set((o.size || 1) * (0.4 + Math.random() * 0.8) * (o.unit || 1) * 0.6);
    layer.addChild(s);
    anim.parts.push({ s, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (o.up || 0), g: o.g ?? 0.08, life: 0, max: (o.life || 700) * (0.6 + Math.random() * 0.7), spin: (Math.random() - 0.5) * 0.3 });
  }
}
export const shake = a => { if (!anim.reduced) anim.shakeA = Math.max(anim.shakeA, a); };
