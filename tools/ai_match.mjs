// Pits two computer levels against each other: node tools/ai_match.mjs easy normal 40 [rules]
import fs from 'fs';
import { Game } from '../docs/js/engine/engine.js';
import { chooseAction } from '../docs/js/engine/ai.js';
import { chooseActionExpertSync } from '../docs/js/engine/search.js';
const cards = JSON.parse(fs.readFileSync(new URL('../docs/data/cards.json', import.meta.url)));
const decks = JSON.parse(fs.readFileSync(new URL('../docs/data/starter-decks.json', import.meta.url)));
const db = new Map(cards.map(c => [c.id, c]));
const [A, B] = [process.argv[2] || 'normal', process.argv[3] || 'hard'], N = +(process.argv[4] || 40), rules = process.argv[5] || 'v1.3';
const pick = (lvl, g, pr) => lvl === 'expert' ? chooseActionExpertSync(g, pr, { budgetMs: +(process.env.BUDGET || 800), samples: +(process.env.SAMPLES || 2) }) : chooseAction(g, pr, lvl);
let winsA = 0, done = 0, t0 = Date.now(), slowest = 0;
for (let i = 0; i < N; i++) {
  const aSeat = i % 2, d0 = decks[(i >> 1) % 6], d1 = decks[((i >> 1) * 5 + 1) % 6];
  const g = new Game({ db, decks: [d0, d1], rules, seed: 500 + (i >> 1) });
  g.start(); let n = 0;
  while (g.prompt && n++ < 4000) { const pr = g.prompt; const lvl = pr.player === aSeat ? A : B; const t = Date.now(); const act = pick(lvl, g, pr); slowest = Math.max(slowest, Date.now() - t); g.submit(pr.player, act); }
  if (g.s.winner != null) { done++; if (g.s.winner === aSeat) winsA++; }
}
console.log(`${A} vs ${B} (${rules}): ${A} won ${winsA}/${done} (${Math.round(100 * winsA / done)}%), ${((Date.now() - t0) / 1000).toFixed(1)}s, slowest move ${slowest}ms`);
