// Learning from players' games. At the start of each turn's main phase the position is summed up in a few numbers
// (the same ones the computer uses to judge positions: steps left to win, lanes held, cards in hand...), and when
// the game ends those rows go to Firestore with who won. Nothing personal: no names, accounts, cards or moves.
// A scheduled job (tools/learn.mjs, .github/workflows/learn.yml) refits the computer's position weights from them
// every day and publishes data/aiweights.json, which Hard and Expert load at startup.
// Players can switch this off in Settings ("Help the computer learn").
import { CONFIG } from './config.js?v=my9nuc44';
import { features, setEvalWeights } from './engine/search.js?v=my9nuc44';

const KEY = 'ponytcg.learn';
const fb = CONFIG.firebase || {};
const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
export const isOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch (e) { return true; } };
export function setOn(on) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* private mode */ } }

let rec = null;
// mode: 'ai' (you vs the computer) or 'online' (two players); human: your seat, or -1 when both sides are players
// send: false on the second player's side of an online game, so each game is counted once
export function start(game, { mode, level, human, send = true }) { rec = { game, mode, level, human, send, rows: [], lastTurn: -1, sent: false }; }
export function stop() { rec = null; }

// call whenever the game asks for a choice
export function onPrompt(game) {
  if (!rec || rec.game !== game || !game.prompt || game.prompt.kind !== 'main' || game.s.turn === rec.lastTurn) return;
  rec.lastTurn = game.s.turn;
  try { const mover = game.s.active; rec.rows.push({ mover, f: features(game, mover).map(x => Math.round(x * 1000) / 1000) }); } catch (e) { /* skip */ }
}

// call when the game is over
export function finish(game) {
  if (!rec || rec.game !== game || rec.sent || game.s.winner == null) return;
  rec.sent = true;
  if (!rec.send || !isOn() || local || !fb.apiKey || rec.rows.length < 4) return;
  const rows = rec.rows.slice(0, 100), f = [];
  for (const r of rows) f.push(...r.f, r.mover === game.s.winner ? 1 : 0);   // 20 numbers, then 1 if the player to move went on to win
  const num = x => (Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x });
  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const name = `projects/${fb.projectId}/databases/(default)/documents/learn/${id}`;
  const body = { writes: [{ update: { name, fields: {
    v: num(1), rules: { stringValue: String(game.s.rules) }, mode: { stringValue: rec.mode }, level: { stringValue: String(rec.level || '') },
    human: num(rec.human), n: num(rows.length), f: { arrayValue: { values: f.map(x => ({ doubleValue: x })) } },
  } }, updateTransforms: [{ fieldPath: 't', setToServerValue: 'REQUEST_TIME' }], currentDocument: { exists: false } }] };
  fetch(`https://firestore.googleapis.com/v1/projects/${fb.projectId}/databases/(default)/documents:commit?key=${fb.apiKey}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
}

// the latest learned position weights (falls back to the built-in ones)
export async function loadWeights(url = 'data/aiweights.json') {
  try { const r = await fetch(url + '?t=' + Math.floor(Date.now() / 3.6e6), { cache: 'no-cache' }); if (!r.ok) return null; const j = await r.json(); return setEvalWeights(j) ? j : null; } catch (e) { return null; }
}
