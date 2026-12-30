// Starts the app: loads card data, shows the new-game screen, runs a match against the computer.
import { CONFIG } from './config.js?v=my9qgat4';
import { sfx, isMuted, setMuted } from './ui/sfx.js?v=my9qgat4';
import { menuBackdrop } from './ui/glass.js?v=my9qgat4';
import * as Journey from './journey.js?v=my9qgat4';
import * as Challenge from './challenge.js?v=my9qgat4';
import { Sparkles } from './ui/sparkles.js?v=my9qgat4';
import { HomeScene } from './ui/scene.js?v=my9qgat4';
import * as Learn from './learn.js?v=my9qgat4';
import * as Stats from './stats.js?v=my9qgat4';
import { Matchmaker } from './matchmaking.js?v=my9qgat4';
import { Game } from './engine/engine.js?v=my9qgat4';
import { RULESETS } from './engine/rules.js?v=my9qgat4';
import { chooseAction, LEVELS } from './engine/ai.js?v=my9qgat4';
import { chooseActionSearch } from './engine/search.js?v=my9qgat4';
import { randomSeed } from './engine/rng.js?v=my9qgat4';
import { Board } from './ui/board.js?v=my9qgat4';
import { createLog, renderSide, renderFull } from './ui/gamelog.js?v=my9qgat4';
import { faceCanvas, bodyText, backCanvas, forgetArt, richText } from './ui/cardart.js?v=my9qgat4';
import { fixCard } from './engine/overrides.js?v=my9qgat4';
import { loadIrl, loadCollection, RARITY_NAME, RARITY_COLOR, PRODUCTS as SETS } from './packs.js?v=my9qgat4';
import * as Chat from './ui/chat.js?v=my9qgat4';
import { Logger } from './ui/logger.js?v=my9qgat4';
import { maybeAskSignIn } from './ui/signin.js?v=my9qgat4';
import { initArts, onArtChange, artOptions, deckArt as deckArtSet, useArtSet, artFor, hasLegacyArt, dropLegacyArt } from './ui/arts.js?v=my9qgat4';
import { pickStarter } from './ui/starterpick.js?v=my9qgat4';
import { PackScreen } from './ui/packopen.js?v=my9qgat4';
import { openShop } from './ui/shop.js?v=my9qgat4';
import { wait, anim, setTips } from './ui/fx.js?v=my9qgat4';
import * as Decks from './decks.js?v=my9qgat4';
import * as Net from './net.js?v=my9qgat4';
import * as Store from './store.js?v=my9qgat4';
import * as Account from './account.js?v=my9qgat4';
import { CollectionScreen } from './ui/collection.js?v=my9qgat4';
import { initMusic } from './ui/music.js?v=my9qgat4';
import { MATS, matPref, setMatPref, customMat, matName, randomMatId, matSpec, readMatFile, saveCustomMat, oppCosmetics, setOppCosmetics, STANDARD_MAT } from './ui/mats.js?v=my9qgat4';
import { initDeckBuilder, openBuilder } from './ui/deckbuilder.js?v=my9qgat4';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let ME = 0, AI = 1;          // local player's index; the other side is the computer or an online opponent
let net = null;              // online match: { ch, queue, waiters, host, setup }
const autoplay = location.hash === '#autoplay';   // computer plays both sides (for testing and demos)
let collection = null, level = 'normal';
function updateAcctLine(status = '') {
  const el = $('acctLine'); if (!el) return;
  if (!Account.enabled()) { el.textContent = 'Playing as a guest: your collection and decks are saved in this browser.'; return; }
  const u = Account.current();
  el.textContent = u ? `Signed in as ${u.isAnonymous ? 'a guest account' : u.email || u.displayName}${status === 'syncing' ? ' · syncing…' : ' · collection synced'}` : 'Playing as a guest (saved in this browser). Sign in under My collection to sync across devices.';
}
let logger, db, shopPools, decks, app, board, game, packs, dataHash = '', pending = null, picks = new Set();

/* ---------- loading ---------- */
// Loading screen: a progress bar split into stages, and a tip that changes every few seconds
const LOAD_STAGES = { fonts: [0, 5], cards: [5, 70], decks: [70, 72], packs: [72, 90], graphics: [90, 100] };
const LOAD_SIZE = { cards: 580 * 1024, decks: 7 * 1024, packs: 115 * 1024 };
function loadProgress(stage, frac = 1, text) {
  const [a, b] = LOAD_STAGES[stage]; $('loadbar').style.width = (a + (b - a) * Math.min(1, frac)) + '%';
  if (text) $('loadmsg').textContent = text;
}
const TIPS = [
  'A character with nobody facing it in its lane moves your story forward.',
  'Reach Stage IV of your story to win.',
  "Flip a scene face-down during Contact to use its Inspiration Boost.",
  "Your rival's Plans block your story: intervene to clear them.",
  'The player who goes first skips the draw on turn 1.',
  'No Contact happens on the first two turns of the game.',
];
let tipTimer = null;
function startTips() { let i = Math.floor(Math.random() * TIPS.length); const show = () => { $('loadtip').textContent = 'Tip: ' + TIPS[i++ % TIPS.length]; }; show(); tipTimer = setInterval(show, 4000); }
// The loading screen stays up at least this long so the walking pony can be enjoyed
const LOAD_MIN_MS = 3000;
async function finishLoading() {
  const left = LOAD_MIN_MS - performance.now();
  if (left > 0) { const bar = $('loadbar'); bar.style.transition = `width ${left}ms linear`; loadProgress('graphics', 1, 'Almost there…'); await new Promise(r => setTimeout(r, left)); }
  clearInterval(tipTimer); loadProgress('graphics', 1); $('loading').classList.add('done'); setTimeout(() => ($('loading').hidden = true), 550);
}
startTips();

async function loadJSON(url, label) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't load ${label} (${res.status})`);
  const reader = res.body.getReader(); let got = 0; const chunks = [];
  while (true) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; if (LOAD_STAGES[label]) loadProgress(label, got / LOAD_SIZE[label]); }
  const text = new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
  loadJSON.last = text;
  return JSON.parse(text);
}

async function boot() {
  loadProgress('fonts', 0, 'Getting ready…');
  try { await Promise.race([Promise.all(['800 20px "Baloo 2"', '700 20px Grandstander', '800 20px Nunito', '600 15px Nunito'].map(f => document.fonts.load(f))), wait(2500)]); } catch (e) { /* fonts are optional */ }
  loadProgress('cards', 0, 'Loading the cards…');
  const cards = await loadJSON(CONFIG.cardsUrl, 'cards');
  loadProgress('decks', 0, 'Shuffling the starter decks…');
  dataHash = await Net.dataFingerprint(loadJSON.last);
  decks = await loadJSON(CONFIG.decksUrl, 'decks');
  loadProgress('packs', 0, 'Filling the booster packs…');
  const pools = shopPools = await loadJSON(CONFIG.packsUrl, 'packs');
  Learn.loadWeights(); Learn.loadPlayerModel();   // what the computer has learned from players' games (retrained daily)
  loadProgress('graphics', 0, 'Setting up the table…');
  db = new Map(cards.map(c => [c.id, fixCard(c)]));
  app = new PIXI.Application();
  await app.init({ width: innerWidth, height: innerHeight, background: '#12062a', antialias: true, resolution: Math.min(devicePixelRatio || 1, 2), autoDensity: true });
  Object.assign(app.renderer.events.cursorStyles, { default: 'url(assets/cursor/arrow.svg?v=2) 5 4, auto', pointer: 'url(assets/cursor/arrow.svg?v=2) 5 4, pointer' });
  $('stage').appendChild(app.canvas); app.canvas.addEventListener('contextmenu', e => e.preventDefault());   // right-click on a card shows its details
  board = new Board(app, {
    onCard: iid => onCard(iid), onInfo: iid => { closePop(); showInfo(iid); }, onSlot: (o, l) => onSlot(o, l), onDrop: (iid, l) => onDrop(iid, l),
    onPile: owner => openPile(owner),
    onHover: () => {}, onBackground: () => { closePop(); if (board.handSel) board.selectHand(null); hideInfo(); },
    canDrag: iid => pending && (pending.kind === 'main' || pending.kind === 'leap') && game.C(iid).owner === ME && game.zoneOf(iid) === 'hand',
    bottomInset: () => 0,
    onPhase: () => game && refreshTop(),
  });
  // Keep the canvas the size of the screen. Phones don't always report a rotation or a toolbar sliding away with a
  // resize event (iOS browsers especially), so the size is also checked twice a second and fixed when it's wrong.
  const fitStage = () => {
    const r = $('stage').getBoundingClientRect(), w = Math.round(r.width || innerWidth), h = Math.round(r.height || innerHeight);
    if (!w || !h || (Math.abs(app.screen.width - w) < 1 && Math.abs(app.screen.height - h) < 1)) return false;
    app.renderer.resize(w, h); if (game) board.layout(); if (packs && packs.layer && packs.layer.visible && packs.drawBackdrop) packs.drawBackdrop(); drawMenuBg(); return true;
  };
  let rt; const soon = () => { clearTimeout(rt); rt = setTimeout(fitStage, 120); };
  addEventListener('resize', soon); addEventListener('orientationchange', () => { soon(); setTimeout(fitStage, 600); });
  if (window.visualViewport) visualViewport.addEventListener('resize', soon);
  addEventListener('pageshow', soon); document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(); });
  setInterval(fitStage, 500);
  drawMenuBg();
  setInterval(() => ($('fps').textContent = Math.round(app.ticker.FPS) + ' fps'), 600);
  packs = new PackScreen(app, { db, pools, backCanvas, toast, starters: decks, starterImg: c => (CONFIG.useCardImages && c.img ? c.img : faceCanvas(c).toDataURL()), details: (d, src, nav) => showCardDetails(d, src, [], '', { nav }),
    setBoardVisible: v => { for (const k of ['bg', 'zoneG', 'labels', 'root', 'fx']) board[k].visible = v; },
    onClose: () => showHome(), onCollection: () => collection.open('packs') });
  collection = new CollectionScreen({ db, pools, starters: decks, toast, onClose: () => showHome(), savedDecks: () => Decks.loadSaved(),
    details: (d, src, acts, note, nav) => showCardDetails(d, src, acts, note, { nav }),
    onPacks: set => { const i = packs.sets.findIndex(p => p.set === set); if (i >= 0) packs.idx = i; packs.showPicker(); },
    onBuild: owned => openInBuilder(Decks.blankDeck(), { owned }),
    onLog: () => openLogger(() => collection.open('real')),
    levels: LEVELS, randomName: () => randomPonyName(),
    onProfile: () => { $('onName').value = Store.read('name', ''); const lv = Store.read('level', 'normal'); if ($('level')) $('level').value = lv; },
    onMat: () => { renderMatBtn($('dMat')); renderMatBtn($('oMat')); if (game && board) board.setMats(matSpec(), rivalMat()); syncCosm && syncCosm(); } });
  Account.onChange((u, status) => { if (status === 'synced' && u && !u.isAnonymous) Stats.track('signedIn'); updateAcctLine(status); if (status === 'synced' && $('home').classList.contains('duel')) showMenu(); if (!$('home').hidden) showHome(); });
  Stats.visit(); if (Journey.isOn()) Stats.track('journey');
  Account.init();
  logger = new Logger({ db, pools, setNames: Object.fromEntries([...SETS.map(p => [p.set, p.name]), ['PR', 'Promo cards']]), toast, details: (d, src, acts, note) => showCardDetails(d, src, acts, note) });
  initDeckBuilder({ db, starters: decks, toast, details: (c, acts, note, nav) => showCardDetails(c, cardSrc(c), acts, note, { nav }), onPlay: d => { $('builder').hidden = true; fillMenu(d.id); startGame(); }, onClose: () => { $('builder').hidden = true; showHome(); } });
  homeScene = new HomeScene($('homeScene'));
  sparkles = new Sparkles($('homeSparkles'));
  // sparkles also drift off the title text, today's challenge title, and whichever option is under the pointer
  sparkles.emitters = () => {
    const out = [], add = (el, rate) => { if (el && el.offsetParent !== null) out.push({ r: el.getBoundingClientRect(), rate }); };
    if ($('home').classList.contains('lobby')) {
      add($('lobTitle'), 5);
      add(document.querySelector('#home .lobby .dstart:hover span, #home .lobby .dstart:focus-visible span'), 16);
      return out;
    }
    if ($('home').classList.contains('duel')) {
      add($('duelTitle'), 5);
      add(document.querySelector('#home .dstart:hover span, #home .dstart:focus-visible span'), 16);
      return out;
    }
    if ($('home').classList.contains('play')) {
      add($('playTitle'), 6);
      add(document.querySelector('#home .mode:hover .t, #home .mode:focus-visible .t'), 14);
      return out;
    }
    add(document.querySelector('#home .logo h1'), 6); add($('dailyTitle'), 4);
    add(document.querySelector('#home nav button:hover .t, #home nav button:focus-visible .t'), 14);
    return out;
  };
  initMusic();
  Chat.initChat();
  await initArts(db, pools);
  // art used to be one choice per card for every deck: give each saved deck its own copy, once
  if (hasLegacyArt()) { const list = Decks.loadSaved(); list.forEach(d => deckArtSet(d)); Decks.saveAll(list); dropLegacyArt(); }
  onArtChange(id => { forgetArt(id); if (board && board.forgetArt) board.forgetArt(id); });
  showHome();
  await finishLoading();
  if (location.hash === '#log') { leaveHome(); openLogger(() => showHome()); }   // straight to Log pulls from a bookmark
  maybeAskSignIn({ toast });   // nobody signed in yet: offer to sign in or register
}

