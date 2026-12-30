// What a deck is built around, for learning per deck (learn.js, tools/learn.mjs, search.js, playermodel.js).
// The leader alone says little: a Twilight Sparkle deck can run a Rainbow Dash leader. So a deck is named by the pony
// with the most Character cards in it; 'Mixed' when no pony has at least a quarter of them.
// The full card list is recorded too, so the grouping can be refined later without losing the data.

function styleFromCounts(counts) {
  let total = 0; for (const n of counts.values()) total += n;
  if (!total) return '';
  const top = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
  return top[1] / total >= 0.25 ? top[0] : 'Mixed';
}

// from a game: the cards player p brought (tokens left out); cached on the game object
export function styleOf(g, p) {
  const memo = g.__deckStyle || (g.__deckStyle = []);
  if (memo[p] !== undefined) return memo[p];
  const counts = new Map();
  try {
    for (const c of Object.values(g.s.cards)) {
      if (c.owner !== p) continue;
      const d = g.db.get(c.id); if (!d || d.type !== 'character') continue;
      counts.set(d.name, (counts.get(d.name) || 0) + 1);
    }
  } catch (e) { /* no deck */ }
  return (memo[p] = styleFromCounts(counts));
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
  const counts = new Map();
  for (const e of String(list || '').split(' ')) {
    const m = e.match(/^(.+)\*(\d+)$/); if (!m) continue;
    const d = db.get(m[1]); if (!d || d.type !== 'character') continue;
    counts.set(d.name, (counts.get(d.name) || 0) + +m[2]);
  }
  return styleFromCounts(counts);
}
