// Everything a player keeps between visits lives here: opened-pack collections (free play and Journey kept apart), real-card collection,
// saved decks and their name. It's kept in this browser, and copied to their account when signed in.

const KEYS = { collection: 'ponytcg.collection.v1', decks: 'ponytcg.decks.v1', irl: 'ponytcg.irl.v1', name: 'ponytcg.name', level: 'ponytcg.aiLevel', challenge: 'ponytcg.challenge.v1', journey: 'ponytcg.journey.v1', jcollection: 'ponytcg.journeyCollection.v1' };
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
    challenge: read('challenge', null),
  };
}

// Combine two saves without losing anything: counts take the larger value, decks are joined by id
// the save whose Journey started later (restart or undo), or null when both are the same Journey
function jNewer(a, b) { const ea = (a.journey || {}).epoch || 0, eb = (b.journey || {}).epoch || 0; return ea === eb ? null : ea > eb ? a : b; }
export function merge(a, b) {
  const maxMap = (x = {}, y = {}) => { const o = { ...x }; for (const [k, v] of Object.entries(y)) o[k] = Math.max(o[k] || 0, v); return o; };
  const mergeCol = (ca = {}, cb = {}) => ({ cards: maxMap(ca.cards, cb.cards), byId: maxMap(ca.byId, cb.byId), packs: Math.max(ca.packs || 0, cb.packs || 0), opened: maxMap(ca.opened, cb.opened) });
  const decks = [...(a.decks || [])];
  for (const d of b.decks || []) { const i = decks.findIndex(x => x.id === d.id); if (i < 0) decks.push(d); else if ((d.updatedAt || 0) > (decks[i].updatedAt || 0)) decks[i] = d; }
  return {
    v: 1, savedAt: Math.max(a.savedAt || 0, b.savedAt || 0),
    collection: mergeCol(a.collection, b.collection),
    // a restarted (or undone) Journey carries a newer start time: the newest one wins outright, so old progress can't creep back
    jcollection: jNewer(a, b) ? (jNewer(a, b).jcollection || { cards: {}, byId: {}, packs: 0, opened: {} }) : mergeCol(a.jcollection, b.jcollection),
    irl: (() => { const ia = a.irl || {}, ib = b.irl || {}, byNum = maxMap(ia.byNum || ia.byId, ib.byNum || ib.byId), byId = {};
      for (const [n, c] of Object.entries(byNum)) { const id = n.replace(/^※/, '').replace(/(\d)[DN]$/, '$1'); byId[id] = (byId[id] || 0) + c; }
      return { byId, byNum }; })(),
    decks, name: a.name || b.name || '',
    journey: jNewer(a, b) ? jNewer(a, b).journey : (a.journey || b.journey) ? { on: !!((a.journey || {}).on || (b.journey || {}).on), welcomed: !!((a.journey || {}).welcomed || (b.journey || {}).welcomed),
      split: !!((a.journey || {}).split || (b.journey || {}).split),
      starterBuys: (() => { const m = maxMap((a.journey || {}).starterBuys, (b.journey || {}).starterBuys); delete m['*']; return m; })(),   // an old save can't bring back the all-starters grant
      epoch: (a.journey || {}).epoch || (b.journey || {}).epoch || 0,
      earned: Math.max((a.journey || {}).earned || 0, (b.journey || {}).earned || 0), spent: Math.max((a.journey || {}).spent || 0, (b.journey || {}).spent || 0) } : null,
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