/* ---------- home ---------- */
let homeScene = null, sparkles = null, dailyTimer = null;
// Today's challenge panel
function renderDaily() {
  const ch = Challenge.daily(db), c = db.get(ch.card), done = Challenge.isDone(ch), p = Challenge.progress();
  // in Journey, today's challenge lends the cards it needs, so it can be played without having pulled them
  const lend = Challenge.requiredCards(ch, db); Journey.lend(lend);
  $('dailyKind').textContent = ch.title;
  $('dailyText').textContent = Challenge.describe(ch, db);
  $('dailyState').textContent = done ? `Completed today${p.streak > 1 ? `, ${p.streak}-day streak` : ''}` : p.streak && p.done ? `Keep your ${p.streak}-day streak going` : Journey.isOn() && Object.keys(lend).length ? 'Journey: the cards it needs are unlocked for today' : '';
  $('dailyGoText').textContent = done ? 'Play' : ch.deckBased ? 'Build a deck for it' : ch.kind === 'expert' ? 'Play Expert' : 'Play';
  const img = $('dailyImg'); img.alt = c.name;
  img.onerror = () => { img.onerror = null; img.src = faceCanvas(c).toDataURL(); };
  img.src = CONFIG.useCardImages && c.img ? c.img : faceCanvas(c).toDataURL();
  const tick = () => { const ms = Challenge.msToTomorrow(), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60; $('dailyTime').textContent = `New challenge in ${h}h ${m}m`; if (ms < 1000) renderDaily(); };
  clearInterval(dailyTimer); tick(); dailyTimer = setInterval(tick, 30000);
  $('dailyGo').onclick = () => {
    Stats.track('daily'); leaveHome();
    if (done || !ch.deckBased) { showMenu(); if (!done && ch.kind === 'expert') { $('level').value = 'expert'; renderDuel(); } return; }
    const d = Challenge.starterDeck(ch, Decks.blankDeck()); d.name = `Daily: ${ch.title}`;
    openBuilder(d); toast(`Build a 50-card deck that fits: ${Challenge.describe(ch, db)}`);
  };
  const rr = $('dailyReroll'), canRoll = Challenge.canReroll(ch);
  rr.hidden = done; rr.disabled = !canRoll; $('dailyRerollText').textContent = canRoll ? 'Reroll (1 left today)' : 'No rerolls left today';
  rr.onclick = () => rerollDaily();
  $('dailyCard').onclick = () => showCardDetails(c, img.src);
  renderJourney();
  chaosTitle();
}
// Reroll today's challenge once: the card flips through a few random cards like a slot machine, then lands
async function rerollDaily() {
  const box = $('hDaily'), card = $('dailyCard'), img = $('dailyImg'), rr = $('dailyReroll');
  if (box.classList.contains('rolling')) return;
  const next = Challenge.reroll(db); if (!next) return;
  rr.disabled = true; box.classList.add('rolling'); sfx.event && sfx.event();
  const pool = [...db.values()].filter(c => ['character', 'event', 'item'].includes(c.type) && c.status === 'released');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait2 = ms => new Promise(r => setTimeout(r, ms));
  // real card pictures for the spin: load a few small ones first (at most about a second), falling back to drawn cards
  const picks = Array.from({ length: reduced ? 0 : 8 }, () => pool[Math.floor(Math.random() * pool.length)]);
  const srcs = await Promise.all(picks.map(c => !CONFIG.useCardImages || !(c.thumb || c.img) ? faceCanvas(c).toDataURL() : new Promise(res => {
    const im = new Image(), done = ok => { clearTimeout(t); res(ok ? im.src : faceCanvas(c).toDataURL()); }, t = setTimeout(() => done(im.complete && im.naturalWidth), 1200);
    im.onload = () => done(true); im.onerror = () => done(false); im.src = c.thumb || c.img;
  })));
  const landing = db.get(next.card); if (CONFIG.useCardImages && landing?.img) { const im = new Image(); im.src = landing.img; }   // the card it lands on starts loading during the spin
  card.classList.add('flip');
  for (let i = 0; i < srcs.length; i++) {
    const d = 45 + i * i * 5;                                  // slows down like a wheel (about 2 seconds)
    card.style.transform = 'rotateY(90deg)'; await wait2(d);
    img.onerror = null; img.src = srcs[i];
    card.style.transform = 'rotateY(0deg)'; await wait2(d); sfx.flip && sfx.flip();
  }
  card.classList.remove('flip'); card.style.transform = '';
  renderDaily();
  card.classList.remove('landed'); void card.offsetWidth; card.classList.add('landed');
  sparkles && sparkles.burst(card.getBoundingClientRect(), 40);
  sfx.triumph && sfx.triumph();
  await wait2(150); box.classList.remove('rolling');
}
// Discord's title: every letter tilted a little differently, with an occasional twitch
function chaosTitle() {
  const h = $('dailyTitle'); if (h.dataset.done) return; h.dataset.done = '1';
  const text = h.textContent; h.textContent = '';
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  text.split(' ').forEach((word, i) => {
    const w = document.createElement('span'); w.className = 'word';
    for (const ch of word) { const sp = document.createElement('span'); sp.className = 'ch'; sp.textContent = ch; sp.style.transform = `translateY(${(rnd() - .5) * 8}px) rotate(${(rnd() - .5) * 16}deg)`; w.appendChild(sp); }
    if (i) h.appendChild(document.createTextNode(' ')); h.appendChild(w);
  });
  setInterval(() => { if ($('home').hidden) return; h.classList.remove('twitch'); void h.offsetWidth; h.classList.add('twitch'); }, 3200);
}
function renderJourney() {
  // the daily challenge only pays packs in Journey; in free play it's for the streak
  { const r = document.querySelector('#hDailyReward span'); if (r) r.textContent = Journey.isOn() ? `Reward: ${Journey.DAILY_PACKS} packs` : 'Keep your streak going'; }
  const on = Journey.isOn(), t = Journey.tickets();
  $('hJourney').checked = on;
  $('hTickets').textContent = on ? `${t} pack${t === 1 ? '' : 's'}` : '';
}
// What Journey is, for first-timers (once) and from the ? next to the toggle
function openJourneyIntro() {
  const on = Journey.isOn(), el = $('jintro');
  el.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="jiTitle"><h2 id="jiTitle">Journey</h2>
    <p class="lead">An optional way to play where you build your collection from scratch, pack by pack. Switch it on or off any time with the toggle on the main menu.</p>
    <ul class="jsteps">
      <li><span class="ji">🃏</span><div><b>You start with every starter deck</b><span>All six starter decks' cards are yours from day one, once. Want more copies? Packs → Friendships Begin → Open a starter gives you that deck's cards again, plus its 3 packs. Everything else you unlock by opening packs.</span></div></li>
      <li><span class="ji">🔒</span><div><b>Decks use only cards you've unlocked</b><span>In the deck editor, cards you don't have yet are locked, and a deck that needs them can't be played until you pull them.</span></div></li>
      <li><span class="ji">🎟️</span><div><b>Each pack costs one pack ticket</b><span>You get ${Journey.WELCOME_PACKS} to start. Earn more by playing:</span>
        <div class="jearn"><em>Win vs the computer: +${Journey.WIN_AI_PACKS}</em><em>Win vs a player: +${Journey.WIN_ONLINE_PACKS}</em><em>Daily challenge: +${Journey.DAILY_PACKS}</em></div></div></li>
      <li><span class="ji">📚</span><div><b>Journey has its own collection</b><span>Packs opened in Journey go to your Journey collection. Free play keeps a separate one, so free packs never unlock Journey cards.</span></div></li>
      <li><span class="ji">🎈</span><div><b>Free play is still there</b><span>With Journey off, every card is available and packs are free. Your Journey progress waits for you.</span></div></li>
    </ul>
    <p class="note">Your real (IRL) card collection isn't affected either way. If you sign in, your Journey progress follows you to other devices.</p>
    <div class="row">${on ? '<button class="go" data-j="close">Got it</button>' : '<button class="alt" data-j="close">Not now</button><button class="go" data-j="start">Start Journey</button>'}</div></div>`;
  el.hidden = false;
  try { localStorage.setItem('ponytcg.journeyIntro', '1'); } catch (e) { /* private mode */ }
  el.onclick = e => {
    const b = e.target.closest('[data-j]');
    if (e.target === el || (b && b.dataset.j === 'close')) { el.hidden = true; return; }
    if (b && b.dataset.j === 'start') { el.hidden = true; $('hJourney').checked = true; $('hJourney').onchange({ target: $('hJourney') }); }
  };
}
$('hJourneyHelp').onclick = openJourneyIntro;
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('jintro').hidden) $('jintro').hidden = true; });
// first visit: show it once the main menu is up and nothing else (like the sign-in prompt) is open
(function firstJourneyIntro() {
  let seen = false; try { seen = !!localStorage.getItem('ponytcg.journeyIntro'); } catch (e) { seen = true; }
  if (seen) return;
  const t = setInterval(() => {
    const busy = !!document.getElementById('starterPick') || choosingStarter || Journey.needsFirstStarter() || [...document.querySelectorAll('#signin, #bug, #over, #picker, #gmenu')].some(n => !n.hidden && n.offsetParent !== null && n.childElementCount);
    if ($('home') && !$('home').hidden && $('loading').hidden && document.body.dataset.screen !== 'game' && !busy) { clearInterval(t); setTimeout(openJourneyIntro, 600); }
  }, 1000);
})();
$('hJourney').onchange = e => {
  const first = !Journey.isOn() && e.target.checked && !(Store.read('journey', null) || {}).welcomed;
  Journey.setOn(e.target.checked); renderJourney();
  toast(e.target.checked ? `Journey on: its own collection. Decks use the starter decks' cards plus what you pull in Journey.${first ? ` Here are ${Journey.WELCOME_PACKS} packs to start.` : ''}` : 'Journey off: free play. Every card is available, packs are free, and pulls go to your free-play collection.');
};
let choosingStarter = false;
function showHome() {
  for (const id of ['menu', 'over', 'builder', 'online', 'collection', 'packs', 'logger']) if ($(id)) $(id).hidden = true;
  $('home').hidden = false; document.body.dataset.screen = $('home').classList.contains('play') ? 'play' : $('home').classList.contains('duel') ? 'duel' : $('home').classList.contains('lobby') ? 'lobby' : $('home').classList.contains('decks') ? 'decks' : 'home';
  if ($('home').classList.contains('decks')) renderDeckList();
  const u = Account.current();
  $('hWho').textContent = u ? (u.isAnonymous ? 'Guest account' : (u.displayName || u.email)) : (Store.read('name', '') || 'Guest');
  // your profile card, as a little picture by your name
  { let av = null; try { av = db.get(localStorage.getItem('ponytcg.avatar')); } catch (e) { /* private mode */ }
    if (av) { const im = new Image(); im.alt = ''; im.className = 'whoav'; im.onerror = () => { im.onerror = null; im.src = faceCanvas(av).toDataURL('image/webp', 0.7); }; im.src = CONFIG.useCardImages && (av.thumb || av.img) ? (av.thumb || av.img) : faceCanvas(av).toDataURL('image/webp', 0.7); $('hWho').prepend(im); } }
  $('hCredit').innerHTML = CONFIG.creditHtml || esc(CONFIG.credit);
  homeScene && homeScene.start();
  sparkles && sparkles.start();
  renderDaily();
  // backgrounds: a random picture from assets/menu/backgrounds.js, or the animated scene if there are none
  const bgs = window.MENU_BACKGROUNDS || [], el = $('homeBg');
  if (bgs.length && el.hidden) {
    const pick = bgs[Math.floor(Math.random() * bgs.length)];
    const im = new Image(); im.onload = () => { el.style.backgroundImage = `url("assets/menu/${pick}")`; el.hidden = false; $('home').classList.add('photo'); homeScene && homeScene.stop(); $('homeScene').hidden = true; };
    im.src = 'assets/menu/' + pick;
  }
  if (!el.hidden) homeScene && homeScene.stop();
}
function leaveHome() { hidePlay(); hideDuel(); hideLobby(); hideDeckList(); $('home').hidden = true; homeScene && homeScene.stop(); sparkles && sparkles.stop(); clearInterval(dailyTimer); }
// Play hub: slides in over the home screen, on the same background
function showPlay(focus) {
  if ($('home').hidden) showHome();
  $('hPlayHub').hidden = false; $('home').classList.add('play'); document.body.dataset.screen = 'play';
  $('home').querySelector('.side').inert = true; $('hDaily').inert = true;
  if (focus) $('pCpu').focus({ preventScroll: true });
}
function hidePlay() {
  if (!$('home').classList.contains('play')) return;
  $('home').classList.remove('play'); $('hPlayHub').hidden = true;
  $('home').querySelector('.side').inert = false; $('hDaily').inert = false;
  if (!$('home').hidden) document.body.dataset.screen = 'home';
}
$('hPlay').onclick = e => showPlay(e.detail === 0);
$('pBack').onclick = () => { hidePlay(); $('hPlay').focus({ preventScroll: true }); };
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || $('home').hidden) return;
  if (!$('mPicker').hidden) return closeMatPicker();
  if (!$('dPicker').hidden) return closeDeckPicker();
  if ($('home').classList.contains('duel')) return $('dBack').click();
  if ($('home').classList.contains('lobby')) return $('oBack').click();
  if (!$('dlImportDlg').hidden) return closeImport();
  if ($('home').classList.contains('decks')) return $('dlBack').click();
  if ($('home').classList.contains('play')) $('pBack').click();
});
$('pCpu').onclick = () => showMenu();
$('pFind').onclick = () => showLobby('find');
$('pFriend').onclick = () => showLobby('friend');
$('hDecks').onclick = () => { Stats.track('decks'); showDeckList(); };
$('hPacks').onclick = () => { Stats.track('packs'); leaveHome(); packs.showPicker(); };
$('hShop').onclick = () => { Stats.track('shop'); leaveHome(); openShop({ db, pools: shopPools, toast, img: c => (CONFIG.useCardImages && c.img ? c.img : faceCanvas(c).toDataURL()), face: c => faceCanvas(c).toDataURL(),
  details: d => showCardDetails(d), onChange: renderJourney, onClose: () => showHome() }); };
$('hCollection').onclick = () => { Stats.track('collection'); leaveHome(); collection.open('real'); };
$('hLog').onclick = () => { leaveHome(); openLogger(() => showHome()); };
function openLogger(back) { for (const id of ['collection', 'packs', 'builder']) $(id).hidden = true; logger.onClose = back; logger.open(); }
$('hSettings').onclick = () => { leaveHome(); collection.open('account'); };

/* ---------- new game screen ---------- */
function allDecks() { return [...decks, ...Decks.loadSaved().filter(d => !Decks.validate(d, db).length && (!Journey.isOn() || Journey.deckAllowed(d, decks, db)))]; }
// the decks you can play: in Journey only the starter decks you own (the computer can still use any of them)
const myStarters = () => (Journey.isOn() ? decks.filter(d => Journey.deckAllowed(d, decks, db)) : decks);
function myDecks() { const own = new Set(myStarters().map(d => d.id)); return allDecks().filter(d => !/^sd\d/.test(d.id) || own.has(d.id)); }
function fillMenu(pickId) {
  const pref = duelPrefs();
  const saved = Decks.loadSaved().filter(d => !Decks.validate(d, db).length && (!Journey.isOn() || Journey.deckAllowed(d, decks, db)));
  const grp = list => `<optgroup label="Starter decks">${list.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</optgroup>` +
    (saved.length ? `<optgroup label="Your decks">${saved.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</optgroup>` : '');
  const opts = grp(decks), myOpts = grp(myStarters());
  const prevMine = pickId || $('mydeck').value || pref.mine, prevOpp = $('oppdeck').value || pref.opp;
  $('mydeck').innerHTML = '<option value="random">Random deck</option>' + myOpts; $('oppdeck').innerHTML = '<option value="random">Random deck</option>' + opts;
  if (prevMine && (prevMine === 'random' || myDecks().some(d => d.id === prevMine))) $('mydeck').value = prevMine; else $('mydeck').value = (myDecks()[0] || decks[0]).id;
  if (prevOpp && (prevOpp === 'random' || allDecks().some(d => d.id === prevOpp))) $('oppdeck').value = prevOpp; else $('oppdeck').value = decks[3].id;
  const prevRules = document.querySelector('input[name=rules]:checked')?.value || pref.rules || 'v1.3';
  if (!$('first').dataset.set && pref.first) { $('first').value = pref.first; $('first').dataset.set = 1; }
  const lv = $('level').value || Store.read('level', 'normal');
  $('level').innerHTML = LEVELS.map(l => `<option value="${l.id}">${esc(l.name)}: ${esc(l.blurb)}</option>`).join(''); $('level').value = LEVELS.some(l => l.id === lv) ? lv : 'normal';
  $('rules').innerHTML = Object.values(RULESETS).map(r => `<label class="opt"><input type="radio" name="rules" value="${r.id}" ${r.id === prevRules ? 'checked' : ''}><span><b>${esc(r.name)}</b><small>${esc(r.blurb)}</small></span></label>`).join('');
}
function showMenu(pickId) { fillMenu(pickId); $('over').hidden = true; showDuel(); }

