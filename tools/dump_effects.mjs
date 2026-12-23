import fs from 'fs';
import { compileEffect, compileStatic, compileItem, normalize, retarget, parseCost } from '../docs/js/engine/compile.js';
import { fixCard } from '../docs/js/engine/overrides.js';
const cards = JSON.parse(fs.readFileSync(new URL('../docs/data/cards.json', import.meta.url)));
const seen = new Map();
const J = o => JSON.stringify(o, (k, v) => v === undefined ? undefined : v).replace(/"(\w+)":/g, '$1:');
const add = (id, kind, text, prog) => { const key = kind + '|' + normalize(text); if (seen.has(key)) { seen.get(key).ids.push(id); return; } seen.set(key, { ids: [id], kind, text: normalize(text), prog }); };
for (const d0 of cards) {
  const d = fixCard(structuredClone(d0));
  for (const a0 of d.abilities || []) {
    const rt = retarget(a0.trigger, a0.text); let a = rt ? { ...a0, ...rt, cost: null } : a0;
    if (a.trigger === 'activated' && !a.cost && compileStatic(a.text)) a = { ...a, trigger: 'passive' };
    let prog;
    if (a.trigger === 'passive') prog = compileStatic(a.text) ? { STATIC: compileStatic(a.text) } : compileEffect(a.text);
    else prog = compileEffect(a.text);
    const tag = a.trigger + (a.on ? ':' + J(a.on) : '') + (a.trigger === 'activated' ? ' cost=' + J(parseCost(a.cost || 'Tap')) : '');
    add(d.id, tag, a.text, prog);
  }
  if (d.text && d.type === 'event') add(d.id, 'event', d.text, compileEffect(d.text));
  if (d.text && d.type === 'item') add(d.id, 'item', d.text, compileItem(d.text));
  if (d.story) add(d.id, 'story', d.story, compileEffect(normalize(d.story).replace(/^when promoted to this stage,\s*/i, '')));
  if (d.boost) add(d.id, 'boost', d.boost, compileEffect(d.boost));
  if (d.explore) add(d.id, 'explore', d.explore, compileEffect(d.explore));
}
const out = [...seen.values()].map(e => `## ${e.ids[0]}${e.ids.length > 1 ? ' (+' + (e.ids.length - 1) + ')' : ''} [${e.kind}]\nT: ${e.text}\nP: ${J(e.prog)}`);
fs.writeFileSync('/tmp/audit.txt', out.join('\n'));
console.log(out.length, fs.statSync('/tmp/audit.txt').size);
