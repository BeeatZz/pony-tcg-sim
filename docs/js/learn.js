// Learning from players' games. At the start of each turn's main phase the position is summed up in a few numbers
// (the same ones the computer uses to judge positions: steps left to win, lanes held, cards in hand...), and when
// the game ends those rows go to Firestore with who won. Nothing personal: no names, accounts, cards or moves.
// A scheduled job (tools/learn.mjs, .github/workflows/learn.yml) refits the computer's position weights from them
// every day and publishes data/aiweights.json, which Hard and Expert load at startup.
// Each player's own choices at main-phase and boost decisions are kept too (how the options looked and which one
// they took), so the computer learns how people actually play (engine/playermodel.js).
// Players can switch this off in Settings ("Help the computer learn").
import { CONFIG } from './config.js?v=my9r7yfl';
import { features, setEvalWeights, deckOf } from './engine/search.js?v=my9r7yfl';
import { features as optionFeatures, modelled, setPlayerModel } from './engine/playermodel.js?v=my9r7yfl';
import { cardListOf } from './engine/deckstyle.js?v=my9r7yfl';
import { chooseAction } from './engine/ai.js?v=my9r7yfl';

const KEY = 'ponytcg.learn';
const fb = CONFIG.firebase || {};
const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
export const isOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch (e) { return true; } };
export function setOn(on) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* private mode */ } }

let rec = null;
// mode: 'ai' (you vs the computer) or 'online' (two players); human: your seat, or -1 when both sides are players
// send: false on the second player's side of an online game, so each game is counted once
export function start(game, { mode, level, human, send = true, me = 0 }) { rec = { game, mode, level, human, send, me, decks: ['', ''], rows: [], choices: [], dLen: 0, lastTurn: -1, sent: false }; }

// call with each of your own choices before it is played: how the options looked and which one you took.
// The chosen option and up to 7 others (picked at random) are kept, so a record stays small.
export function onChoice(game, pr, action) {
  if (!rec || rec.game !== game || !action || !modelled(pr) || rec.choices.length >= 60 || rec.dLen > 7000) return;
  try {
    const pick = chooseAction(game, pr, 'normal').key;
    const chosen = pr.options.find(o => o.key === action.key); if (!chosen) return;
    const others = pr.options.filter(o => o !== chosen).sort(() => Math.random() - 0.5).slice(0, 7);
    const opts = [chosen, ...others].sort(() => Math.random() - 0.5);
    const flat = [pr.kind === 'boost' ? 1 : 0, opts.length, opts.indexOf(chosen)];
    for (const o of opts) flat.push(...optionFeatures(game, pr, o, pick).map(x => Math.round(x * 100) / 100));
    rec.choices.push(flat); rec.dLen += flat.length;
  } catch (e) { /* skip */ }
}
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
  rec.decks = [0, 1].map(i => String(deckOf(game, i) || '').slice(0, 24));   // each side's leader card (read now: the leaders are set up after the game starts)
  rec.lists = [0, 1].map(i => { try { return cardListOf(game, i); } catch (e) { return ''; } });   // and what each deck holds: what it is built around matters more than its leader
  if (!isOn() || local || !fb.apiKey) return;
  sendChoices(game);
  if (!rec.send || rec.rows.length < 4) return;
  const rows = rec.rows.slice(0, 100), f = [];
  for (const r of rows) f.push(...r.f, r.mover === game.s.winner ? 1 : 0);   // 20 numbers, then 1 if the player to move went on to win
  const num = x => (Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x });
  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const name = `projects/${fb.projectId}/databases/(default)/documents/learn/${id}`;
  const body = { writes: [{ update: { name, fields: {
    v: num(1), rules: { stringValue: String(game.s.rules) }, mode: { stringValue: rec.mode }, level: { stringValue: String(rec.level || '') },
    human: num(rec.human), n: num(rows.length), f: { arrayValue: { values: f.map(x => ({ doubleValue: x })) } },
    d0: { stringValue: rec.decks[0] }, d1: { stringValue: rec.decks[1] }, c0: { stringValue: rec.lists[0] }, c1: { stringValue: rec.lists[1] }, ms: { stringValue: rows.map(r => r.mover).join('') },   // the two decks, and whose turn each row was
  } }, updateTransforms: [{ fieldPath: 't', setToServerValue: 'REQUEST_TIME' }], currentDocument: { exists: false } }] };
  fetch(`https://firestore.googleapis.com/v1/projects/${fb.projectId}/databases/(default)/documents:commit?key=${fb.apiKey}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
}

// your choices this game, with whether you won (sent by every player, also both sides of an online game)
function sendChoices(game) {
  if (!rec.choices.length || rec.choices.length < 3) return;
  const d = rec.choices.flat();
  const num = x => (Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x });
  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const name = `projects/${fb.projectId}/databases/(default)/documents/choices/${id}`;
  const body = { writes: [{ update: { name, fields: {
    v: num(1), rules: { stringValue: String(game.s.rules) }, mode: { stringValue: rec.mode }, level: { stringValue: String(rec.level || '') },
    won: num(game.s.winner === rec.me ? 1 : 0), k: num(rec.choices.length),
    deck: { stringValue: rec.decks[rec.me] }, foe: { stringValue: rec.decks[1 - rec.me] }, cards: { stringValue: rec.lists[rec.me] }, foeCards: { stringValue: rec.lists[1 - rec.me] }, d: { arrayValue: { values: d.map(x => ({ doubleValue: x })) } },
  } }, updateTransforms: [{ fieldPath: 't', setToServerValue: 'REQUEST_TIME' }], currentDocument: { exists: false } }] };
  fetch(`https://firestore.googleapis.com/v1/projects/${fb.projectId}/databases/(default)/documents:commit?key=${fb.apiKey}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
}

// the latest learned position weights (falls back to the built-in ones)
export async function loadWeights(url = 'data/aiweights.json') {
  try { const r = await fetch(url + '?t=' + Math.floor(Date.now() / 3.6e6), { cache: 'no-cache' }); if (!r.ok) return null; const j = await r.json(); return setEvalWeights(j) ? j : null; } catch (e) { return null; }
}
// how players choose (engine/playermodel.js), once there is enough data
export async function loadPlayerModel(url = 'data/playermodel.json') {
  try { const r = await fetch(url + '?t=' + Math.floor(Date.now() / 3.6e6), { cache: 'no-cache' }); if (!r.ok) return null; const j = await r.json(); return j && j.ready && setPlayerModel(j) ? j : null; } catch (e) { return null; }
}
// for checks: how many of your choices this game has kept, and their total size
export const recorded = () => (rec ? { choices: rec.choices.length, numbers: rec.dLen, decks: rec.game ? [0, 1].map(i => deckOf(rec.game, i)) : null, lists: rec.game ? [0, 1].map(i => cardListOf(rec.game, i)) : null } : null);