/* ---------- duel setup (vs computer) ---------- */
// Playmat: the picture under your side of the board (see ui/mats.js)
function renderMatBtn(btn) {
  const id = matPref(), m = MATS.find(x => x.id === id);
  const th = btn.querySelector('.mthumb');
  th.style.backgroundImage = id === 'custom' && customMat() ? `url("${customMat()}")` : m && m.src ? `url("${m.src}")` : '';
  th.classList.toggle('picnic', !!(m && m.draw));
  btn.querySelector('.mname').textContent = matName(id);
}
function openMatPicker(from) {
  matFrom = from;
  const cur = matPref(), tiles = MATS.map(m => `<button class="dptile mtile" data-id="${m.id}" aria-current="${m.id === cur}"><span class="art${m.draw ? ' picnic' : ''}"${m.src ? ` style="background-image:url('${m.src}')"` : ''}></span><span class="n">${esc(m.name)}</span></button>`);
  const cm = customMat();
  if (cm) tiles.push(`<button class="dptile mtile" data-id="custom" aria-current="${cur === 'custom'}"><span class="art" style="background-image:url('${cm}')"></span><span class="n">Your picture</span></button>`);
  tiles.push(`<button class="dptile mtile" data-id="__upload"><span class="art upload" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 16V4M6 10l6-6 6 6M4 20h16"/></svg>${cm ? 'Upload another' : 'Upload your own'}</span><span class="n">A picture of your choice</span></button>`);
  $('mPickGrid').innerHTML = tiles.join('');
  $('mPicker').hidden = false;
  ($('mPickGrid').querySelector('[aria-current=true]') || $('mPickGrid').querySelector('.mtile')).focus({ preventScroll: true });
}
let matFrom = null;
function closeMatPicker() { if ($('mPicker').hidden) return; $('mPicker').hidden = true; matFrom && matFrom.focus({ preventScroll: true }); }
$('mPickGrid').onclick = e => {
  const b = e.target.closest('.mtile'); if (!b) return;
  if (b.dataset.id === '__upload') { $('mFile').value = ''; $('mFile').click(); return; }
  setMatPref(b.dataset.id); renderMatBtn($('dMat')); renderMatBtn($('oMat')); closeMatPicker();
};
$('mFile').onchange = async () => {
  const f = $('mFile').files[0]; if (!f) return;
  try { saveCustomMat(await readMatFile(f)); setMatPref('custom'); renderMatBtn($('dMat')); renderMatBtn($('oMat')); closeMatPicker(); toast('Your picture is now your playmat.'); }
  catch (err) { toast(err.message && /quota/i.test(err.name + err.message) ? 'That picture is too big to save here. Try a smaller one.' : err.message); }
};
$('mPickClose').onclick = closeMatPicker;
$('mPicker').onclick = e => { if (e.target === $('mPicker')) closeMatPicker(); };
$('dMat').onclick = () => openMatPicker($('dMat'));
// "Show your rival's playmat and sleeves": one setting, shown in the online lobby and the playmat picker
function syncCosm() {
  for (const id of ['oCosm', 'mCosm']) if ($(id)) $(id).checked = oppCosmetics();
  $('oppMatBtn').textContent = oppCosmetics() ? "Rival's mat: shown" : "Rival's mat: hidden";
}
// The mat on the rival's side: theirs (online) or the computer's, unless the player hides rival playmats
let aiMat = { id: 'canterlot' };
function applyRivalLeaderArt() {
  if (!game || !board || !board.setIidArt) return;
  board.setIidArt(game.P(AI).mc, net && net.oppLeaderArt && oppCosmetics() ? net.oppLeaderArt : null);
}
function rivalMat() { return !oppCosmetics() ? STANDARD_MAT : net ? (net.oppMat || STANDARD_MAT) : aiMat; }
$('oppMatBtn').onclick = () => { setOppCosmetics(!oppCosmetics()); syncCosm(); if (game && board) { board.setMats(matSpec(), rivalMat()); applyRivalLeaderArt(); } };
for (const id of ['oCosm', 'mCosm']) $(id).onchange = e => { setOppCosmetics(e.target.checked); syncCosm(); if (game && board) { board.setMats(matSpec(), rivalMat()); applyRivalLeaderArt(); } };
syncCosm();
$('oMat').onclick = () => openMatPicker($('oMat'));
const LEVEL_COLORS = { easy: '#4fb874', normal: '#3f9fdc', hard: '#ef8433', expert: '#9b59d6' };
function duelPrefs() { try { return JSON.parse(localStorage.getItem('ponytcg.duel') || '{}'); } catch (e) { return {}; } }
function saveDuelPrefs() {
  try { localStorage.setItem('ponytcg.duel', JSON.stringify({ mine: $('mydeck').value, opp: $('oppdeck').value, rules: document.querySelector('input[name=rules]:checked')?.value, first: $('first').value })); } catch (e) { /* private mode */ }
}
const RANDOM_DECK = { id: 'random', name: 'Random deck' };
// Where to frame each deck's picture: focus point (percent) and zoom. A built deck may carry its own `art`.
const STARTER_ART = { 'sd01-twilight': { x: 56, y: 60, zoom: 1.75 }, 'sd01-fluttershy': { x: 50, y: 46 }, 'sd01-pinkie': { x: 60, y: 46 }, 'sd01-applejack': { x: 60, y: 46 }, 'sd01-rainbow': { x: 50, y: 46 }, 'sd01-rarity': { x: 52, y: 50 } };
function deckArt(img, deck) {
  img.classList.toggle('back', deck.id === 'random');
  const f = deck.art || STARTER_ART[deck.id];
  if (f) { img.style.setProperty('--fx', f.x + '%'); img.style.setProperty('--fy', f.y + '%'); img.style.setProperty('--z', f.zoom || 1.6); }
  else for (const k of ['--fx', '--fy', '--z']) img.style.removeProperty(k);
  const c = deck.id === 'random' ? null : db.get(deck.mainCharacter);
  img.alt = c ? c.name : '';
  img.onerror = () => { img.onerror = null; img.src = faceCanvas(c).toDataURL(); };
  const pic = c && deck.cardArt && artFor(db, c.id, deck.cardArt[c.id]);   // the leader art chosen for this deck
  img.src = !c ? backCanvas().toDataURL() : pic && (CONFIG.useCardImages || pic.custom) ? pic.img : CONFIG.useCardImages && c.img ? c.img : faceCanvas(c).toDataURL();
}
const shortName = d => d.name.replace(/ starter deck$/i, '');
const deckLists = () => ({ mine: [RANDOM_DECK, ...myDecks()], opp: [RANDOM_DECK, ...allDecks()] });
let segPicked = null;   // only the option just clicked gets the little pop
function seg(el, items, value, onPick) {
  el.innerHTML = items.map(it => `<button role="radio" aria-checked="${it.id === value}" data-id="${esc(it.id)}"${segPicked === el.id + ':' + it.id ? ' class="pop"' : ''}${it.color ? ` style="--c:${it.color}"` : ''}>${esc(it.name)}</button>`).join('');
  el.onclick = e => { const b = e.target.closest('button'); if (!b) return; segPicked = el.id + ':' + b.dataset.id; onPick(b.dataset.id); segPicked = null; el.querySelector(`[data-id="${b.dataset.id}"]`)?.focus({ preventScroll: true }); };
}
function renderDuel(swapped) {
  const L = deckLists();
  const mine = L.mine.find(d => d.id === $('mydeck').value) || L.mine[0], opp = L.opp.find(d => d.id === $('oppdeck').value) || L.opp[0];
  if (mine) { deckArt($('dMine').querySelector('img'), mine); $('dMineName').textContent = shortName(mine); }
  deckArt($('dOpp').querySelector('img'), opp); $('dOppName').textContent = shortName(opp);
  for (const side of swapped || []) { const b = $(side); b.classList.remove('swap'); void b.offsetWidth; b.classList.add('swap'); }
  const lv = $('level').value || 'normal';
  seg($('dLevel'), LEVELS.map(l => ({ ...l, color: LEVEL_COLORS[l.id] })), lv, id => { $('level').value = id; Store.write('level', id, { silent: true }); renderDuel(); });
  $('dLevelBlurb').textContent = LEVELS.find(l => l.id === lv)?.blurb || '';
  const rules = document.querySelector('input[name=rules]:checked')?.value || 'v1.3';
  seg($('dRules'), Object.values(RULESETS).map(r => ({ id: r.id, name: r.name.replace(/^Rules\s*/, '').replace(/\.0$/, ''), color: '#e0679b' })), rules, id => { const r = document.querySelector(`input[name=rules][value="${id}"]`); if (r) r.checked = true; saveDuelPrefs(); renderDuel(); });
  $('dRulesBlurb').textContent = RULESETS[rules]?.blurb || '';
  renderMatBtn($('dMat'));
  seg($('dFirst'), [{ id: 'random', name: 'Random' }, { id: 'me', name: 'You' }, { id: 'opp', name: 'Computer' }].map(x => ({ ...x, color: '#e0a325' })), $('first').value, id => { $('first').value = id; saveDuelPrefs(); renderDuel(); });
}
function cycleDeck(side, step) {
  const L = deckLists(), list = side === 'mine' ? L.mine : L.opp, sel = side === 'mine' ? $('mydeck') : $('oppdeck');
  const i = Math.max(0, list.findIndex(d => d.id === sel.value));
  sel.value = list[(i + step + list.length) % list.length].id; saveDuelPrefs();
  renderDuel([side === 'mine' ? 'dMine' : 'dOpp']);
}
function showDuel() {
  if ($('home').hidden) showHome();
  hidePlay();
  $('home').classList.add('duel'); $('hDuel').hidden = false; document.body.dataset.screen = 'duel';
  $('home').querySelector('.side').inert = true; $('hDaily').inert = true;
  updateAcctLine(); renderDuel();
}
function hideDuel() {
  if (!$('home').classList.contains('duel')) return;
  closeDeckPicker(); $('home').classList.remove('duel'); $('hDuel').hidden = true;
  $('home').querySelector('.side').inert = false; $('hDaily').inert = false;
  if (!$('home').hidden) document.body.dataset.screen = 'home';
}
let pickerSide = null;
function openDeckPicker(side) {
  pickerSide = side;
  const sel = side === 'mine' ? $('mydeck') : side === 'on' ? $('onDeck') : $('oppdeck'), L = deckLists();
  const starters = decks.filter(d => L.mine.includes(d)), saved = L.mine.filter(d => !decks.includes(d));
  const tile = d => `<button class="dptile" data-id="${esc(d.id)}" aria-current="${d.id === sel.value}"><span class="art"><img alt=""></span><span class="n">${esc(shortName(d))}</span></button>`;
  $('dPickTitle').textContent = side === 'opp' ? "Choose the computer's deck" : 'Choose your deck';
  $('dPickGrid').innerHTML = (side !== 'on' ? tile(RANDOM_DECK) : '') +
    `<h4>Starter decks</h4>${starters.map(tile).join('')}` +
    (saved.length || side === 'mine' ? `<h4>Your decks</h4>${saved.map(tile).join('')}` : '') +
    (side !== 'opp' ? `<button class="dptile" data-id="__new"><span class="art new" aria-hidden="true">+</span><span class="n">Build a new deck</span></button>` : '');
  for (const b of $('dPickGrid').querySelectorAll('.dptile')) { const d = [RANDOM_DECK, ...L.mine].find(x => x.id === b.dataset.id); if (d) deckArt(b.querySelector('img'), d); }
  $('dPicker').hidden = false;
  ($('dPickGrid').querySelector('[aria-current=true]') || $('dPickGrid').querySelector('.dptile')).focus({ preventScroll: true });
}
function closeDeckPicker() { if ($('dPicker').hidden) return; $('dPicker').hidden = true; const b = $(pickerSide === 'opp' ? 'dOpp' : pickerSide === 'on' ? 'oDeck' : 'dMine'); b && b.focus({ preventScroll: true }); }
$('dPickGrid').onclick = e => {
  const b = e.target.closest('.dptile'); if (!b) return;
  if (b.dataset.id === '__new') { closeDeckPicker(); leaveHome(); openBuilder(); return; }
  if (pickerSide === 'on') { $('onDeck').value = b.dataset.id; $('mydeck').value = b.dataset.id; saveDuelPrefs(); closeDeckPicker(); renderLobby(true); return; }
  (pickerSide === 'mine' ? $('mydeck') : $('oppdeck')).value = b.dataset.id; saveDuelPrefs();
  closeDeckPicker(); renderDuel([pickerSide === 'mine' ? 'dMine' : 'dOpp']);
};
$('dPickClose').onclick = closeDeckPicker;
$('dPicker').onclick = e => { if (e.target === $('dPicker')) closeDeckPicker(); };
$('dMine').onclick = () => openDeckPicker('mine'); $('dOpp').onclick = () => openDeckPicker('opp');
$('dMinePrev').onclick = () => cycleDeck('mine', -1); $('dMineNext').onclick = () => cycleDeck('mine', 1);
$('dOppPrev').onclick = () => cycleDeck('opp', -1); $('dOppNext').onclick = () => cycleDeck('opp', 1);
$('dBack').onclick = () => { hideDuel(); showPlay(); };
$('dStart').onclick = () => startGame();


function startGame() {
  const pickRandom = (notId, list = allDecks()) => { const pool = list.filter(d => d.id !== notId); return pool[Math.floor(Math.random() * pool.length)] || list[0]; };
  const mine = myDecks().find(d => d.id === $('mydeck').value) || pickRandom(null, myDecks());
  let opp = allDecks().find(d => d.id === $('oppdeck').value);
  if (!opp) opp = pickRandom(mine.id);
  leaveHome(); $('menu').hidden = true;
  const rules = document.querySelector('input[name=rules]:checked').value;
  const f = $('first').value;
  level = $('level').value || 'normal'; Store.write('level', level, { silent: true });
  leaveNet();
  ME = 0; AI = 1;
  begin({ decks: [mine, opp], names: ['You', 'Computer'], rules, seed: randomSeed(), first: f === 'me' ? 0 : f === 'opp' ? 1 : null });
}

function begin({ decks: dk, names, rules, seed, first, replay = null }) {
  if (!replay) Stats.track(net ? 'duelOnline' : 'duelAI');
  overShown = false;
  $('builder').hidden = true; $('online').hidden = true; leaveHome();
  game = new Game({ db, decks: dk, names, rules, seed, first });
  glog = createLog({ me: ME, esc, imgOf: iid => cardImg(iid), backImg: backUrl });
  // learning from players' games (learn.js): you vs the computer, or two players online (counted once, by seat 0)
  Learn.start(game, { mode: net ? 'online' : 'ai', level, human: net ? -1 : ME, send: !net || ME === 0, me: ME });
  game.on(e => {
    if (e.type === 'prompt') Learn.onPrompt(game); else if (e.type === 'gameover') Learn.finish(game);
    glog.onEvent(game, e); logDirty();
    if (e.type === 'unscripted') toast(`${game.name(e.iid)}: this effect isn't scripted yet and was skipped.`);
    if (e.type === 'gameover') window.__lastResult = e;
  });
  $('log').innerHTML = ''; $('menu').hidden = true; document.body.dataset.screen = 'game';
  $('rulesTag').textContent = RULESETS[rules].name + (names[1] === 'Computer' ? ` · ${(LEVELS.find(l => l.id === level) || {}).name || ''} computer` : '');
  aiMat = { id: randomMatId(matPref()) }; const mine = matSpec(), theirs = rivalMat();
  board.setMats(mine, theirs); board.attach(game, ME);
  addLog($('rulesTag').textContent);
  if (net) { try { net.ch.send({ t: 'mat', mat: mine }); } catch (e) { /* the picture stays local */ } }
  Chat.setOnline(!!net, game.P(AI).name, m => net && net.ch.send(m));
  // a custom leader picture goes to the rival too (they can hide it with the rival playmat switch)
  // each deck's art choices go on that deck's own cards (the table itself shows original art)
  useArtSet(db, null); iidArt.clear();
  const artOf = i => { const d = dk[i]; if (!d || (net && i !== ME)) return {}; const saved = Decks.loadSaved().find(x => x.id === d.id); return (saved && saved.cardArt) || d.cardArt || {}; };
  if (net) { const mc = dk[ME] && dk[ME].mainCharacter, pic = mc && artFor(db, mc, artOf(ME)[mc]), la = pic && pic.custom ? pic.img : null; if (la) { try { net.ch.send({ t: 'leaderArt', url: la }); } catch (e) { /* stays local */ } } }
  applyRivalLeaderArt();
  window.__dbg = { game, board, cardImg, ask: askHuman, get pending() { return pending; }, get net() { return net; } };
  game.start();   // the cards exist from here on
  for (const i of [0, 1]) { const a = artOf(i); if (!Object.keys(a).length) continue; for (const c of Object.values(game.s.cards)) if (c.owner === i && a[c.id]) { const pic = artFor(db, c.id, a[c.id]); if (pic) { iidArt.set(c.iid, pic.img); board.setIidArt(c.iid, pic.img); } } }
  if (replay) {
    // A game saved by an earlier version may not replay to the end (a rules fix can add or change a step):
    // keep everything up to the last move that still fits and carry on from there.
    let done = 0; try { for (const { player, action } of replay) { game.submit(player, action); done++; } } catch (e) { if (done < replay.length) setTimeout(() => toast('This game was saved before an update. It picks up from the last move that still fits.'), 600); }
    game.events.splice(0); board.syncAll(0);
  }
  $('concedeBtn').hidden = !net;
  run();
}

/* ---------- match loop ---------- */
async function run() {
  const g = game;
  while (g === game) {
    const ev = g.events.splice(0);
    if (ev.length) await board.play(ev);
    if (g !== game) return;   // left the game while the last moves were playing out
    refreshTop();
    if (g.s.winner != null) { showOver(); return; }
    const pr = g.prompt; if (!pr) return;
    if (pr.player === AI) {
      if (net) {
        setBar(`<span class="muted wait">Waiting for ${esc(g.P(AI).name)}…</span>`);
        const m = await nextRemote(); if (g !== game || !m) return;
        try { g.submit(AI, m.action); } catch (err) { desync('Your opponent sent a move this game can\'t accept (' + err.message + ').'); return; }
        if (m.h && m.h !== Net.stateHash(g)) desync('The two copies of the game no longer match.');
        continue;
      }
      setBar(`<span class="muted wait">Opponent is thinking…</span>`); await wait(level === 'expert' || level === 'hard' ? 60 : 280); if (g !== game) return;
      // Hard and Expert look ahead (search.js); Easy and Normal use rules of thumb. The level must be passed on:
      // without it every level played as Normal.
      if (level === 'expert' || level === 'hard') { const act = await chooseActionSearch(g, pr, level); if (g !== game) return; g.submit(AI, act); continue; }
      g.submit(AI, chooseAction(g, pr, level)); continue;
    }
    const act = autoplay ? (await wait(250), chooseAction(g, pr)) : await askHuman(pr);
    if (g !== game) return;
    if (!autoplay) Learn.onChoice(g, pr, act);   // how you chose (learn.js)
    try { g.submit(ME, act); if (net) net.ch.send({ t: 'act', player: ME, action: act, h: Net.stateHash(g), n: g.log.length }); } catch (err) { toast(err.message); }
  }
}

function askHuman(pr) {
  return new Promise(res => {
    pending = pr; pending.resolve = a => { pending = null; picks.clear(); board.pinTray(null); board.setHighlights([]); closePop(); closePicker(); $('choice').hidden = true; setBar(''); res(a); };
    if (pr.kind !== 'boost' && (boost.locked || board.staged.size)) { boost.locked = false; boost.queue = []; const st = [...board.staged]; board.staged.clear(); st.forEach(x => board.place(x, 200)); }
    renderPrompt(pr);
  });
}
// Picks are kept as card ids; options can have other keys (a Plan's is 'plan2'), so map them on the way out
const answer = a => {
  if (!pending) return;
  if (a && a.keys) a = { ...a, keys: a.keys.map(k => pending.options.some(o => o.key === k) ? k : (pending.options.find(o => o.iid === k) || {}).key ?? k) };
  pending.resolve(a);
};

/* ---------- prompts ---------- */
function btn(label, key, cls = '') { return `<button data-key="${esc(key)}" class="${cls}">${esc(label)}</button>`; }

function renderPrompt(pr) {
  endPeek(false);
  board.setHighlights([]);
  const P = game.P(ME);
  if (pr.kind === 'mulligan') {
    openPicker('Your opening hand', P.hand, { readOnly: true, buttons: btn('Keep', 'keep', 'go') + btn('Mulligan', 'mulligan', 'alt') });
    setBar(`<b>Keep this hand?</b> You can mulligan once.`);
    return;
  }
  if (pr.kind === 'main' || pr.kind === 'leap') {
    const end = pr.options.find(o => o.type === 'end');
    const playable = new Map();
    for (const o of pr.options) if (o.iid && o.type !== 'end') playable.set(o.iid, o.type === 'act' || o.type === 'itemact' ? 0x9dffb0 : 0xffe08a);
    board.setHighlights(playable);
    setBar(`<b>${pr.kind === 'leap' ? 'Leap' : 'Main phase'}</b><span class="muted">Harmony ${game.harmony(ME)} · drag a card onto a lane to play it (events anywhere, items onto a character)</span>${btn(end.label, end.key, 'go')}`);
    return;
  }
  if (pr.kind === 'boost') {
    // after Confirm, the flipped scenes are boosted one by one, then the step ends
    if (boost.locked) {
      const next = boost.queue.find(x => pr.options.some(o => o.iid === x));
      boost.queue = boost.queue.filter(x => x !== next);
      setTimeout(() => { if (pending === pr) answer({ key: next ? 'boost:' + next : 'done' }); }, next ? 250 : 0);
      if (!next) { boost.locked = false; board.staged.clear(); }
      return;
    }
    if (isPhone()) { openBoostSheet(pr); return; }
    renderBoostBar(pr);
    return;
  }
  // anything about Plans gets its own window laid out by story stage
  if ((pr.kind === 'target' || pr.kind === 'discard') && pr.options.length && pr.options.every(o => o.iid && game.zoneOf(o.iid) === 'plan')) { openPlans(pr); return; }
  if (pr.show && [].concat(pr.show).every(x => game.s.cards[x] && game.zoneOf(x) === 'plan')) { openPlans(pr, [].concat(pr.show)); return; }
  if (pr.kind === 'target' || pr.kind === 'discard') {
    const onBoard = pr.options.every(o => ['adventure', 'scenes', 'item', 'plan'].includes(game.zoneOf(o.iid)));
    if (onBoard && !pr.revealed) {
      board.setHighlights(new Map(pr.options.map(o => [o.iid, 0xff9ad5])));
      const sc = pr.options.filter(o => game.zoneOf(o.iid) === 'scenes');   // choosing scenes: lay them out big so you can read them
      if (sc.length && sc.length === pr.options.length) { if (isPhone()) { board.setHighlights([]); openPicker(pr.title, game.P(game.C(sc[0].iid).owner).scenes, { multi: true, pr }); setBar(`<b>${esc(pr.title)}</b>`); return; } board.pinTray(game.C(sc[0].iid).owner === ME ? 'me' : 'opp'); }
      updateTargetBar(pr);
    } else {
      openPicker(pr.title, pr.revealed || pr.options.map(o => o.iid), { multi: true, pr });
      setBar(`<b>${esc(pr.title)}</b>${pr.src ? `<span class="muted">${esc(game.name(pr.src))}</span>` : ''}`);
    }
    return;
  }
  if (pr.kind === 'presents') { openTokenPicker(pr, true); return; }
  if (pr.options.some(o => o.token)) { openTokenPicker(pr, false); return; }
  if (pr.options.some(o => o.text) && !pr.show) { openChoice(pr); return; }
  if (pr.show) { openPicker(pr.title, [].concat(pr.show), { readOnly: true, buttons: pr.options.map(o => btn(o.label, o.key, 'go')).join('') }); setBar(`<b>${esc(pr.title)}</b>`); return; }
  // action, lane and anything else: plain buttons
  setBar(`<b>${esc(pr.title)}</b>${pr.options.map(o => btn(o.label, o.key, o.key === 'promote' ? 'go' : '')).join('')}`);
}

