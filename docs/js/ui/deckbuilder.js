// Deck builder: browse every card, filter, build a legal deck, save it, share it as a code.
import { artOptions, currentArt, setArt, uploadArt, deleteCustomArt, deckArt, useArtSet } from './arts.js?v=my3sxmd5';
import { CONFIG } from '../config.js?v=my3sxmd5';
import { makeProxyPdf, proxyList } from './proxies.js?v=my3sxmd5';
import { SORTS, sortCards, savedSort, saveSort, sortOptions } from './sorts.js?v=my3sxmd5';
import { faceCanvas, bodyText, richText } from './cardart.js?v=my3sxmd5';
import { scriptStatus } from '../engine/engine.js?v=my3sxmd5';
import * as Journey from '../journey.js?v=my3sxmd5';
import * as Decks from '../decks.js?v=my3sxmd5';
import { loadCollection, ownedById, loadIrl } from '../packs.js?v=my3sxmd5';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TYPES = [['', 'All types'], ['character', 'Characters'], ['event', 'Events'], ['item', 'Items'], ['scene', 'Scenes'], ['story', 'Story'], ['main-character', 'Main Characters']];
const TYPE_ORDER = { character: 0, event: 1, item: 2 };

let db, starters, cards, deck, onPlay, onClose, filtered = [], scriptCache = new Map(), toastFn, detailsFn;

export function initDeckBuilder(opts) {
  db = opts.db; starters = opts.starters; onPlay = opts.onPlay; onClose = opts.onClose; toastFn = opts.toast; detailsFn = opts.details;
  cards = [...db.values()].filter(c => c.set !== 'TK');
  const sets = [...new Set(cards.map(c => c.set))];
  $('fSet').innerHTML = `<option value="">All sets</option>` + sets.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
  $('fType').innerHTML = TYPES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  const SHORT = { '': 'All', 'main-character': 'Leaders' };
  $('fTypeChips').innerHTML = TYPES.map(([v, l]) => `<button type="button" data-t="${v}" aria-pressed="${v === ''}">${SHORT[v] || l}</button>`).join('');
  $('fTypeChips').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; $('fType').value = b.dataset.t; for (const x of $('fTypeChips').children) x.setAttribute('aria-pressed', x === b); renderGrid(); };
  $('fSort').innerHTML = sortOptions(savedSort('editor'));
  $('fSort').addEventListener('input', () => saveSort('editor', $('fSort').value));
  for (const id of ['fText', 'fSet', 'fType', 'fCost', 'fScripted', 'fUpcoming', 'fOwned', 'fSort']) $(id).addEventListener('input', renderGrid);
  $('grid').addEventListener('click', onGridClick);
  $('grid').addEventListener('contextmenu', e => { const t = e.target.closest('[data-id]'); if (t) { e.preventDefault(); removeCard(t.dataset.id); } });
  $('deckList').addEventListener('click', onListClick);
  $('deckList').addEventListener('contextmenu', e => { const t = e.target.closest('[data-card]'); if (t) { e.preventDefault(); addCard(t.dataset.card); preview(t.dataset.card); } });
  const hov = e => { const t = e.target.closest('[data-card],[data-card-hover],.tile[data-id]'); if (t) preview(t.dataset.card || t.dataset.cardHover || t.dataset.id); };
  $('deckList').addEventListener('mouseover', hov); $('grid').addEventListener('mouseover', hov);
  $('deckList').addEventListener('focusin', hov); $('grid').addEventListener('focusin', hov);
  $('bPreview').addEventListener('click', async e => {
    const a = e.target.closest('[data-padd]'), r = e.target.closest('[data-prem]'), ar = e.target.closest('[data-art]'), ad = e.target.closest('[data-artdel]');
    if (a) { addCard(a.dataset.padd); preview(a.dataset.padd); }
    if (r) { removeCard(r.dataset.prem); preview(r.dataset.prem); }
    if (ar) { setArt(db, ar.dataset.for, ar.dataset.art); artChanged(ar.dataset.for); }
    if (ad) { await deleteCustomArt(db, ad.dataset.for, ad.dataset.artdel); artChanged(ad.dataset.for); }
  });
  $('bPreview').addEventListener('change', async e => {
    const f = e.target.closest('[data-artup]'); if (!f || !f.files[0]) return;
    try { await uploadArt(db, f.dataset.artup, f.files[0]); artChanged(f.dataset.artup); toastFn(db.get(f.dataset.artup).type === 'main-character' ? 'Custom leader art saved. Online, your rival sees it too unless they hide custom art.' : 'Your picture is now this card\'s art.'); }
    catch (err) { toastFn(err.message); }
  });
  // keep the preview on a card while you work with its art
  $('bPreview').addEventListener('mouseover', e => e.stopPropagation());
  $('dName').addEventListener('input', () => { deck.name = $('dName').value.slice(0, 60); });
  $('bSave').onclick = save; $('bCopy').onclick = copyCode; $('bPonyRec').onclick = copyPonyRec;
  try { $('bOwned').checked = localStorage.getItem('ponytcg.showOwned') === '1'; } catch (e) { /* storage blocked */ }
  $('bOwned').onchange = () => { try { localStorage.setItem('ponytcg.showOwned', $('bOwned').checked ? '1' : '0'); } catch (e) { /* storage blocked */ } renderDeck(); }; $('bProxy').onclick = () => printProxies(); $('bImport').onclick = importCode; $('bPlay').onclick = play;
  $('bNew').onclick = () => openDeck(Decks.blankDeck()); $('bDelete').onclick = del; $('bClose').onclick = () => { useArtSet(db, null); onClose(); };
  $('bFrom').addEventListener('change', e => { const v = e.target.value; e.target.value = ''; if (!v) return; const src = [...starters, ...Decks.loadSaved()].find(d => d.id === v); if (src) openDeck(Decks.cloneDeck(src, src.name.replace(/ starter deck$/, '') + ' (custom)')); });
  $('deckSum').addEventListener('click', () => document.body.classList.toggle('deckopen'));
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { paintTile(e.target); io.unobserve(e.target); } }), { rootMargin: '300px' });
  initDeckBuilder.io = io;
}

