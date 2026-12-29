// Flim & Flam's shop (Journey only). Runs on Journey pack tickets and the Journey collection of the slot in use.
//   Daily deals: 3 cards from Common/Uncommon/Sapphire (1 ticket each), 2 Gold Rares (4 each), 1 Colorful Rare (6).
//     Colorful Sunday: 3 more Colorful Rares. Never stories, scenes, tokens or promos. Each deal can be bought once.
//     (Golds and Colorfuls turn up about once in 10 packs, so 4 and 6 tickets is a good deal without replacing packs.)
//   Trade-in: copies beyond 4 (more than a deck can use) are worth points; 10 points make a pack ticket and the rest
//     stays as shop credit. C/U 1, Sapphire/Silver 3, Gold/Ruby 10, Colorful 20, any Shining 30.
//   Colorful trade: once a day Flim & Flam ask for one Colorful Rare; hand it over and pick any Colorful Rare in return.
import * as Store from './store.js?v=my8akuxm';
import * as Journey from './journey.js?v=my8akuxm';
import { loadCollection, saveCollection } from './packs.js?v=my8akuxm';

export const PRICE = { C: 1, U: 1, SPR: 1, GR: 4, CR: 6 };
export const POINTS = { C: 1, U: 1, SPR: 3, SR: 3, GR: 10, RR: 10, CR: 20, shining: 30 };
export const POINTS_PER_TICKET = 10, KEEP = 4;

export const todayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const isColorfulSunday = (d = new Date()) => d.getDay() === 0;