function renderMultiBar(pr) {
  const chosen = new Set();
  const draw = () => setBar(`<b>${esc(pr.title)}</b>${pr.options.map(o => `<button data-tog="${esc(o.key)}" class="${chosen.has(o.key) ? 'go' : 'alt'}">${esc(o.label)}</button>`).join('')}<button data-key="__multi" class="go">${chosen.size ? `Open ${chosen.size}` : 'Skip'}</button>`);
  draw();
  pending.multiBar = { chosen, draw };
}

// Choices between Treat / Present tokens: the token cards themselves, big in the middle of the screen.
// One pick answers straight away; "presents" (open any of them) toggles cards and confirms.
function tokenCardId(kind) { if (kind === 'treat' || kind === 'Treat') return 'TK01'; for (const [id, d] of db) if (d.type === 'token' && d.name === `${kind}'s Present`) return id; return null; }
function openTokenPicker(pr, multi) {
  const el = $('choice'), chosen = new Set();
  const card = o => { const id = tokenCardId(o.token || o.kind), d = id && db.get(id); const src = d ? (CONFIG.useCardImages && d.img ? d.img : faceCanvas(d).toDataURL()) : '';
    return `<button class="tkopt" data-key="${esc(o.key)}" aria-pressed="false">${src ? `<img alt="" data-fid="${esc(id)}" src="${esc(src)}">` : ''}<b>${esc(o.kind ? `${o.kind}'s Present` : o.label)}</b>${o.iid != null && multi ? `<small>on ${esc(game.name(o.iid))}</small>` : ''}</button>`; };
  const tok = pr.options.filter(o => o.token || o.kind), plain = pr.options.filter(o => !(o.token || o.kind));
  el.innerHTML = `<div class="sheet tksheet"><h2>${esc(pr.title)}</h2>${pr.src != null ? `<p class="muted">${esc(game.name(pr.src))}</p>` : ''}<div class="tkrow">${tok.map(card).join('')}</div>
    <div class="row">${plain.map(o => btn(o.label, o.key, '')).join('')}${multi ? `<button class="go" data-done="1">${'Skip'}</button>` : ''}</div></div>`;
  el.hidden = false;
  for (const im of el.querySelectorAll('img[data-fid]')) im.onerror = () => { im.onerror = null; im.src = faceCanvas(db.get(im.dataset.fid)).toDataURL(); };
  const done = el.querySelector('[data-done]');
  el.onclick = e => {
    if (!pending) return;
    if (e.target.closest('[data-done]')) { el.hidden = true; answer({ keys: [...chosen] }); return; }
    const b = e.target.closest('[data-key]'); if (!b) return;
    if (!multi || !b.classList.contains('tkopt')) { el.hidden = true; answer({ key: b.dataset.key }); return; }
    const k = b.dataset.key; chosen.has(k) ? chosen.delete(k) : chosen.add(k); b.setAttribute('aria-pressed', chosen.has(k));
    done.textContent = chosen.size ? `Open ${chosen.size}` : 'Skip';
  };
}
function openChoice(pr) {
  const el = $('choice');
  el.innerHTML = `<div class="sheet small"><h2>${esc(pr.title)}</h2>${pr.options.map(o => `<button class="opt2 go" data-key="${esc(o.key)}">${esc(o.label)}${o.text ? `<small>${esc(o.text)}</small>` : ''}</button>`).join('')}</div>`;
  el.hidden = false;
  el.onclick = e => { const b = e.target.closest('[data-key]'); if (b && pending) { el.hidden = true; answer({ key: b.dataset.key }); } };
}

function updateTargetBar(pr) {
  const n = picks.size, ok = n >= pr.min && n <= pr.max;
  const hint = pr.max > 1 ? `Click cards to choose them, then Confirm` : 'Click a card to choose it';
  setBar(`<b>${esc(pr.title)}</b><span class="muted">${pr.src ? esc(game.name(pr.src)) + ' · ' : ''}${pr.max > 1 ? `${n} of ${pr.min === pr.max ? pr.max : `${pr.min}–${pr.max}`} chosen · ` : ''}${hint}</span>${pr.max > 1 || pr.min === 0 ? btn(pr.min === 0 && !n ? 'Choose none' : 'Confirm', 'confirm', ok ? 'go' : 'go off') : ''}`);
}

function setBar(html) { $('bar').innerHTML = html; $('bar').hidden = !html; }

$('bar').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !pending) return;
  if (b.dataset.tog && pending.multiBar) { const c = pending.multiBar.chosen; c.has(b.dataset.tog) ? c.delete(b.dataset.tog) : c.add(b.dataset.tog); pending.multiBar.draw(); return; }
  const k = b.dataset.key;
  if (k === 'boostgo' && pending.kind === 'boost') { confirmBoost(); return; }
  if (k === '__multi' && pending.multiBar) { answer({ keys: [...pending.multiBar.chosen] }); return; }
  if (k === 'confirm') { if (picks.size >= pending.min && picks.size <= pending.max) answer({ keys: [...picks] }); return; }
  if (pending.options.some(o => o.key === k)) answer({ key: k });
});

/* ---------- board input ---------- */
// Clicking a card: if the click can do something right now (play it, use it, choose it), a small
// popup asks what to do; otherwise its details open straight away.
function onCard(iid) {
  if (peeking) {   // looking at the board during a choice: clicks only show things, they never answer the choice
    const C = game.C(iid), z = game.zoneOf(iid);
    if (game.P(C.owner).story.includes(iid) || z === 'plan') openStory(C.owner); else if (z === 'retired') openPile(C.owner); else showInfo(iid);
    return;
  }
  closePop();
  const inPile = game && game.zoneOf(iid) === 'retired';
  if (inPile && !(pending && pending.options && pending.options.some(o => o.iid === iid))) { openPile(game.C(iid).owner); return; }
  if (isPhone() && game.zoneOf(iid) === 'scenes' && !(pending && pending.options && pending.options.some(o => o.iid === iid))) { openScenes(game.C(iid).owner); return; }
  // a story card or a Plan opens the Story & Plans window, unless the click is choosing it
  const sz = game.zoneOf(iid), isStory = game.P(game.C(iid).owner).story.includes(iid);
  if ((isStory || sz === 'plan') && !(pending && pending.options && pending.options.some(o => o.iid === iid))) { openStory(game.C(iid).owner); return; }
  if (!pending) { showInfo(iid); return; }
  const pr = pending;
  if (pr.kind === 'main' || pr.kind === 'leap') {
    // cards in your hand are played by dragging; a click only shows them
    if (game.zoneOf(iid) === 'hand') { showInfo(iid); return; }
    const opts = pr.options.filter(o => o.iid === iid && o.type !== 'end');
    if (!opts.length) { const why = whyNoAbility(iid); if (why) toast(why); showInfo(iid); return; }
    openPop(iid, opts);
    return;
  }
  if (pr.kind === 'boost') { if (pr.options.some(x => x.iid === iid)) toggleBoost(iid); else if (!board.staged.has(iid)) { const why = whyNoAbility(iid, true); if (why) toast(why); showInfo(iid); } return; }
  // one click picks or unpicks; Confirm in the bar sends them (a single pick goes straight away)
  if ((pr.kind === 'target' || pr.kind === 'discard') && pr.options.some(o => o.iid === iid)) { togglePick(iid); return; }
  showInfo(iid);
}
// Tapping one of your characters whose ability can't be used right now: say why, instead of just showing the card
function whyNoAbility(iid, inContact = false) {
  if (!game || game.C(iid).owner !== ME || game.zoneOf(iid) !== 'adventure') return null;
  const abs = game.abilities(iid).filter(a => a.trigger === 'activated' && a.prog);
  if (!abs.length) return null;
  const nm = game.name(iid);
  if (inContact) return `${nm}'s ability can only be used in your main phase, not during contacts.`;
  for (const ab of abs) {
    if (ab.pay && ab.pay.tap && game.C(iid).tapped) return `${nm} is tapped, so its ability can't be used again until it untaps at the start of your next turn.`;
    if (!game.canPayCost(iid, ab.pay)) return `You can't pay the cost of ${nm}'s ability right now${ab.cost ? ` (${ab.cost})` : ''}.`;
    const req = ab.prog[0] && ab.prog[0].op === 'require' && !game.cond(ab.prog[0].cond, { p: ME, src: iid });
    if (req) { const m = (ab.text || '').match(/Only use (?:when|if)[^.]*\./i); return `${nm}'s ability can't be used right now. ${m ? m[0] : 'Its condition is not met.'}`; }
  }
  return null;
}
function togglePick(iid) {
  const pr = pending; if (!pr) return;
  const on = !picks.has(iid);
  if (on && picks.size >= pr.max) { if (pr.max === 1) { board.toggleSelected([...picks][0], false); picks.clear(); } else { toast(`You can choose up to ${pr.max}.`); return; } }
  if (on) picks.add(iid); else picks.delete(iid);
  board.toggleSelected(iid, on); updateTargetBar(pr);
  if (pr.max === 1 && pr.min === 1 && picks.size === 1) answer({ keys: [...picks] });
}

function onSlot(owner, lane) {
  if (!pending || pending.kind !== 'main' || !board.handSel) return;
  const x = board.handSel, P = game.P(ME);
  const o = pending.options.find(o2 => o2.iid === x && o2.slot === lane && ['play', 'replace', 'adorn'].includes(o2.type) && owner === ME);
  if (o) { board.selectHand(null); answer({ key: o.key }); }
  else if (P.slots[lane] == null && game.D(x).type === 'character') toast(`Not enough harmony for ${game.name(x)}.`);
}

function onDrop(iid, lane) {
  if (!pending || (pending.kind !== 'main' && pending.kind !== 'leap')) return false;
  const opts = pending.options.filter(o => o.iid === iid);
  const o = (lane != null && opts.find(o2 => o2.slot === lane && ['play', 'replace', 'adorn'].includes(o2.type))) || opts.find(o2 => o2.type === 'event');
  if (!o) {
    const d = game.D(iid);
    toast(!opts.length ? (game.cost(iid) > game.harmony(ME) ? `${game.name(iid)} needs ${game.cost(iid)} Harmony (you have ${game.harmony(ME)}).` : `You can't play ${game.name(iid)} right now.`)
      : d.type === 'item' ? 'Drop it on one of your characters.' : lane == null ? 'Drop it on one of your lanes.' : 'Drop it on a different lane.');
    return false;
  }
  board.handSel = null; answer({ key: o.key }); return true;
}

