// Alternate card art. Any card can show another printing's art (the same card from a different
// rarity), or a picture the player uploads; a leader with uploaded art is a "custom leader".
// Choices are saved on this device: which art each card uses in localStorage, uploaded pictures
// in IndexedDB (they're too big for localStorage). Choosing art never changes how a card plays.

const PREF_KEY = 'ponytcg.art';
const DB_NAME = 'ponytcg-art', STORE = 'pics';
let prefs = {};
try { prefs = JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch (e) { prefs = {}; }
const pics = new Map();                 // custom key -> data URL, loaded at start
const listeners = [];
export function onArtChange(fn) { listeners.push(fn); }

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbDo(mode, fn) {
  const d = await idb();
  return new Promise((res, rej) => { const tx = d.transaction(STORE, mode), st = tx.objectStore(STORE); const r = fn(st); tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); });
}

// the printings that are the same card: same name, type, cost, Inspiration and rules text
const sig = c => [c.name, c.type, c.cost, c.insp, c.title || '', c.stage || '', JSON.stringify(c.abilities || []), c.text || '', c.story || '', c.boost || '', c.explore || ''].join('|');
let groups = null;
function group(db, c) {
  if (!groups) { groups = new Map(); for (const x of db.values()) { if (!x.img) continue; const k = sig(x); (groups.get(k) || groups.set(k, []).get(k)).push(x); } }
  const base = original(c);
  return (groups.get(sig(base)) || [base]).map(original);
}
const original = c => (c._orig ? { ...c, img: c._orig.img, thumb: c._orig.thumb } : c);

// everything a card can look like: its own art, other printings, the player's uploads for it
export function artOptions(db, c) {
  const out = [];
  const RN = { C: 'Common', U: 'Uncommon', SPR: 'Sapphire Rare', ER: 'Emerald Rare', SR: 'Silver Rare', GR: 'Gold Rare', CR: 'Colorful Rare', RR: 'Ruby Rare' };
  const own = original(c); out.push({ key: 'own', label: 'Original', img: own.thumb || own.img, full: own.img });
  for (const x of group(db, c)) if (x.id !== c.id) out.push({ key: 'print:' + x.id, label: `${RN[x.rarity] || x.rarity || ''} ${x.id}`.trim(), img: x.thumb || x.img, full: x.img });
  for (const x of group(db, c)) for (const e of extra.get(x.id) || []) {
    const tail = /D$/.test(e.num) ? ' (day)' : /N$/.test(e.num) ? ' (night)' : '';
    out.push({ key: 'print:' + e.num, label: `${RNAME[e.rarity] || e.rarity} Rare ${e.num.replace('※', '')}${tail}`, img: e.img, full: e.img });
  }
  for (const [k, url] of pics) if (k.startsWith(c.id + '#')) out.push({ key: 'custom:' + k, label: 'Your picture', img: url, full: url, custom: true });
  return out;
}
export const currentArt = id => prefs[id] || 'own';
export const hasCustomArt = id => (prefs[id] || '').startsWith('custom:');
export function customArtUrl(id) { const p = prefs[id] || ''; return p.startsWith('custom:') ? pics.get(p.slice(7)) || null : null; }

function apply(db, id) {
  const c = db.get(id); if (!c) return;
  if (!c._orig) c._orig = { img: c.img, thumb: c.thumb };
  const p = prefs[id] || 'own';
  const e = p.startsWith('print:') ? [...extra.values()].flat().find(x => x.num === p.slice(6)) : null;
  if (e) { c.img = e.img; c.thumb = e.img; }
  else if (p.startsWith('print:') && db.get(p.slice(6))) { const o = db.get(p.slice(6)); const src = o._orig || o; c.img = src.img; c.thumb = src.thumb; }
  else if (p.startsWith('custom:') && pics.get(p.slice(7))) { c.img = c.thumb = pics.get(p.slice(7)); }
  else { c.img = c._orig.img; c.thumb = c._orig.thumb; }
}
function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* storage full or blocked */ } }

const RNAME = { '※ER': 'Shining Emerald', '※SPR': 'Shining Sapphire', '※GR': 'Shining Gold', '※CR': 'Shining Colorful', '※RR': 'Shining Ruby' };
const extra = new Map();   // card id -> [{ num, img, rarity }]
export async function initArts(db, pools) {
  extra.clear();
  for (const set of Object.values(pools || {})) for (const [rar, list] of Object.entries(set)) for (const x of list) {
    if (x.num === x.id || !x.img || !db.get(x.id)) continue;
    const l = extra.get(x.id) || extra.set(x.id, []).get(x.id); if (!l.some(y => y.num === x.num)) l.push({ num: x.num, img: x.img, rarity: rar });
  }
  try { await idbDo('readonly', st => { const r = st.openCursor(); r.onsuccess = () => { const cur = r.result; if (cur) { pics.set(cur.key, cur.value); cur.continue(); } }; return null; }); }
  catch (e) { /* IndexedDB unavailable: only other printings can be chosen */ }
  for (const id of Object.keys(prefs)) apply(db, id);
}
export function setArt(db, id, key) {
  if (key === 'own') delete prefs[id]; else prefs[id] = key;
  savePrefs(); apply(db, id); listeners.forEach(f => f(id));
}
// shrink an uploaded picture to card size and keep it
export async function uploadArt(db, id, file) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Choose a picture file (PNG, JPG or WebP).');
  const url = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error("Couldn't read that file.")); fr.readAsDataURL(file); });
  const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("That file isn't a picture this browser can open.")); im.src = url; });
  const wide = (db.get(id) || {}).type === 'story', W = wide ? 840 : 600, H = wide ? 600 : 840;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const s = Math.max(W / img.width, H / img.height), w = img.width * s, h = img.height * s;
  cv.getContext('2d').drawImage(img, (W - w) / 2, (H - h) / 2, w, h);            // fill the card, cropping the edges
  const data = cv.toDataURL('image/jpeg', 0.85);
  const key = `${id}#${Date.now().toString(36)}`;
  await idbDo('readwrite', st => st.put(data, key));
  pics.set(key, data);
  setArt(db, id, 'custom:' + key);
  return key;
}
export async function deleteCustomArt(db, id, key) {
  pics.delete(key);
  try { await idbDo('readwrite', st => st.delete(key)); } catch (e) { /* already gone */ }
  if (prefs[id] === 'custom:' + key) setArt(db, id, 'own'); else listeners.forEach(f => f(id));
}
