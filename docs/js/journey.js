// Journey: an optional progression mode, just for fun.
// With Journey on, decks may only use cards you've unlocked: the cards of the starter decks you own plus what
// you've pulled from packs while Journey is on (Journey has its own collection, apart from free play). Packs then cost one pack ticket each; tickets come from a welcome gift
// and from daily challenges (3 per challenge) and wins (1 against the computer, 2 against a player). With Journey off, everything is open and packs are free.
//
// Tickets are kept as "earned" and "spent" totals so two devices can be merged without losing or
// duplicating any (the larger of each total wins).
import * as Store from './store.js?v=my4n3c3b';
import { loadCollection } from './packs.js?v=my4n3c3b';

export const WELCOME_PACKS = 5, DAILY_PACKS = 3, WIN_AI_PACKS = 1, WIN_ONLINE_PACKS = 2;

function state() {
  const s = Store.read('journey', null) || { on: false, earned: 0, spent: 0, welcomed: false, split: true };
  // Journey used to share one collection with free play. Now it has its own; since the old pulls can't be
  // told apart, they stay in free play and every ticket already spent in Journey is given back.
  if (!s.split) { s.split = true; s.earned = (s.earned || 0) + (s.spent || 0); Store.write('journey', s, { silent: true }); }
  // Starter decks are now owned one by one. Journeys begun before that keep every starter ('*'), so their decks stay legal.
  if (!s.starterBuys) { s.starterBuys = s.welcomed ? { '*': 1 } : {}; Store.write('journey', s, { silent: true }); }
  return s;
}
function save(s) { Store.write('journey', s); }

export const isOn = () => state().on;
// Starter decks owned in Journey: { deckId: copies } ('*' = all of them, for older saves)
export const starterBuys = () => ({ ...state().starterBuys });
export const needsFirstStarter = () => { const s = state(); return s.on && !Object.keys(s.starterBuys || {}).length; };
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
  const buys = state().starterBuys || {}, all = !!buys['*'];
  for (const d of starters) {
    const copies = all ? 1 : buys[d.id] || 0; if (!copies) continue;
    // older saves own every starter once (most copies any one starter has); a starter bought twice gives its cards twice
    const add = (id, n) => { out[id] = all ? Math.max(out[id] || 0, n) : (out[id] || 0) + n * copies; };
    for (const x of [...d.main, ...d.scenes]) add(x.id, x.count);
    if (d.mainCharacter) add(d.mainCharacter, 1);
    for (const id of d.story || []) add(id, 1);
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