/* ---------- Inspiration Boost: tap scenes to flip them, tap again to flip back, Confirm locks them in ---------- */
const boost = { queue: [], locked: false };
function renderBoostBar(pr) {
  const c = game.s.contact, mine = pr.contactChar, theirs = mine === c.a ? c.b : c.a, n = board.staged.size;
  board.setHighlights(new Map(pr.options.filter(o => o.iid && !board.staged.has(o.iid)).map(o => [o.iid, 0x9dffb0])));
  setBar(`<b>Inspiration Boost</b><span class="muted">${esc(game.name(mine))} ${game.insp(mine)} vs ${esc(game.name(theirs))} ${game.insp(theirs)} · tap glowing scenes to flip them, tap again to flip back</span>${btn(n ? `Confirm ${n} boost${n > 1 ? 's' : ''}` : 'No boosts', 'boostgo', 'go')}`);
}
// Phones: the boostable scenes big in a window, each with its boost text; tap to flip, then confirm
function openBoostSheet(pr) {
  const el = $('choice'), c = game.s.contact, mine = pr.contactChar, theirs = mine === c.a ? c.b : c.a;
  const opts = pr.options.filter(o => o.iid);
  const draw = () => {
    const n = board.staged.size;
    el.innerHTML = `<div class="sheet bsheet"><h2>Inspiration Boost</h2><p class="bvs"><b>${esc(game.name(mine))} ${game.insp(mine)}</b> vs ${esc(game.name(theirs))} ${game.insp(theirs)}</p>
      <div class="bopts">${opts.map(o => `<button class="bopt" data-b="${o.iid}" aria-pressed="${board.staged.has(o.iid)}"><img alt="" data-fid="${esc(game.D(o.iid).id)}" src="${cardImg(o.iid)}"><span><b>${esc(game.name(o.iid))}</b>${richText(game.D(o.iid).boost || '')}</span><em>${board.staged.has(o.iid) ? 'Flipping ✓' : 'Tap to flip'}</em></button>`).join('')}</div>
      <div class="row"><button class="go" data-bgo="1">${n ? `Confirm ${n} boost${n > 1 ? 's' : ''}` : 'No boosts'}</button></div></div>`;
  };
  draw(); el.hidden = false;
  el.onclick = e => {
    if (!pending || pending !== pr) return;
    const b = e.target.closest('[data-b]'); if (b) { const iid = b.dataset.b; board.staged.has(iid) ? board.staged.delete(iid) : board.staged.add(iid); sfx.flip?.(); board.place(iid, 220); draw(); return; }
    if (e.target.closest('[data-bgo]')) { el.hidden = true; confirmBoost(); }
  };
}
// Phones: one player's scenes, big, with what each can do right now
function openScenes(owner) {
  const P = game.P(owner), el = $('pile'), ready = P.scenes.filter(x => !game.C(x).tapped).length;
  const boost = P.scenes.filter(x => { const c = game.C(x); return c.faceUp && game.D(x).boost && c.noBoostTurn !== game.s.turn; }).length;
  el.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Scenes"><h2>${owner === ME ? 'Your' : `${esc(P.name)}'s`} scenes <small>${ready} of ${P.scenes.length} untapped · ${boost} can boost</small></h2>
    ${P.scenes.length ? `<div class="cards">${P.scenes.map(x => `<button class="pc" data-iid="${x}"><img alt="" data-fid="${esc(game.D(x).id)}" src="${seenImg(x)}"><i class="stag ${sceneTag(x)[1]}">${sceneTag(x)[0]}</i></button>`).join('')}</div>` : '<p class="muted">No scenes yet.</p>'}
    <div class="row"><button class="alt" data-a="other">${owner === ME ? "Rival's" : 'Your'} scenes</button><button class="go" data-a="close">Close</button></div></div>`;
  el.hidden = false;
  el.onclick = e => { const b = e.target.closest('button'); if (e.target === el || (b && b.dataset.a === 'close')) { el.hidden = true; return; } if (b && b.dataset.a === 'other') { openScenes(owner === ME ? AI : ME); return; } if (b && b.dataset.iid) showInfo(b.dataset.iid); };
}
function toggleBoost(iid) {
  if (board.staged.has(iid)) { board.staged.delete(iid); sfx.flip?.(); } else { board.staged.add(iid); sfx.flip?.(); }
  board.place(iid, 220); renderBoostBar(pending);
}
function confirmBoost() {
  const order = pending.options.filter(o => o.iid && board.staged.has(o.iid)).map(o => o.iid);
  if (!order.length) { board.staged.clear(); answer({ key: 'done' }); return; }
  boost.queue = order.slice(1); boost.locked = true;
  answer({ key: 'boost:' + order[0] });
}

/* ---------- small popover menu next to a card ---------- */
function openPop(iid, opts) {
  const pop = $('pop');
  const why = !opts.length && game.zoneOf(iid) === 'hand' ? `<p class="muted">${game.cost(iid) > game.harmony(ME) ? `Needs ${game.cost(iid)} harmony (you have ${game.harmony(ME)}).` : 'No legal way to play this now.'}</p>` : '';
  pop.innerHTML = `<h3>${esc(game.name(iid))}</h3>${why}${opts.map(o => btn(o.label, o.key, 'go')).join('')}${btn('Card details', 'info:' + iid, 'alt')}`;
  hideInfo();
  pop.hidden = false;
}
function closePop() { $('pop').hidden = true; }
$('pop').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const k = b.dataset.key;
  if (k.startsWith('info:')) { showInfo(k.slice(5)); closePop(); return; }
  if (k.startsWith('pick:')) { closePop(); togglePick(k.slice(5)); return; }
  if (pending && pending.options.some(o => o.key === k)) { board.selectHand(null); answer({ key: k }); }
});

/* ---------- card picker (hand, revealed cards, retirement area) ---------- */
const iidArt = new Map();   // this game's cards with art chosen in their deck
const isPhone = () => matchMedia('(max-width: 760px), (max-height: 520px)').matches || !!(board && board.portrait);
// what a card looks like to you: the rival's face-down scenes (and other hidden cards) show their back
function seenImg(iid) { const c = game.C(iid), z = game.zoneOf(iid); return c.owner !== ME && ((z === 'scenes' && !c.faceUp) || z === 'hand' || z === 'plan') ? backCanvas().toDataURL() : cardImg(iid); }
function sceneTag(iid) { const c = game.C(iid), d = game.D(iid), boost = c.faceUp && d.boost && c.noBoostTurn !== game.s.turn;
  if (!c.faceUp) return c.owner === ME ? ['Face-down', 'fd'] : ['Face-down', 'fd'];
  return c.tapped ? [boost ? 'Tapped · Boost' : 'Tapped', 'tp'] : [boost ? 'Ready · Boost' : 'Ready', 'ok']; }
function cardImg(iid) { const d = game.D(iid), a = iidArt.get(iid); if (a && (CONFIG.useCardImages || /^data:/.test(a))) return a; return CONFIG.useCardImages && d.img ? d.img : faceCanvas(d).toDataURL(); }
// a card picture that can't load falls back to the drawn face
document.addEventListener('error', e => { const im = e.target; if (im && im.tagName === 'IMG' && im.dataset.fid && !im.dataset.fell) { im.dataset.fell = 1; const d = db.get(im.dataset.fid); if (d) im.src = faceCanvas(d).toDataURL(); } }, true);
function openPicker(title, iids, { readOnly = false, multi = false, pr = null, buttons = '' } = {}) {
  const el = $('picker');
  const choosable = pr ? new Set(pr.options.map(o => o.iid)) : new Set();
  el.innerHTML = `<div class="sheet"><h2>${esc(title)}</h2><div class="cards">${iids.map(x => `<button class="pc ${!readOnly && !choosable.has(x) ? 'dim' : ''}" data-iid="${x}" ${readOnly || !choosable.has(x) ? 'tabindex="-1"' : ''}><img alt="${esc(game.name(x))}" data-fid="${esc(game.D(x).id)}" class="${game.D(x).type === 'story' ? 'wide' : ''}" src="${seenImg(x)}">${game.zoneOf(x) === 'scenes' ? `<i class="stag ${sceneTag(x)[1]}">${sceneTag(x)[0]}</i>` : ''}</button>`).join('')}</div>
    <div class="row">${buttons}${multi ? btn('Confirm', 'confirm', 'go') : ''}</div><p class="muted" id="pickcount"></p></div>`;
  el.hidden = false;
  const update = () => { if (pr) { $('pickcount').textContent = `${picks.size} of ${pr.min === pr.max ? pr.max : `${pr.min}–${pr.max}`} chosen`; el.querySelector('[data-key=confirm]').disabled = !(picks.size >= pr.min && picks.size <= pr.max); } };
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.key === 'confirm') { if (pr && picks.size >= pr.min && picks.size <= pr.max) answer({ keys: [...picks] }); return; }
    if (b.dataset.key && pending && pending.options.some(o => o.key === b.dataset.key)) { answer({ key: b.dataset.key }); return; }
    const iid = b.dataset.iid; if (!iid) return;
    if (readOnly || !choosable.has(iid)) { showInfo(iid); return; }
    if (picks.has(iid)) picks.delete(iid); else { if (picks.size >= pr.max) { if (pr.max === 1) { picks.clear(); el.querySelectorAll('.pc.on').forEach(n => n.classList.remove('on')); } else return; } picks.add(iid); }
    b.classList.toggle('on', picks.has(iid)); update();
  };
  update();
}
// A retirement area, newest card first. Any card opens its details; this window stays open behind them.
function openPile(owner) {
  if (!game) return;
  const P = game.P(owner), ids = P.retired.slice().reverse(), el = $('pile');
  el.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Retirement area"><h2>${owner === ME ? 'Your' : `${esc(P.name)}'s`} retirement area <small>${ids.length} card${ids.length === 1 ? '' : 's'}</small></h2>
    ${ids.length ? `<div class="cards">${ids.map(x => `<button class="pc" data-iid="${x}"><img alt="${esc(game.name(x))}" data-fid="${esc(game.D(x).id)}" src="${cardImg(x)}"></button>`).join('')}</div>` : '<p class="muted">Nothing here yet.</p>'}
    <div class="row"><button class="alt" data-a="other">${owner === ME ? "Rival's" : 'Your'} retirement area</button><button class="go" data-a="close">Close</button></div></div>`;
  el.hidden = false;
  for (const im of el.querySelectorAll('img[data-fid]')) im.onerror = () => { im.onerror = null; im.src = faceCanvas(db.get(im.dataset.fid)).toDataURL(); };
  el.onclick = e => {
    const b = e.target.closest('button');
    if (e.target === el || (b && b.dataset.a === 'close')) { el.hidden = true; return; }
    if (b && b.dataset.a === 'other') { openPile(owner === ME ? AI : ME); return; }
    if (b && b.dataset.iid) showInfo(b.dataset.iid);
  };
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('pile').hidden && $('info').hidden) $('pile').hidden = true; });
// Plans, laid out under their story stages. Choosing: click Plans (they turn pink and get numbered),
// then the button. Looking: the Plans the effect lets you see are face-up, the others stay hidden.
function openPlans(pr, shown = null) {
  const first = shown ? shown[0] : pr.options[0].iid, owner = game.C(first).owner, P = game.P(owner), el = $('picker');
  const choosable = new Map(shown ? [] : pr.options.map(o => [o.iid, o]));
  const src = pr.src && game.s.cards[pr.src] ? game.name(pr.src) : '';
  const need = shown ? 0 : pr.max, min = shown ? 0 : pr.min;
  const what = shown ? (pr.options.some(o => o.key === 'swap') ? 'You may switch these two Plans.' : 'Only you can see these.')
    : need > 1 ? `Click ${need === min ? need : `up to ${need}`} Plans, then confirm.` : 'Click a Plan.';
  const verb = /reveal/i.test(pr.title) ? 'Reveal' : /retirement/i.test(pr.title) ? 'Retire' : /look/i.test(pr.title) ? 'Look' : 'Confirm';
  const draw = () => {
    const order = [...picks];
    el.innerHTML = `<div class="sheet plansheet" role="dialog" aria-modal="true"><h2>${esc(pr.title)}</h2>
      <p class="muted">${src ? `${esc(src)} · ` : ''}${owner === ME ? 'Your' : `${esc(P.name)}'s`} Plans · ${esc(what)}</p>
      <div class="planrow">${[0, 1, 2, 3].map(k => { const x = P.plans[k];
        const stageTag = `<span class="pst">Stage ${['I', 'II', 'III', 'IV'][k]}${P.stage === k ? ' · your story is here' : ''}</span>`;
        if (!x) return `<div class="pslot empty">${stageTag}<div class="pcard none">No Plan</div></div>`;
        const can = choosable.has(x), on = picks.has(x), face = shown && shown.includes(x);
        return `<div class="pslot ${can ? 'can' : ''} ${on ? 'on' : ''} ${!can && !face ? 'dim' : ''}">${stageTag}<button class="pcard" data-iid="${x}" ${can || face ? '' : 'tabindex="-1"'}><img alt="${face ? esc(game.name(x)) : 'Face-down Plan'}" ${face ? `data-fid="${esc(game.D(x).id)}"` : ''} src="${face ? cardImg(x) : backCanvas().toDataURL()}">${on ? `<i class="pnum">${need > 1 ? order.indexOf(x) + 1 : '✓'}</i>` : ''}</button></div>`; }).join('')}</div>
      ${shown && pr.options.some(o => o.key === 'swap') ? `<p class="pswap">Stage ${['I', 'II', 'III', 'IV'][P.plans.indexOf(shown[0])]} ⇄ Stage ${['I', 'II', 'III', 'IV'][P.plans.indexOf(shown[1])]}</p>` : ''}
      <div class="row">${shown ? pr.options.map(o => btn(o.label, o.key, o.key === 'keep' ? 'alt' : 'go')).join('') : btn(need > 1 ? `${verb} ${picks.size} of ${need}` : verb, 'confirm', picks.size >= min && picks.size <= need ? 'go' : 'go off')}</div></div>`;
    el.hidden = false;
    for (const im of el.querySelectorAll('img[data-fid]')) im.onerror = () => { im.onerror = null; im.src = faceCanvas(db.get(im.dataset.fid)).toDataURL(); };
  };
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b || !pending) return;
    if (b.dataset.key === 'confirm') { if (picks.size >= min && picks.size <= need && picks.size) answer({ keys: [...picks] }); return; }
    if (b.dataset.key) { answer({ key: b.dataset.key }); return; }
    const x = b.dataset.iid; if (!x) return;
    if (shown) { if (shown.includes(x)) showInfo(x); return; }
    if (!choosable.has(x)) return;
    if (picks.has(x)) picks.delete(x); else { if (picks.size >= need) { if (need === 1) picks.clear(); else return; } picks.add(x); }
    if (need === 1 && min === 1 && picks.size === 1 && !/reveal|retirement/i.test(pr.title)) { draw(); setTimeout(() => pending && answer({ keys: [...picks] }), 180); return; }
    draw();
  };
  draw();
  setBar(`<b>${esc(pr.title)}</b>${src ? `<span class="muted">${esc(src)}</span>` : ''}`);
}
// Both stories side by side by stage, readable, with each stage's Plan and where each story stands
function openStory(focus = ME) {
  if (!game) return;
  const el = $('pile'), R = ['I', 'II', 'III', 'IV'];
  const row = owner => { const P = game.P(owner);
    return `<section class="strow ${owner === ME ? 'me' : 'opp'}"><h3>${owner === ME ? 'Your story' : `${esc(P.name)}'s story`} <small>${P.stage >= 0 ? `at stage ${R[P.stage]} of IV` : 'not started'}${P.plans.filter(Boolean).length ? ` · ${P.plans.filter(Boolean).length} Plan${P.plans.filter(Boolean).length > 1 ? 's' : ''}` : ''}</small></h3>
      <div class="stgrid">${[0, 1, 2, 3].map(k => { const st = P.story[k], pl = P.plans[k], done = P.stage >= k, here = P.stage === k, next = P.stage + 1 === k;
        return `<div class="stcol ${done ? 'done' : ''} ${here ? 'here' : ''}"><span class="stlab">Stage ${R[k]}${here ? ' · here' : next ? ' · next' : ''}</span>
          ${st ? `<button class="stcard" data-iid="${st}"><img alt="${esc(game.name(st))}" data-fid="${esc(game.D(st).id)}" src="${cardImg(st)}"></button>` : '<div class="stcard none"></div>'}
          <div class="stplan">${pl ? `<img alt="Face-down Plan" src="${backCanvas().toDataURL()}"><span>Plan${next ? ' (blocks the next promote)' : ''}</span>` : '<span class="muted">No Plan</span>'}</div></div>`; }).join('')}</div></section>`; };
  el.innerHTML = `<div class="sheet storysheet" role="dialog" aria-modal="true" aria-label="Story and Plans"><h2>Story &amp; Plans</h2>
    ${row(focus === ME ? AI : ME)}${row(focus === ME ? ME : AI)}
    <p class="muted">Click a story card to read it. Plans stay face-down; effects that let you look at them open their own window.</p>
    <div class="row"><button class="go" data-a="close">Close</button></div></div>`;
  el.hidden = false;
  for (const im of el.querySelectorAll('img[data-fid]')) im.onerror = () => { im.onerror = null; im.src = faceCanvas(db.get(im.dataset.fid)).toDataURL(); };
  el.onclick = e => { const b = e.target.closest('button'); if (e.target === el || (b && b.dataset.a === 'close')) { el.hidden = true; return; } if (b && b.dataset.iid) showInfo(b.dataset.iid); };
}
function closePicker() { $('picker').hidden = true; $('picker').innerHTML = ''; }

/* ---------- card details: a window in the middle, card big on the left, text on the right ---------- */
let infoPinned = false, infoIid = null;
function showInfo(iid, hover = false) {
  if (hover || !game) return;
  const c = game.C(iid), d = game.D(iid), zone = game.zoneOf(iid);
  const hidden = (c.owner !== ME && zone === 'hand') || zone === 'plan' || zone === 'main' || zone === 'sceneDeck' || (zone === 'scenes' && !c.faceUp && c.owner !== ME);
  const el = $('info'); infoIid = iid;
  let body;
  if (hidden) body = `<div class="ibox"><div class="itext"><h3>Face-down card</h3><p class="muted">You can't look at this card.</p></div><button class="alt close" aria-label="Close">Close</button></div>`;
  else {
    const toks = [c.treat ? 'Treat' : '', ...(c.presents || []).map(k => `${k}'s Present`)].filter(Boolean).join(', ');
    const sceneNote = zone === 'scenes' ? `<p class="live"><b>${c.faceUp ? (c.tapped ? 'Face-up · tapped' : 'Face-up · untapped') : 'Face-down: only you can see this card'}</b>${c.faceUp && d.boost && c.noBoostTurn !== game.s.turn ? ' · can Inspo Boost' : ''}</p>` : '';
    const live = zone === 'adventure' ? `<p class="live"><b>Inspiration now: ${game.insp(iid)}</b> (printed ${d.insp ?? 0})${c.tapped ? ' · tapped' : ''}${c.mods.some(m => m.protect) ? ' · protected' : ''}${toks ? ' · ' + esc(toks) : ''}${c.item ? ' · adorned with ' + esc(game.name(c.item)) : ''}</p>` : '';
    const abil = bodyText({ ...d, text: null, story: null, boost: null, explore: null }).split('\n').filter(Boolean).map(t => `<li>${richText(t)}</li>`).join('');
    // the item on this character, readable in full (click it for its own window); an item links back to its holder
    const adorn = zone === 'adventure' && c.item ? (() => { const it = c.item, idd = game.D(it); return `<div class="iadorn"><button data-adorn="${it}" aria-label="Open ${esc(idd.name)}"><img alt="${esc(idd.name)}" data-fid="${esc(idd.id)}" src="${cardImg(it)}"></button><div><b>Adorned with ${esc(game.name(it))}</b>${idd.text ? `<p>${richText(idd.text)}</p>` : ''}${bodyText({ ...idd, text: null }).split('\n').filter(Boolean).map(t => `<p>${richText(t)}</p>`).join('')}</div></div>`; })()
      : zone === 'item' && c.holder && game.s.cards[c.holder] ? `<div class="iadorn"><button data-adorn="${c.holder}" aria-label="Open ${esc(game.name(c.holder))}"><img alt="${esc(game.name(c.holder))}" data-fid="${esc(game.D(c.holder).id)}" src="${cardImg(c.holder)}"></button><div><b>Adorning ${esc(game.name(c.holder))}</b><p class="muted">Inspiration now: ${game.insp(c.holder)}</p></div></div>` : '';
    // a story card: arrows to step through that player's story
    const P = game.P(c.owner), si = P.story.indexOf(iid);
    const nav = si >= 0 ? `<div class="inav"><button class="alt" data-nav="${si - 1}" ${si === 0 ? 'disabled' : ''} aria-label="Previous story card">‹</button><span>Story · stage ${['I', 'II', 'III', 'IV'][si] || si + 1} of ${P.story.length}${P.stage === si ? ' · here now' : ''}</span><button class="alt" data-nav="${si + 1}" ${si >= P.story.length - 1 ? 'disabled' : ''} aria-label="Next story card">›</button></div>` : '';
    body = `<div class="ibox${d.type === 'story' ? ' wide' : ''}"><div class="iart"><img alt="${esc(d.name)}" data-fid="${esc(d.id)}" src="${cardImg(iid)}"></div>
      <div class="itext"><h3>${esc(d.title || d.name)}</h3><p class="muted">${esc(d.id)} · ${esc(d.type)}${d.cost != null ? ' · cost ' + d.cost : ''}${(d.kw || []).length ? ' · ' + esc(d.kw.join(', ')) : ''}</p>${live}${sceneNote}
      ${abil ? `<ul>${abil}</ul>` : ''}${d.text ? `<p>${richText(d.text)}</p>` : ''}${adorn}${d.story ? `<p>${richText(d.story)}</p>` : ''}${d.boost ? `<p>${richText('Inspo Boost: ' + d.boost)}</p>` : ''}${d.explore ? `<p>${richText('Explore: ' + d.explore)}</p>` : ''}${nav}</div>
      <button class="alt close" aria-label="Close">Close</button></div>`;
  }
  el.innerHTML = body; el.classList.remove('modal'); el.hidden = false; infoPinned = true;
  for (const im of el.querySelectorAll('.iadorn img[data-fid]')) im.onerror = () => { im.onerror = null; im.src = faceCanvas(db.get(im.dataset.fid)).toDataURL(); };
}
// The same details window, for a card outside a game (the daily challenge card on the main menu)
const STAGES = ['I', 'II', 'III', 'IV', 'V'];
// a story card's other stages: same story title, from the same printing where possible
function storySiblings(d) {
  if (d.type !== 'story' || !d.title) return [d];
  const all = [...db.values()].filter(x => x.type === 'story' && x.title === d.title);
  const same = all.filter(x => x.set === d.set && x.rarity === d.rarity);
  const byStage = new Map();
  for (const x of [...same, ...all]) if (!byStage.has(x.stage)) byStage.set(x.stage, x);
  byStage.set(d.stage, d);
  return [...byStage.values()].sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage));
}
const cardSrc = d => (CONFIG.useCardImages && d.img ? d.img : faceCanvas(d).toDataURL());
// The card viewer: big card that tilts under the pointer (click it to zoom), its printings, its text,
// how many you own, and arrows through whatever list it was opened from.
function cardPrints(d) {
  const base = db.get(d.id) || d;
  return artOptions(db, base).filter(o => !o.custom).map(o => {
    const num = o.key === 'own' ? base.id : o.key.slice(6);
    return { num, img: o.full || o.img, label: o.key === 'own' ? `${RARITY_NAME[base.rarity] || base.rarity || 'Original'} ${base.id}` : o.label };
  });
}
const kwHtml = richText;
function showCardDetails(d, src = cardSrc(d), acts = [], note = '', opt = {}) {
  const sib = storySiblings(d), si = sib.indexOf(d);
  detailSib = sib; detailActs = acts; detailNote = note; detailNav = opt.nav || null; detailCard = d;
  const nav = detailNav, prints = cardPrints(d), real = loadIrl().byNum, pulled = loadCollection().cards || {};
  const nReal = prints.reduce((a, p) => a + (real[p.num] || 0), 0), nPull = prints.reduce((a, p) => a + (pulled[p.num] || 0), 0);
  const rarity = String(d.rarity || ''), foil = /※|GR|CR|RR/.test(rarity) || /^※/.test(opt.num || '');
  const abil = bodyText({ ...d, text: null, story: null, boost: null, explore: null }).split('\n').filter(Boolean).map(t => `<li>${kwHtml(t)}</li>`).join('');
  const chips = [esc(d.type === 'main-character' ? 'Leader' : d.type ? d.type[0].toUpperCase() + d.type.slice(1) : ''), d.cost != null ? `<b class="cvcost">${d.cost}</b> cost` : '', d.insp != null ? `<b class="cvinsp">${d.insp}</b> Inspiration` : '', RARITY_NAME[rarity] ? `<span class="cvrar" style="--rc:${RARITY_COLOR[rarity] || '#b9aecf'}"></span>${esc(RARITY_NAME[rarity])}` : '', esc(d.id)].filter(Boolean);
  const el = $('info'); infoIid = null;
  el.innerHTML = `<div class="ibox cv${d.type === 'story' ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(d.title || d.name)}">
    ${nav && nav.list.length > 1 ? `<div class="cvnav"><button class="cvarr" data-lnav="-1" aria-label="Previous card" ${nav.at <= 0 ? 'disabled' : ''}>‹</button><span>${nav.at + 1} of ${nav.list.length}</span><button class="cvarr" data-lnav="1" aria-label="Next card" ${nav.at >= nav.list.length - 1 ? 'disabled' : ''}>›</button></div>` : ''}
    <div class="iart cvart"><button class="cvcard${foil ? ' foil' : ''}" data-zoom aria-label="Zoom in on the card"><img alt="${esc(d.name)}" data-fid="${esc(d.id)}" src="${esc(src)}"><span class="cvglare" aria-hidden="true"></span></button>
      ${prints.length > 1 ? `<div class="cvprints" role="radiogroup" aria-label="Printings">${prints.map(p => `<button role="radio" aria-checked="${p.img === src || (!opt.num && p.num === d.id && src === cardSrc(d))}" data-print="${esc(p.num)}" data-img="${esc(p.img || '')}" title="${esc(p.label)}" aria-label="${esc(p.label)}"><img alt="" data-fid="${esc(d.id)}" src="${esc(CONFIG.useCardImages && p.img ? p.img : faceCanvas(d).toDataURL('image/webp', 0.6))}">${real[p.num] || pulled[p.num] ? `<i>${real[p.num] ? 'R' + real[p.num] : ''}${real[p.num] && pulled[p.num] ? ' ' : ''}${pulled[p.num] ? 'P' + pulled[p.num] : ''}</i>` : ''}</button>`).join('')}</div>` : ''}</div>
    <div class="itext cvtext"><h3>${esc(d.title || d.name)}</h3>${d.title && d.name !== d.title ? `<p class="cvsub">${esc(d.name)}</p>` : ''}
      <p class="cvchips">${chips.map(c => `<span>${c}</span>`).join('')}</p>
      ${(d.kw || []).length ? `<p class="cvtraits">${d.kw.map(k => `<span>${esc(k)}</span>`).join('')}</p>` : ''}
      ${abil ? `<ul class="cvab">${abil}</ul>` : ''}${d.text ? `<p class="cvp">${kwHtml(d.text)}</p>` : ''}${d.story ? `<p class="cvp">${kwHtml(d.story)}</p>` : ''}${d.boost ? `<p class="cvp">${richText('Inspo Boost: ' + d.boost)}</p>` : ''}${d.explore ? `<p class="cvp">${richText('Explore: ' + d.explore)}</p>` : ''}${!abil && !d.text && !d.story && !d.boost && !d.explore ? '<p class="muted">No ability.</p>' : ''}
      ${note ? `<p class="inote">${esc(note)}</p>` : ''}
      ${sib.length > 1 ? `<div class="inav"><button class="alt" data-snav="${si - 1}" ${si === 0 ? 'disabled' : ''} aria-label="Previous story card">‹</button><span>Story · stage ${esc(d.stage || si + 1)} of ${sib.length}</span><button class="alt" data-snav="${si + 1}" ${si >= sib.length - 1 ? 'disabled' : ''} aria-label="Next story card">›</button></div>` : ''}
      <p class="cvown"><span class="r"><b>${nReal}</b> real</span><span class="p"><b>${nPull}</b> pulled</span></p>
      ${acts.length ? `<div class="iacts">${acts.map((a, i) => `<button class="${a.go ? 'go' : 'alt'}" data-act="${i}" ${a.off ? 'disabled' : ''}>${esc(a.label)}</button>`).join('')}</div>` : ''}
    </div>
    <button class="alt close" aria-label="Close">Close</button></div>`;
  for (const im of el.querySelectorAll('img[data-fid]')) im.onerror = () => { im.onerror = null; const c = db.get(im.dataset.fid); if (c) im.src = faceCanvas(c).toDataURL(); };
  el.classList.add('modal'); el.hidden = false; infoPinned = true;
  el.querySelector('.close').focus();
  bindTilt(el.querySelector('.cvcard'));
}
// the card leans toward the pointer, with a soft glare where the light would catch it
function bindTilt(card) {
  if (!card || anim.reduced) return;
  card.onpointermove = e => { const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; card.style.setProperty('--rx', ((0.5 - y) * 14).toFixed(2) + 'deg'); card.style.setProperty('--ry', ((x - 0.5) * 16).toFixed(2) + 'deg'); card.style.setProperty('--gx', x * 100 + '%'); card.style.setProperty('--gy', y * 100 + '%'); card.classList.add('lit'); };
  card.onpointerleave = () => { card.style.setProperty('--rx', '0deg'); card.style.setProperty('--ry', '0deg'); card.classList.remove('lit'); };
}
function zoomCard(src, alt) {
  const z = document.createElement('div'); z.className = 'cvzoom'; z.setAttribute('role', 'dialog'); z.setAttribute('aria-modal', 'true'); z.setAttribute('aria-label', 'Zoomed card');
  z.innerHTML = `<img alt="${esc(alt)}" src="${esc(src)}"><button class="close" aria-label="Close zoom">Close</button>`;
  const back = document.activeElement, shut = () => { z.remove(); back && back.focus && back.focus(); };
  z.onclick = shut; z.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } };
  document.body.appendChild(z); z.querySelector('.close').focus();
}
let detailNav = null, detailCard = null;
let detailSib = [], detailActs = [], detailNote = '';
function hideInfo(hover = false) { if (hover) return; $('info').hidden = true; $('info').classList.remove('modal'); infoPinned = false; infoIid = null; }
$('info').addEventListener('click', e => {
  const adb = e.target.closest('[data-adorn]');
  if (adb && game && game.s.cards[adb.dataset.adorn]) { showInfo(adb.dataset.adorn); return; }
  const ab = e.target.closest('[data-act]');
  if (ab && detailActs[+ab.dataset.act]) { detailActs[+ab.dataset.act].fn(); return; }
  if (e.target.closest('[data-zoom]')) { const im = $('info').querySelector('.cvcard img'); zoomCard(im.src, im.alt); return; }
  const pb = e.target.closest('[data-print]');
  if (pb) { const im = $('info').querySelector('.cvcard img'), src = CONFIG.useCardImages && pb.dataset.img ? pb.dataset.img : im.src; im.onerror = () => { im.onerror = null; const c = db.get(im.dataset.fid); if (c) im.src = faceCanvas(c).toDataURL(); }; im.src = src; for (const x of $('info').querySelectorAll('[data-print]')) x.setAttribute('aria-checked', x === pb); $('info').querySelector('.cvcard').classList.toggle('foil', /^※|RR|GR|CR/.test(pb.dataset.print) || /Shining|Gold|Ruby|Colorful/.test(pb.title)); return; }
  const lb = e.target.closest('[data-lnav]');
  if (lb && detailNav) { const at = detailNav.at + +lb.dataset.lnav, item = detailNav.list[at]; if (item != null) detailNav.open(item, at); return; }
  const sb = e.target.closest('[data-snav]');
  if (sb) { const to = detailSib[+sb.dataset.snav]; if (to) showCardDetails(to, cardSrc(to), detailActs, detailNote, { nav: detailNav }); return; }
  const nb = e.target.closest('[data-nav]');
  if (nb && infoIid) { const P = game.P(game.C(infoIid).owner), to = P.story[+nb.dataset.nav]; if (to) showInfo(to); return; }
  if (e.target === $('info') || e.target.closest('.close')) hideInfo();
});
document.addEventListener('keydown', e => {
  if (document.querySelector('.cvzoom')) return;   // the zoom closes itself
  if (!$('info').hidden && $('info').classList.contains('modal')) {
    if (e.key === 'Escape') { hideInfo(); e.stopPropagation(); return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const step = e.key === 'ArrowLeft' ? -1 : 1;
      if (detailNav) { const item = detailNav.list[detailNav.at + step]; if (item != null) detailNav.open(item, detailNav.at + step); return; }
      const cur = detailSib.indexOf(detailCard); const to = detailSib[cur + step]; if (cur >= 0 && to) showCardDetails(to, cardSrc(to), detailActs, detailNote);
    }
    return;
  }
  if ($('info').hidden || !infoIid || !game) return;
  if (e.key === 'Escape') { hideInfo(); e.stopPropagation(); return; }
  const P = game.P(game.C(infoIid).owner), si = P.story.indexOf(infoIid);
  if (si >= 0 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { const to = P.story[si + (e.key === 'ArrowLeft' ? -1 : 1)]; if (to) showInfo(to); }
}, true);

/* ---------- deck list ---------- */
const ICONS = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  imp: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14"/></svg>',
};
let dlFresh = null;
function showDeckList(fresh = null) {
  if ($('home').hidden) showHome();
  hidePlay(); hideDuel(); hideLobby();
  dlFresh = fresh;
  $('hDeckList').hidden = false; $('home').classList.add('decks'); document.body.dataset.screen = 'decks';
  $('home').querySelector('.side').inert = true; $('hDaily').inert = true;
  renderDeckList();
}
function hideDeckList() {
  if (!$('home').classList.contains('decks')) return;
  $('home').classList.remove('decks'); $('hDeckList').hidden = true;
  $('home').querySelector('.side').inert = false; $('hDaily').inert = false;
  if (!$('home').hidden) document.body.dataset.screen = 'home';
}
function deckSub(d) {
  const mc = db.get(d.mainCharacter), st = db.get((d.story || [])[0]);
  return [mc && mc.name, st && st.title].filter(Boolean).join(' · ') || 'No leader yet';
}
function renderDeckList() {
  const saved = Decks.loadSaved().slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const tile = (d, mine) => {
    const probs = Decks.validate(d, db), n = Decks.count(d.main);
    const stat = probs.length ? `<span class="stat bad">${n === Decks.LIMITS.main ? 'Needs fixing' : `${n} of ${Decks.LIMITS.main} cards`}</span>` : '<span class="stat">Ready</span>';
    const name = mine ? d.name : shortName(d);
    // whether the deck could be played with Journey on: every card unlocked (starter cards, Journey pulls, today's challenge loans)
    let jp = '';
    if (mine) {
      const miss = Journey.missing(d, decks, db), short = miss.reduce((a, m) => a + Math.max(1, m.need - m.have), 0);
      jp = !miss.length ? '<span class="jpill ok" title="Every card in this deck is unlocked in Journey">Journey legal</span>'
        : `<span class="jpill no" title="${esc('Still locked in Journey: ' + miss.slice(0, 8).map(m => `${(db.get(m.id) || {}).name || m.id} (${m.have}/${m.need})`).join(', ') + (miss.length > 8 ? `, and ${miss.length - 8} more` : ''))}">Not Journey legal · ${short} missing</span>`;
    }
    return `<div class="dltile${d.id === dlFresh ? ' fresh' : ''}" data-id="${esc(d.id)}" data-mine="${mine ? 1 : 0}">
      <button class="open" data-a="edit" aria-label="${mine ? 'Edit' : 'Open a copy of'} ${esc(name)}">${stat}<span class="art"><img alt=""></span><span class="n">${esc(name)}</span></button>
      <span class="sub">${esc(deckSub(d))}</span>${jp}
      <div class="tools">
        <button class="play" data-a="play" aria-label="Play with ${esc(name)}" title="Play">${ICONS.play}</button>
        ${mine ? `<button data-a="edit" aria-label="Edit ${esc(name)}" title="Edit">${ICONS.edit}</button>` : ''}
        <button data-a="dup" aria-label="Make a copy of ${esc(name)}" title="Make a copy">${ICONS.copy}</button>
        <button data-a="share" aria-label="Copy the deck code for ${esc(name)}" title="Copy deck code">${ICONS.share}</button>
        ${mine ? `<button class="del" data-a="del" aria-label="Delete ${esc(name)}" title="Delete">${ICONS.del}</button>` : ''}
      </div></div>`;
  };
  const newTiles = `<div class="dltile newt"><button class="open" data-a="new"><span class="art" aria-hidden="true">+</span><span class="n">New deck</span></button><span class="sub">Start from an empty list</span></div>
    <div class="dltile newt"><button class="open" data-a="import"><span class="art imp" aria-hidden="true">${ICONS.imp}</span><span class="n">Import</span></button><span class="sub">From PonyRec or a deck code</span></div>`;
  $('dlBody').innerHTML = `<h3>Your decks <small>${saved.length ? `${saved.length} saved on this device` : 'Nothing saved yet'}</small></h3>
    <div class="dlgrid">${saved.map(d => tile(d, true)).join('')}${newTiles}</div>
    <h3>Starter decks <small>Ready to play, or copy one to make it your own</small></h3>
    <div class="dlgrid">${decks.map(d => tile(d, false)).join('')}</div>`;
  for (const t of $('dlBody').querySelectorAll('.dltile[data-id]')) {
    const d = [...saved, ...decks].find(x => x.id === t.dataset.id); if (d) deckArt(t.querySelector('img'), d);
  }
  const f = $('dlBody').querySelector('.dltile.fresh'); if (f) f.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function openInBuilder(d, opts) {
  $('home').hidden = true; homeScene && homeScene.stop(); sparkles && sparkles.stop(); clearInterval(dailyTimer);   // the list stays put underneath for Back
  openBuilder(d, opts);
}
$('dlBack').onclick = () => { hideDeckList(); $('hDecks').focus({ preventScroll: true }); };
$('dlNew').onclick = () => openInBuilder(Decks.blankDeck());
$('dlImport').onclick = () => openImport();
$('dlBody').onclick = async e => {
  const jp = e.target.closest('.jpill'); if (jp) { toast(jp.title); return; }   // phones can't hover, so a tap shows what's missing
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, t = b.closest('.dltile'), mine = t && t.dataset.mine === '1';
  if (a === 'new') return openInBuilder(Decks.blankDeck());
  if (a === 'import') return openImport();
  const d = (mine ? Decks.loadSaved() : decks).find(x => x.id === t.dataset.id); if (!d) return;
  if (a === 'edit') return openInBuilder(mine ? d : Decks.cloneDeck(d, shortName(d) + ' (custom)'));
  if (a === 'play') {
    const probs = Decks.validate(d, db);
    if (probs.length) { toast(`${mine ? d.name : shortName(d)} isn't ready yet: ${probs[0]}`); return; }
    if (Journey.isOn() && !Journey.deckAllowed(d, decks, db)) { toast('Journey is on, and this deck uses cards you haven\'t unlocked yet.'); return; }
    fillMenu(); $('mydeck').value = d.id; saveDuelPrefs(); hideDeckList(); showMenu(d.id); return;
  }
  if (a === 'dup') { const c = Decks.cloneDeck(d, (mine ? d.name : shortName(d)) + ' (copy)'); if (Decks.upsert(c)) { dlFresh = c.id; renderDeckList(); toast(`Made a copy: "${c.name}".`); } else toast("This browser won't let the game save decks."); return; }
  if (a === 'share') { const code = Decks.encode(d); try { await navigator.clipboard.writeText(code); toast('Deck code copied. Anyone can paste it into Import.'); } catch (err) { toast('Couldn\'t copy here. Open the deck and use Copy deck code.'); } return; }
  if (a === 'del') {
    const el = $('cardModal');
    el.innerHTML = `<div class="sheet small"><h2>Delete "${esc(d.name)}"?</h2><p>This removes it from this device and can't be undone. Copy its deck code first if you might want it back.</p><div class="row"><button class="go" data-a="yes">Delete</button><button class="alt" data-a="no">Keep it</button></div></div>`;
    el.hidden = false;
    el.onclick = ev => { const x = ev.target.dataset.a; if (x === 'yes') { Decks.remove(d.id); el.hidden = true; renderDeckList(); toast('Deck deleted.'); } else if (x === 'no' || ev.target === el) el.hidden = true; };
  }
};
function openImport() { $('dlImportDlg').hidden = false; $('dlImpErr').textContent = ''; $('dlImpErr').className = 'dlerr'; $('dlImpText').value = ''; $('dlImpText').focus(); }
function closeImport() { $('dlImportDlg').hidden = true; $('dlImport').focus({ preventScroll: true }); }
$('dlImpClose').onclick = closeImport;
$('dlImportDlg').onclick = e => { if (e.target === $('dlImportDlg')) closeImport(); };
$('dlImpText').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('dlImpGo').click(); } };
$('dlImpGo').onclick = async () => {
  const btn = $('dlImpGo'), err = $('dlImpErr');
  btn.disabled = true; err.className = 'dlerr'; err.textContent = Decks.ponyrecCode($('dlImpText').value) ? 'Fetching the deck from PonyRec…' : '';
  try {
    const { deck: d, missing, source } = await Decks.importAny($('dlImpText').value, db);
    if (!Decks.upsert(d)) throw new Error("This browser won't let the game save decks.");
    closeImport(); dlFresh = d.id; renderDeckList();
    const probs = Decks.validate(d, db);
    toast(`Imported "${d.name}"${source === 'ponyrec' ? ' from PonyRec' : ''}.` + (missing.length ? ` ${missing.length} card${missing.length > 1 ? 's' : ''} aren't in Pony Sim yet and were left out.` : probs.length ? ' It needs a few fixes before it can be played.' : ' Ready to play!'));
  } catch (e) { err.textContent = e.message; }
  btn.disabled = false;
};