// a small seeded random, so everyone with the same slot sees the same stock all day
function rng(seed) { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const shopable = c => c && c.status === 'released' && ['character', 'event', 'item'].includes(c.type) && !c.everyday && /^(BP|SD)/.test(c.set || '');

// The shop's own state for the slot in use lives inside the Journey state (so it follows the slot and syncs)
function st() { const s = Journey.shopState(); return s && s.day === todayKey() ? s : { day: todayKey(), bought: [], credit: (s && s.credit) || 0, request: null }; }
function put(s) { Journey.setShopState(s); }

export function stock(db, d = new Date()) {
  const r = rng('shop:' + todayKey(d) + ':' + Journey.activeSlot()), all = [...db.values()].filter(shopable);
  const pick = (list, n, taken) => { const out = []; const pool = list.filter(c => !taken.has(c.id)); while (out.length < n && pool.length) { const c = pool.splice(Math.floor(r() * pool.length), 1)[0]; taken.add(c.id); out.push(c); } return out; };
  const taken = new Set();
  const cheap = pick(all.filter(c => ['C', 'U', 'SPR'].includes(c.rarity)), 3, taken);
  const golds = pick(all.filter(c => c.rarity === 'GR'), 2, taken);
  const colors = pick(all.filter(c => c.rarity === 'CR'), isColorfulSunday(d) ? 4 : 1, taken);
  return [...cheap, ...golds, ...colors].map((c, i) => ({ i, id: c.id, rarity: c.rarity, price: PRICE[c.rarity], sunday: c.rarity === 'CR' && colors.indexOf(c) > 0 }));
}
export const isBought = i => st().bought.includes(i);

const numFor = (pools, c) => { for (const p of Object.values(pools[c.set] || {})) { const e = p.find(x => x.id === c.id && !String(x.num).startsWith('※')); if (e) return e.num; } return c.id; };
function give(col, pools, c) { const num = numFor(pools, c); col.cards[num] = (col.cards[num] || 0) + 1; col.byId[c.id] = (col.byId[c.id] || 0) + 1; }

export function buy(db, pools, i) {
  const deal = stock(db).find(x => x.i === i), s = st();
  if (!deal) return { ok: false, why: 'That deal is gone.' };
  if (s.bought.includes(i)) return { ok: false, why: 'Already bought today.' };
  if (!Journey.spend(deal.price)) return { ok: false, why: `You need ${deal.price} pack ticket${deal.price > 1 ? 's' : ''}.` };
  const col = loadCollection('journey'); col.byId = col.byId || {}; give(col, pools, db.get(deal.id)); saveCollection(col, 'journey');
  s.bought = [...s.bought, i]; put(s); return { ok: true };
}

/* ---------- trading in spares ---------- */
// printing number -> card id, from the pack pools and each card's printings
let NUM = null;
function numMap(db, pools) {
  if (NUM) return NUM; NUM = new Map();
  for (const set of Object.values(pools || {})) for (const list of Object.values(set)) for (const e of list) NUM.set(e.num, e.id);
  for (const c of db.values()) { NUM.set(c.id, c.id); for (const p of c.printings || []) NUM.set(p.num, c.id); }
  return NUM;
}
const isShining = num => String(num).startsWith('※');
const printingsOf = (col, db, pools, id) => { const m = numMap(db, pools); return Object.keys(col.cards || {}).filter(n => col.cards[n] > 0 && (m.get(n) || n) === id).sort((a, b) => isShining(a) - isShining(b)); };

// One row per card you have more than 4 of: how many spares, and what each is worth (ordinary copies are traded first)
export function spares(db, pools) {
  const col = loadCollection('journey'), out = [];
  for (const [id, n] of Object.entries(col.byId || {})) {
    const c = db.get(id); if (!c || n <= KEEP) continue;
    const shining = printingsOf(col, db, pools, id).filter(isShining).reduce((a, num) => a + col.cards[num], 0);
    const spare = n - KEEP, ordinary = n - shining;
    out.push({ id, name: c.name, rarity: c.rarity, spare, value: POINTS[c.rarity] || 1, shining: Math.max(0, spare - ordinary) });   // Shining copies only go once the ordinary ones run out
  }
  return out.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}
export const credit = () => st().credit || 0;

// trade { id: count } spares in: ordinary printings go first, Shining copies only when nothing else is left
export function tradeIn(db, pools, picks) {
  const col = loadCollection('journey'), s = st(); let pts = 0, cards = 0;
  for (const [id, want] of Object.entries(picks)) {
    const have = (col.byId || {})[id] || 0, n = Math.min(want, have - KEEP); if (n <= 0) continue;
    const c = db.get(id); let left = n;
    for (const num of printingsOf(col, db, pools, id)) while (left > 0 && col.cards[num] > 0) { col.cards[num]--; left--; pts += isShining(num) ? POINTS.shining : POINTS[c.rarity] || 1; }
    pts += left * (POINTS[c.rarity] || 1);   // any copies counted by card only
    col.byId[id] = have - n; cards += n;
  }
  if (!cards) return { ok: false, why: 'Pick some spares first.' };
  saveCollection(col, 'journey');
  const total = pts + (s.credit || 0), tickets = Math.floor(total / POINTS_PER_TICKET);
  s.credit = total % POINTS_PER_TICKET; put(s); if (tickets) Journey.earn(tickets);
  return { ok: true, cards, points: pts, tickets, credit: s.credit };
}

/* ---------- the daily Colorful trade ---------- */
// Rarity asks for one Colorful Rare a day: one you own when you have any (so the offer is usually usable), else any.
export function request(db) {
  const s = st(); if (s.request) return s.request;
  const col = loadCollection('journey'), r = rng('req:' + todayKey() + ':' + Journey.activeSlot());
  const cr = [...db.values()].filter(c => shopable(c) && c.rarity === 'CR'), owned = cr.filter(c => (col.byId || {})[c.id] > 0);
  const list = owned.length ? owned : cr, want = list[Math.floor(r() * list.length)];
  s.request = { id: want.id, done: false }; put(s); return s.request;
}
export const colorfuls = db => [...db.values()].filter(c => shopable(c) && c.rarity === 'CR');
export function tradeColorful(db, pools, getId) {
  const s = st(), req = request(db); if (req.done) return { ok: false, why: 'Already traded today.' };
  const col = loadCollection('journey'); if (!((col.byId || {})[req.id] > 0)) return { ok: false, why: `You don't have ${db.get(req.id).name} (${req.id}).` };
  const want = db.get(getId); if (!want || want.rarity !== 'CR') return { ok: false, why: 'Pick a Colorful Rare.' };
  // hand over one copy (an ordinary printing first)
  col.byId[req.id]--; const num = printingsOf(col, db, pools, req.id)[0]; if (num) col.cards[num]--;
  give(col, pools, want); saveCollection(col, 'journey');
  s.request = { ...req, done: true, got: getId }; put(s); return { ok: true };
}
