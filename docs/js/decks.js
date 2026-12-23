// Saved decks, deck checking and deck codes. Decks use the same shape as starter-decks.json:
// { id, name, mainCharacter, story: [4 ids], scenes: [{id,count}], main: [{id,count}] }

import * as Store from './store.js?v=mxzpud0r';

export const LIMITS = { main: 50, scenes: 15, copies: 4 };

export function loadSaved() { const v = Store.read('decks', []); return Array.isArray(v) ? v : []; }
export function saveAll(list) { return Store.write('decks', list); }
export function upsert(deck) {
  const list = loadSaved(), i = list.findIndex(d => d.id === deck.id);
  const d = { ...deck, updatedAt: Date.now() };
  if (i >= 0) list[i] = d; else list.push(d);
  return saveAll(list);
}
export function remove(id) { return saveAll(loadSaved().filter(d => d.id !== id)); }

export const count = arr => (arr || []).reduce((a, x) => a + x.count, 0);

// Returns a list of problems; an empty list means the deck is legal
export function validate(deck, db) {
  const out = [];
  const mainN = count(deck.main), sceneN = count(deck.scenes);
  if (mainN !== LIMITS.main) out.push(`Main deck has ${mainN} cards (needs ${LIMITS.main}).`);
  if (sceneN !== LIMITS.scenes) out.push(`Scene deck has ${sceneN} cards (needs ${LIMITS.scenes}).`);
  if (!deck.mainCharacter || !db.has(deck.mainCharacter)) out.push('Choose a Main Character.');
  const st = (deck.story || []).map(id => db.get(id)).filter(Boolean);
  if (st.length !== 4) out.push('Choose a Story (4 cards).');
  else if (new Set(st.map(c => c.title)).size !== 1 || new Set(st.map(c => c.stage)).size !== 4) out.push('Story cards must share a title and cover stages I to IV.');
  for (const { id, count: n } of [...(deck.main || []), ...(deck.scenes || [])]) {
    const c = db.get(id);
    if (!c) { out.push(`Unknown card ${id}.`); continue; }
    if (!c.everyday && n > LIMITS.copies) out.push(`${c.name} (${id}): ${n} copies, the limit is ${LIMITS.copies}.`);
  }
  for (const { id } of deck.main || []) { const c = db.get(id); if (c && !['character', 'event', 'item'].includes(c.type)) out.push(`${c.name} can't go in the main deck.`); }
  for (const { id } of deck.scenes || []) { const c = db.get(id); if (c && c.type !== 'scene') out.push(`${c.name} isn't a Scene.`); }
  return out;
}

// Deck codes: short text you can paste to share a deck
export function encode(deck) {
  const o = { n: deck.name, m: deck.mainCharacter, s: deck.story, sc: deck.scenes.map(x => [x.id, x.count]), d: deck.main.map(x => [x.id, x.count]) };
  return 'PTCG1:' + btoa(unescape(encodeURIComponent(JSON.stringify(o))));
}
export function decode(code) {
  const t = code.trim();
  if (!t.startsWith('PTCG1:')) throw new Error('That doesn\'t look like a deck code.');
  const o = JSON.parse(decodeURIComponent(escape(atob(t.slice(6)))));
  return { id: 'deck-' + Date.now().toString(36), name: String(o.n || 'Imported deck').slice(0, 60), mainCharacter: o.m, story: o.s || [],
    scenes: (o.sc || []).map(([id, count]) => ({ id: String(id), count: +count })), main: (o.d || []).map(([id, count]) => ({ id: String(id), count: +count })) };
}

export const blankDeck = () => ({ id: 'deck-' + Date.now().toString(36), name: 'New deck', mainCharacter: null, story: [], scenes: [], main: [] });
export const cloneDeck = (d, name) => ({ ...JSON.parse(JSON.stringify(d)), id: 'deck-' + Date.now().toString(36), name: name || d.name + ' (copy)' });
