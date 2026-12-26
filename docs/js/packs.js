// Booster packs and your collection.
// Pull rates follow Kayou's published production ratios (kayouofficial.com series pages).
// Every booster set prints its pack make-up: 6 in 20 packs are 2C + 2U/SPR + 1ER, 14 in 20 are 2C + 1U/SPR + 1 hit + 1ER/ER※.
// Hearth's Warming Eve (BP04) is the same except that one Common in the 6:20 packs can be a Present token (1C + 1C/TK).
// Odds per rarity inside the hit slot are only published for Fantasy Wonderland (BP01), so Discord, Nightmare Night
// and Hearth's Warming use those; the C/TK split isn't published either, so a token is one more card in that slot's pool.

import * as Store from './store.js?v=my4a5pu5';

// bg: the banner's full-screen picture (in assets/menu). Drop the set's own key art in that folder and point bg at it to use it.
// fx: the drifting particles on the banner: sparkle, petals, chaos, fireflies or snow.
export const PRODUCTS = [
  { set: 'SD01', name: 'Friendships Begin', color: [0xff8fd0, 0x9b6bff], bg: 'ponyville.webp', fx: 'sparkle' },
  { set: 'BP01', name: 'Fantasy Wonderland', color: [0x7fd4ff, 0xb98cff], bg: 'waterfall.webp', fx: 'petals' },
  { set: 'BP02', name: 'Discord', color: [0xffb35c, 0x8a5cd6], bg: 'orchard.webp', fx: 'chaos', filter: 'hue-rotate(205deg) saturate(1.25)' },
  { set: 'BP03', name: 'Nightmare Night', color: [0x6a4bd8, 0x1f8a70], bg: 'glowing-forest.webp', fx: 'fireflies' },
  { set: 'BP04', name: "Hearth's Warming", color: [0xff6b6b, 0x4fb36a], bg: 'canterlot.webp', fx: 'snow' },
];

// Rarity tiers for the reveal animation
export const TIER = { TK: 0, C: 0, U: 0, SPR: 0, ER: 0, SR: 1, GR: 2, CR: 2, RR: 2, '※ER': 2, '※SPR': 3, '※GR': 3, '※CR': 3, '※RR': 3 };
export const RARITY_NAME = { TK: 'Token', PR: 'Promo', C: 'Common', U: 'Uncommon', SPR: 'Sapphire Rare', ER: 'Emerald Rare', SR: 'Silver Rare', GR: 'Gold Rare', CR: 'Colorful Rare', RR: 'Ruby Rare', '※ER': 'Shining Emerald Rare', '※SPR': 'Shining Sapphire Rare', '※GR': 'Shining Gold Rare', '※CR': 'Shining Colorful Rare', '※RR': 'Shining Ruby Rare' };

// rarities from rarest down, for lists and the rates table
export const RANKS = ['※RR', '※CR', '※GR', '※SPR', '※ER', 'RR', 'CR', 'GR', 'SR', 'ER', 'SPR', 'U', 'C', 'TK'];
export const RARITY_COLOR = { TK: '#d9a55c', PR: '#8e6ccf', C: '#b9aecf', U: '#8fb7e0', SPR: '#4f8de8', ER: '#2fb47c', SR: '#a9b8cc', GR: '#e8b33c', CR: '#e06ad0', RR: '#e0465f', '※ER': '#2fb47c', '※SPR': '#4f8de8', '※GR': '#e8b33c', '※CR': '#e06ad0', '※RR': '#e0465f' };

// Pull rates for the rates table, measured by opening 20,000 packs with a fixed seed (so they don't change between visits)
const rateCache = {};
export function pullRates(pools, set) {
  if (rateCache[set]) return rateCache[set];
  let a = 0x9e3779b9; const rng = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const N = 20000, packsWith = {}, cards = {};
  for (let i = 0; i < N; i++) {
    const got = new Set();
    for (const p of openPack(pools, set, rng)) { cards[p.rarity] = (cards[p.rarity] || 0) + 1; got.add(p.rarity); }
    for (const r of got) packsWith[r] = (packsWith[r] || 0) + 1;
  }
  return (rateCache[set] = RANKS.filter(r => packsWith[r]).map(r => ({ rarity: r, pack: packsWith[r] / N, perCard: cards[r] / (N * 5) })));
}

