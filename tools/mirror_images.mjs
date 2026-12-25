// Downloads every card picture the site uses into docs/cards/ and points the card data at those copies,
// so the site serves its own images instead of loading them from another site.
//
// Run from the repo folder on your own computer (Node 18 or newer):
//   node tools/mirror_images.mjs
// then commit docs/cards/ and docs/data/. Safe to run again: files already downloaded are skipped,
// and only links that still point elsewhere are rewritten. Run it again after updating the card data.
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'docs');
const CARDS = path.join(ROOT, 'data', 'cards.json'), PACKS = path.join(ROOT, 'data', 'packs.json');
const cards = JSON.parse(fs.readFileSync(CARDS, 'utf8')), packs = JSON.parse(fs.readFileSync(PACKS, 'utf8'));

// every remote picture link in the data, wherever it sits
const links = new Set();
const walk = o => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if ((k === 'img' || k === 'thumb') && typeof v === 'string' && /^https?:/.test(v)) links.add(v); else walk(v); } };
walk(cards); walk(packs);

// https://host/BP01/BP01-C-001.webp?v=5  ->  cards/BP01/BP01-C-001.webp
const localOf = u => 'cards/' + new URL(u).pathname.replace(/^\/+/, '').split('/').map(s => s.replace(/[^A-Za-z0-9._-]/g, '_')).join('/');

const list = [...links];
console.log(`${list.length} pictures to check`);
let got = 0, had = 0, failed = [];
async function fetchOne(u) {
  const rel = localOf(u), file = path.join(ROOT, rel);
  if (fs.existsSync(file) && fs.statSync(file).size > 0) { had++; return; }
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(u);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
      got++; return;
    } catch (e) { if (attempt === 3) failed.push(`${u} (${e.message})`); else await new Promise(r => setTimeout(r, 1500 * attempt)); }
  }
}
// a few at a time, so the other server isn't hammered
const queue = list.slice();
let shown = 0;
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) { await fetchOne(queue.shift()); const n = got + had + failed.length; if (n - shown >= 100) { shown = n; process.stdout.write(`  ${n}/${list.length}\r`); } } }));
console.log(`\nDownloaded ${got}, already had ${had}, failed ${failed.length}`);

// point the data at the copies that exist; anything that failed keeps its old link and is listed below
const fix = o => { if (Array.isArray(o)) o.forEach(fix); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if ((k === 'img' || k === 'thumb') && typeof v === 'string' && /^https?:/.test(v)) { const rel = localOf(v); if (fs.existsSync(path.join(ROOT, rel))) o[k] = rel; } else fix(v); } };
fix(cards); fix(packs);
fs.writeFileSync(CARDS, '[\n' + cards.map(c => JSON.stringify(c)).join(',\n') + '\n]\n');   // same layout as before: one card per line
fs.writeFileSync(PACKS, JSON.stringify(packs));
if (failed.length) { console.log('These could not be downloaded (they still use the old link):'); for (const f of failed) console.log('  ' + f); }
console.log('Done. Commit docs/cards/ and docs/data/, then push.');
