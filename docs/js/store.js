// Everything a player keeps between visits lives here: opened-pack collections (free play and Journey kept apart), real-card collection,
// saved decks and their name. It's kept in this browser, and copied to their account when signed in.

const KEYS = { collection: 'ponytcg.collection.v1', decks: 'ponytcg.decks.v1', irl: 'ponytcg.irl.v1', name: 'ponytcg.name', level: 'ponytcg.aiLevel', challenge: 'ponytcg.challenge.v1', journey: 'ponytcg.journey.v1', jcollection: 'ponytcg.journeyCollection.v1', jslots: 'ponytcg.journeySlots.v1' };
const mem = {};                                     // fallback when the browser blocks storage

export function read(key, fallback) {
  try { const v = localStorage.getItem(KEYS[key]); return v == null ? (key in mem ? mem[key] : fallback) : JSON.parse(v); }
  catch (e) { return key in mem ? mem[key] : fallback; }
}
export function write(key, value, { silent = false } = {}) {
  mem[key] = value;
  let ok = true;
  try { localStorage.setItem(KEYS[key], JSON.stringify(value)); } catch (e) { ok = false; }
  if (!silent) dispatchEvent(new CustomEvent('ponytcg:changed', { detail: { key } }));
  return ok;
}

export function snapshot() {
  return {
    v: 1, savedAt: Date.now(),
    collection: read('collection', { cards: {}, byId: {}, packs: 0, opened: {} }),
    jcollection: read('jcollection', { cards: {}, byId: {}, packs: 0, opened: {} }),
    irl: read('irl', { byId: {} }),
    decks: read('decks', []),
    name: read('name', ''),
    journey: read('journey', null),
    jslots: read('jslots', null),   // the other Journey save slots (the active one lives in journey/jcollection)
    challenge: read('challenge', null),
  };
}