function weighted(rng, table) {
  let tot = 0; for (const [, w] of table) tot += w;
  let v = rng() * tot;
  for (const [k, w] of table) { v -= w; if (v <= 0) return k; }
  return table[0][0];
}

export function openPack(pools, set, rng = Math.random) {
  const pool = pools[set];
  if (!pool) throw new Error('No pack data for ' + set);
  const take = rar => { const list = pool[rar] && pool[rar].length ? pool[rar] : pool.C; const p = list[Math.floor(rng() * list.length)]; return { ...p, rarity: pool[rar] && pool[rar].length ? rar : 'C' }; };
  const uspr = () => take(rng() < (pool.U.length / (pool.U.length + pool.SPR.length)) ? 'U' : 'SPR');
  const out = [take('C'), take('C')];
  if (set === 'SD01') {
    // 2C + 1U/SPR + 1ER/ER※ + 1SR (2 in 3 packs) or 1SR/GR/CR/RR※ (1 in 3)
    out.push(uspr());
    out.push(take(rng() < 1 / 12 ? '※ER' : 'ER'));
    if (rng() < 2 / 3) out.push(take('SR'));
    // in those packs: SR, GR, CR or Shining RR, from the per-pack ratios (SR 1:1.35 overall, GR 1:12, CR 1:12, RR※ 1:96)
    else out.push(take(weighted(rng, [['SR', 0.469], ['GR', 0.25], ['CR', 0.25], ['※RR', 0.031]])));
  } else if (rng() < 6 / 20) {
    // 2C + 2U/SPR + 1ER (Hearth's Warming: 1C + 1C/TK + 2U/SPR + 1ER)
    if (pool.TK && pool.TK.length) out[1] = take(rng() < pool.TK.length / (pool.TK.length + pool.C.length) ? 'TK' : 'C');
    out.push(uspr(), uspr(), take('ER'));
  } else {
    // 2C + 1U/SPR + 1 hit + 1ER/ER※ (per-box counts from BP01's ratios, spread over the 14 hit packs)
    out.push(uspr());
    out.push(take(weighted(rng, [['SR', 7], ['GR', 2], ['CR', 2], ['RR', 1], ['※GR', 1], ['※SPR', 0.25], ['※CR', 0.125], ['※RR', 0.03125], ['U', 0.6]])));
    out.push(take(rng() < 1 / 14 ? '※ER' : 'ER'));
  }
  return out;
}

/* ---------- collection ---------- */
// Free play and Journey keep separate collections, so free packs never unlock Journey cards.
// Without an argument these use whichever mode is on.
const colKey = mode => ((mode || ((Store.read('journey', null) || {}).on ? 'journey' : 'free')) === 'journey' ? 'jcollection' : 'collection');
export function loadCollection(mode) {
  const v = Store.read(colKey(mode), null);
  return v && v.cards ? { byId: {}, opened: {}, packs: 0, ...v } : { cards: {}, byId: {}, packs: 0, opened: {} };
}
export function saveCollection(col, mode) { return Store.write(colKey(mode), col); }

/* ---------- real cards you own ---------- */
// Counted per printing (byNum: '※BP01-RR01', 'SD01-ER01N', 'BP01-C12'…); byId keeps the total per card for the deck builder.
export const numToId = num => String(num).replace(/^※/, '').replace(/(\d)[DN]$/, '$1');
export function loadIrl() {
  const v = Store.read('irl', null), o = v && v.byId ? { ...v } : { byId: {} };
  if (!o.byNum) o.byNum = { ...o.byId };   // older saves only had per-card counts: they become the regular printing
  return o;
}
function saveIrl(v) {
  const byNum = {}, byId = {};
  for (const [n, c] of Object.entries(v.byNum || {})) if (c > 0) { byNum[n] = c; const id = numToId(n); byId[id] = (byId[id] || 0) + c; }
  const out = { byId, byNum }; Store.write('irl', out); return out;
}
export function setIrlNum(num, n) { const v = loadIrl(); v.byNum[num] = Math.max(0, Math.min(999, n | 0)); return saveIrl(v); }
export function setIrl(id, n) { return setIrlNum(id, n); }
export function setIrlMany(map, replace = false) { const v = loadIrl(); if (replace) v.byNum = {}; for (const [k, n] of Object.entries(map)) v.byNum[k] = Math.max(0, Math.min(999, n | 0)); return saveIrl(v); }
export function addIrlDeck(deck) {
  const v = loadIrl(), add = (id, n) => { v.byNum[id] = (v.byNum[id] || 0) + n; };
  for (const x of [...deck.main, ...deck.scenes]) add(x.id, x.count);
  if (deck.mainCharacter) add(deck.mainCharacter, 1);
  for (const id of deck.story || []) add(id, 1);
  return saveIrl(v);
}
export function clearIrl() { Store.write('irl', { byId: {}, byNum: {} }); }