let fromPacks = {}, real = {}, owned = {};
function ownedMap() {
  const m = $('fOwned').value;
  if (m === 'journey') return Journey.unlocked(starters);
  if (m === 'real') return real;
  if (m === 'packs') return fromPacks;
  const o = { ...fromPacks }; for (const [k, v] of Object.entries(real)) o[k] = Math.max(o[k] || 0, v); return o;
}
export function openBuilder(d, opts = {}) {
  $('builder').hidden = false; document.body.dataset.screen = 'builder';
  fromPacks = ownedById(loadCollection()); real = loadIrl().byId;
  if (opts.owned) $('fOwned').value = opts.owned === true ? 'either' : opts.owned;
  // Journey: only unlocked cards (starter decks plus pulls) can go in a deck
  const jOn = Journey.isOn(), sel = $('fOwned');
  if (!sel.querySelector('option[value=journey]')) sel.insertAdjacentHTML('beforeend', '<option value="journey">Unlocked in Journey</option>');
  if (jOn) sel.value = 'journey'; else if (sel.value === 'journey') sel.value = '';
  sel.disabled = jOn; sel.title = jOn ? 'Journey is on: only cards you have unlocked can be used.' : '';
  openDeck(d ? JSON.parse(JSON.stringify(d)) : Decks.loadSaved()[0] || Decks.cloneDeck(starters[0], 'My first deck'));
}

function openDeck(d) {
  deck = d;
  useArtSet(db, deckArt(deck));   // this deck's art choices show on the cards while you edit it
  $('dName').value = deck.name;
  refreshFrom(); renderGrid(); renderDeck();
}

function refreshFrom() {
  const saved = Decks.loadSaved();
  $('bFrom').innerHTML = `<option value="">Start from…</option><optgroup label="Starter decks">${starters.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</optgroup>` +
    (saved.length ? `<optgroup label="Your decks">${saved.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</optgroup>` : '');
  $('bSaved').innerHTML = saved.length ? saved.map(d => `<button class="chip ${d.id === deck.id ? 'on' : ''}" data-open="${esc(d.id)}">${esc(d.name)}</button>`).join('') : '<span class="muted">No saved decks yet.</span>';
  $('bSaved').onclick = e => { const b = e.target.closest('[data-open]'); if (b) openDeck(JSON.parse(JSON.stringify(Decks.loadSaved().find(x => x.id === b.dataset.open)))); };
}

function scripted(c) {
  if (!scriptCache.has(c.id)) { const s = scriptStatus(c); scriptCache.set(c.id, s.ok === s.total); }
  return scriptCache.get(c.id);
}

