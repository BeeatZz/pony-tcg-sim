// Sorting for the card browsers (deck editor, collection). Every sort breaks ties by name, then by set and number.

const SET_ORDER = ['SD01', 'SD02', 'BP01', 'BP02', 'BP03', 'BP04', 'BP05', 'TR01', 'PR'];
const RARITY_ORDER = ['RR', 'CR', 'GR', 'SR', 'ER', 'SPR', 'PR', 'U', 'C'];
const TYPE_ORDER = { 'main-character': 0, character: 1, event: 2, item: 3, scene: 4, story: 5, token: 6 };

export const SORTS = [
  ['set', 'Set and number'],
  ['name', 'Name (A to Z)'],
  ['cost', 'Cost (low to high)'],
  ['costd', 'Cost (high to low)'],
  ['insp', 'Inspiration (high to low)'],
  ['trait', 'Trait (A to Z)'],
  ['rarity', 'Rarity (rarest first)'],
  ['type', 'Card type'],
  ['owned', 'Most owned'],
];

// A character's trait: its first keyword that isn't its own name (Unicorn, Pegasus, Pet…)
export const traitOf = c => (c.type === 'character' || c.type === 'main-character' ? (c.kw || []).find(k => k !== c.name) : '') || '';   // events, items and scenes go after the characters

const setIdx = s => { const i = SET_ORDER.indexOf(s); return i < 0 ? 99 : i; };
const byNum = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
const last = v => (v == null || v === '' ? 1 : 0);   // cards without the value go to the end

// items: anything; card(x) gives its card data; extra(x) gives { set, num, rarity, owned } when they differ from the card's
export function sortCards(items, key, card = x => x, extra = () => ({})) {
  const info = new Map(items.map(x => { const c = card(x) || {}, e = extra(x) || {}; return [x, { c, set: e.set || c.set, num: e.num || c.id, rarity: String(e.rarity || c.rarity || '').replace('※', ''), shining: /※/.test(e.rarity || '') || !!e.shining, owned: e.owned || 0 }]; }));
  const tie = (A, B) => String(A.c.name || A.c.title || '').localeCompare(B.c.name || B.c.title || '') || setIdx(A.set) - setIdx(B.set) || byNum(A.num, B.num);
  const cmp = {
    set: (A, B) => setIdx(A.set) - setIdx(B.set) || byNum(A.c.id, B.c.id) || A.shining - B.shining || byNum(A.num, B.num),
    name: tie,
    cost: (A, B) => last(A.c.cost) - last(B.c.cost) || (A.c.cost ?? 0) - (B.c.cost ?? 0) || tie(A, B),
    costd: (A, B) => last(A.c.cost) - last(B.c.cost) || (B.c.cost ?? 0) - (A.c.cost ?? 0) || tie(A, B),
    insp: (A, B) => last(A.c.insp) - last(B.c.insp) || (B.c.insp ?? 0) - (A.c.insp ?? 0) || tie(A, B),
    trait: (A, B) => { const a = traitOf(A.c), b = traitOf(B.c); return last(a) - last(b) || a.localeCompare(b) || tie(A, B); },
    rarity: (A, B) => B.shining - A.shining || (RARITY_ORDER.indexOf(A.rarity) + 1 || 99) - (RARITY_ORDER.indexOf(B.rarity) + 1 || 99) || tie(A, B),
    type: (A, B) => (TYPE_ORDER[A.c.type] ?? 9) - (TYPE_ORDER[B.c.type] ?? 9) || (A.c.cost ?? 0) - (B.c.cost ?? 0) || tie(A, B),
    owned: (A, B) => B.owned - A.owned || tie(A, B),
  }[key] || null;
  if (!cmp) return items;
  return [...items].sort((a, b) => cmp(info.get(a), info.get(b)));
}

// the chosen sort is remembered per screen
const KEY = 'ponytcg.sort', all = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
export const savedSort = (where, dflt = 'set') => all()[where] || dflt;
export const saveSort = (where, key) => { try { localStorage.setItem(KEY, JSON.stringify({ ...all(), [where]: key })); } catch (e) { /* private mode: just not remembered */ } };
export const sortOptions = sel => SORTS.map(([v, l]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${l}</option>`).join('');