/* ---------- top bar, log, toasts, game over ---------- */
function drawMenuBg() {
  const c = $('menuBg'), k = Math.min(devicePixelRatio || 1, 2), src = menuBackdrop(innerWidth, innerHeight);
  c.width = innerWidth * k; c.height = innerHeight * k; c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
}
function plate(P, mine) {
  const gems = [0, 1, 2, 3].map(k => `<i class="${P.stage >= k ? 'on' : ''}"></i>`).join('');
  return `<b>${esc(P.name)}</b><span class="gems" title="Story stage">${gems}</span><span><span class="lab">Hand </span>${P.hand.length}</span><span><span class="lab">Deck </span>${P.main.length}</span><span title="Face-down Plans left. Each one blocks a story stage until it is cleared."><span class="lab">Plans </span>${P.plans.filter(Boolean).length}</span>`;
}
function refreshTop() {
  if (!game) return;
  const s = game.s;
  document.querySelectorAll('#phases span').forEach(el => el.classList.toggle('on', el.dataset.p === s.phase));
  $('phases').classList.toggle('opp', s.active !== ME);
  $('mePlate').innerHTML = plate(game.P(ME), true); $('oppPlate').innerHTML = plate(game.P(AI), false);
  const phase = { start: 'Start', main: 'Main', contact: 'Contact', end: 'End', over: 'Game over', setup: 'Setup' }[s.phase] || s.phase;
  $('turn').textContent = s.turn ? `Turn ${s.turn}${s.active === ME ? ', yours' : ", theirs"}` : 'Setting up';
  const me = game.P(ME), op = game.P(AI);
  $('score').textContent = `Story ${me.stage + 1}–${op.stage + 1}`;
  if (net) $('rulesTag').textContent = `Online vs ${op.name}`;
}
// The log (ui/gamelog.js) is built from the game's own events as they happen, from your side of the table.
let glog = null, logT = 0, backData = null;
const backUrl = () => backData || (backData = backCanvas().toDataURL());
function addLog(t) { if (glog) glog.entries.push({ turn: game ? game.s.turn : 0, who: null, kind: 'note', text: esc(t), cards: [], sub: [] }); logDirty(); }
function logDirty() {
  if (logT) return;
  logT = requestAnimationFrame(() => { logT = 0; if (!glog) return; renderSide($('log'), glog.entries, esc); if (!$('logfull').hidden) renderLogFull(); });
}
function renderLogFull() {
  const body = $('logfull').querySelector('.lfbody'); if (!body || !glog) return;
  const keep = body.scrollTop; renderFull(body, glog.entries, esc, ME); body.scrollTop = keep;
  for (const im of body.querySelectorAll('img')) im.onerror = () => { im.onerror = null; const b = im.closest('[data-cid]'); const d = b && db.get(b.dataset.cid); if (d) im.src = faceCanvas(d).toDataURL(); };
}
function openLogFull() {
  const el = $('logfull');
  el.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Game log"><div class="lfhead"><h2>Game log</h2><button class="go" data-lf="close">Close</button></div><div class="lfbody"></div></div>`;
  el.hidden = false; renderLogFull();
  el.onclick = ev => {
    const b = ev.target.closest('button');
    if (ev.target === el || (b && b.dataset.lf === 'close')) { el.hidden = true; return; }
    if (b && b.dataset.cid && !b.dataset.hidden) showCardDetails(db.get(b.dataset.cid), b.querySelector('img').src);
  };
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('logfull').hidden && $('info').hidden) $('logfull').hidden = true; });
let toastT;
function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (el.hidden = true), 3200); }
let overShown = false;
async function showOver() {
  if (overShown) return; overShown = true;
  const s = game.s, won = s.winner === ME, g = game;
  try {
    const result = { deck: game._deckSpecs[ME], won, level, online: !!net, turn: s.turn, storyWin: won && game.P(ME).stage >= 3 };
    if (Challenge.recordGame(Challenge.daily(db), result, db)) setTimeout(() => celebrateDaily(), 1400);
  } catch (e) { /* not important enough to break the game-over screen */ }
  // with Journey on, a win earns pack tickets: 1 against the computer, 2 against a player (free play earns none)
  let reward = 0;
  try { if (won && s.winner != null && Journey.isOn()) { reward = net ? Journey.WIN_ONLINE_PACKS : Journey.WIN_AI_PACKS; Journey.earn(reward); } } catch (e) { reward = 0; }
  setBar(''); closePop();
  if (won) { try { await board.victory(g.P(ME).mc); } catch (e) { /* the window still shows */ } }
  else { sfx.lose(); await new Promise(r => setTimeout(r, 700)); }
  if (game !== g) return;
  const me = g.P(ME), op = g.P(1 - ME), mc = g.D(me.mc);
  const src = CONFIG.useCardImages && mc.img ? mc.img : faceCanvas(mc).toDataURL();
  const reason = String(s.reason || '').replace(/\.$/, '');
  const u = Account.current(), myName = net ? me.name : (u && !u.isAnonymous && (u.displayName || u.email)) || Store.read('name', '') || me.name;
  $('over').innerHTML = `<div class="sheet result ${won ? 'won' : 'lost'}" role="dialog" aria-labelledby="resTitle">
    <div class="rcard"><img alt="${esc(mc.name)}" data-fid="${esc(mc.id)}" src="${src}"></div>
    <div class="rtext">
      <span class="rname">${esc(myName)}</span>
      <h2 id="resTitle">${won ? 'Victory!' : 'Defeat'}</h2>
      <p class="rwhy">${esc(reason)}.</p>
      <p class="rmeta">${esc(mc.name)} vs ${esc(op.name)} · Turn ${s.turn}${me.stage >= 0 ? ` · Story stage ${me.stage + 1} of 4` : ''}</p>
      ${reward ? `<p class="rreward"><b>+${reward} pack${reward > 1 ? 's' : ''}</b> for the win · ${Journey.tickets()} to open</p>` : ''}
      <div class="rbtns"><button class="go" id="again">Rematch</button><button class="alt" id="changeDeck">Change deck</button><button class="alt" id="toMain">Main menu</button></div>
      <p class="rnote" id="rmNote" aria-live="polite"></p>
    </div></div>`;
  $('over').hidden = false;
  const rimg = $('over').querySelector('.rcard img'); rimg.onerror = () => { rimg.onerror = null; rimg.src = faceCanvas(mc).toDataURL(); };
  const leave = () => { if (net) { try { net.ch.send({ t: 'rematchNo' }); } catch (e) { /* already gone */ } } leaveNet(); game = null; pending = null; $('over').hidden = true; };
  if (!net) $('again').onclick = () => { $('over').hidden = true; startGame(); };
  else { net.rematch = { me: false, them: net.rematch && net.rematch.early }; $('again').onclick = () => askRematch(); renderRematch(); }
  $('changeDeck').onclick = () => { const online = !!net, mode = $('hLobby').dataset.mode || 'find'; leave(); if (online) showLobby(mode); else showMenu(); };
  $('toMain').onclick = () => { leave(); hideDuel(); hideLobby(); hidePlay(); hideDeckList(); showHome(); };
  ($('again') || $('changeDeck')).focus({ preventScroll: true });
}

