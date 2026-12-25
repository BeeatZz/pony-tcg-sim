// Expert computer player: for each choice in its main phase it plays the game forward on copies
// and keeps the move with the best average result.
//
// Fair play: a copy is rebuilt from the seed and every action so far, then every card the expert
// can't see (the rival's hand, both decks and all face-down Plans) is reshuffled at random, so
// the copies never use hidden information. Several reshuffles are averaged for each move.
import { Game } from './engine.js?v=my2nu4b3';
import { chooseAction, exploreValue } from './ai.js?v=my2nu4b3';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function cloneGame(g) {
  const c = new Game({ db: g.db, decks: g._deckSpecs, names: g.s.players.map(p => p.name), rules: g.s.rules, seed: g.s.seed, first: g._first });
  c.start();
  for (const { player, action } of g.log) c.submit(player, action);
  c.events.length = 0;
  return c;
}

// Shuffle what player p can't know. Sizes and places stay the same; only which card is where changes.
function determinize(c, p) {
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  for (const i of [0, 1]) {
    const P = c.P(i), mine = i === p;
    const slots = [];
    if (!mine) P.hand.forEach((x, k) => slots.push(['hand', k]));
    P.main.forEach((x, k) => slots.push(['main', k]));
    P.plans.forEach((x, k) => { if (x) slots.push(['plans', k]); });
    const pool = shuffle(slots.map(([z, k]) => P[z][k]));
    slots.forEach(([z, k], n) => {
      const iid = pool[n]; P[z][k] = iid; const cc = c.C(iid);
      cc.zone = z === 'plans' ? 'plan' : z; cc.faceUp = z !== 'plans'; cc.mods = []; cc.tapped = false;
    });
  }
}

// How good the position is for player p (bigger is better)
export function evaluate(g, p) {
  const r = 1 - p, me = g.P(p), them = g.P(r);
  if (g.s.winner != null) return g.s.winner === p ? 1000 : -1000;
  let s = 0;
  s += 30 * (me.stage - them.stage);
  s += 8 * Math.max(0, me.stage) ** 1.3 - 8 * Math.max(0, them.stage) ** 1.3;
  for (let k = 0; k < 3; k++) {
    const a = me.slots[k], b = them.slots[k];
    const ia = a ? g.insp(a) : 0, ib = b ? g.insp(b) : 0;
    if (a && !b) s += 7; else if (b && !a) s -= 7;
    else if (a && b) s += ia > ib ? 3 : ia < ib ? -3 : 0;
    s += ia * 0.6 - ib * 0.6;
  }
  s -= 4 * them.plans.filter(Boolean).length * 0.5;
  s += 4 * me.plans.filter(Boolean).length * 0.5;
  s += Math.min(me.hand.length, 8) * 1.2 - Math.min(them.hand.length, 8) * 1.0;
  s += me.scenes.length * 0.8 - them.scenes.length * 0.8;
  // a face-up scene is a boost still in hand
  s += me.scenes.filter(x => g.C(x).faceUp).length * 0.9 - them.scenes.filter(x => g.C(x).faceUp).length * 0.9;
  if (me.main.length < 6) s -= (6 - me.main.length) * 4;
  return s;
}

// Play on until the end of the rival's next turn (or the game ends), both sides using the Hard policy
function rollout(c, horizonTurn, cap = 600) {
  let n = 0;
  while (c.prompt && c.s.winner == null && n++ < cap) {
    if (c.s.turn > horizonTurn) break;
    const pr = c.prompt;
    c.submit(pr.player, chooseAction(c, pr, 'hard'));
  }
}

// Score one candidate move by averaging several reshuffled playouts
function scoreOption(g, pr, opt, samples, p) {
  let total = 0;
  for (let i = 0; i < samples; i++) {
    const c = cloneGame(g);
    determinize(c, p);
    try {
      c.submit(p, { key: opt.key });
      // look past the rest of my turn and the rival's reply
      rollout(c, g.s.turn + 1);
      total += evaluate(c, p);
    } catch (e) { total += -50; }
  }
  return total / samples;
}

// Main-phase (and Leap) choices are searched; everything else uses the Hard rules.
// budgetMs keeps the game responsive; yields between candidates so the screen doesn't freeze.
export async function chooseActionExpert(g, pr, { budgetMs = 2000, samples = 4 } = {}) {
  if (!['main', 'leap'].includes(pr.kind) || pr.options.length < 2) return chooseAction(g, pr, 'hard');
  const p = pr.player, start = now();
  // order candidates by the Hard player's taste so the most promising are tried first
  const hardPick = chooseAction(g, pr, 'hard').key;
  const cands = [...pr.options].filter(o => o.type !== 'explore' || exploreValue(g, p, o.iid) > 0).sort((a, b) => (b.key === hardPick) - (a.key === hardPick));
  let best = null, bestScore = -Infinity;
  for (const opt of cands) {
    if (now() - start > budgetMs && best) break;
    const sc = scoreOption(g, pr, opt, samples, p) + (opt.key === hardPick ? 0.5 : 0);
    if (sc > bestScore) { bestScore = sc; best = opt; }
    await new Promise(r => setTimeout(r, 0));
  }
  return { key: (best || cands[0]).key };
}

// Same search without yielding, for headless tests
export function chooseActionExpertSync(g, pr, { budgetMs = 2000, samples = 4 } = {}) {
  if (!['main', 'leap'].includes(pr.kind) || pr.options.length < 2) return chooseAction(g, pr, 'hard');
  const p = pr.player, start = now();
  const hardPick = chooseAction(g, pr, 'hard').key;
  const cands = [...pr.options].filter(o => o.type !== 'explore' || exploreValue(g, p, o.iid) > 0).sort((a, b) => (b.key === hardPick) - (a.key === hardPick));
  let best = null, bestScore = -Infinity;
  for (const opt of cands) {
    if (now() - start > budgetMs && best) break;
    const sc = scoreOption(g, pr, opt, samples, p) + (opt.key === hardPick ? 0.5 : 0);
    if (sc > bestScore) { bestScore = sc; best = opt; }
  }
  return { key: (best || cands[0]).key };
}
