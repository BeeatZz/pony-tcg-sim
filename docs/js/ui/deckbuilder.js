// Deck builder: browse every card, filter, build a legal deck, save it, share it as a code.
import { CONFIG } from '../config.js?v=my104ku8';
import { faceCanvas, bodyText } from './cardart.js?v=my104ku8';
import { scriptStatus } from '../engine/engine.js?v=my104ku8';
import * as Journey from '../journey.js?v=my104ku8';
import * as Decks from '../decks.js?v=my104ku8';
import { loadCollection, ownedById, loadIrl } from '../packs.js?v=my104ku8';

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
  for (const id of ['fText', 'fSet', 'fType', 'fCost', 'fScripted', 'fUpcoming', 'fOwned']) $(id).addEventListener('input', renderGrid);
  $('grid').addEventListener('click', onGridClick);
  $('grid').addEventListener('contextmenu', e => { const t = e.target.closest('[data-id]'); if (t) { e.preventDefault(); removeCard(t.dataset.id); } });
  $('deckList').addEventListener('click', onListClick);
  $('dName').addEventListener('input', () => { deck.name = $('dName').value.slice(0, 60); });
  $('bSave').onclick = save; $('bCopy').onclick = copyCode; $('bImport').onclick = importCode; $('bPlay').onclick = play;
  $('bNew').onclick = () => openDeck(Decks.blankDeck()); $('bDelete').onclick = del; $('bClose').onclick = () => onClose();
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
  const grid = $('grid');
  grid.innerHTML = filtered.map(c => `<button class="tile" data-id="${esc(c.id)}" aria-label="${esc(c.name)} ${esc(c.id)}"><span class="art"></span><span class="cnt" hidden></span>${scripted(c) ? '' : '<span class="warn" title="Some of this card\'s effects are not scripted yet">!</span>'}${real[c.id] || fromPacks[c.id] ? `<span class="own" title="Real cards / from packs">${real[c.id] ? 'real ' + real[c.id] : ''}${real[c.id] && fromPacks[c.id] ? ' · ' : ''}${fromPacks[c.id] ? 'pack ' + fromPacks[c.id] : ''}</span>` : ''}<span class="info" aria-hidden="true" title="Card details">i</span><span class="nm">${esc(c.name)}</span></button>`).join('') || '<p class="muted">No cards match.</p>';
  $('gridCount').textContent = `${filtered.length} card${filtered.length === 1 ? '' : 's'}`;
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
  if (e.target.closest('.info') || $('fDetails').checked) showCard(t.dataset.id); else addCard(t.dataset.id);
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

