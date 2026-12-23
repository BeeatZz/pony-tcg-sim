// Playmats: the picture under each player's side of the board. Built-in mats use the menu
// pictures; a player can also upload their own, which is kept on this device (and sent to the
// rival for an online match).

export const MATS = [
  { id: 'ponyville', name: 'Ponyville', src: 'assets/menu/ponyville.webp' },
  { id: 'canterlot', name: 'Canterlot', src: 'assets/menu/canterlot.webp' },
  { id: 'cloud-city', name: 'Cloudsdale', src: 'assets/menu/cloud-city.webp' },
  { id: 'orchard', name: 'Sweet Apple Acres', src: 'assets/menu/orchard.webp' },
  { id: 'waterfall', name: 'Waterfall', src: 'assets/menu/waterfall.webp' },
  { id: 'meadow', name: 'Meadow', src: 'assets/menu/meadow.webp' },
  { id: 'glowing-forest', name: 'Glowing forest', src: 'assets/menu/glowing-forest.webp' },
];
const CUSTOM_KEY = 'ponytcg.matImg', PICK_KEY = 'ponytcg.mat';

export function matPref() { let v = null; try { v = localStorage.getItem(PICK_KEY); } catch (e) { /* private mode */ } return v === 'custom' || MATS.some(m => m.id === v) ? v : 'ponyville'; }
export function setMatPref(id) { try { localStorage.setItem(PICK_KEY, id); } catch (e) { /* private mode */ } }
export function customMat() { try { return localStorage.getItem(CUSTOM_KEY) || null; } catch (e) { return null; } }
export function matName(id) { return id === 'custom' ? 'Your picture' : (MATS.find(m => m.id === id) || MATS[0]).name; }
export function randomMatId(not) { const pool = MATS.filter(m => m.id !== not); return pool[Math.floor(Math.random() * pool.length)].id; }

// What to send the rival for an online match: an id, or the picture itself for a custom mat
export function matSpec(id = matPref()) { return id === 'custom' && customMat() ? { id: 'custom', data: customMat() } : { id: id === 'custom' ? 'ponyville' : id }; }

// Turn an uploaded file into a small JPEG data URL (wide pictures work best)
export function readMatFile(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const max = 1400, s = Math.min(1, max / Math.max(im.width, im.height));
      const c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.82));
    };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file is not a picture this browser can open.')); };
    im.src = url;
  });
}
export function saveCustomMat(dataUrl) { localStorage.setItem(CUSTOM_KEY, dataUrl); }

// Load a mat's picture: resolves to an image or canvas, cached
const cache = new Map();
export function loadMat(spec) {
  const key = spec.id === 'custom' ? 'custom:' + (spec.data || '').length + (spec.data || '').slice(-24) : spec.id;
  if (cache.has(key)) return cache.get(key);
  const p = new Promise(res => {
    const m = MATS.find(x => x.id === spec.id);
    if (m && m.draw) return res(picnicCanvas());
    const src = spec.id === 'custom' ? spec.data : (m || MATS[0]).src;
    if (!src) return res(picnicCanvas());
    const im = new Image(); im.decoding = 'async';
    im.onload = () => res(im); im.onerror = () => res(picnicCanvas());
    im.src = src;
  });
  cache.set(key, p); return p;
}

function picnicCanvas() {
  const c = document.createElement('canvas'); c.width = 960; c.height = 540; const x = c.getContext('2d');
  x.fillStyle = '#fff3ec'; x.fillRect(0, 0, 960, 540);
  x.fillStyle = 'rgba(244,128,165,.22)';
  for (let y = 0; y < 540; y += 60) x.fillRect(0, y, 960, 30);
  for (let xx = 0; xx < 960; xx += 60) x.fillRect(xx, 0, 30, 540);
  return c;
}

// Whether to show the rival's own playmat (and, once they exist, card sleeves) in online games.
// When off, the rival's side uses the standard mat instead of whatever they picked or uploaded.
export const STANDARD_MAT = { id: 'canterlot' };
export function oppCosmetics() { try { return localStorage.getItem('ponytcg.oppCosmetics') !== 'off'; } catch { return true; } }
export function setOppCosmetics(on) { try { localStorage.setItem('ponytcg.oppCosmetics', on ? 'on' : 'off'); } catch {} }