// Adds pulled printings; returns which were new to the collection
export function addPulls(col, set, pulls) {
  col.byId = col.byId || {};
  const seen = new Set(), isNew = pulls.map(p => { const n = !col.byId[p.id] && !seen.has(p.id); seen.add(p.id); return n; });
  for (const p of pulls) { col.cards[p.num] = (col.cards[p.num] || 0) + 1; col.byId[p.id] = (col.byId[p.id] || 0) + 1; }
  col.packs++; col.opened[set] = (col.opened[set] || 0) + 1;
  saveCollection(col);
  return isNew;
}
export const ownedById = col => col.byId || {};

/* ---------- a whole box ---------- */
// A real box is packed to a recipe, not rolled pack by pack. Booster sets: 20 packs, 6 without a hit and 14 with one;
// across the 14 hits there are exactly 7 SR, 2 GR, 2 CR, 1 RR and 1 GR※ (Kayou's per-box guarantees for Fantasy Wonderland),
// exactly one pack has an ER※ in its ER slot, and the last hit is SPR※ 1 box in 4, CR※ 1 in 8, RR※ 1 in 32, else another U/SPR.
// Friendships Begin comes in starter decks of 3 packs: two with a SR, one whose top card is SR/GR/CR/RR※.
export const boxSize = set => (set === 'SD01' ? 3 : 20);
export function openBox(pools, set, rng = Math.random) {
  const pool = pools[set]; if (!pool) throw new Error('No pack data for ' + set);
  const has = r => pool[r] && pool[r].length;
  const take = r => { const k = has(r) ? r : has('SR') ? 'SR' : 'C'; const list = pool[k]; return { ...list[Math.floor(rng() * list.length)], rarity: k }; };
  const uspr = () => take(rng() < pool.U.length / (pool.U.length + pool.SPR.length) ? 'U' : 'SPR');
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  if (set === 'SD01') {
    const top = weighted(rng, [['SR', 0.469], ['GR', 0.25], ['CR', 0.25], ['※RR', 0.031]]);
    return shuffle(['SR', 'SR', top].map(t => [take('C'), take('C'), uspr(), take(rng() < 1 / 12 ? '※ER' : 'ER'), take(t)]));
  }
  const wild = (() => { const v = rng(); return v < 1 / 4 ? '※SPR' : v < 1 / 4 + 1 / 8 ? '※CR' : v < 1 / 4 + 1 / 8 + 1 / 32 ? '※RR' : 'U/SPR'; })();
  const hits = shuffle(['SR', 'SR', 'SR', 'SR', 'SR', 'SR', 'SR', 'GR', 'GR', 'CR', 'CR', 'RR', '※GR', wild]);
  const shiningEr = Math.floor(rng() * 14);
  const packs = hits.map((h, i) => [take('C'), take('C'), uspr(), h === 'U/SPR' ? uspr() : take(h), take(i === shiningEr && has('※ER') ? '※ER' : 'ER')]);
  for (let i = 0; i < 6; i++) {
    const second = has('TK') && rng() < pool.TK.length / (pool.TK.length + pool.C.length) ? take('TK') : take('C');   // Hearth's Warming: 1C + 1C/TK
    packs.push([take('C'), second, uspr(), uspr(), take('ER')]);
  }
  return shuffle(packs);
}
