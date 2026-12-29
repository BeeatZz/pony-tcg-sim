// Anonymous play counts: how many browsers visit each day and month, and how many use each part of the game.
// Nothing personal is sent: no name, email, account id, device details or cookie. Each browser adds 1 to a counter
// at most once a day per thing (remembered in localStorage), so the numbers are "people", not clicks.
// Counters live in Firestore under stats/<YYYY-MM-DD> (and stats/<YYYY-MM> for monthly visitors), UTC dates.
// They are written with one small web request, so visitors don't have to load the Firebase library.
// Only the owner can read them (Firebase console > Firestore > stats); see the rules in account.js.
import { CONFIG } from './config.js?v=my8akuxm';

export const FIELDS = ['visitors', 'newVisitors', 'signedIn', 'journey', 'packs', 'shop', 'decks', 'collection', 'duelAI', 'duelOnline', 'daily'];
const KEY = 'ponytcg.stats';
const fb = CONFIG.firebase || {};
const day = () => new Date().toISOString().slice(0, 10), month = () => new Date().toISOString().slice(0, 7);
let seen = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })();
const remember = () => { try { localStorage.setItem(KEY, JSON.stringify(seen)); } catch (e) { /* private mode */ } };
const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);

function send(doc, field) {
  if (!fb.apiKey || !fb.projectId || local) return;
  const name = `projects/${fb.projectId}/databases/(default)/documents/stats/${doc}`;
  fetch(`https://firestore.googleapis.com/v1/projects/${fb.projectId}/databases/(default)/documents:commit?key=${fb.apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
    body: JSON.stringify({ writes: [{ transform: { document: name, fieldTransforms: [{ fieldPath: field, increment: { integerValue: '1' } }] } }] }),
  }).catch(() => { /* counting is best-effort */ });
}

// count `field` for today, once per browser per day
export function track(field) {
  if (!FIELDS.includes(field)) return;
  const d = day(); if (seen.day !== d) seen = { day: d, done: [], month: seen.month, first: seen.first };
  if (seen.done.includes(field)) return;
  seen.done.push(field); remember(); send(d, field);
}

// call once on page load: a visit today, a visit this month, and whether this browser is new
export function visit() {
  // a browser that already has a save from before counting began isn't new
  const isNew = !seen.first && !['ponytcg.decks.v1', 'ponytcg.collection.v1', 'ponytcg.journey.v1', 'ponytcg.duel'].some(k => { try { return localStorage.getItem(k) != null; } catch (e) { return false; } });
  if (!seen.first) { seen.first = day(); remember(); }
  track('visitors');
  if (isNew) track('newVisitors');
  const m = month(); if (seen.month !== m) { seen.month = m; remember(); send(m, 'visitors'); }
}
