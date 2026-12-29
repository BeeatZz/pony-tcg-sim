// Plays two computer levels against each other and reports who wins.
// node tools/arena.mjs <levelA> <levelB> [games] [rules] [budgetMs]
// Each pairing of starter decks is played twice with the seats swapped, so neither side gets the better deck
// or the first turn more often. Levels: easy, normal, hard, expert, plus anything registered in PLAYERS below.
import fs from 'fs';
import { Game } from '../docs/js/engine/engine.js';
import { chooseAction } from '../docs/js/engine/ai.js';
import { chooseActionSearchSync } from '../docs/js/engine/search.js';

const cards = JSON.parse(fs.readFileSync(new URL('../docs/data/cards.json', import.meta.url)));
const decks = JSON.parse(fs.readFileSync(new URL('../docs/data/starter-decks.json', import.meta.url)));
const db = new Map(cards.map(c => [c.id, c]));
const [A = 'hard', B = 'normal', N0 = '60', rules = 'v1.3', budget = '400'] = process.argv.slice(2);
const N = +N0, budgetMs = +budget;

const PLAYERS = {
  expert: (g, pr) => chooseActionSearchSync(g, pr, 'expert', { budgetMs: budgetMs || 1e9 }),
  shard: (g, pr) => chooseActionSearchSync(g, pr, 'hard', { budgetMs: 1e9 }),
  // variants: EXP_A='{"maxSamples":40,"first":1}' etc.
  expA: (g, pr) => chooseActionSearchSync(g, pr, 'expert', { budgetMs: 1e9, ...JSON.parse(process.env.EXP_A || '{}') }),
  expB: (g, pr) => chooseActionSearchSync(g, pr, 'expert', { budgetMs: 1e9, ...JSON.parse(process.env.EXP_B || '{}') }),
};
// a frozen copy of an earlier AI to compare against: OLD_AI=/path/to/folder with ai.js and search.js
if (process.env.OLD_AI) {
  const oa = await import(process.env.OLD_AI + '/ai.js'), os = await import(process.env.OLD_AI + '/search.js');
  for (const lv of ['easy', 'normal', 'hard']) PLAYERS['old-' + lv] = (g, pr) => oa.chooseAction(g, pr, lv);
  PLAYERS['old-expert'] = (g, pr) => os.chooseActionExpertSync(g, pr, { budgetMs });
}
const act = (lv, g, pr) => (PLAYERS[lv] ? PLAYERS[lv](g, pr) : chooseAction(g, pr, lv));

const res = { [A]: 0, [B]: 0, draw: 0, errors: 0, turns: 0, ms: { [A]: 0, [B]: 0 }, moves: { [A]: 0, [B]: 0 }, how: {} };
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const pair = Math.floor(i / 2) + +(process.env.OFF || 0), swap = i % 2;
  const d0 = decks[pair % decks.length], d1 = decks[(pair * 5 + 1 + Math.floor(pair / decks.length)) % decks.length];
  const seat = swap ? [B, A] : [A, B];
  const g = new Game({ db, decks: [d0, d1].map((d, k) => (swap ? [d1, d0][k] : d)), names: seat, rules, seed: 5000 + pair, first: pair % 2 });
  try {
    g.start(); let n = 0;
    while (g.prompt && n++ < 4000) {
      const lv = seat[g.prompt.player], s = Date.now();
      const a = act(lv, g, g.prompt);
      res.ms[lv] += Date.now() - s; res.moves[lv]++;
      g.submit(g.prompt.player, a);
    }
    if (g.prompt) { res.draw++; continue; }
    res[seat[g.s.winner]]++; res.turns += g.s.turn;
    const why = /completed/.test(g.s.reason) ? 'story' : /empty deck/.test(g.s.reason) ? 'deck out' : 'other';
    res.how[why] = (res.how[why] || 0) + 1;
  } catch (e) { res.errors++; if (res.errors < 3) console.log('ERROR', e.stack.split('\n').slice(0, 3).join(' | ')); }
  if ((i + 1) % 20 === 0) process.stderr.write(`${i + 1} games… ${A} ${res[A]} – ${res[B]} ${B}\n`);
}
const played = res[A] + res[B];
const p = res[A] / Math.max(1, played), se = Math.sqrt(p * (1 - p) / Math.max(1, played));
console.log(`${A} vs ${B} (${rules}): ${res[A]}–${res[B]}  → ${A} wins ${(100 * p).toFixed(1)}% ± ${(196 * se).toFixed(1)}  (draws ${res.draw}, errors ${res.errors}, avg turns ${(res.turns / Math.max(1, played)).toFixed(1)}, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
console.log('  how games ended', res.how, ' ms per move', Object.fromEntries([A, B].map(l => [l, (res.ms[l] / Math.max(1, res.moves[l])).toFixed(1)])));
