// Searching computer players (Hard and Expert). For a decision they play the game forward on copies and keep the
// option that turns out best on average.
//
// Fair play: a copy is rebuilt from the seed and every action so far, then every card the player can't see (the
// rival's hand, both decks and all face-down Plans) is reshuffled at random, so the copies never use hidden
// information. Several reshuffles are averaged for each option.
//
// How it searches:
//  - Every option is tried against the same reshuffles ("common random numbers"), so options are compared on equal
//    luck and a lucky draw can't make a bad move look good.
//  - Successive halving: all options get a few playouts, the weaker half is dropped, the rest get more, and so on,
//    so the time goes to the moves that are actually close.
//  - A playout continues with the rules-of-thumb player (ai.js) to a horizon (by default the end of the rival's
//    next turn), and the position there is scored by evaluate().
import { Game } from './engine.js?v=my9r7yfl';
import { chooseAction, exploreValue } from './ai.js?v=my9r7yfl';
import { makeRng } from './rng.js?v=my9r7yfl';
import { styleOf } from './deckstyle.js?v=my9r7yfl';
import { modelReady, modelChoice, modelled } from './playermodel.js?v=my9r7yfl';

const noop = () => {};
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function cloneGame(g) {
  const c = new Game({ db: g.db, decks: g._deckSpecs, names: g.s.players.map(p => p.name), rules: g.s.rules, seed: g.s.seed, first: g._first });
  c.emit = noop; c.say = noop;   // copies have no screen to tell (nothing in the rules reads events or the log)
  c.start();
  for (const { player, action } of g.log) c.submit(player, action);
  return c;
}

// Shuffle what player p can't know. Sizes and places stay the same; only which card is where changes.
function determinize(c, p, rnd) {
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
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
  // later random effects (random discards, deck shuffles) shouldn't follow the real game's dice either
  c.rng.state = (rnd() * 4294967296) >>> 0;
}

// Open-lane actions player i still needs to win: one per rival Plan to clear, one per story stage to promote.
export const distance = (g, i) => g.P(1 - i).plans.filter(Boolean).length + (3 - g.P(i).stage);

// How good the position is for player p: the chance p goes on to win, from -100 (sure loss) to +100 (sure win).
// The weights were fitted (logistic regression) on about 70,000 positions from simulated games, labelled with
// who actually won; from the position alone they name the winner about 77% of the time.
export const FEATURE_NAMES = ['dMe', 'dThem', 'invMe', 'invThem', 'laneMine', 'laneTheirs', 'win', 'lose', 'tie', 'inspMe', 'inspThem', 'handMe', 'handThem', 'scenesMe', 'scenesThem', 'boostMe', 'boostThem', 'deckLowMe', 'deckLowThem', 'plansMine'];
// The starting weights. Learned ones (data/aiweights.json, retrained daily from players' games) replace them.
export const BASE_EVAL = { w: [-0.0139, 0.048, 10.2914, -7.5009, 0.2747, 0.2565, 0.675, -0.125, 0.5642, 0.2034, -0.3531, 0.0853, -0.0446, 0.7594, -0.4703, 0.2029, -0.2742, 0.0, 0.0, 0.0718], b: -1.5711 };
let EVAL_W = BASE_EVAL.w.slice(), EVAL_B = BASE_EVAL.b;
const okW = o => o && Array.isArray(o.w) && o.w.length === BASE_EVAL.w.length && o.w.every(Number.isFinite) && Number.isFinite(o.b);
let EVAL_DECK = {};   // deck style (deckstyle.js: the pony the deck is built around) → { w, b }: adjustments learned for that deck, once it has enough games
export function setEvalWeights(o) {
  if (!okW(o)) return false;
  EVAL_W = o.w.slice(); EVAL_B = o.b; EVAL_DECK = {};
  for (const [k, d] of Object.entries(o.decks || {})) if (okW(d)) EVAL_DECK[k] = d;
  return true;
}
// the deck a player is playing, named by its leader (main character) card
export function deckOf(g, p) { try { return g.D(g.P(p).mc).id; } catch (e) { return ''; } }
export function features(g, p) {
  const r = 1 - p, me = g.P(p), them = g.P(r);
  const dMe = distance(g, p), dThem = distance(g, r);
  let laneMine = 0, laneTheirs = 0, win = 0, lose = 0, tie = 0, inspMe = 0, inspThem = 0;
  for (let k = 0; k < 3; k++) {
    const a = me.slots[k], b = them.slots[k], ia = a ? g.insp(a) : 0, ib = b ? g.insp(b) : 0;
    inspMe += ia; inspThem += ib;
    if (a && !b) laneMine++; else if (b && !a) laneTheirs++;
    else if (a && b) { if (ia > ib) win++; else if (ia < ib) lose++; else tie++; }
  }
  const up = P => P.scenes.filter(x => g.C(x).faceUp && g.D(x).boost).length;
  return [dMe, dThem, 1 / (dMe + 0.5), 1 / (dThem + 0.5), laneMine, laneTheirs, win, lose, tie, inspMe, inspThem,
    Math.min(me.hand.length, 10), Math.min(them.hand.length, 10), me.scenes.length, them.scenes.length, up(me), up(them),
    Math.max(0, 8 - me.main.length), Math.max(0, 8 - them.main.length), me.plans.filter(Boolean).length];
}
// chance that the player about to move wins
export function moverWinChance(g) {
  const f = features(g, g.s.active), d = EVAL_DECK[styleOf(g, g.s.active)], W = d ? d.w : EVAL_W;
  let z = d ? d.b : EVAL_B; for (let i = 0; i < f.length; i++) z += W[i] * f[i];
  return 1 / (1 + Math.exp(-z));
}
export function evaluate(g, p) {
  if (g.s.winner != null) return g.s.winner === p ? 100 : -100;
  let w = moverWinChance(g); if (g.s.active !== p) w = 1 - w;
  // running out of cards loses on the spot; the fitted weights barely saw it
  if (g.P(p).main.length < 4) w *= 0.6 + 0.1 * g.P(p).main.length;
  return 200 * w - 100;
}

