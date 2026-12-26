// Daily challenge: the same challenge for everyone on a given day (it's picked from the date).
// Each kind picks its details from a seeded random generator and says when a finished game counts.
// Completing one gives 3 pack tickets for Journey mode.
import * as Store from './store.js?v=my4e0zcc';
import * as Journey from './journey.js?v=my4e0zcc';

export function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function seeded(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } let a = h >>> 0; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const playable = c => ['character', 'event', 'item'].includes(c.type) && c.status === 'released' && !c.everyday;
const mainCards = (deck, db) => (deck.main || []).map(x => ({ ...x, d: db.get(x.id) })).filter(x => x.d);

// Each kind: make(rng, cards) -> details; text; met(ch, game result, db) -> did this game count?
// `deckBased` kinds get a "Build a deck for it" button; the others get "Play".
export const KINDS = [
  {
    id: 'four', title: 'Featured card', deckBased: true,
    make(rng, cards) { return { card: pick(rng, cards.filter(playable)).id }; },
    text: (ch, db) => `Win a game with 4 copies of ${db.get(ch.card).name} in your deck.`,
    met: (ch, r) => (r.deck.main || []).some(x => x.id === ch.card && x.count >= 4),
    starter: (ch, deck) => { deck.main = [{ id: ch.card, count: 4 }]; },
  },
  {
    id: 'keyword', title: 'Featured keyword', deckBased: true,
    make(rng, cards) {
      const n = {};
      for (const c of cards) if (c.type === 'character' && c.status === 'released') for (const k of c.kw || []) n[k] = (n[k] || 0) + 1;
      const kws = Object.keys(n).filter(k => n[k] >= 6).sort();
      const kw = pick(rng, kws), ex = cards.filter(c => c.type === 'character' && c.status === 'released' && (c.kw || []).includes(kw));
      return { kw, card: pick(rng, ex).id };
    },
    text: ch => `Win a game with at least 12 [${ch.kw}] cards in your deck.`,
    met: (ch, r, db) => mainCards(r.deck, db).filter(x => (x.d.kw || []).includes(ch.kw)).reduce((a, x) => a + x.count, 0) >= 12,
  },
  {
    id: 'oneSet', title: 'One set only', deckBased: true,
    make(rng, cards) {
      const sets = [...new Set(cards.filter(c => c.status === 'released' && /^BP\d/.test(c.set) && c.type === 'character').map(c => c.set))].sort();
      const set = pick(rng, sets);
      return { set, card: pick(rng, cards.filter(c => c.set === set && c.type === 'character')).id };
    },
    text: ch => `Win a game with a main deck made only of ${ch.set} cards.`,
    met: (ch, r, db) => mainCards(r.deck, db).every(x => x.d.set === ch.set),
  },
  {
    id: 'expert', title: 'Beat Expert', deckBased: false,
    make(rng, cards) { return { card: pick(rng, cards.filter(c => c.type === 'character' && c.status === 'released' && (c.cost || 0) >= 5)).id }; },
    text: () => 'Win a game against the Expert computer.',
    met: (ch, r) => r.level === 'expert' && !r.online,
  },
  {
    id: 'speed', title: 'Speed run', deckBased: false,
    make(rng, cards) { return { card: pick(rng, cards.filter(c => c.type === 'character' && c.status === 'released' && (c.cost || 0) <= 2)).id }; },
    text: () => 'Reach Stage IV of your story by turn 10 of the game.',
    met: (ch, r) => r.storyWin && r.turn <= 10,
  },
  {
    id: 'noEvents', title: 'No events', deckBased: true,
    make(rng, cards) { return { card: pick(rng, cards.filter(c => c.type === 'item' && c.status === 'released')).id }; },
    text: () => 'Win a game with a deck that has no Event cards.',
    met: (ch, r, db) => mainCards(r.deck, db).every(x => x.d.type !== 'event'),
  },
  {
    id: 'story', title: 'Featured story', deckBased: true,
    make(rng, cards) {
      const titles = {};
      for (const c of cards) if (c.type === 'story' && c.status === 'released') (titles[c.title] = titles[c.title] || []).push(c);
      const full = Object.entries(titles).filter(([, v]) => ['I', 'II', 'III', 'IV'].every(s => v.some(c => c.stage === s))).map(([k]) => k).sort();
      const title = pick(rng, full), set = titles[title];
      return { storyTitle: title, story: ['I', 'II', 'III', 'IV'].map(s => set.find(c => c.stage === s).id), card: set.find(c => c.stage === 'IV').id };
    },
    text: ch => `Win a game using the "${ch.storyTitle}" story.`,
    met: (ch, r, db) => (r.deck.story || []).length === 4 && r.deck.story.every(id => (db.get(id) || {}).title === ch.storyTitle),
    starter: (ch, deck) => { deck.story = ch.story.slice(); },
  },
];
const kindOf = ch => KINDS.find(k => k.id === ch.kind);

