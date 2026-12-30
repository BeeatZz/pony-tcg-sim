// Retrains the computer's position weights from players' games (see docs/js/learn.js) and writes
// docs/data/aiweights.json. Run daily by .github/workflows/learn.yml, or by hand: node tools/learn.mjs [--file games.json]
//
// Each game record holds, for every turn, 20 numbers describing the position from the side of the player about to
// move, and whether that player went on to win. The weights are a logistic regression on those numbers, pulled
// towards the built-in weights (which were fitted on ~70,000 simulated positions), so a handful of games can only
// nudge them. A fifth of the games is held back: the new weights are published only if they predict those unseen
// games better than the weights in use now.
import fs from 'fs';

const ROOT = new URL('..', import.meta.url).pathname;
const { styleOfList } = await import(ROOT + 'docs/js/engine/deckstyle.js');
const CARD_DB = new Map(JSON.parse(fs.readFileSync(ROOT + 'docs/data/cards.json', 'utf8')).map(c => [c.id, c]));   // to tell what each recorded deck is built around
const OUT = ROOT + 'docs/data/aiweights.json';
const NF = 20, ROW = NF + 1;
const PRIOR = 300;   // how strongly the weights are held to the built-in ones (in "positions' worth" per weight)

function builtIn() {
  const s = fs.readFileSync(ROOT + 'docs/js/engine/search.js', 'utf8');
  const w = JSON.parse(s.match(/BASE_EVAL = \{ w: (\[[^\]]*\])/)[1]), b = +s.match(/\], b: (-?[\d.]+) \}/)[1];
  return { w, b };
}

