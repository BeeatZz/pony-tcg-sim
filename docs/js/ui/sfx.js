// Sound effects, synthesised with Web Audio (no sound files to download or license).
// Bright music-box chimes and little sparkle runs. Muted state is remembered per browser.
let ctx = null, master = null;
let muted = (() => { try { return localStorage.getItem('ponytcg.muted') === '1'; } catch (e) { return false; } })();

function ac() {
  if (muted) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = 0.7 * vol; master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

let vol = (() => { try { const v = parseFloat(localStorage.getItem('ponytcg.sfxVol')); return v >= 0 && v <= 1 ? v : 0.7; } catch (e) { return 0.7; } })();
export function getVolume() { return vol; }
export function setVolume(v) { vol = Math.max(0, Math.min(1, v)); try { localStorage.setItem('ponytcg.sfxVol', String(vol)); } catch (e) { /* private mode */ } if (master) master.gain.value = 0.7 * vol; }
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
const PENTA = [1046.5, 1174.7, 1318.5, 1568, 1760, 2093, 2349.3, 2637];
// a quick sparkly run up the pentatonic scale, like a little magic twinkle
const twinkle = (t = 0, n = 5, vol = 0.05) => { const s = Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) tone(PENTA[(s + i) % PENTA.length], { t: t + i * 0.035, dur: 0.22, vol, type: 'sine' }); };

