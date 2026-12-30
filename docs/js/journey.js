// Journey: an optional progression mode, just for fun.
// With Journey on, decks may only use cards you've unlocked: every starter deck's cards (once, plus extra copies bought) plus what
// you've pulled from packs while Journey is on (Journey has its own collection, apart from free play). Packs then cost one pack ticket each; tickets come from a welcome gift
// and from daily challenges (3 per challenge) and wins (1 against the computer, 2 against a player). With Journey off, everything is open and packs are free.
//
// Tickets are kept as "earned" and "spent" totals so two devices can be merged without losing or
// duplicating any (the larger of each total wins).
import * as Store from './store.js?v=my9p43kr';
import { loadCollection } from './packs.js?v=my9p43kr';

export const WELCOME_PACKS = 5, DAILY_PACKS = 3, WIN_AI_PACKS = 1, WIN_ONLINE_PACKS = 2;

function state() {
  const s = Store.read('journey', null) || { on: false, earned: 0, spent: 0, welcomed: false, split: true };
  // Journey used to share one collection with free play. Now it has its own; since the old pulls can't be
  // told apart, they stay in free play and every ticket already spent in Journey is given back.
  if (!s.split) { s.split = true; s.earned = (s.earned || 0) + (s.spent || 0); Store.write('journey', s, { silent: true }); }
  // Every player owns each starter deck once; starterBuys counts the extra copies bought with "Open a starter".
  if (!s.starterBuys || s.starterBuys['*']) { const b = { ...(s.starterBuys || {}) }; delete b['*']; s.starterBuys = b; Store.write('journey', s, { silent: true }); }
  return s;
}
function save(s) { Store.write('journey', s); }

export const isOn = () => state().on;
// Extra starter decks bought in Journey: { deckId: copies } (everyone also owns each starter once)
export const starterBuys = () => ({ ...state().starterBuys });
export const needsFirstStarter = () => false;   // everyone starts with every starter deck
export function buyStarter(id) { const s = state(); s.starterBuys = { ...(s.starterBuys || {}) }; s.starterBuys[id] = (s.starterBuys[id] || 0) + 1; save(s); }
// Cards lent by today's daily challenge (set by main.js from Challenge.requiredCards); not part of the collection
let lent = {};
export function lend(map) { lent = map || {}; }
export const lentCount = id => lent[id] || 0;
export const tickets = () => { const s = state(); return Math.max(0, (s.earned || 0) - (s.spent || 0)); };

export function setOn(on) {
  const s = state(); s.on = !!on;
  if (on && !s.welcomed) { s.welcomed = true; s.earned = (s.earned || 0) + WELCOME_PACKS; }
  save(s);
}
export function earn(n) { const s = state(); s.earned = (s.earned || 0) + n; save(s); }
export function spend(n = 1) { const s = state(); if (tickets() < n) return false; s.spent = (s.spent || 0) + n; save(s); return true; }

// How many copies of each card you may use: starter decks (the most copies any one starter has) plus pulls
export function unlocked(starters) {
  const out = {};
  const buys = state().starterBuys || {};
  for (const d of starters) {
    // every starter once (the most copies any one starter has); extra copies bought are added below
    const add = (id, n) => { out[id] = Math.max(out[id] || 0, n); };
    for (const x of [...d.main, ...d.scenes]) add(x.id, x.count);
    if (d.mainCharacter) add(d.mainCharacter, 1);
    for (const id of d.story || []) add(id, 1);
  }
  for (const d of starters) {
    const extra = buys[d.id] || 0; if (!extra) continue;
    for (const x of [...d.main, ...d.scenes]) out[x.id] = (out[x.id] || 0) + x.count * extra;
    if (d.mainCharacter) out[d.mainCharacter] = (out[d.mainCharacter] || 0) + extra;
    for (const id of d.story || []) out[id] = (out[id] || 0) + extra;
  }
  for (const [id, n] of Object.entries(lent)) out[id] = Math.max(out[id] || 0, n);   // today's daily challenge cards
  const pulled = loadCollection('journey').byId || {};
  for (const [id, n] of Object.entries(pulled)) out[id] = (out[id] || 0) + n;
  return out;
}

// Cards in a deck that go beyond what's unlocked: [{ id, need, have }]
export function missing(deck, starters, db) {
  const have = unlocked(starters), need = {};
  for (const x of [...(deck.main || []), ...(deck.scenes || [])]) need[x.id] = (need[x.id] || 0) + x.count;
  if (deck.mainCharacter) need[deck.mainCharacter] = (need[deck.mainCharacter] || 0) + 1;
  for (const id of deck.story || []) need[id] = (need[id] || 0) + 1;
  return Object.entries(need)
    .filter(([id, n]) => { const d = db.get(id); const h = have[id] || 0; return d && d.everyday ? h === 0 : h < n; })
    .map(([id, n]) => ({ id, need: n, have: have[id] || 0 }));
}
export const deckAllowed = (deck, starters, db) => missing(deck, starters, db).length === 0;

