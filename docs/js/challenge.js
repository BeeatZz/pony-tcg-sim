// Daily challenge: the same challenge for everyone on a given day (it's picked from the date).
// Today there's one kind: win a game with 4 copies of a featured card in your deck.
// New kinds are added to KINDS below; each picks its details from a seeded random generator.
import * as Store from './store.js?v=mxzqzs7v';

export function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function seeded(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } let a = h >>> 0; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

const playable = c => ['character', 'event', 'item'].includes(c.type) && c.status === 'released' && !c.everyday;

export const KINDS = [
  {
    id: 'four',
    title: 'Featured card',
    make(rng, cards) { const pool = cards.filter(playable); const c = pool[Math.floor(rng() * pool.length)]; return { card: c.id }; },
    text: (ch, db) => `Win a game with 4 copies of ${db.get(ch.card).name} in your deck.`,
    met: (ch, deck) => (deck.main || []).some(x => x.id === ch.card && x.count >= 4),
  },
];

export function daily(db, date = todayKey()) {
  const rng = seeded('pony-sim:' + date), cards = [...db.values()];
  const kind = KINDS[Math.floor(rng() * KINDS.length)];
  return { date, kind: kind.id, title: kind.title, ...kind.make(rng, cards) };
}

export function describe(ch, db) { return KINDS.find(k => k.id === ch.kind).text(ch, db); }
export function deckQualifies(ch, deck) { return !!deck && KINDS.find(k => k.id === ch.kind).met(ch, deck); }

// Saved progress: { date, done, streak, best }
export function progress() { return Store.read('challenge', null) || { date: null, done: false, streak: 0, best: 0 }; }
export function isDone(ch) { const p = progress(); return p.date === ch.date && p.done; }

// Call when a game ends. Returns true if this finished today's challenge.
export function recordGame(ch, deck, won) {
  if (!won || isDone(ch) || !deckQualifies(ch, deck)) return false;
  const p = progress();
  const y = new Date(); y.setDate(y.getDate() - 1);
  const streak = p.date === todayKey(y) && p.done ? p.streak + 1 : 1;
  Store.write('challenge', { date: ch.date, done: true, streak, best: Math.max(p.best || 0, streak) });
  return true;
}

export function msToTomorrow() { const n = new Date(), t = new Date(n); t.setHours(24, 0, 0, 0); return t - n; }
