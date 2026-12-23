import fs from 'fs';
import { scriptStatus } from '../docs/js/engine/engine.js';
import { compileEffect, compileStatic, normalize, retarget } from '../docs/js/engine/compile.js';
const cards = JSON.parse(fs.readFileSync(new URL('../docs/data/cards.json', import.meta.url)));
const only = process.argv[2];
let tot = 0, ok = 0, full = 0, n = 0; const fails = [];
for (const d of cards) {
  if (only && !d.set.startsWith(only)) continue;
  if (!d.fx && d.type === 'character') continue;
  const st = scriptStatus(d); tot += st.total; ok += st.ok; n++; if (st.ok === st.total) full++;
  if (st.ok < st.total) {
    for (const a0 of d.abilities || []) { const rt = retarget(a0.trigger, a0.text), a = rt ? { ...a0, ...rt } : a0; if (!(a.trigger === 'passive' ? (compileStatic(a.text) || compileEffect(a.text)) : compileEffect(a.text))) fails.push(`${d.id} [${a.trigger}] ${normalize(a.text)}`); }
    if (d.text && (d.type === 'event' || d.type === 'item')) fails.push(`${d.id} [${d.type}] ${normalize(d.text)}`);
    if (d.story) fails.push(`${d.id} [story] ${normalize(d.story)}`);
    if (d.boost) fails.push(`${d.id} [boost] ${normalize(d.boost)}`);
  }
}
console.log(`cards checked ${n}, fully scripted ${full} (${(100 * full / n).toFixed(0)}%), abilities ${ok}/${tot}`);
fs.writeFileSync('/tmp/fails.txt', fails.join('\n'));
