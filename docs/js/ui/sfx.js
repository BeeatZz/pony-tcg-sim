// Sound effects, synthesised with Web Audio (no sound files to download or license).
// Glassy chimes fit the stained-glass look. Muted state is remembered per browser.
let ctx = null, master = null;
let muted = (() => { try { return localStorage.getItem('ponytcg.muted') === '1'; } catch (e) { return false; } })();

function ac() {
  if (muted) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function isMuted() { return muted; }
export function setMuted(v) { muted = v; try { localStorage.setItem('ponytcg.muted', v ? '1' : '0'); } catch (e) { /* private mode */ } if (v && ctx) ctx.suspend(); }

// one decaying tone
function tone(freq, { t = 0, dur = 0.25, type = 'sine', vol = 0.3, slide = 0, attack = 0.005 } = {}) {
  const a = ac(); if (!a) return;
  const t0 = a.currentTime + t, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t0 + dur);
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.02);
}
// a short burst of filtered noise (paper, thuds, shatters)
function noise({ t = 0, dur = 0.15, vol = 0.25, freq = 2000, q = 1, type = 'bandpass' } = {}) {
  const a = ac(); if (!a) return;
  const len = Math.ceil(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = buf; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master); src.start(a.currentTime + t);
}

const CHIME = [1046.5, 1318.5, 1568, 2093];   // C6 E6 G6 C7

export const sfx = {
  click: () => tone(880, { dur: 0.06, type: 'triangle', vol: 0.12 }),
  // menus: a soft blip on hover (rising a step per item) and a bouncier pop on click
  hover: (i = 0) => tone([1046.5, 1174.7, 1318.5, 1568, 1760][i % 5], { dur: 0.07, type: 'sine', vol: 0.045 }),
  pop: () => { tone(620, { dur: 0.12, type: 'triangle', vol: 0.13, slide: 2 }); tone(1568, { t: 0.05, dur: 0.18, vol: 0.05 }); tone(2093, { t: 0.09, dur: 0.22, vol: 0.04 }); },
  draw: () => noise({ dur: 0.12, vol: 0.18, freq: 3500, q: 0.8 }),
  place: () => { tone(110, { dur: 0.18, type: 'sine', vol: 0.45, slide: 0.5 }); noise({ dur: 0.08, vol: 0.2, freq: 600, q: 0.7, type: 'lowpass' }); tone(1568, { t: 0.02, dur: 0.3, vol: 0.06 }); },
  flip: () => noise({ dur: 0.07, vol: 0.14, freq: 5000, q: 1.5 }),
  event: () => CHIME.forEach((f, i) => tone(f, { t: i * 0.05, dur: 0.5, vol: 0.09, type: 'sine' })),
  buff: up => tone(up ? 990 : 330, { dur: 0.18, type: 'triangle', vol: 0.1, slide: up ? 1.5 : 0.6 }),
  clash: () => { noise({ dur: 0.25, vol: 0.35, freq: 900, q: 0.6, type: 'lowpass' }); tone(70, { dur: 0.35, vol: 0.5, slide: 0.6 }); tone(2637, { t: 0.01, dur: 0.4, vol: 0.05 }); },
  shatter: () => { noise({ dur: 0.45, vol: 0.25, freq: 6000, q: 0.4, type: 'highpass' }); [3520, 2794, 4186, 3136].forEach((f, i) => tone(f, { t: 0.02 + i * 0.035, dur: 0.25, vol: 0.05, type: 'triangle' })); },
  triumph: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, { t: i * 0.07, dur: 0.4, vol: 0.1, type: 'triangle' })),
  promote: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, { t: i * 0.09, dur: 0.6, vol: 0.12, type: 'sine' })),
  reveal: () => { tone(392, { dur: 0.5, vol: 0.12, type: 'sine' }); tone(587, { t: 0.12, dur: 0.6, vol: 0.1 }); },
  turn: mine => (mine ? [659, 880, 1318] : [440, 554, 659]).forEach((f, i) => tone(f, { t: i * 0.08, dur: 0.55, vol: 0.1, type: 'sine' })),
  token: () => [1568, 2093].forEach((f, i) => tone(f, { t: i * 0.06, dur: 0.3, vol: 0.08 })),
  win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, { t: i * 0.12, dur: 0.9, vol: 0.13, type: 'triangle' })),
  lose: () => [392, 349, 311, 262].forEach((f, i) => tone(f, { t: i * 0.16, dur: 0.8, vol: 0.12, type: 'sine' })),
};
