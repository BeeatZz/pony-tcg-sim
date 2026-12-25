// Saved decks, deck checking and deck codes. Decks use the same shape as starter-decks.json:
// { id, name, mainCharacter, story: [4 ids], scenes: [{id,count}], main: [{id,count}] }

import * as Store from './store.js?v=my2lsi1i';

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

// ---------- importing ----------
// Accepts a Pony Sim code (PTCG1:…), a PonyRec deck link (ponyrec.net/decks/abc123) or a bare PonyRec deck code.
// Returns { deck, missing: [names of cards this simulator doesn't have], source }.
const ROMAN = { I: 1, II: 2, III: 3, IV: 4 };
export function ponyrecCode(text) {
  const t = String(text || '').trim();
  const m = t.match(/ponyrec\.net\/decks\/([a-z0-9]{6,24})/i) || t.match(/^([a-z0-9]{8,24})$/i);
  return m ? m[1].toLowerCase() : null;
}
export async function importAny(text, db) {
  const t = String(text || '').trim();
  if (!t) throw new Error('Paste a deck link or code first.');
  if (t.startsWith('PTCG1:')) return { deck: decode(t), missing: [], source: 'code' };
  const code = ponyrecCode(t);
  if (!code) throw new Error("That isn't a PonyRec deck link or a Pony Sim deck code.");
  let r;
  try { r = await fetch(`https://ponyrec.net/api/decks/${code}`, { headers: { Accept: 'application/json' } }); }
  catch (e) { throw new Error("Couldn't reach PonyRec. Check your connection and try again."); }
  if (r.status === 404) throw new Error("PonyRec has no public deck with that code. Private decks can't be imported.");
  if (!r.ok) throw new Error(`PonyRec answered with an error (${r.status}). Try again in a moment.`);
  return { ...fromPonyRec(await r.json(), db), source: 'ponyrec' };
}
// PonyRec's "Plain Text" decklist (Import / Export in its deck builder): one line per card, "count number name".
// Leader first, then the four story cards, the main deck and the scenes.
export function toPonyRecText(deck, db) {
  const line = (id, n) => `${n} ${id} ${(db.get(id) || {}).name || ''}`.trim();
  const sum = list => { const m = new Map(); for (const e of list || []) m.set(e.id, (m.get(e.id) || 0) + (e.count || 1)); return [...m]; };
  return [
    ...(deck.mainCharacter ? [line(deck.mainCharacter, 1)] : []),
    ...(deck.story || []).filter(Boolean).map(id => line(id, 1)),
    ...sum(deck.main).map(([id, n]) => line(id, n)),
    ...sum(deck.scenes).map(([id, n]) => line(id, n)),
  ].join('\n');
}
export function fromPonyRec(j, db) {
  const missing = [];
  const idOf = c => { for (const k of [c.copy_key, c.card_number]) if (k && db.has(k)) return k; missing.push(`${c.name} (${c.card_number})`); return null; };
  const add = (list, id, n) => { const x = list.find(e => e.id === id); if (x) x.count += n; else list.push({ id, count: n }); };
  const deck = { id: 'deck-' + Date.now().toString(36), name: String(j.name || 'PonyRec deck').slice(0, 60), mainCharacter: j.main_character ? idOf(j.main_character) : null, story: [], scenes: [], main: [], side: [], ponyrec: j.code };
  const story = [];
  for (const e of j.cards || []) {
    const id = idOf(e.card); if (!id) continue;
    const n = Math.max(1, +e.quantity || 1);
    const z = String(e.zone || 'main').toLowerCase();
    // a sideboard (or any zone that isn't the deck itself) is kept aside and never counts toward the 50
    const side = e.sideboard || e.is_sideboard || e.side || /side|extra|reserve|maybe|consider|wish/.test(z);
    if (z === 'scene' || z === 'scenes') add(deck.scenes, id, n);
    else if (z === 'story') story.push(id);
    else if (side || !['main', 'deck', 'main_deck', 'maindeck', 'adventure', 'character', 'event', 'item', ''].includes(z)) add(deck.side, id, n);
    else add(deck.main, id, n);
  }
  for (const k of ['sideboard', 'side', 'side_deck']) if (Array.isArray(j[k])) for (const e of j[k]) { const id = idOf(e.card || e); if (id) add(deck.side, id, Math.max(1, +e.quantity || 1)); }
  if (!deck.side.length) delete deck.side;
  deck.story = story.sort((a, b) => (ROMAN[db.get(a).stage] || 9) - (ROMAN[db.get(b).stage] || 9));
  return { deck, missing };
}
