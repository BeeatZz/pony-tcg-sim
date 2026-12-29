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
import { Game } from './engine.js?v=my8akuxm';
import { chooseAction, exploreValue } from './ai.js?v=my8akuxm';
import { makeRng } from './rng.js?v=my8akuxm';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function cloneGame(g) {
  const c = new Game({ db: g.db, decks: g._deckSpecs, names: g.s.players.map(p => p.name), rules: g.s.rules, seed: g.s.seed, first: g._first });
  c.start();
  for (const { player, action } of g.log) c.submit(player, action);
  c.events.length = 0;
  c.say = () => {};   // copies don't need a written log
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
const EVAL_W = [-0.0139, 0.048, 10.2914, -7.5009, 0.2747, 0.2565, 0.675, -0.125, 0.5642, 0.2034, -0.3531, 0.0853, -0.0446, 0.7594, -0.4703, 0.2029, -0.2742, 0.0, 0.0, 0.0718], EVAL_B = -1.5711;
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
  const f = features(g, g.s.active);
  let z = EVAL_B; for (let i = 0; i < f.length; i++) z += EVAL_W[i] * f[i];
  return 1 / (1 + Math.exp(-z));
}
export function evaluate(g, p) {
  if (g.s.winner != null) return g.s.winner === p ? 100 : -100;
  let w = moverWinChance(g); if (g.s.active !== p) w = 1 - w;
  // running out of cards loses on the spot; the fitted weights barely saw it
  if (g.P(p).main.length < 4) w *= 0.6 + 0.1 * g.P(p).main.length;
  return 200 * w - 100;
}

// Play on with the rules-of-thumb player until turn `untilTurn` starts (or the game ends)
function rollout(c, untilTurn, cap = 800) {
  let n = 0;
  while (c.prompt && c.s.winner == null && c.s.turn < untilTurn && n++ < cap) c.submit(c.prompt.player, chooseAction(c, c.prompt, 'hard'));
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
function sample(g, p, key, j, untilTurn) {
  const c = cloneGame(g);
  const r = makeRng((0x9E3779B1 ^ Math.imul(j + 1, 2654435761) ^ Math.imul(g.log.length + 7, 40503)) >>> 0);
  determinize(c, p, () => r.next());
  try {
    c.submit(p, { key });
    rollout(c, untilTurn);
    return evaluate(c, p);
  } catch (e) { return -90; }
}

// The search itself. opts: { budgetMs, maxSamples, horizon (turns ahead), first (samples per option in round 1) }
function* search(g, pr, opts) {
  const { budgetMs = 1500, maxSamples = 400, horizon = 2, first = 3 } = opts;
  if (!searchable(pr)) return chooseAction(g, pr, 'hard');
  const p = pr.player, start = now();
  const { guess, list } = candidates(g, pr);
  if (list.length === 1) return { key: list[0].key };
  // main-phase moves look to the end of the rival's reply; quick choices inside a turn look just as far
  const untilTurn = g.s.turn + horizon;
  let alive = list.map(o => ({ o, sum: 0, n: 0 }));
  let used = 0, per = first, j = 0;
  const out = () => now() - start > budgetMs || used >= maxSamples;
  while (alive.length > 1) {
    // a round: every remaining option gets `per` more playouts on the same reshuffles
    for (let k = 0; k < per; k++, j++) {
      for (const a of alive) { a.sum += sample(g, p, a.o.key, j, untilTurn); a.n++; used++; }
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
