// Adds ?v=<stamp> to every local script import, so browsers fetch fresh code after each update
// instead of reusing old copies from their cache. Run before publishing: node tools/stamp.mjs
import fs from 'fs';
import path from 'path';
const root = new URL('../docs/', import.meta.url).pathname;
const stamp = process.argv[2] || Date.now().toString(36);
const fix = s => s
  .replace(/(from\s+|import\s*\(\s*|import\s+)(['"])(\.{1,2}\/[^'"?]+\.js)(\?v=[\w.-]+)?\2/g, (m, a, q, p) => `${a}${q}${p}?v=${stamp}${q}`)
  .replace(/(<script[^>]+src=")((?:js|assets)\/[^"?]+\.js)(\?v=[\w.-]+)?"/g, (m, a, p) => `${a}${p}?v=${stamp}"`);
let n = 0;
const walk = d => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.(js|html)$/.test(f)) { const s = fs.readFileSync(p, 'utf8'), t = fix(s); if (t !== s) { fs.writeFileSync(p, t); n++; } } } };
walk(root);
console.log(`stamped ${n} files with v=${stamp}`);
