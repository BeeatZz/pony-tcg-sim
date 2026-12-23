// Plays computer-vs-computer games headless to shake out rule bugs.
// node tools/simulate.mjs [games] [rules]
import fs from 'fs';
import { Game } from '../docs/js/engine/engine.js';
import { chooseAction } from '../docs/js/engine/ai.js';

const cards = JSON.parse(fs.readFileSync(new URL('../docs/data/cards.json', import.meta.url)));
const decks = JSON.parse(fs.readFileSync(new URL('../docs/data/starter-decks.json', import.meta.url)));
const db = new Map(cards.map(c => [c.id, c]));
const N = +(process.argv[2] || 200), rules = process.argv[3] || 'v1.3', SET = process.argv[4] || null;

// Random legal deck built from one booster set (plus that set's scenes, story and a main character)
function randomDeck(set, seed) {
  let a = seed >>> 0; const rnd = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  let pool = cards.filter(c => c.set === set && c.status === 'released'); if (!pool.some(c => c.type === 'character')) pool = cards.filter(c => c.set === set);
  const main = pool.filter(c => ['character', 'event', 'item'].includes(c.type));
  const scenes = pool.filter(c => c.type === 'scene').length ? pool.filter(c => c.type === 'scene') : cards.filter(c => c.type === 'scene' && c.set === 'SD01');
  const titles = {}; for (const c of cards.filter(c => c.type === 'story')) (titles[c.title] = titles[c.title] || []).push(c);
  const stories = Object.values(titles).filter(t => t.length >= 4 && t.some(c => c.set === set));
  const story = (stories.length ? stories : Object.values(titles).filter(t => t.length >= 4))[Math.floor(rnd() * Math.max(1, stories.length))];
  const mcs = cards.filter(c => c.type === 'main-character');
  const counts = {}; const list = [];
  while (list.length < 50) { const c = main[Math.floor(rnd() * main.length)]; if ((counts[c.id] || 0) >= 4) continue; counts[c.id] = (counts[c.id] || 0) + 1; list.push(c.id); }
  const byStage = s => story.find(c => c.stage === s).id;
  return { name: set + ' random', mainCharacter: mcs[Math.floor(rnd() * mcs.length)].id, story: ['I', 'II', 'III', 'IV'].map(byStage),
    scenes: [{ id: scenes[0].id, count: 15 }].concat([]), main: Object.entries(counts).map(([id, count]) => ({ id, count })) };
}
const stats = { wins: [0, 0], reasons: {}, turns: 0, unscripted: {}, errors: 0, firstWins: 0 };

for (let i = 0; i < N; i++) {
  const d0 = SET ? randomDeck(SET, i * 7 + 1) : decks[i % 6], d1 = SET ? randomDeck(SET, i * 13 + 5) : decks[(i * 5 + 1) % 6];
  const g = new Game({ db, decks: [d0, d1], names: [d0.name, d1.name], rules, seed: 1000 + i });
  g.on(e => { if (e.type === 'unscripted') stats.unscripted[g.C(e.iid).id] = (stats.unscripted[g.C(e.iid).id] || 0) + 1; });
  try {
    g.start();
    let steps = 0;
    while (g.prompt && steps++ < 5000) g.submit(g.prompt.player, chooseAction(g, g.prompt));
    if (g.prompt) throw new Error('game did not finish');
    // sanity: every card is in exactly one place
    for (const p of g.s.players) {
      const all = [...p.main, ...p.sceneDeck, ...p.hand, ...p.scenes, ...p.retired, ...p.slots.filter(Boolean), ...p.plans.filter(Boolean)];
      if (new Set(all).size !== all.length) throw new Error('card in two places');
    }
    stats.wins[g.s.winner]++; stats.turns += g.s.turn;
    if (g.s.winner === g.s.first) stats.firstWins++;
    const why = g.s.reason.replace(/^.*?(completed|empty deck|won with).*$/, '$1');
    stats.reasons[why] = (stats.reasons[why] || 0) + 1;
  } catch (e) { stats.errors++; if (stats.errors < 4) console.log('ERROR game', i, e.stack.split('\n').slice(0, 4).join('\n')); }
}
console.log(`${rules}${SET ? ' ' + SET : ''}: ${N} games, errors ${stats.errors}, avg turns ${(stats.turns / Math.max(1, N - stats.errors)).toFixed(1)}, first player won ${stats.firstWins}`);
console.log('how games ended', stats.reasons);
const sk = Object.keys(stats.unscripted); console.log('effects skipped (not scripted):', sk.length ? sk.length + ' different cards' : 'none');
