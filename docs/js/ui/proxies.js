// Print-ready proxy sheets: a deck as an A4 PDF, 3 × 3 cards per page at real card size (63 × 88 mm), with cut marks.
// Card pictures come through wsrv.nl (which adds the headers a canvas needs); uploaded art is used as is; if a picture
// can't load, the drawn card face is printed instead. Sideways cards (stories, scenes) are turned to fit the slot.
import { CONFIG } from '../config.js?v=my3em8qm';
import { faceCanvas } from './cardart.js?v=my3em8qm';

const A4 = { w: 210, h: 297 }, CARD = { w: 63, h: 88 }, PX = { w: 744, h: 1039 };   // pixels: 300 dpi
const JSPDF = new URL('../vendor/jspdf.umd.min.js', import.meta.url).href;   // jsPDF 2.5.2 (MIT, see vendor/jspdf-LICENSE.txt), loaded only when used

let libP = null;
function loadLib() {
  if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
  return (libP ||= new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = JSPDF; s.async = true;
    s.onload = () => (window.jspdf ? res(window.jspdf.jsPDF) : rej(new Error('PDF maker failed to start')));
    s.onerror = () => { libP = null; rej(new Error("Couldn't load the PDF maker. Check your connection and try again.")); };
    document.head.appendChild(s);
  }));
}

function loadImg(src) {
  return new Promise(res => {
    const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async';
    const t = setTimeout(() => res(null), 20000);
    im.onload = () => { clearTimeout(t); res(im.naturalWidth ? im : null); }; im.onerror = () => { clearTimeout(t); res(null); };
    im.src = src;
  });
}

// One card as a portrait JPEG at print size
async function cardJpeg(c) {
  let im = null;
  if (CONFIG.useCardImages && c.img) {
    const src = /^(data|blob):/.test(c.img) || !/^https?:/.test(c.img) ? c.img : `https://wsrv.nl/?url=${encodeURIComponent(c.img)}&w=1100&h=1100&fit=inside&output=jpg&q=90`;
    im = await loadImg(src);
  }
  const cv = document.createElement('canvas'); cv.width = PX.w; cv.height = PX.h;
  const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, PX.w, PX.h);
  try {
    const pic = im || faceCanvas(c), w = pic.naturalWidth || pic.width, h = pic.naturalHeight || pic.height;
    if (w > h) { x.save(); x.translate(PX.w / 2, PX.h / 2); x.rotate(Math.PI / 2); x.drawImage(pic, -PX.h / 2, -PX.w / 2, PX.h, PX.w); x.restore(); }   // sideways card
    else x.drawImage(pic, 0, 0, PX.w, PX.h);
    return { url: cv.toDataURL('image/jpeg', 0.9), real: !!im };
  } catch (e) {   // a picture the browser won't let us read: print the drawn face
    x.drawImage(faceCanvas(c), 0, 0, PX.w, PX.h);
    return { url: cv.toDataURL('image/jpeg', 0.9), real: false };
  }
}

// The cards to print, in deck order: leader, story I–IV, main deck, scenes (one entry per copy unless `single`)
// With `owned` (real copies by card id), only the copies you don't have yet are listed.
export function proxyList(deck, { leader = true, main = true, scenes = true, single = false, owned = null } = {}) {
  const out = [], add = (id, n) => { const k = owned ? Math.max(0, n - (owned[id] || 0)) : n; for (let i = 0; i < (single ? Math.min(1, k) : k); i++) out.push(id); };
  if (leader) { if (deck.mainCharacter) add(deck.mainCharacter, 1); for (const id of deck.story || []) if (id) add(id, 1); }
  if (main) for (const e of deck.main || []) add(e.id, e.count || 1);
  if (scenes) for (const e of deck.scenes || []) add(e.id, e.count || 1);
  return out;
}

export async function makeProxyPdf(deck, db, opts = {}, onProgress = () => {}) {
  const ids = proxyList(deck, opts); if (!ids.length) throw new Error('There are no cards to print.');
  const jsPDF = await loadLib();
  const uniq = [...new Set(ids)], pics = new Map(); let done = 0, drawn = 0;
  // load a few at a time so a big deck doesn't flood the image cache
  const queue = [...uniq];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) { const id = queue.shift(), c = db.get(id); if (!c) continue; const p = await cardJpeg(c); pics.set(id, p.url); if (!p.real) drawn++; onProgress(++done / uniq.length); }
  }));
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  const mx = (A4.w - CARD.w * 3) / 2, my = (A4.h - CARD.h * 3) / 2, pages = Math.ceil(ids.length / 9);
  for (let pg = 0; pg < pages; pg++) {
    if (pg) doc.addPage();
    const onPage = ids.slice(pg * 9, pg * 9 + 9);
    onPage.forEach((id, i) => { const col = i % 3, row = Math.floor(i / 3); if (pics.get(id)) doc.addImage(pics.get(id), 'JPEG', mx + col * CARD.w, my + row * CARD.h, CARD.w, CARD.h, id, 'FAST'); });
    // cut marks in the margins, lined up with every card edge
    doc.setDrawColor(120); doc.setLineWidth(0.2);
    const rows = Math.ceil(onPage.length / 3), L = 5;
    for (let c = 0; c <= 3; c++) { const x = mx + c * CARD.w; doc.line(x, my - L - 1, x, my - 1); doc.line(x, my + rows * CARD.h + 1, x, my + rows * CARD.h + L + 1); }
    for (let r = 0; r <= rows; r++) { const y = my + r * CARD.h; doc.line(mx - L - 1, y, mx - 1, y); doc.line(mx + 3 * CARD.w + 1, y, mx + 3 * CARD.w + L + 1, y); }
    doc.setFontSize(7); doc.setTextColor(140);
    doc.text(`${deck.name || 'Deck'} · page ${pg + 1} of ${pages} · proxies for playtesting, not for sale · print at 100% (actual size)`, A4.w / 2, A4.h - 5, { align: 'center' });
  }
  const name = `${String(deck.name || 'Deck').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim() || 'Deck'} proxies.pdf`;
  doc.save(name);
  return { cards: ids.length, pages, drawn, name };
}