export const sfx = {
  click: () => tone(880, { dur: 0.06, type: 'triangle', vol: 0.12 }),
  // card sounds: soft paper rustles, flicks and slaps
  cardHover: () => noise({ dur: 0.045, vol: 0.05, freq: 4200 + Math.random() * 1800, q: 1.2 }),
  cardTap: () => { noise({ dur: 0.03, vol: 0.13, freq: 2400, q: 0.9 }); tone(1300, { dur: 0.03, type: 'triangle', vol: 0.03 }); },
  cardPick: () => { noise({ dur: 0.09, vol: 0.12, freq: 3200, q: 0.7 }); noise({ t: 0.03, dur: 0.07, vol: 0.06, freq: 5200, q: 1.5 }); },
  preplan: () => { tone(98, { dur: 0.6, vol: 0.4, slide: 0.5 }); noise({ dur: 0.4, vol: 0.25, freq: 800, q: 0.5, type: 'lowpass' }); [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => tone(f, { t: 0.1 + i * 0.07, dur: 0.8, vol: 0.11, type: 'triangle' })); twinkle(0.55, 8, 0.05); twinkle(0.85, 8, 0.04); },
  // menus: a soft blip on hover (rising a step per item) and a bouncier pop on click
  hover: (i = 0) => tone([1046.5, 1174.7, 1318.5, 1568, 1760][i % 5], { dur: 0.07, type: 'sine', vol: 0.045 }),
  pop: () => { tone(620, { dur: 0.12, type: 'triangle', vol: 0.13, slide: 2 }); tone(1568, { t: 0.05, dur: 0.18, vol: 0.05 }); tone(2093, { t: 0.09, dur: 0.22, vol: 0.04 }); },
  draw: () => { noise({ dur: 0.08, vol: 0.12, freq: 2600, q: 0.8 }); noise({ t: 0.04, dur: 0.1, vol: 0.08, freq: 4800, q: 1 }); tone(PENTA[Math.floor(Math.random() * 5)], { t: 0.02, dur: 0.12, vol: 0.03 }); },
  place: (p = 0.3) => { noise({ dur: 0.05, vol: 0.22, freq: 1700, q: 0.6 }); tone(140, { dur: 0.16, type: 'sine', vol: 0.2 + p * 0.25, slide: 0.55 }); noise({ dur: 0.06, vol: 0.1 + p * 0.08, freq: 700, q: 0.7, type: 'lowpass' }); twinkle(0.03, 2 + Math.round(p * 5), 0.035 + p * 0.025); },
  flip: () => noise({ dur: 0.07, vol: 0.14, freq: 5000, q: 1.5 }),
  event: (p = 0.3) => { CHIME.slice(0, 2 + Math.round(p * 2)).forEach((f, i) => tone(f, { t: i * 0.05, dur: 0.5, vol: 0.07 + p * 0.04, type: 'sine' })); if (p > 0.3) twinkle(0.22, 3 + Math.round(p * 4), 0.035); },
  buff: up => { tone(up ? 990 : 330, { dur: 0.18, type: 'triangle', vol: 0.1, slide: up ? 1.5 : 0.6 }); if (up) twinkle(0.06, 3, 0.04); },
  clash: () => { noise({ dur: 0.2, vol: 0.28, freq: 900, q: 0.6, type: 'lowpass' }); tone(90, { dur: 0.3, vol: 0.4, slide: 0.6 }); [2093, 2637, 3136].forEach((f, i) => tone(f, { t: 0.01 + i * 0.03, dur: 0.4, vol: 0.05 })); },
  shatter: () => { noise({ dur: 0.45, vol: 0.25, freq: 6000, q: 0.4, type: 'highpass' }); [3520, 2794, 4186, 3136].forEach((f, i) => tone(f, { t: 0.02 + i * 0.035, dur: 0.25, vol: 0.05, type: 'triangle' })); },
  triumph: () => { [784, 988, 1175, 1568].forEach((f, i) => tone(f, { t: i * 0.07, dur: 0.4, vol: 0.1, type: 'triangle' })); twinkle(0.3, 7, 0.04); },
  promote: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, { t: i * 0.09, dur: 0.6, vol: 0.12, type: 'sine' })); twinkle(0.38, 6, 0.045); },
  reveal: () => { tone(392, { dur: 0.5, vol: 0.12, type: 'sine' }); tone(587, { t: 0.12, dur: 0.6, vol: 0.1 }); },
  turn: mine => (mine ? [659, 880, 1318] : [440, 554, 659]).forEach((f, i) => tone(f, { t: i * 0.08, dur: 0.55, vol: 0.1, type: 'sine' })),
  token: () => twinkle(0, 4, 0.07),
  // a short fanfare: snare roll, three pick-ups and a big major chord with a cymbal
  fanfare: () => {
    for (let i = 0; i < 12; i++) noise({ t: i * 0.035, dur: 0.05, vol: 0.05 + i * 0.01, freq: 1900, q: 0.8 });
    [[392, 0.45], [392, 0.58], [392, 0.71]].forEach(([f, t]) => { tone(f, { t, dur: 0.12, vol: 0.06, type: 'sawtooth' }); tone(f * 2, { t, dur: 0.12, vol: 0.08, type: 'triangle' }); });
    [523, 659, 784, 1046].forEach(f => { tone(f, { t: 0.86, dur: 1.3, vol: 0.05, type: 'sawtooth', attack: 0.02 }); tone(f, { t: 0.86, dur: 1.4, vol: 0.09, type: 'triangle', attack: 0.02 }); });
    tone(131, { t: 0.86, dur: 1.1, vol: 0.25 }); noise({ t: 0.86, dur: 0.9, vol: 0.12, freq: 6500, q: 0.5, type: 'highpass' });
    twinkle(1.0, 10, 0.05); twinkle(1.5, 8, 0.04);
  },
  // pack opening: a paper rip, a rising charge before a big pull, light pouring out, and the hit itself
  packDrop: () => { tone(180, { dur: 0.25, vol: 0.2, slide: 0.6 }); noise({ dur: 0.12, vol: 0.12, freq: 900, q: 0.6, type: 'lowpass' }); },
  packTear: () => { noise({ dur: 0.32, vol: 0.22, freq: 3600, q: 0.6 }); noise({ t: 0.05, dur: 0.25, vol: 0.12, freq: 6400, q: 1.2 }); tone(120, { dur: 0.25, vol: 0.15, slide: 0.5 }); },
  packBeam: (tier = 0) => { tone(262, { dur: 1.1, vol: 0.08 + tier * 0.03, type: 'triangle', slide: 2, attack: 0.05 }); twinkle(0.25, 4 + tier * 2, 0.045); },
  charge: (tier = 2) => { tone(196, { dur: 1.0, vol: 0.1, type: 'sawtooth', slide: tier >= 3 ? 4 : 3, attack: 0.3 }); tone(392, { dur: 1.0, vol: 0.06, type: 'sine', slide: 3, attack: 0.3 }); noise({ dur: 1.0, vol: 0.05, freq: 3000, q: 0.4, type: 'highpass' }); },
  upgrade: () => { [1046.5, 1318.5, 1568, 2093, 2637].forEach((f, i) => tone(f, { t: i * 0.05, dur: 0.5, vol: 0.06, type: 'triangle' })); noise({ dur: 0.5, vol: 0.1, freq: 7000, q: 0.5, type: 'highpass' }); },
  hit: (tier = 2) => { tone(98, { dur: 0.7, vol: 0.35, slide: 0.5 }); noise({ dur: 0.5, vol: 0.2, freq: 5200, q: 0.4, type: 'highpass' }); CHIME.forEach((f, i) => tone(f, { t: 0.05 + i * 0.06, dur: 0.9, vol: 0.08, type: 'sine' })); twinkle(0.3, tier >= 3 ? 10 : 6, 0.05); },
  // shop: a single coin clink, a cash register ka-ching, and a shower of coins
  shopCoin: () => { const f = 2600 + Math.random() * 500; tone(f, { dur: 0.16, type: 'triangle', vol: 0.07 }); tone(f * 1.5, { t: 0.01, dur: 0.22, vol: 0.05 }); noise({ dur: 0.02, vol: 0.06, freq: 7000, q: 2 }); },
  kaching: () => {
    noise({ dur: 0.05, vol: 0.18, freq: 1200, q: 0.8 }); noise({ t: 0.06, dur: 0.12, vol: 0.12, freq: 3000, q: 0.7 });   // the drawer
    tone(160, { t: 0.02, dur: 0.12, vol: 0.18, slide: 0.6 });
    [2637, 3136].forEach((f, i) => { tone(f, { t: 0.14 + i * 0.09, dur: 0.9, vol: 0.09, type: 'triangle' }); tone(f * 2.01, { t: 0.14 + i * 0.09, dur: 0.5, vol: 0.03 }); });   // the bell
    for (let i = 0; i < 5; i++) { const f = 2400 + Math.random() * 900; tone(f, { t: 0.32 + i * 0.05 + Math.random() * 0.02, dur: 0.14, vol: 0.04, type: 'triangle' }); }
  },
  coinShower: (n = 10) => { for (let i = 0; i < n; i++) { const f = 2300 + Math.random() * 1200, t = i * 0.07 + Math.random() * 0.04; tone(f, { t, dur: 0.15, vol: 0.05, type: 'triangle' }); tone(f * 1.5, { t: t + 0.01, dur: 0.18, vol: 0.03 }); } twinkle(n * 0.07, 5, 0.04); },
  win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, { t: i * 0.12, dur: 0.9, vol: 0.13, type: 'triangle' })),
  lose: () => [392, 349, 311, 262].forEach((f, i) => tone(f, { t: i * 0.16, dur: 0.8, vol: 0.12, type: 'sine' })),
};
