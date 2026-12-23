// Booster packs and your collection.
// Pull rates follow Kayou's published production ratios: SD01 boosters and BP01/BP02 booster boxes.
// BP03 and BP04 have only released in Chinese without published English ratios, so they use BP01's.

import * as Store from './store.js?v=my0qi1bh';

export const PRODUCTS = [
  { set: 'SD01', name: 'Friendships Begin', color: [0xff8fd0, 0x9b6bff] },
  { set: 'BP01', name: 'Fantasy Wonderland', color: [0x7fd4ff, 0xb98cff] },
  { set: 'BP02', name: 'Discord', color: [0xffb35c, 0x8a5cd6] },
  { set: 'BP03', name: 'Nightmare Night', color: [0x6a4bd8, 0x1f8a70] },
  { set: 'BP04', name: "Hearth's Warming", color: [0xff6b6b, 0x4fb36a] },
];

// Rarity tiers for the reveal animation
export const TIER = { C: 0, U: 0, SPR: 0, ER: 0, SR: 1, GR: 2, CR: 2, RR: 2, '※ER': 2, '※SPR': 3, '※GR': 3, '※CR': 3, '※RR': 3 };
export const RARITY_NAME = { C: 'Common', U: 'Uncommon', SPR: 'Sapphire Rare', ER: 'Emerald Rare', SR: 'Silver Rare', GR: 'Gold Rare', CR: 'Colorful Rare', RR: 'Ruby Rare', '※ER': 'Shining Emerald Rare', '※SPR': 'Shining Sapphire Rare', '※GR': 'Shining Gold Rare', '※CR': 'Shining Colorful Rare', '※RR': 'Shining Ruby Rare' };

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
    // 2C + 2U/SPR + 1ER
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
export function loadCollection() {
  const v = Store.read('collection', null);
  return v && v.cards ? { byId: {}, opened: {}, packs: 0, ...v } : { cards: {}, byId: {}, packs: 0, opened: {} };
}
export function saveCollection(col) { return Store.write('collection', col); }

/* ---------- real cards you own ---------- */
export function loadIrl() { const v = Store.read('irl', null); return v && v.byId ? v : { byId: {} }; }
export function setIrl(id, n) { const v = loadIrl(); if (n > 0) v.byId[id] = n; else delete v.byId[id]; Store.write('irl', v); return v; }
export function addIrlDeck(deck) {
  const v = loadIrl(), add = (id, n) => { v.byId[id] = (v.byId[id] || 0) + n; };
  for (const x of [...deck.main, ...deck.scenes]) add(x.id, x.count);
  if (deck.mainCharacter) add(deck.mainCharacter, 1);
  for (const id of deck.story || []) add(id, 1);
  Store.write('irl', v); return v;
}
export function clearIrl() { Store.write('irl', { byId: {} }); }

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