$('start').onclick = startGame;
$('openBuilder').onclick = () => { $('menu').hidden = true; openBuilder(); };
$('openPacks').onclick = () => { $('menu').hidden = true; packs.showPicker(); };
// Phones: the top bar folds into a small menu button and a phase pill; the rest lives in the game menu
const mPhase = () => {
  const on = $('phases').querySelector('.on'), opp = $('phases').classList.contains('opp');
  $('mPhase').textContent = [$('turn').textContent.trim(), on ? on.textContent : ''].filter(Boolean).join(' · ');
  $('mPhase').classList.toggle('opp', opp);
};
new MutationObserver(mPhase).observe($('top'), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
function openGameMenu() {
  const items = [['chatBtn', 'Chat with your rival'], ['logBtn', 'Show the game log'], ['oppMatBtn', null], ['speedBtn', null], ['tipsBtn', null], ['soundBtn', null], ['concedeBtn', 'Concede'], ['menuBtn', 'Leave the game']]
    .filter(([id]) => !$(id).hidden && (id !== 'chatBtn' || document.body.classList.contains('chat-on'))).map(([id, label]) => `<button class="${id === 'menuBtn' ? 'warn' : ''}" data-proxy="${id}">${esc(label || $(id).textContent)}</button>`).join('');
  $('gmenu').innerHTML = `<div class="gmsheet" role="dialog" aria-modal="true" aria-labelledby="gmTitle"><h2 id="gmTitle">Game menu</h2><p class="gmsub">${esc($('rulesTag').textContent)}</p>${game ? `<button data-stv="1">Story &amp; Plans</button><button data-bug="1">Report a bug</button><button data-scv="${ME}">Your scenes</button><button data-scv="${AI}">Rival's scenes</button><button data-pilev="${ME}">Your retirement area (${game.P(ME).retired.length})</button><button data-pilev="${AI}">Rival's retirement area (${game.P(AI).retired.length})</button>` : ''}${items}<button class="go" data-proxy="close">Back to the game</button></div>`;
  $('gmenu').hidden = false; $('gmenu').querySelector('.go').focus();
}
$('mMenuBtn').onclick = openGameMenu;
$('gmenu').onclick = e => {
  if (e.target.closest('[data-bug]')) { $('gmenu').hidden = true; openBug(); return; }
  if (e.target.closest('[data-stv]')) { $('gmenu').hidden = true; openStory(ME); return; }
  const sv = e.target.closest('[data-scv]'); if (sv) { $('gmenu').hidden = true; openScenes(+sv.dataset.scv); return; }
  const pv = e.target.closest('[data-pilev]'); if (pv) { $('gmenu').hidden = true; openPile(+pv.dataset.pilev); return; }
  const b = e.target.closest('[data-proxy]');
  if (e.target === $('gmenu') || (b && b.dataset.proxy === 'close')) { $('gmenu').hidden = true; $('mMenuBtn').focus(); return; }
  if (!b) return;
  $('gmenu').hidden = true; $(b.dataset.proxy).click();
};
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('gmenu').hidden) { $('gmenu').hidden = true; $('mMenuBtn').focus(); } });
$('menuBtn').onclick = () => { if (confirmLeave()) { if (net) net.ch.send({ t: 'concede' }); leaveNet(); game = null; pending = null; closePicker(); setBar(''); showHome(); } };
$('menuHome').onclick = () => { $('menu').hidden = true; showPlay(); };
$('concedeBtn').onclick = () => { if (!net || !game || game.s.winner != null) return; net.ch.send({ t: 'concede' }); game.concede(ME, 'You conceded'); pending && pending.resolve && (pending = null); run(); };
function confirmLeave() { return true; }
$('logBtn').onclick = () => openLogFull();
$('logwrap').addEventListener('click', () => openLogFull());
$('soundBtn').textContent = isMuted() ? 'Muted' : 'Sound';
$('soundBtn').onclick = e => { setMuted(!isMuted()); e.target.textContent = isMuted() ? 'Muted' : 'Sound'; if (!isMuted()) sfx.click(); };
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (!b.closest('#home')) return sfx.click();
  sfx.pop();
  const t = b.querySelector('.t') || b; if (sparkles && !b.disabled) sparkles.burst(t.getBoundingClientRect(), 12);
}, true);
// clicking the menu background: a ring and a puff of sparkles; dragging leaves a sparkle trail
let trailAt = null;
const onBackground = e => !$('home').hidden && e.target.closest('#home') && !e.target.closest('button, label, a, input, select, .dcard');
document.addEventListener('pointerdown', e => {
  if (!sparkles || !onBackground(e)) return;
  sparkles.poof(e.clientX, e.clientY); trailAt = { x: e.clientX, y: e.clientY };
});
document.addEventListener('pointermove', e => {
  if (!trailAt || !sparkles || !(e.buttons & 1)) { trailAt = null; return; }
  const dx = e.clientX - trailAt.x, dy = e.clientY - trailAt.y, d = Math.hypot(dx, dy);
  for (let t = 14; t <= d; t += 14) sparkles.trail(trailAt.x + dx * t / d, trailAt.y + dy * t / d);
  if (d >= 14) trailAt = { x: e.clientX, y: e.clientY };
});
document.addEventListener('pointerup', () => { trailAt = null; });
// menu hover blips: each item a step higher than the one above it
let hoverEl = null;
const menuItem = el => el && el.closest && el.closest('#home button:not(:disabled), #home .jtoggle');
const blip = el => { if (!el || el === hoverEl) return; hoverEl = el; const sib = [...el.parentElement.children].filter(x => x.matches('button, label')); sfx.hover(Math.max(0, sib.indexOf(el))); };
document.addEventListener('pointerover', e => { if (e.pointerType === 'touch') return; const el = menuItem(e.target); if (el) blip(el); else hoverEl = null; });
document.addEventListener('focusin', e => { const el = menuItem(e.target); if (el && el.matches(':focus-visible')) blip(el); });
$('speedBtn').onclick = e => { anim.reduced = !anim.reduced; e.target.textContent = anim.reduced ? 'Animations off' : 'Animations on'; };
$('tipsBtn').textContent = anim.tips ? 'Pop-ups on' : 'Pop-ups off';
$('tipsBtn').onclick = e => { setTips(!anim.tips); e.target.textContent = anim.tips ? 'Pop-ups on' : 'Pop-ups off'; if (!anim.tips) board.clearBubble?.(); };
$('credit').innerHTML = CONFIG.creditHtml || esc(CONFIG.credit);

/* ---------- online play ---------- */
function nextRemote() {
  if (net.queue.length) return Promise.resolve(net.queue.shift());
  return new Promise(res => net.waiters.push(res));
}
function onNetMessage(m) {
  if (!net) return;
  if (m.t === 'leaderArt') { net.oppLeaderArt = typeof m.url === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(m.url) && m.url.length < 600000 ? m.url : null; applyRivalLeaderArt(); return; }
  if (m.t === 'mat') { net.oppMat = m.mat && typeof m.mat.id === 'string' ? { id: m.mat.id, data: typeof m.mat.data === 'string' && m.mat.data.startsWith('data:image/') ? m.mat.data : undefined } : null; if (game && net.oppMat && oppCosmetics()) board.setMats(matSpec(), net.oppMat); return; }
  if (m.t === 'chat') { Chat.receive(typeof m.text === 'string' ? m.text : ''); return; }
  if (m.t === 'act') { if (net.waiters.length) net.waiters.shift()(m); else net.queue.push(m); }
  else if (m.t === 'concede' && game && game.s.winner == null) { net.waiters = []; net.queue = []; game.concede(AI, `${game.P(AI).name} conceded`); if (pending) { const p = pending; pending = null; setBar(''); p.resolve = null; } run(); }
  else if (['rematch', 'rematchNo', 'rmCommit', 'rmSeed', 'rmStart'].includes(m.t)) onRematchMsg(m);
  else if (m.t === 'hello' && net.host && net.setup) {          // opponent reconnected: send them the game so far
    net.ch.send({ t: 'resume', setup: net.setup, log: game ? game.log : [] });
  }
}
/* ---------- online rematch: both players agree, then a fresh seed is agreed the same fair way as the first game ---------- */
function renderRematch() {
  const b = $('again'), note = $('rmNote'); if (!b || !net || !net.rematch) return;
  const r = net.rematch, op = game ? game.P(AI).name : 'Your opponent';
  if (r.gone) { b.disabled = true; b.textContent = 'Rematch'; note.textContent = `${op} left the table.`; return; }
  if (r.declined) { b.disabled = true; b.textContent = 'Rematch'; note.textContent = `${op} doesn't want a rematch.`; return; }
  b.disabled = r.me && !r.them;
  b.textContent = r.me && !r.them ? 'Waiting…' : r.them ? 'Accept rematch' : 'Rematch';
  note.textContent = r.me && !r.them ? `Asked ${op} for a rematch.` : r.them ? `${op} wants a rematch!` : '';
}
function askRematch() {
  if (!net || !net.rematch || net.rematch.gone) return;
  net.rematch.me = true; net.ch.send({ t: 'rematch' }); renderRematch();
  if (net.rematch.them) startRematch();
}
async function startRematch() {
  if (!net || net.rematch.starting) return; net.rematch.starting = true;
  $('rmNote').textContent = 'Shuffling up…';
  if (net.host) {
    const hs = Net.randomU32(); net.rmHostSeed = hs;
    net.ch.send({ t: 'rmCommit', hash: await Net.sha256('seed:' + hs) });
  }
}
async function onRematchMsg(m) {
  const r = net.rematch || (net.rematch = { me: false, them: false });
  if (m.t === 'rematch') { if (!$('over').hidden) { r.them = true; renderRematch(); if (r.me) startRematch(); } else r.early = true; return; }
  if (m.t === 'rematchNo') { r.declined = true; renderRematch(); return; }
  if (m.t === 'rmCommit' && !net.host) { net.rmCommit = m.hash; net.rmGuestSeed = Net.randomU32(); net.ch.send({ t: 'rmSeed', seed: net.rmGuestSeed }); return; }
  if (m.t === 'rmSeed' && net.host) {
    const seed = (net.rmHostSeed ^ m.seed) >>> 0;
    net.ch.send({ t: 'rmStart', hostSeed: net.rmHostSeed });
    beginRematch(seed); return;
  }
  if (m.t === 'rmStart' && !net.host) {
    if ((await Net.sha256('seed:' + m.hostSeed)) !== net.rmCommit) { desync('The rematch shuffle could not be checked.'); return; }
    beginRematch((m.hostSeed ^ net.rmGuestSeed) >>> 0);
  }
}
function beginRematch(seed) {
  const setup = { ...net.setup, seed, first: seed & 1 };
  net.setup = setup; net.queue = []; net.waiters = []; net.rematch = null;
  $('over').hidden = true;
  begin(setup);
  toast('Rematch!');
}

function desync(msg) { toast(msg + ' The game was stopped to keep it fair.'); $('over').innerHTML = `<div class="sheet"><h2>Game out of sync</h2><p>${esc(msg)} This shouldn't happen; please report it with what you were doing.</p><div class="row"><button class="go" id="tomenu2">Back to menu</button></div></div>`; $('over').hidden = false; $('tomenu2').onclick = () => { leaveNet(); game = null; $('over').hidden = true; showMenu(); }; }
let hostServer = null, matcher = null;
function leaveNet() { if (matcher) { matcher.stop(false); matcher = null; } if (hostServer && (!net || net.server !== hostServer)) { try { hostServer.close(); } catch (e) { /* ignore */ } } hostServer = null; findUI(false); if (!net) return; try { net.ch.close(); } catch (e) { /* already closed */ } try { net.server && net.server.close(); } catch (e) { /* ignore */ } net = null; $('concedeBtn').hidden = true; Chat.setOnline(false); }

function attachChannel(ch, host, server) {
  if (matcher && host) { matcher.stop(false); matcher = null; findUI(false); }
  net = { ch, host, server, queue: [], waiters: [], setup: null };
  ch.onMessage(onNetMessage);
  ch.onClose(() => { if (net && net.ch === ch) { if (net.rematch) { net.rematch.gone = true; renderRematch(); return; } toast('Your opponent disconnected.'); if (!host) netStatus('Connection lost. Join again with the same code to resume.'); } });
}

function showOnline() {
  const opts = $('mydeck').innerHTML;
  $('onDeck').innerHTML = opts; $('onDeck').querySelector('option[value=random]')?.remove();
  $('onDeck').value = $('mydeck').value; if (!$('onDeck').value) $('onDeck').selectedIndex = 0;
  $('onRules').innerHTML = Object.values(RULESETS).map(r => `<label class="opt"><input type="radio" name="onrules" value="${r.id}" ${r.id === 'v1.3' ? 'checked' : ''}><span><b>${esc(r.name)}</b></span></label>`).join('');
  if (!Store.read('name', '')) Store.write('name', randomPonyName());
  $('onName').value = Store.read('name', '');
  let embedded = false; try { embedded = window.top !== window; } catch (e) { embedded = true; }
  $('embedNote').hidden = !embedded;
  netStatus(''); $('menu').hidden = true; $('online').hidden = false; document.body.dataset.screen = 'online';
}
// A new player's name until they choose one: a pony-themed word and a number from 10 to 99
const PONY_NAMES = ['Sparklehoof', 'Cupcake', 'Stardust', 'Cloudhopper', 'Sunbeam', 'Applecrisp', 'Moonpetal', 'Rainbowtail', 'Glitterwing',
  'Harmony', 'Lullaby', 'Bubblemane', 'Honeydrop', 'Starflower', 'Muffin', 'Skydancer', 'Cottoncandy', 'Daisyhoof', 'Twinkle', 'Gemfinder',
  'Breezy', 'Sugarcube', 'Thunderhoof', 'Snowflake', 'Pinwheel', 'Buttercup', 'Mintleaf', 'Cherrypop', 'Bluebell', 'Tiddlywinks'];