// A copy of the game: from a snapshot when the game waits on a main-phase choice (about ten times faster),
// otherwise by replaying every action from the start
function fastCopy(g, snap) {
  if (snap || g.canSnapshot()) {
    try { const c = Game.fromSnapshot(snap || g.snapshot(), { db: g.db, decks: g._deckSpecs, first: g._first, quiet: true }); return c; }
    catch (e) { /* a state that can't be copied directly: replay instead */ }
  }
  return cloneGame(g);
}

// The imagined opponent thinks: before each of its main-phase moves it tries every option, finishes its turn with
// the rules of thumb, and plays the one that leaves it best placed (by evaluate, from its side). This is how the
// computer pictures a real player's replies, instead of assuming they follow its own rules of thumb.
function thinkingMove(c) {
  const pr = c.prompt, q = pr.player, guess = chooseAction(c, pr, 'hard');
  const opts = pr.options.filter(o => o.type !== 'explore' || exploreValue(c, q, o.iid) > 0 || o.key === guess.key);
  if (opts.length < 2) return guess;
  let snap; try { snap = c.snapshot(); } catch (e) { return guess; }
  let best = guess.key, bestV = -Infinity;
  for (const o of opts.slice(0, 12)) {
    const d = fastCopy(c, snap);
    try {
      d.submit(q, { key: o.key });
      let n = 0; const t = d.s.turn;
      while (d.prompt && d.s.winner == null && d.s.turn === t && n++ < 300) d.submit(d.prompt.player, chooseAction(d, d.prompt, 'hard'));
      const v = evaluate(d, q) + (o.key === guess.key ? 1 : 0);
      if (v > bestV) { bestV = v; best = o.key; }
    } catch (e) { /* skip an option that breaks */ }
  }
  return { key: best };
}

// Play on until turn `untilTurn` starts (or the game ends). `think` names who looks before each main-phase move:
// 'rival' (the opponent of player p), 'both', or nobody.
// The rival's main-phase and boost choices follow the player model (playermodel.js: how real players choose,
// learned from their games) once it has been trained; otherwise the rules of thumb.
function rollout(c, untilTurn, p, think = 'none', cap = 800, useModel = true) {
  let n = 0; const model = useModel && modelReady();
  while (c.prompt && c.s.winner == null && c.s.turn < untilTurn && n++ < cap) {
    const pr = c.prompt;
    const smart = pr.kind === 'main' && (think === 'both' || (think === 'rival' && pr.player !== p));
    c.submit(pr.player, smart ? thinkingMove(c) : model && pr.player !== p && modelled(pr) ? modelChoice(c, pr) : chooseAction(c, pr, 'hard'));
  }
}