/* ---------- restart, with a 2-day undo ---------- */
// Restarting wipes the Journey collection, pack tickets and extra starters, and starts again with the welcome packs.
// The old Journey is kept on this device for 2 days so it can be brought back. Each Journey has a start time ("epoch"):
// when saves from two devices meet, the newer Journey wins, so a restart (or an undo) isn't undone by an older copy.
const UNDO_MS = 2 * 24 * 3600 * 1000, BACKUP = 'ponytcg.journeyBackup';
export function restart() {
  const s = state(), col = loadCollection('journey');
  try { localStorage.setItem(BACKUP, JSON.stringify({ at: Date.now(), slot: activeSlot(), journey: s, jcollection: col })); } catch (e) { /* storage full: restart anyway */ }
  Store.write('jcollection', { cards: {}, byId: {}, packs: 0, opened: {} }, { silent: true });
  save({ on: s.on, welcomed: true, split: true, starterBuys: {}, earned: WELCOME_PACKS, spent: 0, epoch: Date.now() });
}
export function undoInfo() {
  try { const b = JSON.parse(localStorage.getItem(BACKUP) || 'null'); if (!b || Date.now() - b.at > UNDO_MS) { if (b) localStorage.removeItem(BACKUP); return null; }
    return { slot: b.slot || 0, until: b.at + UNDO_MS, tickets: Math.max(0, (b.journey.earned || 0) - (b.journey.spent || 0)), cards: Object.values(b.jcollection.byId || {}).reduce((a, n) => a + n, 0) }; } catch (e) { return null; }
}
export function undoRestart() {
  const b = JSON.parse(localStorage.getItem(BACKUP) || 'null'); if (!b || Date.now() - b.at > UNDO_MS) return false;
  if ((b.slot || 0) !== activeSlot()) switchSlot(b.slot || 0);   // the undo goes back into the slot that was restarted
  Store.write('jcollection', b.jcollection, { silent: true });
  save({ ...b.journey, on: state().on, epoch: Date.now() });   // a fresh start time, so this copy wins over the restarted one everywhere
  localStorage.removeItem(BACKUP); return true;
}

/* ---------- save slots ---------- */
// Three Journeys side by side. The one in use lives in the usual journey/jcollection keys; the others wait in jslots.
// Journey on/off is a single switch: switching slots keeps it as it is.
const SLOTS = 3, emptyCol = () => ({ cards: {}, byId: {}, packs: 0, opened: {} });
const slotStore = () => { const js = Store.read('jslots', null) || {}; return { active: js.active || 0, slots: [0, 1, 2].map(i => (js.slots || [])[i] || null) }; };
export const activeSlot = () => slotStore().active;
export function slotsInfo() {
  const js = slotStore();
  return Array.from({ length: SLOTS }, (_, i) => {
    const d = i === js.active ? { journey: state(), jcollection: loadCollection('journey') } : js.slots[i];
    if (!d || !d.journey) return { i, active: i === js.active, empty: true };
    const j = d.journey, byId = (d.jcollection || {}).byId || {};
    return { i, active: i === js.active, empty: false, tickets: Math.max(0, (j.earned || 0) - (j.spent || 0)), cards: Object.values(byId).reduce((a, n) => a + n, 0),
      kinds: Object.keys(byId).length, packs: (d.jcollection || {}).packs || 0, starters: Object.values(j.starterBuys || {}).reduce((a, n) => a + n, 0) };
  });
}
export function switchSlot(i) {
  const js = slotStore(); if (i === js.active || i < 0 || i >= SLOTS) return;
  const on = state().on;
  js.slots[js.active] = { journey: state(), jcollection: loadCollection('journey') };   // put the current Journey away
  const t = js.slots[i];
  Store.write('jcollection', t && t.jcollection ? t.jcollection : emptyCol(), { silent: true });
  js.slots[i] = null; js.active = i;
  Store.write('jslots', js, { silent: true });
  // an empty slot starts a fresh Journey with the welcome tickets
  save(t && t.journey ? { ...t.journey, on } : { on, welcomed: true, split: true, starterBuys: {}, earned: WELCOME_PACKS, spent: 0, epoch: Date.now() });
}

// the shop's daily state for the slot in use (deals bought, trade-in credit, the Colorful trade)
export const shopState = () => state().shop || null;
export function setShopState(v) { const s = state(); s.shop = v; save(s); }
