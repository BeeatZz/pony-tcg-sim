// What a deck is built around, for learning per deck (learn.js, tools/learn.mjs, search.js, playermodel.js).
// The leader alone says little: a Twilight Sparkle deck can run a Rainbow Dash leader. So:
//  - a theme first: when one trait (Nightmare Night, Hearth's Warming Eve, Villain, Pet…) is on at least half of the
//    deck's Character cards, and on more of them than any one pony, the deck is named 'Theme: <trait>'.
//    Pony races (Unicorn, Earth Pony, Pegasus, Alicorn) don't count: nearly every card has one;
//  - otherwise the pony with the most Character cards; 'Mixed' when no pony has at least a quarter of them.
// The full card list is recorded too, so the grouping can be refined later without losing the data.

const RACES = new Set(['Unicorn', 'Earth Pony', 'Pegasus', 'Alicorn']);
const topOf = m => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
// add one Character card (n copies) to the tallies
function tally(t, d, n = 1) {
  t.total += n; t.names.set(d.name, (t.names.get(d.name) || 0) + n);
  for (const k of new Set(d.kw || [])) if (k !== d.name && !RACES.has(k)) t.traits.set(k, (t.traits.get(k) || 0) + n);
}
const newTally = () => ({ total: 0, names: new Map(), traits: new Map() });
function styleFromTally(t) {
  if (!t.total) return '';
  const pony = topOf(t.names), theme = t.traits.size ? topOf(t.traits) : null;
  if (theme && theme[1] / t.total >= 0.5 && theme[1] > pony[1]) return 'Theme: ' + theme[0];
  return pony[1] / t.total >= 0.25 ? pony[0] : 'Mixed';
}

// from a game: the cards player p brought (tokens left out); cached on the game object
export function styleOf(g, p) {
  const memo = g.__deckStyle || (g.__deckStyle = []);
  if (memo[p] !== undefined) return memo[p];
  const t = newTally();
  try {
    for (const c of Object.values(g.s.cards)) {
      if (c.owner !== p) continue;
      const d = g.db.get(c.id); if (d && d.type === 'character') tally(t, d);
    }
  } catch (e) { /* no deck */ }
  return (memo[p] = styleFromTally(t));
}

// the card list recorded for player p: "ID*count" entries, sorted, tokens left out
export function cardListOf(g, p) {
  const counts = new Map();
  for (const c of Object.values(g.s.cards)) {
    if (c.owner !== p) continue;
    const d = g.db.get(c.id); if (!d || d.type === 'token') continue;
    counts.set(c.id, (counts.get(c.id) || 0) + 1);
  }
  return [...counts].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([id, n]) => id + '*' + n).join(' ').slice(0, 2000);
}

// from a recorded card list (tools/learn.mjs), with the card database
export function styleOfList(db, list) {
  const t = newTally();
  for (const e of String(list || '').split(' ')) {
    const m = e.match(/^(.+)\*(\d+)$/); if (!m) continue;
    const d = db.get(m[1]); if (d && d.type === 'character') tally(t, d, +m[2]);
  }
  return styleFromTally(t);
}
