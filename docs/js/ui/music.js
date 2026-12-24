// Background music: a small player that sits on every screen. Songs play in a shuffled order,
// the player remembers its volume, whether it was paused and where it was, and starts after the
// first click (browsers don't allow sound before the player interacts with the page).

const BASE = new URL('../../assets/music/', import.meta.url).href;
const KEY = 'ponytcg.music';

const ICON = {
  prev: '<svg viewBox="0 0 24 24"><path d="M7 5v14M18 6l-8.5 6 8.5 6z"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M17 5v14M6 6l8.5 6L6 18z"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13M16 5.5v13"/></svg>',
  vol: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path class="w1" d="M15.5 9.2a4 4 0 0 1 0 5.6"/><path class="w2" d="M18.2 6.6a7.6 7.6 0 0 1 0 10.8"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
};

function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
function save(st) { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* private mode */ } }

// lets the settings screen change the music volume
export const musicCtl = { ready: false };
export async function initMusic() {
  let tracks;
  try { tracks = await fetch(BASE + 'tracks.json?v=4').then(r => r.json()); } catch (e) { return; }
  if (!tracks.length) return;
  const st = Object.assign({ vol: 0.35, paused: false, order: null, pos: 0, t: 0, muted: false }, load());
  // a shuffled order that stays the same between visits until it has played through
  if (!Array.isArray(st.order) || st.order.length !== tracks.length) {
    st.order = tracks.map((_, i) => i);
    for (let i = st.order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [st.order[i], st.order[j]] = [st.order[j], st.order[i]]; }
    st.pos = 0; st.t = 0;
  }

  const el = document.createElement('div');
  el.id = 'music'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'Music');
  el.innerHTML = `<div class="panel" id="musicPanel">
    <button class="mb prev" aria-label="Previous song">${ICON.prev}</button>
    <button class="mb play" aria-label="Pause">${ICON.pause}</button>
    <button class="mb next" aria-label="Next song">${ICON.next}</button>
    <div class="title" aria-live="polite"><span class="tx"></span></div>
    <div class="vol">
      <button class="mb mute" aria-label="Mute music">${ICON.vol}</button>
      <input type="range" min="0" max="100" step="1" aria-label="Music volume">
    </div></div>
    <button class="tab" aria-controls="musicPanel" aria-expanded="false" aria-label="Show music player">
      <svg class="note" viewBox="0 0 24 24"><path d="M9 17.5V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/></svg>
      <svg class="chev" viewBox="0 0 24 24"><path d="M6 9.5l6 6 6-6"/></svg>
    </button>`;
  document.body.appendChild(el);
  const $ = s => el.querySelector(s), audio = new Audio(), title = $('.title'), tx = $('.tx'), range = $('input');
  audio.preload = 'auto';

  const cur = () => tracks[st.order[st.pos]];
  const applyVol = () => {
    audio.volume = st.muted ? 0 : st.vol * st.vol;          // squared, so the slider feels even
    range.value = Math.round(st.vol * 100);
    range.style.setProperty('--v', (st.muted ? 0 : st.vol * 100) + '%');
    $('.mute').innerHTML = st.muted || st.vol === 0 ? ICON.mute : ICON.vol;
    $('.mute').setAttribute('aria-label', st.muted ? 'Unmute music' : 'Mute music');
    el.classList.toggle('quiet', st.vol < 0.5);
  };
  const showPlay = () => {
    const playing = !st.paused;
    $('.play').innerHTML = playing ? ICON.pause : ICON.play;
    $('.play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    el.classList.toggle('playing', playing);
  };
  // long names scroll back and forth, like a music app
  const fitTitle = () => {
    tx.classList.remove('scroll'); tx.style.removeProperty('--shift');
    const over = tx.scrollWidth - title.clientWidth;
    if (over > 4) { tx.style.setProperty('--shift', `-${over + 6}px`); tx.style.setProperty('--dur', `${Math.max(6, over / 18 + 4)}s`); tx.classList.add('scroll'); }
  };
  const setTrack = (resumeAt = 0) => {
    const t = cur();
    audio.src = BASE + encodeURIComponent(t.file) + '?v=1';
    tx.textContent = t.title; title.title = t.title;
    requestAnimationFrame(fitTitle);
    if (resumeAt) audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = resumeAt; } catch (e) { /* not seekable yet */ } }, { once: true });
    st.t = resumeAt; save(st);
  };
  Object.assign(musicCtl, { ready: true, get: () => ({ vol: st.vol, muted: st.muted }), setVol: v => { st.vol = Math.max(0, Math.min(1, v)); if (st.vol > 0) st.muted = false; applyVol(); save(st); }, setMuted: m => { st.muted = !!m; applyVol(); save(st); } });
  let unlocked = false;
  const play = () => { if (!unlocked) return; audio.play().catch(() => {}); };
  const go = d => { st.pos = (st.pos + d + tracks.length) % tracks.length; setTrack(); if (!st.paused) play(); };

  $('.prev').onclick = () => { if (audio.currentTime > 4) { audio.currentTime = 0; return; } go(-1); };
  $('.next').onclick = () => go(1);
  $('.play').onclick = () => { st.paused = !st.paused; save(st); showPlay(); if (st.paused) audio.pause(); else { unlocked = true; play(); } };
  $('.mute').onclick = () => { st.muted = !st.muted; if (!st.muted && st.vol === 0) st.vol = 0.35; applyVol(); save(st); };
  range.oninput = () => { st.vol = range.value / 100; st.muted = false; applyVol(); save(st); };
  audio.addEventListener('ended', () => go(1));
  audio.addEventListener('error', () => setTimeout(() => go(1), 800));
  let lastSave = 0;
  audio.addEventListener('timeupdate', () => { const now = Date.now(); if (now - lastSave > 3000) { lastSave = now; st.t = audio.currentTime; save(st); } });
  addEventListener('resize', fitTitle);
  if (document.fonts) document.fonts.ready.then(fitTitle);

  // the player is a drawer that drops down from the top edge; the tab opens and closes it
  const setOpen = open => {
    st.open = open; save(st);
    el.classList.toggle('open', open);
    $('.tab').setAttribute('aria-expanded', open); $('.tab').setAttribute('aria-label', open ? 'Hide music player' : 'Show music player');
    el.querySelectorAll('.panel button, .panel input').forEach(x => (x.tabIndex = open ? 0 : -1));
    if (open) requestAnimationFrame(fitTitle);
  };
  $('.tab').onclick = () => setOpen(!el.classList.contains('open'));
  setOpen(!!st.open);
  requestAnimationFrame(() => el.classList.add('ready'));   // no slide on page load

  applyVol(); showPlay(); setTrack(st.t || 0);
  // start on the first click or key press anywhere
  const unlock = () => { if (unlocked) return; unlocked = true; if (!st.paused) play(); removeEventListener('pointerdown', unlock, true); removeEventListener('keydown', unlock, true); };
  addEventListener('pointerdown', unlock, true); addEventListener('keydown', unlock, true);
}