// Combine two saves without losing anything: counts take the larger value, decks are joined by id
// Journey save slots. Each side's three slots are rebuilt (its active slot lives in journey/jcollection) and paired by number.
// Within a slot, a Journey that started later (restart or undo) wins outright; the same Journey on two devices is combined.
function mergeJourneys(a, b, maxMap, mergeCol) {
  const full = x => { const js = x.jslots || {}, arr = [0, 1, 2].map(i => (js.slots || [])[i] || null), act = js.active || 0;
    if (x.journey || x.jcollection) arr[act] = { journey: x.journey || null, jcollection: x.jcollection || null }; return arr; };
  const one = (p, q) => {
    if (!p || !p.journey) return q; if (!q || !q.journey) return p;
    const ea = p.journey.epoch || 0, eb = q.journey.epoch || 0;
    if (ea !== eb) return ea > eb ? p : q;
    const A = p.journey, B = q.journey, buys = maxMap(A.starterBuys, B.starterBuys); delete buys['*'];   // an old save can't bring back the all-starters grant
    // the shop: the newer day wins; on the same day, deals bought on either device stay bought
    const sa = A.shop, sb = B.shop, shop = !sa ? sb : !sb ? sa : sa.day !== sb.day ? (sa.day > sb.day ? sa : sb)
      : { day: sa.day, bought: [...new Set([...(sa.bought || []), ...(sb.bought || [])])], credit: Math.max(sa.credit || 0, sb.credit || 0), request: (sa.request && sa.request.done) ? sa.request : sb.request || sa.request };
    return { journey: { on: !!(A.on || B.on), welcomed: !!(A.welcomed || B.welcomed), split: !!(A.split || B.split), starterBuys: buys, epoch: ea, ...(shop ? { shop } : {}),
      earned: Math.max(A.earned || 0, B.earned || 0), spent: Math.max(A.spent || 0, B.spent || 0) }, jcollection: mergeCol(p.jcollection || {}, q.jcollection || {}) };
  };
  const fa = full(a), fb = full(b), slots = [0, 1, 2].map(i => one(fa[i], fb[i])), active = (a.jslots || {}).active || 0;
  const cur = slots[active] || { journey: null, jcollection: null };
  const on = !!((a.journey || {}).on || (b.journey || {}).on);   // Journey on/off is one switch, whichever slot is in use
  return { journey: cur.journey ? { ...cur.journey, on } : (a.journey || b.journey ? { ...(a.journey || b.journey), on } : null), jcollection: cur.jcollection || { cards: {}, byId: {}, packs: 0, opened: {} }, jslots: { active, slots } };
}
export function merge(a, b) {
  const maxMap = (x = {}, y = {}) => { const o = { ...x }; for (const [k, v] of Object.entries(y)) o[k] = Math.max(o[k] || 0, v); return o; };
  const mergeCol = (ca = {}, cb = {}) => ({ cards: maxMap(ca.cards, cb.cards), byId: maxMap(ca.byId, cb.byId), packs: Math.max(ca.packs || 0, cb.packs || 0), opened: maxMap(ca.opened, cb.opened) });
  const decks = [...(a.decks || [])];
  for (const d of b.decks || []) { const i = decks.findIndex(x => x.id === d.id); if (i < 0) decks.push(d); else if ((d.updatedAt || 0) > (decks[i].updatedAt || 0)) decks[i] = d; }
  return {
    v: 1, savedAt: Math.max(a.savedAt || 0, b.savedAt || 0),
    collection: mergeCol(a.collection, b.collection),
    irl: (() => { const ia = a.irl || {}, ib = b.irl || {}, byNum = maxMap(ia.byNum || ia.byId, ib.byNum || ib.byId), byId = {};
      for (const [n, c] of Object.entries(byNum)) { const id = n.replace(/^※/, '').replace(/(\d)[DN]$/, '$1'); byId[id] = (byId[id] || 0) + c; }
      return { byId, byNum }; })(),
    decks, name: a.name || b.name || '',
    ...mergeJourneys(a, b, maxMap, mergeCol),
    challenge: [a.challenge, b.challenge].filter(Boolean).sort((x, y) => String(y.date).localeCompare(String(x.date)) || (y.done - x.done))[0] || null,
  };
}

export function restore(s, { silent = false } = {}) {
  if (s.collection) write('collection', s.collection, { silent: true });
  if (s.jcollection) write('jcollection', s.jcollection, { silent: true });
  if (s.irl) write('irl', s.irl, { silent: true });
  if (s.decks) write('decks', s.decks, { silent: true });
  if (s.name != null) write('name', s.name, { silent: true });
  if (s.journey) write('journey', s.journey, { silent: true });
  if (s.jslots) write('jslots', s.jslots, { silent: true });
  if (s.challenge) write('challenge', s.challenge, { silent: true });
  if (!silent) dispatchEvent(new CustomEvent('ponytcg:changed', { detail: { key: 'all' } }));
}

/* ---------- backup codes ---------- */
async function gzip(text) {
  if (!('CompressionStream' in window)) return { z: false, data: new TextEncoder().encode(text) };
  const buf = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  return { z: true, data: new Uint8Array(buf) };
}
async function gunzip(bytes) {
  const buf = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return new TextDecoder().decode(buf);
}
const toB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export async function exportCode() {
  const { z, data } = await gzip(JSON.stringify(snapshot()));
  return (z ? 'PTCGBAK1Z:' : 'PTCGBAK1:') + toB64(data);
}
export async function importCode(code) {
  const t = code.trim().replace(/\s+/g, '');
  let json;
  if (t.startsWith('PTCGBAK1Z:')) json = await gunzip(fromB64(t.slice(10)));
  else if (t.startsWith('PTCGBAK1:')) json = new TextDecoder().decode(fromB64(t.slice(9)));
  else throw new Error("That doesn't look like a collection backup code.");
  const s = JSON.parse(json);
  if (!s || s.v !== 1) throw new Error('This backup code is from a version this game can\'t read.');
  return s;
}