/* ---------- deck panel ---------- */
function renderDeck() {
  const main = Decks.count(deck.main), sc = Decks.count(deck.scenes);
  const problems = Decks.validate(deck, db);
  const row = (id, n) => { const c = db.get(id); return `<li><button class="mini" data-dec="${esc(id)}" aria-label="Remove one">−</button><span class="q">${n}</span><span class="nm" data-info="${esc(id)}">${esc(c ? c.name : id)}</span><span class="muted id">${esc(id)}</span>${c && c.cost != null ? `<span class="cost">${c.cost}</span>` : ''}<button class="mini" data-inc="${esc(id)}" aria-label="Add one">+</button></li>`; };
  const mainSorted = [...deck.main].sort((a, b) => { const A = db.get(a.id) || {}, B = db.get(b.id) || {}; return (TYPE_ORDER[A.type] ?? 9) - (TYPE_ORDER[B.type] ?? 9) || (A.cost ?? 0) - (B.cost ?? 0) || String(A.name).localeCompare(B.name); });
  const mc = deck.mainCharacter && db.get(deck.mainCharacter), st = deck.story.map(id => db.get(id)).filter(Boolean);
  const curve = [0, 0, 0, 0, 0, 0, 0];
  for (const { id, count } of deck.main) { const c = db.get(id); if (c) curve[Math.min(6, c.cost ?? 0)] += count; }
  const peak = Math.max(1, ...curve);
  const GRP = { character: 'Characters', event: 'Events', item: 'Items' };
  let lastT = null;
  const mainRows = mainSorted.map(x => { const t = (db.get(x.id) || {}).type; const h = t !== lastT ? `<li class="grp">${GRP[t] || 'Other'} · ${deck.main.filter(y => (db.get(y.id) || {}).type === t).reduce((a, y) => a + y.count, 0)}</li>` : ''; lastT = t; return h + row(x.id, x.count); }).join('');
  $('deckList').innerHTML = `
    <section><h3>Leader</h3>${mc ? `<div class="lead"><img alt="${esc(mc.name)}" data-info="${esc(mc.id)}" src="${esc(thumbOf(mc))}"><span class="t"><b data-info="${esc(mc.id)}">${esc(mc.name)}</b><small>${esc(mc.id)} · Main Character</small></span></div>` : '<p class="empty">Pick <b>Leaders</b> above and click one to lead this deck.</p>'}</section>
    <section><h3>Story</h3>${st.length ? `<div class="lead"><img alt="${esc(st[0].title)}" data-info="${esc(st[0].id)}" src="${esc(thumbOf(st[0]))}"><span class="t"><b data-info="${esc(st[0].id)}">${esc(st[0].title)}</b><span class="stages">${st.map(c => `<span title="${esc(c.subtitle || c.name)}">${esc(c.stage)}</span>`).join('')}</span></span></div>` : '<p class="empty">Click any <b>Story</b> card to use its whole four-part story.</p>'}</section>
    <section><h3>Main deck <span class="${main === 50 ? 'ok' : 'bad'}">${main}/50</span></h3>
      <div class="curve" aria-label="Cost curve">${curve.map((n, i) => `<div><span style="height:${Math.round((n / peak) * 100)}%"></span><b>${i === 6 ? '6+' : i}</b><small>${n}</small></div>`).join('')}</div>
      <ul>${mainRows || '<li class="empty">Click Characters, Events and Items to add them.</li>'}</ul></section>
    <section><h3>Scene deck <span class="${sc === 15 ? 'ok' : 'bad'}">${sc}/15</span></h3><ul>${deck.scenes.map(x => row(x.id, x.count)).join('') || '<li class="empty">Click Scenes to add them.</li>'}</ul></section>
    ${shortage(deck)}
    <section class="problems">${problems.length ? `<h3>To fix</h3><ul>${problems.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : '<p class="ok">This deck is legal and ready to play.</p>'}</section>`;
  $('deckSum').innerHTML = `<b>${esc(deck.name)}</b> <span class="${main === 50 ? 'ok' : 'bad'}">Main ${main}/50</span> <span class="${sc === 15 ? 'ok' : 'bad'}">Scenes ${sc}/15</span> <span class="${mc ? 'ok' : 'bad'}">MC ${mc ? '✓' : '–'}</span> <span class="${st.length === 4 ? 'ok' : 'bad'}">Story ${st.length === 4 ? '✓' : '–'}</span>`;
  for (const im of $('deckList').querySelectorAll('.lead img')) im.onerror = () => { im.onerror = null; im.src = faceCanvas(db.get(im.dataset.info)).toDataURL('image/webp', 0.8); };
  $('bStat').innerHTML = `<span class="${main === 50 ? 'ok' : ''}">Main ${main}/50</span><span class="${sc === 15 ? 'ok' : ''}">Scenes ${sc}/15</span><span class="${mc ? 'ok' : ''}">Leader ${mc ? '✓' : '–'}</span><span class="${st.length === 4 ? 'ok' : ''}">Story ${st.length === 4 ? '✓' : '–'}</span>`;
  $('bPlay').disabled = problems.length > 0;
  $('bPlay').title = problems.length ? problems[0] : 'Play with this deck';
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
  const b = e.target.closest('button,[data-info]'); if (!b) return;
  if (b.dataset.dec) removeCard(b.dataset.dec);
  else if (b.dataset.inc) addCard(b.dataset.inc);
  else if (b.dataset.info) showCard(b.dataset.info);
}

const thumbOf = c => (CONFIG.useCardImages && (c.thumb || c.img)) || faceCanvas(c).toDataURL('image/webp', 0.8);
function showCard(id) {
  const c = db.get(id); if (!c) return;
  if (detailsFn) {
    const canAdd = ['character', 'event', 'item', 'scene', 'story', 'main-character'].includes(c.type);
    detailsFn(c, canAdd ? [{ label: inDeck(id) && ['main-character', 'story'].includes(c.type) ? 'In this deck' : 'Add to deck', go: true, fn: () => { addCard(id); showCard(id); }, off: !!(inDeck(id) && ['main-character', 'story'].includes(c.type)) }, { label: 'Remove one', fn: () => { removeCard(id); showCard(id); }, off: !inDeck(id) }] : [], scripted(c) ? '' : "Some of this card's effects aren't scripted yet; in a game they're announced and skipped.");
    return;
  }
  const el = $('cardModal');
  el.innerHTML = `<div class="sheet small"><img alt="" src="${faceCanvas(c).toDataURL()}"><h2>${esc(c.name)}</h2><p class="muted">${esc(c.id)} · ${esc(c.type)}${c.cost != null ? ' · cost ' + c.cost : ''}${c.insp != null ? ' · inspiration ' + c.insp : ''}</p>
    <p>${esc(bodyText(c)).replace(/\n/g, '<br>')}</p>${scripted(c) ? '' : '<p class="bad">Some of this card\'s effects aren\'t scripted yet; in a game they are announced and skipped.</p>'}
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
      try { $('impErr').textContent = ''; const { deck: d, missing } = await Decks.importAny($('impText').value, db); el.hidden = true; openDeck(d); toastFn(`Imported "${d.name}". Save it to keep it.` + (missing.length ? ` ${missing.length} card${missing.length > 1 ? 's' : ''} aren't in Pony Sim yet.` : '')); }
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