// Decisions worth searching, and how many options each may have
function searchable(pr) {
  if (pr.multi) return false;
  if (pr.options.length < 2) return false;
  return ['main', 'leap', 'boost', 'choice', 'target', 'lane'].includes(pr.kind) && pr.options.length <= 24;
}

// Candidate options, best guess first; pointless Explores are dropped
function candidates(g, pr) {
  const p = pr.player, guess = chooseAction(g, pr, 'hard').key;
  const list = pr.options.filter(o => o.type !== 'explore' || exploreValue(g, p, o.iid) > 0 || o.key === guess);
  return { guess, list: list.sort((a, b) => (b.key === guess) - (a.key === guess)) };
}

// One playout of option `key` on reshuffle number `j` (the same j gives the same reshuffle for every option)
function sample(g, p, key, j, untilTurn, think, snap, useModel = true) {
  const c = fastCopy(g, snap);
  const r = makeRng((0x9E3779B1 ^ Math.imul(j + 1, 2654435761) ^ Math.imul(g.log.length + 7, 40503)) >>> 0);
  determinize(c, p, () => r.next());
  try {
    c.submit(p, { key });
    rollout(c, untilTurn, p, think, 800, useModel);
    return evaluate(c, p);
  } catch (e) { return -90; }
}

// The search itself. opts: { budgetMs, maxSamples, horizon (turns ahead), first (samples per option in round 1) }
function* search(g, pr, opts) {
  const { budgetMs = 1500, maxSamples = 400, horizon = 2, first = 3, think = 'none', useModel = true } = opts;
  if (!searchable(pr)) return chooseAction(g, pr, 'hard');
  const p = pr.player, start = now();
  const { guess, list } = candidates(g, pr);
  if (list.length === 1) return { key: list[0].key };
  // main-phase moves look to the end of the rival's reply; quick choices inside a turn look just as far
  const untilTurn = g.s.turn + horizon;
  let snap = null; try { if (g.canSnapshot()) snap = g.snapshot(); } catch (e) { snap = null; }
  let alive = list.map(o => ({ o, sum: 0, n: 0 })); const all = alive;
  let used = 0, per = first, j = 0;
  const out = () => now() - start > budgetMs || used >= maxSamples;
  while (alive.length > 1) {
    // a round: every remaining option gets `per` more playouts on the same reshuffles
    for (let k = 0; k < per; k++, j++) {
      for (const a of alive) { a.sum += sample(g, p, a.o.key, j, untilTurn, think, snap, useModel); a.n++; used++; }
      yield;   // let the screen breathe
      if (out()) break;
    }
    if (out()) break;
    alive.sort((a, b) => b.sum / b.n - a.sum / a.n);
    alive = alive.slice(0, Math.max(1, Math.ceil(alive.length / 2)));
    per = Math.ceil(per * 1.5);
  }
  // the rules-of-thumb pick gets a small benefit of the doubt (it avoids switching on noise)
  const score = a => a.sum / Math.max(1, a.n) + (a.o.key === guess ? 0.8 : 0);
  alive.sort((a, b) => score(b) - score(a));
  if (opts.report) opts.report(all.map(a => ({ key: a.o.key, mean: a.sum / Math.max(1, a.n), n: a.n })), guess);
  return { key: alive[0].o.key };
}

const LEVEL_OPTS = {
  hard: { budgetMs: 350, maxSamples: 60, horizon: 2, first: 2 },
  expert: { budgetMs: 1600, maxSamples: 500, horizon: 2, first: 4 },
};
// smaller choices inside a turn (boosts, targets) get a share of the budget
const forKind = (o, pr) => (pr.kind === 'main' || pr.kind === 'leap' ? o : { ...o, budgetMs: o.budgetMs * 0.5, maxSamples: Math.ceil(o.maxSamples * 0.5) });

export async function chooseActionSearch(g, pr, level = 'expert', over = {}) {
  const it = search(g, pr, forKind({ ...LEVEL_OPTS[level], ...over }, pr));
  let r = it.next();
  while (!r.done) { await new Promise(res => setTimeout(res, 0)); r = it.next(); }
  return r.value;
}
export function chooseActionSearchSync(g, pr, level = 'expert', over = {}) {
  const it = search(g, pr, forKind({ ...LEVEL_OPTS[level], ...over }, pr));
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

// Older names, kept for callers
export const chooseActionExpert = (g, pr, o = {}) => chooseActionSearch(g, pr, 'expert', o);
export const chooseActionExpertSync = (g, pr, o = {}) => chooseActionSearchSync(g, pr, 'expert', o);
