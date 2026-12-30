// How real players choose. Each option at a main-phase or boost choice is described by a few numbers (below); the
// model scores an option as weights · numbers and expects the player to pick the highest. The weights are learned
// every day from players' recorded choices (tools/learn.mjs → data/playermodel.json), winners counting more.
// Until then they make the model choose exactly like the rules of thumb (ai.js), so nothing changes.
// Hard and Expert use it to picture the human's replies in their look-ahead (search.js).
import { chooseAction, scoreMainHard, boostGain, weights } from './ai.js?v=my9r7yfl';
import { styleOf } from './deckstyle.js?v=my9r7yfl';
import { CONSTANTS } from './rules.js?v=my9r7yfl';

export const MAIN_FEATURES = ['score', 'end', 'play', 'event', 'adorn', 'ability', 'explore', 'replace', 'cost', 'harmonyLeft', 'insp',
  'openNow', 'killNow', 'tieNow', 'boostWinNow', 'underNow', 'openLater', 'killLater', 'tieLater', 'underLater', 'foeInsp', 'rulesPick'];
export const BOOST_FEATURES = ['done', 'gain', 'winsAfter', 'tiesAfter', 'losesAfter', 'doneWhileAhead', 'doneAsAttacker', 'doneVsTheirBoosts', 'doneWithMyBoosts', 'doneGap', 'rulesPick', 'myInsp'];
// the starting weights: follow the rules of thumb
export const PRIOR = {
  main: MAIN_FEATURES.map(k => (k === 'score' ? 0.4 : k === 'rulesPick' ? 1 : 0)),
  boost: BOOST_FEATURES.map(k => (k === 'rulesPick' ? 3 : 0)),
};
let MODEL = null;   // { main: [...], boost: [...], decisions } once trained
export function setPlayerModel(m) {
  const okM = x => x && Array.isArray(x.main) && x.main.length === MAIN_FEATURES.length && Array.isArray(x.boost) && x.boost.length === BOOST_FEATURES.length && [...x.main, ...x.boost].every(Number.isFinite);
  if (!okM(m)) { MODEL = null; return false; }
  const decks = {}; for (const [k, d] of Object.entries(m.decks || {})) if (okM(d)) decks[k] = d;   // per-deck adjustments, by deck style (deckstyle.js)
  MODEL = { ...m, decks }; return true;
}
export const modelReady = () => !!MODEL;

const inspOf = (g, x) => (g.D(x).insp || 0) + g.C(x).mods.reduce((a, m) => a + m.n, 0);

// numbers describing option o of a main-phase (or Leap) choice
export function mainFeatures(g, pr, o, pick) {
  const p = pr.player, leap = pr.kind === 'leap', h = g.harmony(p), them = g.P(1 - p);
  const cost = o.iid && ['play', 'replace', 'event', 'adorn'].includes(o.type) ? g.cost(o.iid) : 0;
  const f = new Array(MAIN_FEATURES.length).fill(0);
  f[0] = o.type === 'end' ? weights().thresh : Math.max(-20, Math.min(30, scoreMainHard(g, p, o, leap)));
  f[1] = +(o.type === 'end'); f[2] = +(o.type === 'play'); f[3] = +(o.type === 'event'); f[4] = +(o.type === 'adorn');
  f[5] = +['act', 'itemact', 'temp'].includes(o.type); f[6] = +(o.type === 'explore'); f[7] = +(o.type === 'replace');
  f[8] = cost; f[9] = h - cost;
  if ((o.type === 'play' || o.type === 'replace') && o.iid) {
    const xi = inspOf(g, o.iid), foe = them.slots[o.slot], fi = foe ? g.insp(foe) : 0;
    const now = g.s.active === p && !leap && g.s.turn > CONSTANTS.noContactTurns;
    f[10] = xi; f[20] = fi;
    let k;
    if (!foe) k = 'open'; else if (xi > fi) k = 'kill'; else if (xi === fi) k = 'tie';
    else {
      const gains = g.P(p).scenes.filter(sc => g.C(sc).faceUp && g.D(sc).boost).map(sc => boostGain(g, sc, o.iid)).filter(n => n > 0);
      k = now && gains.reduce((a, n) => a + n, 0) > fi - xi ? 'boostWin' : 'under';
    }
    const idx = now ? { open: 11, kill: 12, tie: 13, boostWin: 14, under: 15 }[k] : { open: 16, kill: 17, tie: 18, boostWin: 19, under: 19 }[k];
    f[idx] = 1;
  }
  f[21] = +(o.key === pick);
  return f;
}

// numbers describing option o of a boost choice (flip a scene, or 'done')
export function boostFeatures(g, pr, o, pick) {
  const p = pr.player, c = g.s.contact, f = new Array(BOOST_FEATURES.length).fill(0);
  if (!c) return f;
  const mine = pr.contactChar, theirs = mine === c.a ? c.b : c.a, gap = g.insp(theirs) - g.insp(mine);
  const done = o.key === 'done', n = done ? 0 : boostGain(g, o.iid, mine);
  const up = i => g.P(i).scenes.filter(x => g.C(x).faceUp && g.D(x).boost).length;
  f[0] = +done; f[1] = n;
  if (!done) { f[2] = +(gap - n < 0); f[3] = +(gap - n === 0); f[4] = +(gap - n > 0); }
  else { f[5] = +(gap < 0); f[6] = +(g.s.active === p); f[7] = up(1 - p); f[8] = up(p); f[9] = Math.max(-6, Math.min(6, gap)); }
  f[10] = +(o.key === pick); f[11] = g.insp(mine);
  return f;
}

export function features(g, pr, o, pick) { return pr.kind === 'boost' ? boostFeatures(g, pr, o, pick) : mainFeatures(g, pr, o, pick); }
export const modelled = pr => !pr.multi && pr.options.length > 1 && (pr.kind === 'main' || pr.kind === 'leap' || pr.kind === 'boost');

// what the model expects a player to choose
export function modelChoice(g, pr) {
  const pick = chooseAction(g, pr, 'normal').key;
  if (!MODEL || !modelled(pr)) return { key: pick };
  const M = MODEL.decks[styleOf(g, pr.player)] || MODEL, w = pr.kind === 'boost' ? M.boost : M.main;
  let best = pick, bestV = -Infinity;
  for (const o of pr.options) { const f = features(g, pr, o, pick); let v = 0; for (let i = 0; i < f.length; i++) v += w[i] * f[i]; if (v > bestV) { bestV = v; best = o.key; } }
  return { key: best };
}