export function daily(db, date = todayKey()) {
  // one reroll a day: a rerolled day uses a different seed
  const rolled = rerolledToday(date);
  const rng = seeded('pony-sim:' + date + (rolled ? ':reroll' : '')), cards = [...db.values()];
  const kind = pick(rng, KINDS);
  return { date, kind: kind.id, title: kind.title, deckBased: kind.deckBased, rerolled: rolled, ...kind.make(rng, cards) };
}

const rerolledToday = (date = todayKey()) => (Store.read('challenge', null) || {}).rerolled === date;
export const canReroll = ch => !rerolledToday(ch.date) && !isDone(ch);
export function reroll(db) {
  const p = progress(), today = todayKey();
  if (p.rerolled === today) return null;
  Store.write('challenge', { ...p, rerolled: today });
  return daily(db, today);
}

export const describe = (ch, db) => kindOf(ch).text(ch, db);

// The cards a challenge needs, as { id: copies }. In Journey these are lent for the day, so anyone can take it on.
export function requiredCards(ch, db) {
  const out = {}, all = [...db.values()], deckable = c => ['character', 'event', 'item', 'scene'].includes(c.type) && c.status === 'released' && !c.everyday;
  if (ch.kind === 'four') out[ch.card] = 4;
  else if (ch.kind === 'story') { for (const id of ch.story) out[id] = 1; }
  else if (ch.kind === 'keyword') { for (const c of all) if (c.type === 'character' && c.status === 'released' && (c.kw || []).includes(ch.kw)) out[c.id] = 4; }
  else if (ch.kind === 'oneSet') { for (const c of all) if (c.set === ch.set && deckable(c)) out[c.id] = c.type === 'scene' ? 15 : 4; }
  return out;
}
export function starterDeck(ch, deck) { const k = kindOf(ch); if (k.starter) k.starter(ch, deck); return deck; }

// Saved progress: { date, done, streak, best }
export function progress() { return Store.read('challenge', null) || { date: null, done: false, streak: 0, best: 0 }; }
export function isDone(ch) { const p = progress(); return p.date === ch.date && p.done; }

// Call when a game ends. result: { deck, won, level, online, turn, storyWin }. Returns true if it finished today's challenge.
export function recordGame(ch, result, db) {
  if (!result.won || isDone(ch) || !result.deck || !kindOf(ch).met(ch, result, db)) return false;
  const p = progress();
  const y = new Date(); y.setDate(y.getDate() - 1);
  const streak = p.date === todayKey(y) && p.done ? p.streak + 1 : 1;
  Store.write('challenge', { ...p, date: ch.date, done: true, streak, best: Math.max(p.best || 0, streak) });
  if (Journey.isOn()) Journey.earn(Journey.DAILY_PACKS);   // packs only in Journey; free play still keeps the streak
  return true;
}

export function msToTomorrow() { const n = new Date(), t = new Date(n); t.setHours(24, 0, 0, 0); return t - n; }