async function download(collection = 'learn') {
  const cfg = fs.readFileSync(ROOT + 'docs/js/config.js', 'utf8');
  const key = cfg.match(/apiKey:\s*'([^']+)'/)[1], project = cfg.match(/projectId:\s*'([^']+)'/)[1];
  const games = []; let token = '';
  do {
    const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${collection}?pageSize=300&key=${key}${token ? '&pageToken=' + encodeURIComponent(token) : ''}`;
    const r = await fetch(url); if (!r.ok) throw new Error('Firestore ' + r.status + ' ' + (await r.text()).slice(0, 200));
    const j = await r.json();
    for (const d of j.documents || []) {
      const F = d.fields || {}, val = v => (v.doubleValue ?? (v.integerValue != null ? +v.integerValue : v.stringValue));
      const arr = k => (F[k] && F[k].arrayValue && F[k].arrayValue.values || []).map(val);
      games.push({ id: d.name.split('/').pop(), mode: val(F.mode || {}), rules: val(F.rules || {}), f: arr('f'), d: arr('d'), won: F.won ? val(F.won) : null, d0: F.d0 ? val(F.d0) : '', d1: F.d1 ? val(F.d1) : '', c0: F.c0 ? val(F.c0) : '', c1: F.c1 ? val(F.c1) : '', cards: F.cards ? val(F.cards) : '', ms: F.ms ? val(F.ms) : '', deck: F.deck ? val(F.deck) : '', foe: F.foe ? val(F.foe) : '' });
    }
    token = j.nextPageToken || '';
  } while (token);
  return games;
}

// rows of a game, checked: 20 finite numbers and a 0/1 label each
function rowsOf(g) {
  const out = [];
  if (!Array.isArray(g.f) || g.f.length % ROW || g.f.length > 100 * ROW) return out;
  for (let i = 0; i < g.f.length; i += ROW) {
    const x = g.f.slice(i, i + NF), y = g.f[i + NF];
    const mover = typeof g.ms === 'string' && g.ms.length * ROW === g.f.length ? g.ms[i / ROW] : null;
    const deck = mover === '0' ? styleOfList(CARD_DB, g.c0) : mover === '1' ? styleOfList(CARD_DB, g.c1) : '';   // what the deck of the player to move is built around, when the record says (deckstyle.js)
    if (x.every(Number.isFinite) && (y === 0 || y === 1)) out.push({ x, y, deck: deck || '' });
  }
  return out;
}

const sig = z => 1 / (1 + Math.exp(-z));
function logloss(rows, W) {
  let s = 0; for (const { x, y } of rows) { let z = W.b; for (let k = 0; k < NF; k++) z += W.w[k] * x[k]; const p = Math.min(1 - 1e-6, Math.max(1e-6, sig(z))); s -= y * Math.log(p) + (1 - y) * Math.log(1 - p); }
  return s / Math.max(1, rows.length);
}

// logistic regression on standardised features, pulled towards the prior weights
function fit(rows, prior) {
  const n = rows.length, mu = new Array(NF).fill(0), sd = new Array(NF).fill(0);
  for (const { x } of rows) for (let k = 0; k < NF; k++) mu[k] += x[k] / n;
  for (const { x } of rows) for (let k = 0; k < NF; k++) sd[k] += (x[k] - mu[k]) ** 2 / n;
  for (let k = 0; k < NF; k++) sd[k] = Math.sqrt(sd[k]) || 1;
  // prior in standardised space
  const p0 = prior.w.map((w, k) => w * sd[k]), b0 = prior.b + prior.w.reduce((a, w, k) => a + w * mu[k], 0);
  let v = p0.slice(), c = b0;
  const Z = rows.map(({ x }) => x.map((xi, k) => (xi - mu[k]) / sd[k]));
  const lam = PRIOR / n;
  for (let it = 0; it < 1500; it++) {
    const gv = new Array(NF).fill(0); let gc = 0;
    for (let i = 0; i < n; i++) { let z = c; for (let k = 0; k < NF; k++) z += v[k] * Z[i][k]; const e = sig(z) - rows[i].y; gc += e / n; for (let k = 0; k < NF; k++) gv[k] += e * Z[i][k] / n; }
    for (let k = 0; k < NF; k++) v[k] -= 0.3 * (gv[k] + lam * (v[k] - p0[k]));
    c -= 0.3 * gc;
  }
  const w = v.map((vk, k) => vk / sd[k]), b = c - w.reduce((a, wk, k) => a + wk * mu[k], 0);
  return { w: w.map(x => Math.round(x * 1e4) / 1e4), b: Math.round(b * 1e4) / 1e4 };
}

const args = process.argv.slice(2);
const fileArg = (k) => { const i = args.indexOf(k); return i >= 0 ? JSON.parse(fs.readFileSync(args[i + 1], 'utf8')) : null; };
const offline = args.includes('--file');
const games = offline ? fileArg('--file') : await download('learn');
const prior = builtIn();
const current = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { ...prior };
const valid = games.map(g => ({ ...g, rows: rowsOf(g) })).filter(g => g.rows.length >= 4);
const all = valid.flatMap(g => g.rows);
console.log(`games ${games.length}, usable ${valid.length}, positions ${all.length}`);

let out = { ...current, games: valid.length, positions: all.length, updated: new Date().toISOString().slice(0, 10) };
if (valid.length >= 20) {
  const test = valid.filter((_, i) => i % 5 === 0).flatMap(g => g.rows), train = valid.filter((_, i) => i % 5 !== 0).flatMap(g => g.rows);
  const cand = fit(train, prior);
  const llCur = logloss(test, current), llNew = logloss(test, cand);
  console.log(`held-out log loss: in use ${llCur.toFixed(4)}, retrained ${llNew.toFixed(4)} (${test.length} positions)`);
  if (llNew < llCur - 0.001) { const full = fit(all, prior); out = { ...out, w: full.w, b: full.b, check: { inUse: +llCur.toFixed(4), retrained: +llNew.toFixed(4), heldOut: test.length } }; console.log('→ publishing the retrained weights'); }
  else console.log('→ keeping the weights in use (the retrained ones were not better on unseen games)');
} else console.log('→ not enough games yet to retrain (need 20)');
// per-deck adjustments: for each deck style (deckstyle.js: the pony a deck is built around, not its leader) with enough games, weights pulled towards the shared ones,
// kept only if they predict that deck's games better than the shared weights on games they weren't fitted to
out.decks = perDeckPositions(valid, { w: out.w, b: out.b }, current.decks || {});
out.note = "Position weights for the computer (Hard and Expert). Retrained daily from players' games by tools/learn.mjs.";
fs.writeFileSync(OUT, JSON.stringify(out));

function perDeckPositions(valid, shared, old) {
  const decks = {}, names = new Set(valid.flatMap(g => g.rows.map(r => r.deck)).filter(Boolean));
  for (const d of names) {
    const gs = valid.filter(g => g.rows.some(r => r.deck === d)), rowsIn = gs2 => gs2.flatMap(g => g.rows.filter(r => r.deck === d));
    const n = rowsIn(gs).length;
    if (gs.length < 10 || n < 120) continue;
    const test = rowsIn(gs.filter((_, i) => i % 5 === 0)), train = rowsIn(gs.filter((_, i) => i % 5 !== 0));
    const base = logloss(test, shared), cand = fit(train, shared), llNew = logloss(test, cand), llOld = old[d] ? logloss(test, old[d]) : Infinity;
    console.log(`  deck ${d}: ${gs.length} games, ${n} positions; held-out shared ${base.toFixed(4)}, deck-tuned ${llNew.toFixed(4)}${old[d] ? `, previous ${llOld.toFixed(4)}` : ''}`);
    if (llNew < base - 0.002 && llNew <= llOld) { const full = fit(rowsIn(gs), shared); decks[d] = { w: full.w, b: full.b, games: gs.length }; }
    else if (llOld < base - 0.002) decks[d] = old[d];
  }
  console.log(`→ deck-tuned position weights for ${Object.keys(decks).length} deck(s)`);
  return decks;
}

/* ---------------- how players choose (docs/js/engine/playermodel.js) ---------------- */
const PM_OUT = ROOT + 'docs/data/playermodel.json';
const PM = await import(ROOT + 'docs/js/engine/playermodel.js');
const K = { 0: PM.MAIN_FEATURES.length, 1: PM.BOOST_FEATURES.length };
const choiceGames = offline ? (fileArg('--choices') || []) : await download('choices');
// decisions of a record: [kind, number of options, chosen index, then each option's numbers]
function decisionsOf(g) {
  const d = g.d || [], out = []; let i = 0;
  while (i + 3 <= d.length) {
    const kind = d[i], n = d[i + 1], ch = d[i + 2], k = K[kind]; if (!k || !(n >= 2 && n <= 8) || !(ch >= 0 && ch < n) || i + 3 + n * k > d.length) break;
    const opts = []; for (let j = 0; j < n; j++) opts.push(d.slice(i + 3 + j * k, i + 3 + (j + 1) * k));
    if (opts.every(o => o.every(Number.isFinite))) out.push({ kind, opts, ch, w: g.won === 1 ? 1 : 0.5, deck: styleOfList(CARD_DB, g.cards) });   // winners' choices count more
    i += 3 + n * k;
  }
  return out;
}
// conditional logit (the player picks the option with the best weights · numbers, give or take), pulled to `prior`
function fitChoice(decs, prior, strength = 150) {
  const k = prior.length, rows = decs.flatMap(d => d.opts), sd = new Array(k).fill(0), mu = new Array(k).fill(0);
  for (const r of rows) for (let j = 0; j < k; j++) mu[j] += r[j] / rows.length;
  for (const r of rows) for (let j = 0; j < k; j++) sd[j] += (r[j] - mu[j]) ** 2 / rows.length;
  for (let j = 0; j < k; j++) sd[j] = Math.sqrt(sd[j]) || 1;
  const p0 = prior.map((w, j) => w * sd[j]); let v = p0.slice();
  const Z = decs.map(d => d.opts.map(o => o.map((x, j) => (x - mu[j]) / sd[j]))), W = decs.reduce((a, d) => a + d.w, 0), lam = strength / Math.max(1, W);
  for (let it = 0; it < 800; it++) {
    const gr = new Array(k).fill(0);
    decs.forEach((d, i) => {
      const z = Z[i].map(o => o.reduce((a, x, j) => a + v[j] * x, 0)), m = Math.max(...z), e = z.map(x => Math.exp(x - m)), S = e.reduce((a, b) => a + b, 0);
      Z[i].forEach((o, oi) => { const pr = e[oi] / S - (oi === d.ch ? 1 : 0); for (let j = 0; j < k; j++) gr[j] += d.w * pr * o[j] / W; });
    });
    for (let j = 0; j < k; j++) v[j] -= 0.5 * (gr[j] + lam * (v[j] - p0[j]));
  }
  return v.map((x, j) => Math.round((x / sd[j]) * 1e4) / 1e4);
}
function choiceScore(decs, w) {   // average log-likelihood of the players' choices, and how often the top pick is theirs
  let ll = 0, hit = 0;
  for (const d of decs) { const z = d.opts.map(o => o.reduce((a, x, j) => a + w[j] * x, 0)), m = Math.max(...z), S = z.reduce((a, x) => a + Math.exp(x - m), 0); ll += z[d.ch] - m - Math.log(S); hit += z.indexOf(m) === d.ch ? 1 : 0; }
  return { ll: ll / Math.max(1, decs.length), acc: hit / Math.max(1, decs.length) };
}
const pmCurrent = fs.existsSync(PM_OUT) ? JSON.parse(fs.readFileSync(PM_OUT, 'utf8')) : { ready: false, main: PM.PRIOR.main, boost: PM.PRIOR.boost };
const cg = choiceGames.map(g => ({ ...g, deck: styleOfList(CARD_DB, g.cards), decs: decisionsOf(g) })).filter(g => g.decs.length >= 3);
const allDecs = cg.flatMap(g => g.decs), mainN = allDecs.filter(d => d.kind === 0).length;
console.log(`choice records ${choiceGames.length}, usable ${cg.length}, decisions ${allDecs.length} (main ${mainN}, boost ${allDecs.length - mainN})`);
let pm = { ...pmCurrent, games: cg.length, decisions: allDecs.length, updated: new Date().toISOString().slice(0, 10), mainFeatures: PM.MAIN_FEATURES, boostFeatures: PM.BOOST_FEATURES };
const part = (gs, kind) => gs.flatMap(g => g.decs).filter(d => d.kind === kind);
if (cg.length >= 20 && mainN >= 300) {
  const testG = cg.filter((_, i) => i % 5 === 0), trainG = cg.filter((_, i) => i % 5 !== 0);
  const inUse = pmCurrent.ready ? { main: pmCurrent.main, boost: pmCurrent.boost } : { main: PM.PRIOR.main, boost: PM.PRIOR.boost };
  const cand = { main: fitChoice(part(trainG, 0), PM.PRIOR.main), boost: part(trainG, 1).length >= 50 ? fitChoice(part(trainG, 1), PM.PRIOR.boost) : PM.PRIOR.boost };
  const sc = kind => { const key = kind ? 'boost' : 'main', t = part(testG, kind); return { prior: choiceScore(t, PM.PRIOR[key]), cand: choiceScore(t, cand[key]), n: t.length }; };
  const sm = sc(0), sb = sc(1);
  console.log(`held-out choices, main: rules of thumb ll ${sm.prior.ll.toFixed(3)} (picks ${(100 * sm.prior.acc).toFixed(0)}%), model ll ${sm.cand.ll.toFixed(3)} (picks ${(100 * sm.cand.acc).toFixed(0)}%) on ${sm.n}`);
  console.log(`held-out choices, boost: rules of thumb ll ${sb.prior.ll.toFixed(3)}, model ll ${sb.cand.ll.toFixed(3)} on ${sb.n}`);
  const sharedBetter = sm.cand.ll > sm.prior.ll + 0.005;
  const shared = sharedBetter ? { main: fitChoice(part(cg, 0), PM.PRIOR.main), boost: part(cg, 1).length >= 60 ? fitChoice(part(cg, 1), PM.PRIOR.boost) : PM.PRIOR.boost } : inUse;
  console.log(sharedBetter ? '  shared habits: retrained' : '  shared habits: kept (the new ones did not predict players better)');
  // per-deck adjustments on top of the shared habits
  const decks = {};
  for (const d of new Set(cg.map(g => g.deck).filter(Boolean))) {
    const gs = cg.filter(g => g.deck === d), mainD = part(gs, 0);
    if (gs.length < 10 || mainD.length < 150) continue;
    const tr = gs.filter((_, i) => i % 5 !== 0), te = gs.filter((_, i) => i % 5 === 0);
    const c = fitChoice(part(tr, 0), shared.main), a = choiceScore(part(te, 0), shared.main), b = choiceScore(part(te, 0), c);
    console.log(`  deck ${d}: ${gs.length} games, ${mainD.length} main choices; held-out shared ll ${a.ll.toFixed(3)}, deck-tuned ${b.ll.toFixed(3)}`);
    if (b.ll > a.ll + 0.005) decks[d] = { main: fitChoice(mainD, shared.main), boost: part(gs, 1).length >= 60 ? fitChoice(part(gs, 1), shared.boost) : shared.boost, games: gs.length };
  }
  if (sharedBetter || Object.keys(decks).length) {
    const full = { ...shared, decks };
    // safety check: an Expert that pictures human-like replies must not lose clearly to one that doesn't
    const ok = offline && args.includes('--no-arena') ? true : await arenaCheck(full);
    if (ok) { pm = { ...pm, ready: true, ...full, check: { mainLL: [+sm.prior.ll.toFixed(4), +sm.cand.ll.toFixed(4)], mainPicks: [+sm.prior.acc.toFixed(3), +sm.cand.acc.toFixed(3)], heldOut: sm.n, deckTuned: Object.keys(decks).length } }; console.log(`→ publishing the player model (${Object.keys(decks).length} deck-tuned)`); }
    else console.log('→ not publishing: the Expert played worse with it');
  } else console.log('→ keeping the current player model');
} else console.log('→ not enough choices yet for the player model (need 20 games and 300 main-phase choices)');
pm.note = "How players choose (engine/playermodel.js). Retrained daily from players' recorded choices by tools/learn.mjs.";
fs.writeFileSync(PM_OUT, JSON.stringify(pm));

// The same games twice (they are repeatable): an Expert that pictures human-like replies against one that doesn't,
// then with both picturing the rules of thumb. The model must not lose more than a couple of games compared with that.
async function arenaCheck(model, games = 60) {
  const { Game } = await import(ROOT + 'docs/js/engine/engine.js');
  const S = await import(ROOT + 'docs/js/engine/search.js');
  const cards = JSON.parse(fs.readFileSync(ROOT + 'docs/data/cards.json', 'utf8')), decks = JSON.parse(fs.readFileSync(ROOT + 'docs/data/starter-decks.json', 'utf8'));
  const db = new Map(cards.map(c => [c.id, c]));
  const run = (m) => {
    PM.setPlayerModel(m ? { ...m, ready: true } : null);
    let won = 0;
    for (let i = 0; i < games; i++) {
      const pair = Math.floor(i / 2), seatWith = i % 2;
      const g = new Game({ db, decks: [decks[pair % decks.length], decks[(pair * 5 + 1) % decks.length]], names: ['a', 'b'], rules: i % 4 < 2 ? 'v1.3' : 'v2.0', seed: 8800 + pair });
      try {
        g.start(); let n = 0;
        while (g.prompt && n++ < 3000) { const p = g.prompt.player; g.submit(p, S.chooseActionSearchSync(g, g.prompt, 'expert', { budgetMs: 1e9, maxSamples: 120, useModel: p === seatWith })); }
        if (g.s.winner === seatWith) won++;
      } catch (e) { /* skip */ }
    }
    return won;
  };
  const without = run(null), withModel = run(model);
  PM.setPlayerModel(null);
  console.log(`arena check over ${games} games: the Expert won ${withModel} picturing players with the model, ${without} without it`);
  return withModel >= without - 2;
}
