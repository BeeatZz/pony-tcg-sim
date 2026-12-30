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
const OUT = ROOT + 'docs/data/aiweights.json';
const NF = 20, ROW = NF + 1;
const PRIOR = 300;   // how strongly the weights are held to the built-in ones (in "positions' worth" per weight)

function builtIn() {
  const s = fs.readFileSync(ROOT + 'docs/js/engine/search.js', 'utf8');
  const w = JSON.parse(s.match(/BASE_EVAL = \{ w: (\[[^\]]*\])/)[1]), b = +s.match(/\], b: (-?[\d.]+) \}/)[1];
  return { w, b };
}

async function download() {
  const cfg = fs.readFileSync(ROOT + 'docs/js/config.js', 'utf8');
  const key = cfg.match(/apiKey:\s*'([^']+)'/)[1], project = cfg.match(/projectId:\s*'([^']+)'/)[1];
  const games = []; let token = '';
  do {
    const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/learn?pageSize=300&key=${key}${token ? '&pageToken=' + encodeURIComponent(token) : ''}`;
    const r = await fetch(url); if (!r.ok) throw new Error('Firestore ' + r.status + ' ' + (await r.text()).slice(0, 200));
    const j = await r.json();
    for (const d of j.documents || []) {
      const F = d.fields || {}, val = v => (v.doubleValue ?? (v.integerValue != null ? +v.integerValue : v.stringValue));
      const f = (F.f && F.f.arrayValue && F.f.arrayValue.values || []).map(val);
      games.push({ id: d.name.split('/').pop(), mode: val(F.mode || {}), rules: val(F.rules || {}), f });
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
    if (x.every(Number.isFinite) && (y === 0 || y === 1)) out.push({ x, y });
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
const games = args[0] === '--file' ? JSON.parse(fs.readFileSync(args[1], 'utf8')) : await download();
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
out.note = "Position weights for the computer (Hard and Expert). Retrained daily from players' games by tools/learn.mjs.";
fs.writeFileSync(OUT, JSON.stringify(out));