function randomPonyName() { return PONY_NAMES[Math.floor(Math.random() * PONY_NAMES.length)] + (10 + Math.floor(Math.random() * 90)); }
function netStatus(t) { $('onStatus').textContent = t; $('oStatus').textContent = t; }
function setRoomCode(code) {
  $('onCode').textContent = code;
  $('oCode').hidden = !code; $('oHost').hidden = !!code;
  $('oCodeLetters').innerHTML = [...(code || '')].map((ch, i) => `<b style="animation-delay:${i * 0.06}s">${esc(ch)}</b>`).join('');
}

/* ---------- online lobby (find a match / play a friend) ---------- */
function showLobby(mode) {
  fillMenu(); showOnline(); $('online').hidden = true;
  if (!$('onDeck').value || $('onDeck').value === 'random') $('onDeck').selectedIndex = 0;
  if ($('home').hidden) showHome();
  hidePlay(); hideDuel();
  const L = $('hLobby'); L.dataset.mode = mode; L.hidden = false;
  $('lobTitle').textContent = mode === 'find' ? 'Find a match' : 'Play a friend';
  $('home').classList.add('lobby'); document.body.dataset.screen = 'lobby';
  $('home').querySelector('.side').inert = true; $('hDaily').inert = true;
  setRoomCode(''); $('oJoinCode').value = ''; findUI(false);
  let embedded = false; try { embedded = window.top !== window; } catch (e) { embedded = true; }
  netStatus(embedded ? "Online play won't connect inside this preview, which blocks direct connections. Open the game in its own tab." : '');
  renderLobby();
}
function hideLobby() {
  if (!$('home').classList.contains('lobby')) return;
  $('home').classList.remove('lobby', 'searching'); $('hLobby').hidden = true; $('hLobby').classList.remove('searching');
  $('home').querySelector('.side').inert = false; $('hDaily').inert = false;
  if (!$('home').hidden) document.body.dataset.screen = 'home';
}
function renderLobby(swapped) {
  const list = myDecks(), deck = list.find(d => d.id === $('onDeck').value) || list[0];
  if (deck) { deckArt($('oDeck').querySelector('img'), deck); $('oDeckName').textContent = shortName(deck); }
  if (swapped) { const b = $('oDeck'); b.classList.remove('swap'); void b.offsetWidth; b.classList.add('swap'); }
  $('oName').value = $('onName').value;
  const rules = document.querySelector('input[name=onrules]:checked')?.value || 'v1.3';
  seg($('oRules'), Object.values(RULESETS).map(r => ({ id: r.id, name: r.name.replace(/^Rules\s*/, '').replace(/\.0$/, ''), color: '#e0679b' })), rules, id => { const r = document.querySelector(`input[name=onrules][value="${id}"]`); if (r) r.checked = true; renderLobby(); });
  $('oLocal').checked = transport() === 'local';
  renderMatBtn($('oMat'));
}
function cycleOnDeck(step) {
  const list = myDecks(), i = Math.max(0, list.findIndex(d => d.id === $('onDeck').value));
  $('onDeck').value = list[(i + step + list.length) % list.length].id; $('mydeck').value = $('onDeck').value; saveDuelPrefs(); renderLobby(true);
}
$('oPrev').onclick = () => cycleOnDeck(-1); $('oNext').onclick = () => cycleOnDeck(1);
$('oDeck').onclick = () => openDeckPicker('on');
$('oName').oninput = () => { $('onName').value = $('oName').value; };
$('oName').onchange = () => myName();
$('oLocal').onchange = () => { const v = $('oLocal').checked ? 'local' : 'internet'; const r = document.querySelector(`input[name=ontr][value=${v}]`); if (r) r.checked = true; };
$('oFind').onclick = () => findMatch();
$('oStop').onclick = () => { leaveNet(); netStatus('Stopped looking.'); };
$('oHost').onclick = () => hostOnline();
$('oJoin').onclick = () => { $('onJoinCode').value = $('oJoinCode').value; joinOnline(); };
$('oJoinCode').oninput = () => { const v = $('oJoinCode').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (v !== $('oJoinCode').value) $('oJoinCode').value = v; };
$('oJoinCode').onkeydown = e => { if (e.key === 'Enter') $('oJoin').click(); };
$('oCopy').onclick = async () => { const c = $('onCode').textContent; try { await navigator.clipboard.writeText(c); netStatus('Code copied. Send it to your friend; this room stays open until they join.'); } catch (e) { netStatus(`Your code is ${c}. Send it to your friend.`); } };
$('oBack').onclick = () => { leaveNet(); setRoomCode(''); hideLobby(); showPlay(); };
var searchTimer = null;
const myName = () => { const n = $('onName').value.trim().slice(0, 20) || randomPonyName(); Store.write('name', n); return n; };
const pickedDeck = () => myDecks().find(d => d.id === $('onDeck').value);
const transport = () => document.querySelector('input[name=ontr]:checked').value;

async function hostOnline(opts = {}) {
  if (opts instanceof Event) opts = {};
  if (!opts.keep) leaveNet();
  const code = opts.code || Net.makeCode(), name = myName(), deck = pickedDeck(), rules = document.querySelector('input[name=onrules]:checked').value;
  if (!opts.quiet) { netStatus('Opening a room…'); setRoomCode(''); }
  try {
    let resolved = false;
    const onGuest = async ch => {
      if (net && net.setup && game && game.s.winner == null) {     // a reconnect
        net.ch = ch; ch.onMessage(onNetMessage); ch.onClose(() => toast('Your opponent disconnected.'));
        toast('Your opponent reconnected.'); return;
      }
      if (resolved) { ch.send({ t: 'error', message: 'This game already has two players.' }); return; }
      attachChannel(ch, true, server);
      netStatus('Opponent found. Setting up…');
      try {
        const setup = await Net.hostHandshake(ch, { dataHash, deck, rules, name });
        resolved = true; net.setup = setup; ME = 0; AI = 1;
        begin(setup);
      } catch (e) { netStatus(e.message); }
    };
    const server = transport() === 'local' ? await Net.hostLocal(code, onGuest) : await Net.hostInternet(code, onGuest);
    hostServer = server;
    if (opts.quiet) return code;
    setRoomCode(code);
    netStatus(`Share this code with your opponent. Waiting for them to join…${transport() === 'local' ? ' (open this page in another tab and join there)' : ''}`);
  } catch (e) { if (opts.quiet) throw e; netStatus(e.message); }
}
async function joinOnline(given) {
  const fromMatch = typeof given === 'string';
  if (!fromMatch) leaveNet();
  else if (hostServer) { try { hostServer.close(); } catch (e) { /* ignore */ } hostServer = null; }
  const code = (fromMatch ? given : $('onJoinCode').value).trim().toUpperCase();
  if (code.length < 4) { netStatus('Type the room code first.'); return; }
  netStatus('Connecting…');
  try {
    const ch = transport() === 'local' ? await Net.joinLocal(code) : await Net.joinInternet(code);
    attachChannel(ch, false, null);
    const resume = new Promise(res => ch.onMessage(m => { if (m.t === 'resume') res(m); }));
    const setup = await Promise.race([Net.guestHandshake(ch, { dataHash, deck: pickedDeck(), name: myName() }), resume]);
    ME = 1; AI = 0;
    if (setup.t === 'resume') { net.setup = setup.setup; begin({ ...setup.setup, replay: setup.log }); toast('Rejoined the game.'); }
    else { net.setup = setup; begin(setup); }
  } catch (e) { if (fromMatch) { if (net) { try { net.ch.close(); } catch (e2) { /* ignore */ } net = null; } throw e; } netStatus(e.message); leaveNet(); }
}

/* ---------- matchmaking ---------- */
function findUI(on) {
  const a = $('onFind'), b = $('onCancel'); if (a) a.hidden = on; if (b) b.hidden = !on;
  $('oFind').hidden = on; $('oStop').hidden = !on; $('hLobby').classList.toggle('searching', on);
  clearInterval(searchTimer); $('oTimer').textContent = '';
  if (on) { const t0 = Date.now(); const tick = () => { const sec = Math.floor((Date.now() - t0) / 1000); $('oTimer').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; }; tick(); searchTimer = setInterval(tick, 1000); }
}
async function findMatch() {
  if (!Account.enabled()) { netStatus('Matchmaking needs the account service, which is turned off.'); return; }
  if (transport() === 'local') { netStatus('Matchmaking works over the internet. Choose "Over the internet" above.'); return; }
  leaveNet(); findUI(true); setRoomCode('');
  const rules = document.querySelector('input[name=onrules]:checked').value;
  matcher = new Matchmaker({
    rules, dataHash, name: myName(), status: netStatus, connected: () => !!net,
    host: async () => hostOnline({ code: Net.makeCode(), quiet: true, keep: true }),
    join: code => joinOnline(code),
  });
  try { await matcher.start(); } catch (e) { netStatus(/permission/i.test(e.message) ? "Matchmaking isn't set up on the server yet." : "Couldn't start matchmaking: " + e.message); findUI(false); matcher = null; }
}

$('openOnline').onclick = showOnline;
$('openCollection').onclick = () => { $('menu').hidden = true; collection.open(); };
$('onBack').onclick = () => { leaveNet(); $('online').hidden = true; showPlay(); };
$('onHost').onclick = hostOnline;
$('onJoin').onclick = () => joinOnline();
$('onFind').onclick = findMatch;
$('onCancel').onclick = () => { leaveNet(); netStatus('Stopped looking.'); };

boot().catch(err => {
  const gl = /CanvasRenderer|WebGL|webgl/i.test(err.message);
  clearInterval(tipTimer); $('loading').classList.add('failed');
  $('loaderr').textContent = gl ? "This browser can't draw the game board: it needs WebGL, which is turned off or not supported here. Try another browser, or turn on hardware acceleration in your browser settings."
    : /fetch|network|load/i.test(err.message) ? "Some game files didn't download. Check your connection and try again." : err.message;
  console.error(err);
});
addEventListener('pagehide', () => { if (matcher) matcher.leaveQueue(); });

/* ---------- bug reports ---------- */
// A text box and Send, on every screen. Reports go to Firebase (bugReports) with the screen, browser and version.
function openBug() {
  const el = $('bug'), screen = document.body.dataset.screen || 'home';
  el.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="bugTitle"><h2 id="bugTitle">Report a bug</h2>
    <p>What went wrong, and what were you doing? Card names and the turn help a lot. Your browser and the current screen are sent with it.</p>
    <textarea id="bugText" maxlength="4000" placeholder="e.g. Rarity's Present didn't show up after I played Spike on turn 4"></textarea>
    <div class="row"><span class="bmsg" id="bugMsg" aria-live="polite"></span><button class="alt" data-b="cancel">Cancel</button><button class="go" data-b="send">Send</button></div></div>`;
  el.hidden = false; setTimeout(() => $('bugText').focus(), 30);
  el.onclick = async e => {
    const b = e.target.closest('[data-b]');
    if (e.target === el || (b && b.dataset.b === 'cancel')) { el.hidden = true; return; }
    if (!b || b.dataset.b !== 'send' || b.disabled) return;
    const text = $('bugText').value.trim(); if (!text) { $('bugMsg').textContent = 'Write a few words first.'; return; }
    b.disabled = true; $('bugMsg').textContent = 'Sending…';
    const extra = game && screen === 'game' ? ` [duel: turn ${game.s.turn}, ${game.s.phase}${net ? ', online' : `, vs computer (${level})`}]` : '';
    const u = Account.current();
    try {
      await Account.sendBugReport({ text: text + extra, screen, browser: navigator.userAgent, url: location.href, version: (document.querySelector('script[src*="main.js"]')?.src.split('v=')[1]) || '', name: (u && !u.isAnonymous && (u.displayName || u.email)) || Store.read('name', '') || '' });
      $('bugMsg').textContent = ''; el.querySelector('.sheet').innerHTML = '<h2>Thanks!</h2><p>Your report was sent.</p><div class="row"><button class="go" data-b="cancel">Close</button></div>';
    } catch (err) { b.disabled = false; $('bugMsg').textContent = /permission/i.test(String(err && (err.code || err.message))) ? "Couldn't send: the report box isn't switched on yet." : "Couldn't send. Check your connection and try again."; }
  };
}
$('bugBtn').onclick = openBug; $('bugTop').onclick = openBug;
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('bug').hidden) $('bug').hidden = true; });

/* ---------- new version banner ---------- */
// Every few minutes, and when the tab comes back, check whether the site has a newer version.
// The banner waits until no duel is running, so a match is never interrupted.
const MY_BUILD = new URL(import.meta.url).searchParams.get('v') || '';
let newBuild = null, lastCheck = 0;
async function checkUpdate() {
  if (!MY_BUILD || Date.now() - lastCheck < 60000) return; lastCheck = Date.now();
  try {
    const html = await fetch('./?u=' + Date.now(), { cache: 'no-store' }).then(r => r.text());
    const v = (html.match(/js\/main\.js\?v=([a-z0-9]+)/) || [])[1];
    if (v && v !== MY_BUILD) { newBuild = v; showUpdate(); }
  } catch (e) { /* offline: try later */ }
}
function showUpdate() {
  if (!newBuild || $('updBar')) return;
  if (document.body.dataset.screen === 'game' && game && game.s.winner == null) return;   // after the duel
  const el = document.createElement('div'); el.id = 'updBar'; el.setAttribute('role', 'status');
  el.innerHTML = '<span>A new version of Pony Sim is out.</span><button class="go" data-u="go">Refresh</button><button class="alt" data-u="later" aria-label="Later">Later</button>';
  el.onclick = e => { const b = e.target.closest('[data-u]'); if (!b) return; if (b.dataset.u === 'go') location.reload(); else { el.remove(); newBuild = null; lastCheck = Date.now() + 20 * 60000; } };
  document.body.appendChild(el);
}
setInterval(() => { checkUpdate(); showUpdate(); }, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkUpdate(); showUpdate(); } });
addEventListener('focus', () => { checkUpdate(); showUpdate(); });
setInterval(showUpdate, 15000);   // picks the moment a duel ends

/* ---------- see the board during a choice ---------- */
// Every choice window gets a "See board" button. It tucks the window away without answering it, so you can read
// the board, open retirement areas, scenes, Story & Plans and card details; "Back to your choice" brings it back as it was.
let peeking = null;
function peekBoard() {
  if (peeking || !game) return;
  peeking = ['picker', 'choice', 'pop'].filter(id => !$(id).hidden);
  for (const id of peeking) $(id).hidden = true;
  hideInfo();
  const b = document.createElement('div'); b.id = 'peekBar'; b.setAttribute('role', 'status');
  b.innerHTML = `<span>Looking at the board. Your choice is waiting${pending && pending.title ? `: <b>${esc(pending.title)}</b>` : ''}.</span><button class="go" data-p="back">Back to your choice</button>`;
  b.onclick = e => { if (e.target.closest('[data-p=back]')) endPeek(true); };
  document.body.appendChild(b); b.querySelector('button').focus({ preventScroll: true });
}
function endPeek(restore) {
  if (!peeking) return;
  const ids = peeking; peeking = null;
  $('peekBar')?.remove();
  if (restore && pending) for (const id of ids) $(id).hidden = false;
}
// add the button to whichever choice window opens
function addPeekBtn(el) {
  if (!game || el.hidden || document.body.dataset.screen !== 'game') return;
  const sheet = el.querySelector('.sheet') || (el.id === 'pop' ? el : null);
  if (!sheet || sheet.querySelector('.peekbtn')) return;
  const b = document.createElement('button'); b.className = 'peekbtn'; b.type = 'button'; b.title = 'Hide this for a moment to look at the board';
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>See board';
  b.onclick = e => { e.stopPropagation(); peekBoard(); };
  sheet.prepend(b);
}
for (const id of ['picker', 'choice', 'pop']) new MutationObserver(() => addPeekBtn($(id))).observe($(id), { attributes: true, attributeFilter: ['hidden'], childList: true });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && peeking && $('info').hidden && $('pile').hidden) endPeek(true); });

/* ---------- daily challenge complete ---------- */
// A big moment over the results: a badge drops in, ribbons burst, the streak counts up, then it tucks into the results window.
function celebrateDaily() {
  const ch = Challenge.daily(db), p = Challenge.progress(), packs = Journey.isOn() ? Journey.DAILY_PACKS : 0;
  sfx.fanfare?.();
  const el = document.createElement('div'); el.id = 'dailyDone'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
  const colors = ['#ff6b9d', '#ffa94d', '#ffe066', '#69db7c', '#4dabf7', '#b197fc'];
  const bits = anim.reduced ? '' : Array.from({ length: 46 }, (_, i) => `<i style="--x:${(Math.random() * 2 - 1) * 46}vw;--y:${-20 - Math.random() * 50}vh;--r:${Math.random() * 720 - 360}deg;--d:${0.9 + Math.random() * 0.9}s;--c:${colors[i % colors.length]};--w:${6 + Math.random() * 8}px"></i>`).join('');
  el.innerHTML = `<div class="ddburst">${bits}</div><div class="ddcard"><div class="ddbadge"><svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 4l7.6 15.4 17 2.5-12.3 12 2.9 16.9L32 42.8l-15.2 8 2.9-16.9-12.3-12 17-2.5z" fill="#ffd84d" stroke="#e8a800" stroke-width="3" stroke-linejoin="round"/><path d="M22 31l7 7 13-14" fill="none" stroke="#7a4e10" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
    <h2>Daily challenge complete!</h2><p class="ddwhat">${esc(ch.title)}</p>
    <div class="ddrow"><span class="ddstreak"><b id="ddStreak">${Math.max(0, p.streak - 1)}</b> day streak</span>${packs ? `<span class="ddpacks">+${packs} packs</span>` : ''}</div>
    <button class="go" data-dd="ok">Nice!</button></div>`;
  document.body.appendChild(el);
  // the streak ticks up to its new value
  setTimeout(() => { const s = $('ddStreak'); if (s) { s.textContent = p.streak; s.classList.add('bump'); } }, anim.reduced ? 0 : 900);
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 350); };
  el.onclick = e => { if (e.target === el || e.target.closest('[data-dd]')) close(); };
  setTimeout(() => el.querySelector('[data-dd]')?.focus({ preventScroll: true }), 50);
  setTimeout(() => { if (document.body.contains(el)) close(); }, 9000);
  renderDaily();
}
window.__celebrateDaily = celebrateDaily;   // for tests