/* ---------- card grid ---------- */
function renderGrid() {
  const q = $('fText').value.trim().toLowerCase(), set = $('fSet').value, type = $('fType').value, cost = $('fCost').value;
  const onlyScripted = $('fScripted').checked, upcoming = $('fUpcoming').checked, onlyOwned = !!$('fOwned').value;
  owned = ownedMap();
  filtered = cards.filter(c => {
    if (!upcoming && c.status !== 'released') return false;
    if (set && c.set !== set) return false;
    if (type && c.type !== type) return false;
    if (cost) { const v = c.cost ?? -1; if (cost === '5' ? v < 5 : v !== +cost) return false; }
    if (onlyScripted && !scripted(c)) return false;
    if (onlyOwned && !owned[c.id]) return false;
    if (q && !`${c.name} ${c.id} ${(c.kw || []).join(' ')} ${bodyText(c)} ${c.title || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });
  // a story is picked as a whole, so the browser shows one tile per story (its stage I card)
  const ROM = { I: 1, II: 2, III: 3, IV: 4 }, firstOf = {};
  for (const c of cards) if (c.type === 'story' && (!firstOf[c.title] || (ROM[c.stage] || 9) < (ROM[firstOf[c.title].stage] || 9))) firstOf[c.title] = c;
  const seen = new Set();
  filtered = filtered.flatMap(c => {
    if (c.type !== 'story') return [c];
    if (seen.has(c.title)) return [];
    seen.add(c.title); return [firstOf[c.title] || c];
  });
  filtered = sortCards(filtered, $('fSort').value, c => c, c => ({ owned: (real[c.id] || 0) + (fromPacks[c.id] || 0) }));
  const grid = $('grid');
  grid.innerHTML = filtered.map(c => `<button class="tile" data-id="${esc(c.id)}" aria-label="${esc(c.type === 'story' ? c.title + ' story, stages I to IV' : c.name)} ${esc(c.id)}"><span class="art"></span><span class="cnt" hidden></span>${scripted(c) ? '' : '<span class="warn" title="Some of this card\'s effects are not scripted yet">!</span>'}${real[c.id] || fromPacks[c.id] ? `<span class="own" title="Real cards / from packs">${real[c.id] ? 'real ' + real[c.id] : ''}${real[c.id] && fromPacks[c.id] ? ' · ' : ''}${fromPacks[c.id] ? 'pack ' + fromPacks[c.id] : ''}</span>` : ''}<span class="info" aria-hidden="true" title="Card details">i</span><span class="nm">${c.type === 'story' ? `${esc(c.title)}<small>Story I–IV</small>` : esc(c.name)}</span></button>`).join('') || '<p class="muted">No cards match.</p>';
  $('gridCount').textContent = type === 'story' ? `${filtered.length} stor${filtered.length === 1 ? 'y' : 'ies'}` : `${filtered.length} card${filtered.length === 1 ? '' : 's'}`;
  grid.querySelectorAll('.tile').forEach(t => initDeckBuilder.io.observe(t));
  updateCounts();
}

function paintTile(t) {
  const c = db.get(t.dataset.id), art = t.querySelector('.art');
  const fallback = () => { const im = new Image(); im.alt = ''; im.src = faceCanvas(c).toDataURL('image/webp', 0.8); art.replaceChildren(im); };
  if (CONFIG.useCardImages && c.thumb) {
    const im = new Image(); im.alt = ''; im.loading = 'lazy'; im.decoding = 'async';
    im.onerror = fallback; im.src = c.thumb; art.replaceChildren(im);
  } else fallback();
}

function inDeck(id) {
  const c = db.get(id); if (!c) return 0;
  if (c.type === 'main-character') return deck.mainCharacter === id ? 1 : 0;
  if (c.type === 'story') return deck.story.includes(id) ? 1 : 0;
  const list = c.type === 'scene' ? deck.scenes : deck.main;
  return (list.find(x => x.id === id) || {}).count || 0;
}

function updateCounts() {
  for (const t of $('grid').querySelectorAll('.tile')) {
    const n = inDeck(t.dataset.id), b = t.querySelector('.cnt');
    b.hidden = !n; b.textContent = '×' + n; t.classList.toggle('picked', n > 0);
  }
}

function onGridClick(e) {
  const t = e.target.closest('[data-id]'); if (!t) return;
  if (e.target.closest('.info') || $('fDetails').checked) showCard(t.dataset.id); else { addCard(t.dataset.id); preview(t.dataset.id); }
}

function addCard(id) {
  const c = db.get(id);
  const unl = Journey.isOn() ? Journey.unlocked(starters) : null;
  if (unl && (c.type === 'main-character' || c.type === 'story') && !unl[id]) { toastFn(`Journey: you haven't unlocked ${c.name} yet.`); return; }
  if (c.type === 'main-character') { deck.mainCharacter = id; }
  else if (c.type === 'story') {
    const set = cards.filter(x => x.type === 'story' && x.title === c.title);
    const byStage = ['I', 'II', 'III', 'IV'].map(s => set.find(x => x.stage === s));
    if (byStage.some(x => !x)) { toastFn(`The "${c.title}" story isn't complete in the card data.`); return; }
    if (unl && byStage.some(x => !unl[x.id])) { toastFn(`Journey: unlock all four "${c.title}" story cards first.`); return; }
    deck.story = byStage.map(x => x.id);
    toastFn(`Story set to ${c.title}.`);
  } else {
    const isScene = c.type === 'scene', list = isScene ? deck.scenes : deck.main;
    if (!isScene && !['character', 'event', 'item'].includes(c.type)) return;
    const total = Decks.count(list), cap = isScene ? Decks.LIMITS.scenes : Decks.LIMITS.main;
    const row = list.find(x => x.id === id);
    if (total >= cap) { toastFn(isScene ? 'The scene deck is full (15).' : 'The main deck is full (50).'); return; }
    if (row && !c.everyday && row.count >= Decks.LIMITS.copies) { toastFn(`You can have at most ${Decks.LIMITS.copies} copies of ${c.name}.`); return; }
    if (Journey.isOn() && !c.everyday) { const have = Journey.unlocked(starters)[id] || 0; if ((row ? row.count : 0) >= have) { toastFn(have ? `Journey: you've unlocked ${have} ${c.name}.` : `Journey: you haven't unlocked ${c.name} yet. Open packs to find it.`); return; } }
    if (row) row.count++; else list.push({ id, count: 1 });
  }
  renderDeck(); updateCounts();
}

function removeCard(id) {
  const c = db.get(id);
  if (c.type === 'main-character') { if (deck.mainCharacter === id) deck.mainCharacter = null; }
  else if (c.type === 'story') { deck.story = []; }
  else {
    const list = c.type === 'scene' ? deck.scenes : deck.main, row = list.find(x => x.id === id);
    if (!row) return;
    row.count--; if (!row.count) list.splice(list.indexOf(row), 1);
  }
  renderDeck(); updateCounts();
}

// show only Leaders (or Story cards) in the browser, so picking one is a click away
function pickType(t) {
  $('fType').value = t;
  for (const x of $('fTypeChips').children) x.setAttribute('aria-pressed', x.dataset.t === t);
  $('fText').value = ''; renderGrid();
  $('grid').scrollTop = 0;
  toastFn(t === 'main-character' ? 'Showing Leaders: click one to lead this deck.' : 'Showing stories: pick one and all four stages go in.');
}

/* ---------- deck panel: the deck shown as cards ---------- */
const cardImg = (c, cls = '') => `<img alt="${esc(c.name)}" data-fb="${esc(c.id)}" decoding="async" class="${cls}" src="${esc(thumbOf(c))}">`;
function renderDeck() {
  const main = Decks.count(deck.main), sc = Decks.count(deck.scenes);
  const problems = Decks.validate(deck, db);
  const mainSorted = [...deck.main].sort((a, b) => { const A = db.get(a.id) || {}, B = db.get(b.id) || {}; return (TYPE_ORDER[A.type] ?? 9) - (TYPE_ORDER[B.type] ?? 9) || (A.cost ?? 0) - (B.cost ?? 0) || String(A.name).localeCompare(B.name) || String(a.id).localeCompare(b.id); });
  const mc = deck.mainCharacter && db.get(deck.mainCharacter), st = deck.story.map(id => db.get(id)).filter(Boolean);
  const curve = [0, 0, 0, 0, 0, 0, 0], byType = { character: 0, event: 0, item: 0 };
  for (const { id, count } of deck.main) { const c = db.get(id); if (c) { curve[Math.min(6, c.cost ?? 0)] += count; byType[c.type] = (byType[c.type] || 0) + count; } }
  const peak = Math.max(1, ...curve);
  // "Show which cards I own": copies beyond your real collection fade out
  real = loadIrl().byId; const showOwn = $('bOwned').checked, have = id => real[id] || 0;
  const one = (c, extra = '', miss = false) => `<button class="dc${miss ? ' miss' : ''}" data-card="${esc(c.id)}" aria-label="${esc(c.name)} ${esc(c.id)}${miss ? ', not owned' : ''}, click to remove">${cardImg(c)}${extra}</button>`;
  // each copy of a main deck card is shown on its own, like a laid-out deck
  const mainCards = mainSorted.flatMap(x => { const c = db.get(x.id); return c ? Array.from({ length: x.count }, (_, k) => { const miss = showOwn && k >= have(x.id); return one(c, miss ? '<span class="nown">not owned</span>' : '', miss); }) : []; }).join('');
  const sceneCards = deck.scenes.map(x => { const c = db.get(x.id), h = Math.min(have(x.id), x.count), miss = showOwn && h < x.count; return c ? one(c, `<span class="x">×${x.count}</span>${miss ? `<span class="nown${h ? ' part' : ''}">own ${h} of ${x.count}</span>` : ''}`, miss && !h) : ''; }).join('');
  const lead = c => showOwn && !have(c.id);
  if (showOwn) {
    const need = Decks.count(deck.main) + Decks.count(deck.scenes) + (mc ? 1 : 0) + st.length;
    const miss = proxyList(deck, { owned: real }).length;
    $('ownSum').className = 'ownsum' + (miss ? ' miss' : ''); $('ownSum').innerHTML = !need ? '' : miss ? `You own ${need - miss} of ${need} cards · ${miss} missing<button data-a="printMissing">Print the missing ones</button>` : `You own every card in this deck`;
    const pm = $('ownSum').querySelector('[data-a=printMissing]'); if (pm) pm.onclick = () => printProxies(true);
  } else $('ownSum').innerHTML = '';
  $('deckList').innerHTML = `
    <div class="dvhead">
      <div class="dvsec"><h4>Leader ${mc ? `<button class="lnk" data-leadart="${esc(mc.id)}">Custom art</button>` : ''}</h4><div class="dcards fixed">${mc ? `<button class="dc${lead(mc) ? ' miss' : ''}" data-pick="main-character" data-card-hover="${esc(mc.id)}" aria-label="Leader: ${esc(mc.name)}${lead(mc) ? ', not owned' : ''}. Click to choose a different leader">${cardImg(mc)}${lead(mc) ? '<span class="nown">not owned</span>' : ''}</button>` : '<button class="dc slot pick" data-pick="main-character">Choose a leader</button>'}</div></div>
      <div class="dvsec"><h4>Story ${st.length ? `<small class="muted">${esc(st[0].title)}</small>` : ''}</h4><div class="dcards fixed">${st.length ? st.map(c => `<button class="dc${lead(c) ? ' miss' : ''}" data-pick="story" data-card-hover="${esc(c.id)}" aria-label="Story stage ${esc(c.stage)}: ${esc(c.subtitle || c.name)}${lead(c) ? ', not owned' : ''}. Click to choose a different story">${cardImg(c)}${lead(c) ? '<span class="nown">not owned</span>' : ''}</button>`).join('') : ['I', 'II', 'III', 'IV'].map(r => `<button class="dc slot pick" data-pick="story" aria-label="Choose a story">${r}</button>`).join('')}</div></div>
    </div>
    <div class="dvsec"><h4>Main deck <small class="${main === 50 ? 'ok' : 'bad'}">${main}/50</small></h4><div class="dcards">${mainCards || '<span class="dc slot">Click cards on the right to add them</span>'}</div></div>
    <div class="dvsec"><h4>Scene deck <small class="${sc === 15 ? 'ok' : 'bad'}">${sc}/15</small></h4><div class="dcards">${sceneCards || '<span class="dc slot">Add 15 Scenes</span>'}</div></div>
    ${shortage(deck)}`;
  for (const im of $('deckList').querySelectorAll('img[data-fb]')) im.onerror = () => { im.onerror = null; im.src = faceCanvas(db.get(im.dataset.fb)).toDataURL('image/webp', 0.8); };
  $('dvBar').innerHTML = `<div class="curve" aria-label="Cost curve">${curve.map((n, i) => `<div><span style="height:${Math.round((n / peak) * 100)}%"></span><b>${i === 6 ? '6+' : i}</b><small>${n}</small></div>`).join('')}</div>
    <div class="counts"><span>Characters ${byType.character}</span><span>Events ${byType.event}</span><span>Items ${byType.item}</span></div>
    <p class="fix ${problems.length ? '' : 'ok'}">${problems.length ? esc(problems[0]) + (problems.length > 1 ? ` (and ${problems.length - 1} more)` : '') : 'This deck is legal and ready to play.'}</p>`;
  $('deckSum').innerHTML = `<b>${esc(deck.name)}</b> <span class="${main === 50 ? 'ok' : 'bad'}">Main ${main}/50</span> <span class="${sc === 15 ? 'ok' : 'bad'}">Scenes ${sc}/15</span>`;
  $('bStat').innerHTML = `<span class="${main === 50 ? 'ok' : ''}">Main ${main}/50</span><span class="${sc === 15 ? 'ok' : ''}">Scenes ${sc}/15</span><span class="${mc ? 'ok' : ''}">Leader ${mc ? '✓' : '–'}</span><span class="${st.length === 4 ? 'ok' : ''}">Story ${st.length === 4 ? '✓' : '–'}</span>`;
  $('bPlay').disabled = problems.length > 0;
  $('bPlay').title = problems.length ? problems[0] : 'Play with this deck';
  if (!previewId || !db.get(previewId)) preview(deck.mainCharacter || (deck.main[0] || {}).id); else preview(previewId);
}

// The big card on the left: whatever the pointer is over, or the leader
let previewId = null;
function preview(id) {
  const c = id && db.get(id), el = $('bPreview'); if (!el) return;
  previewId = id || null;
  if (!c) { el.innerHTML = '<p class="muted">Hover a card to see it here.</p>'; return; }
  const n = inDeck(id), wide = c.type === 'story';
  el.innerHTML = `<img alt="${esc(c.name)}" class="${wide ? 'wide' : ''}" src="${esc((CONFIG.useCardImages && c.img) || thumbOf(c))}">
    <h3>${esc(c.title || c.name)}</h3>
    <div class="meta">${esc(c.id)} · ${esc(c.type === 'main-character' ? 'Leader' : c.type)}${c.cost != null ? ' · cost ' + c.cost : ''}${c.insp != null ? ' · Inspiration ' + c.insp : ''}${(c.kw || []).length ? ' · ' + esc(c.kw.join(', ')) : ''}</div>
    <div class="txt">${bodyText(c) ? bodyText(c).split('\n').map(richText).join('<br>') : 'No ability.'}</div>
    ${scripted(c) ? '' : `<div class="warnp">Some of this card's effects aren't scripted yet.</div>`}
    <div class="incount">${n ? `In this deck: ${['main-character', 'story'].includes(c.type) ? 'yes' : '×' + n}` : 'Not in this deck'}</div>
    <div class="pacts"><button class="go" data-padd="${esc(id)}">Add</button><button class="alt" data-prem="${esc(id)}" ${n ? '' : 'disabled'}>Remove one</button></div>
    ${artRow(c)}`;
  const im = el.querySelector('img'); im.onerror = () => { im.onerror = null; im.src = faceCanvas(c).toDataURL(); };
  for (const t of el.querySelectorAll('.ao img[data-fb]')) t.onerror = () => { t.onerror = null; t.src = faceCanvas(db.get(t.dataset.fb) || c).toDataURL('image/webp', 0.7); };
}
// The art picker under the preview: other printings of the same card, your pictures, and an upload tile
function artRow(c) {
  const opts = artOptions(db, c), cur = currentArt(c.id);
  return `<div class="arts"><h4>Art <small>${c.type === 'main-character' ? 'Upload a picture to make a custom leader' : opts.length > 1 ? 'Pick which printing you see' : 'Upload your own picture'}</small></h4>
    <div class="artopts" role="radiogroup" aria-label="Art for ${esc(c.name)}">
      ${opts.map(o => `<span class="ao${o.key === cur ? ' on' : ''}"><button role="radio" aria-checked="${o.key === cur}" data-art="${esc(o.key)}" data-for="${esc(c.id)}" title="${esc(o.label)}"><img alt="${esc(o.label)}" data-fb="${esc(o.key.startsWith('print:') ? o.key.slice(6) : c.id)}" src="${esc(o.img)}"></button>${o.custom ? `<button class="adel" data-artdel="${esc(o.key.slice(7))}" data-for="${esc(c.id)}" aria-label="Delete this picture" title="Delete this picture">×</button>` : ''}</span>`).join('')}
      <label class="ao up" title="Upload your own picture"><input type="file" accept="image/*" data-artup="${esc(c.id)}"><span aria-hidden="true">+</span><span class="sr">Upload your own picture for ${esc(c.name)}</span></label>
    </div></div>`;
}
function artChanged(id) {
  if (Decks.loadSaved().some(d => d.id === deck.id)) Decks.upsert(deck);   // art belongs to the deck: keep a saved deck up to date
  preview(id); renderDeck();
  for (const t of $('grid').querySelectorAll(`.tile[data-id="${CSS.escape(id)}"]`)) paintTile(t);
}

// Which cards the deck needs more real copies of (information only)
function shortage(dk) {
  if (!Object.keys(real).length) return '';
  const need = {};
  for (const x of [...dk.main, ...dk.scenes]) need[x.id] = (need[x.id] || 0) + x.count;
  if (dk.mainCharacter) need[dk.mainCharacter] = (need[dk.mainCharacter] || 0) + 1;
  for (const id of dk.story || []) need[id] = (need[id] || 0) + 1;
  const short = Object.entries(need).filter(([id, n]) => (real[id] || 0) < n);
  if (!short.length) return '<section><p class="ok">You own every card in this deck in real life.</p></section>';
  return `<section><h3>Missing real copies</h3><ul>${short.slice(0, 30).map(([id, n]) => `<li><span class="nm" data-info="${esc(id)}">${esc((db.get(id) || {}).name || id)}</span><span class="muted">have ${real[id] || 0} of ${n}</span></li>`).join('')}</ul>${short.length > 30 ? `<p class="muted">…and ${short.length - 30} more.</p>` : ''}</section>`;
}

function onListClick(e) {
  const la = e.target.closest('[data-leadart]'); if (la) { preview(la.dataset.leadart); const up = $('bPreview').querySelector('[data-artup]'); if (up && getComputedStyle($('bPreview')).display !== 'none') up.click(); else showCard(la.dataset.leadart); return; }
  const pk = e.target.closest('[data-pick]'); if (pk) { pickType(pk.dataset.pick); return; }
  const dc = e.target.closest('[data-card]'); if (dc) { removeCard(dc.dataset.card); preview(dc.dataset.card); return; }
  const b = e.target.closest('button,[data-info]'); if (!b) return;
  if (b.dataset.dec) removeCard(b.dataset.dec);
  else if (b.dataset.inc) addCard(b.dataset.inc);
  else if (b.dataset.info) showCard(b.dataset.info);
}

const thumbOf = c => (CONFIG.useCardImages && (c.thumb || c.img)) || faceCanvas(c).toDataURL('image/webp', 0.8);
// arrows in the card viewer step through the cards the browser is showing
function navFor(id) { const list = filtered.map(c => c.id), at = list.indexOf(id); return at < 0 ? null : { list, at, open: x => showCard(x) }; }
function showCard(id) {
  const c = db.get(id); if (!c) return;
  if (detailsFn) {
    const canAdd = ['character', 'event', 'item', 'scene', 'story', 'main-character'].includes(c.type);
    detailsFn(c, canAdd ? [{ label: inDeck(id) && ['main-character', 'story'].includes(c.type) ? 'In this deck' : 'Add to deck', go: true, fn: () => { addCard(id); showCard(id); }, off: !!(inDeck(id) && ['main-character', 'story'].includes(c.type)) }, { label: 'Remove one', fn: () => { removeCard(id); showCard(id); }, off: !inDeck(id) }] : [], scripted(c) ? '' : "Some of this card's effects aren't scripted yet; in a game they're announced and skipped.", navFor(id));
    return;
  }
  const el = $('cardModal');
  el.innerHTML = `<div class="sheet small"><img alt="" src="${faceCanvas(c).toDataURL()}"><h2>${esc(c.name)}</h2><p class="muted">${esc(c.id)} · ${esc(c.type)}${c.cost != null ? ' · cost ' + c.cost : ''}${c.insp != null ? ' · inspiration ' + c.insp : ''}</p>
    <p>${bodyText(c).split('\n').map(richText).join('<br>')}</p>${scripted(c) ? '' : '<p class="bad">Some of this card\'s effects aren\'t scripted yet; in a game they are announced and skipped.</p>'}
    <div class="row"><button class="go" data-a="add">Add</button><button class="alt" data-a="rem">Remove</button><button class="alt" data-a="close">Close</button></div></div>`;
  el.hidden = false;
  el.onclick = e => { const a = e.target.dataset.a; if (a === 'add') addCard(id); if (a === 'rem') removeCard(id); if (a === 'close' || e.target === el) el.hidden = true; };
}

/* ---------- actions ---------- */
function save() {
  deck.name = $('dName').value.trim() || 'Untitled deck';
  if (Decks.upsert(deck)) { toastFn(`Saved "${deck.name}" in this browser.`); refreshFrom(); }
  else toastFn("Couldn't save here (this browser blocks storage). Use Copy deck code to keep it.");
}
function del() {
  if (!Decks.loadSaved().some(d => d.id === deck.id)) { openDeck(Decks.blankDeck()); return; }
  const el = $('cardModal');
  el.innerHTML = `<div class="sheet small"><h2>Delete "${esc(deck.name)}"?</h2><p>This removes it from this browser. It can't be undone, so copy its deck code first if you might want it back.</p><div class="row"><button class="go" data-a="yes">Delete</button><button class="alt" data-a="no">Keep it</button></div></div>`;
  el.hidden = false;
  el.onclick = e => { const a = e.target.dataset.a; if (a === 'yes') { Decks.remove(deck.id); el.hidden = true; toastFn('Deck deleted.'); openDeck(Decks.loadSaved()[0] || Decks.blankDeck()); } else if (a === 'no' || e.target === el) el.hidden = true; };
}
async function copyCode() {
  const code = Decks.encode(deck);
  try { await navigator.clipboard.writeText(code); toastFn('Deck code copied.'); }
  catch (e) { showText('Deck code', code); }
}
// Proxy sheets: pick what to print, then build the PDF (the maker loads only when used)
function printProxies(missingFirst = false) {
  real = loadIrl().byId;
  const el = $('cardModal'), n = o => proxyList(deck, o).length;
  el.innerHTML = `<div class="sheet small"><h2>Print proxies</h2><p class="muted">An A4 PDF with 9 cards per page at real card size (63 × 88 mm) and cut marks. Print it at 100% (actual size), not "fit to page".</p>
    <div class="pxopts"><label><input type="checkbox" data-o="leader" checked> Leader and story cards</label><label><input type="checkbox" data-o="main" checked> Main deck</label><label><input type="checkbox" data-o="scenes" checked> Scene deck</label><label><input type="checkbox" data-o="single"> Only one copy of each card</label><label class="pxmiss"><input type="checkbox" data-o="missing" ${missingFirst ? 'checked' : ''}><span>Only cards I don't own<small>Uses My real cards in the Collection: prints just the copies you're missing.</small></span></label></div>
    <p id="pxInfo"></p><div class="pxbar" hidden><i></i></div><p class="bad" id="pxErr"></p>
    <div class="row"><button class="go" data-a="make">Make PDF</button><button class="alt" data-a="close">Close</button></div></div>`;
  el.hidden = false;
  const opts = () => { const o = Object.fromEntries([...el.querySelectorAll('[data-o]')].map(b => [b.dataset.o, b.checked])); if (o.missing) o.owned = real; return o; };
  const info = () => { const c = n(opts()); el.querySelector('#pxInfo').textContent = c ? `${c} card${c === 1 ? '' : 's'} on ${Math.ceil(c / 9)} page${c > 9 ? 's' : ''}.` : opts().missing ? 'You already own every card selected.' : 'Nothing selected.'; el.querySelector('[data-a=make]').disabled = !c; };
  info(); el.oninput = info;
  el.onclick = async e => {
    const a = e.target.dataset.a;
    if (a === 'close' || e.target === el) { if (!el.dataset.busy) el.hidden = true; return; }
    if (a !== 'make' || el.dataset.busy) return;
    const btn = e.target, bar = el.querySelector('.pxbar'), err = el.querySelector('#pxErr');
    el.dataset.busy = '1'; btn.disabled = true; btn.textContent = 'Making…'; bar.hidden = false; err.textContent = '';
    try {
      const r = await makeProxyPdf(deck, db, opts(), f => (bar.firstElementChild.style.width = Math.round(f * 100) + '%'));
      el.querySelector('#pxInfo').textContent = `Saved "${r.name}": ${r.cards} cards on ${r.pages} page${r.pages === 1 ? '' : 's'}.${r.drawn ? ` ${r.drawn} card picture${r.drawn === 1 ? "" : "s"} couldn't load, so the drawn version is printed for ${r.drawn === 1 ? 'it' : 'them'}.` : ''}`;
      btn.textContent = 'Make again';
    } catch (ex) { err.textContent = ex.message; btn.textContent = 'Try again'; }
    delete el.dataset.busy; btn.disabled = false;
  };
}
// A list PonyRec's deck builder can read: copy it, then say where to paste it
async function copyPonyRec() {
  const text = Decks.toPonyRecText(deck, db);
  if (!text) { toastFn('Add some cards first.'); return; }
  let copied = false; try { await navigator.clipboard.writeText(text); copied = true; } catch (e) { /* shown below to copy by hand */ }
  const el = $('cardModal');
  el.innerHTML = `<div class="sheet small"><h2>${copied ? 'Copied for PonyRec' : 'Deck list for PonyRec'}</h2>
    <ol class="prsteps"><li>On <a href="https://ponyrec.net/decks" target="_blank" rel="noopener">ponyrec.net</a>, sign in and start a new deck.</li><li>In the deck builder, press <b>Import / Export</b> and choose <b>Plain Text</b>.</li><li>Paste the list and press <b>Add to this deck</b>.</li></ol>
    <textarea readonly rows="7">${esc(text)}</textarea>${copied ? '' : '<p class="muted">Select the list and copy it.</p>'}
    <div class="row"><button class="go" data-a="copy">${copied ? 'Copy again' : 'Copy'}</button><button class="alt" data-a="close">Close</button></div></div>`;
  el.hidden = false;
  el.onclick = async e => {
    const a = e.target.dataset.a;
    if (a === 'copy') { try { await navigator.clipboard.writeText(text); toastFn('Deck list copied.'); } catch (err) { el.querySelector('textarea').select(); } }
    else if (a === 'close' || e.target === el) el.hidden = true;
  };
}
function showText(title, text) {
  const el = $('cardModal');
  el.innerHTML = `<div class="sheet small"><h2>${esc(title)}</h2><textarea readonly rows="5">${esc(text)}</textarea><p class="muted">Select it and copy.</p><div class="row"><button class="alt" data-a="close">Close</button></div></div>`;
  el.hidden = false; el.onclick = e => { if (e.target.dataset.a === 'close' || e.target === el) el.hidden = true; };
}
function importCode() {
  const el = $('cardModal');
  el.innerHTML = `<div class="sheet small"><h2>Import a deck</h2><label for="impText">Paste a PonyRec deck link or code, or a Pony Sim deck code</label><textarea id="impText" rows="4" placeholder="https://ponyrec.net/decks/…"></textarea><p class="bad" id="impErr"></p><div class="row"><button class="go" data-a="ok">Import</button><button class="alt" data-a="close">Cancel</button></div></div>`;
  el.hidden = false;
  el.onclick = async e => {
    const a = e.target.dataset.a;
    if (a === 'ok') {
      try { $('impErr').textContent = ''; const { deck: d, missing } = await Decks.importAny($('impText').value, db); el.hidden = true; openDeck(d); const sideN = (d.side || []).reduce((t, e) => t + e.count, 0); toastFn(`Imported "${d.name}". Save it to keep it.` + (sideN ? ` ${sideN} sideboard card${sideN > 1 ? 's were' : ' was'} left out of the deck.` : '') + (missing.length ? ` ${missing.length} card${missing.length > 1 ? 's' : ''} aren't in Pony Sim yet.` : '')); }
      catch (err) { $('impErr').textContent = err.message; }
    }
    if (a === 'close' || e.target === el) el.hidden = true;
  };
}
function play() {
  if (Decks.validate(deck, db).length) return;
  deck.name = $('dName').value.trim() || deck.name;
  Decks.upsert(deck);
  onPlay(deck);
}
