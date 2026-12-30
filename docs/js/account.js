// Optional account so a collection follows the player between devices.
// Guest play needs nothing: everything stays in this browser. Signing in (Google, email, or a guest
// account) copies the save to Firebase, where database rules let each player reach only their own data.
import { CONFIG } from './config.js?v=myahcq7p';
import * as Store from './store.js?v=myahcq7p';

const listeners = [];
let fb = null, user = null, saving = null, lastPushed = '', readyRes;
const readyP = new Promise(r => { readyRes = r; });
// resolves once we know whether someone is signed in (or the sign-in service couldn't load)
export const ready = () => readyP;

export const enabled = () => !!(CONFIG.firebase && CONFIG.firebase.apiKey);
export const current = () => user;
export function onChange(fn) { listeners.push(fn); }
const tell = (status) => listeners.forEach(f => f(user, status));

async function load() {
  if (fb) return fb;
  const v = CONFIG.firebaseVersion, base = `https://www.gstatic.com/firebasejs/${v}/`;
  const [app, auth, fs] = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]);
  const a = app.initializeApp(CONFIG.firebase);
  fb = { app, authMod: auth, fsMod: fs, auth: auth.getAuth(a), db: fs.getFirestore(a) };
  auth.onAuthStateChanged(fb.auth, u => { user = u; readyRes(); if (u) pullAndMerge().catch(e => tell('error:' + e.message)); else tell('signedOut'); });
  return fb;
}

export async function init() {
  if (!enabled()) { readyRes(); return; }
  try { await load(); } catch (e) { readyRes(); tell('error:Couldn\'t load the sign-in service.'); }
  addEventListener('ponytcg:changed', () => { if (user) schedulePush(); });
}

export async function signInGoogle() {
  const f = await load();
  const p = new f.authMod.GoogleAuthProvider();
  try { await f.authMod.signInWithPopup(f.auth, p); }
  catch (e) { if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') await f.authMod.signInWithRedirect(f.auth, p); else throw friendly(e); }
}
export async function signInEmail(email, password, create = false) {
  const f = await load();
  try { await (create ? f.authMod.createUserWithEmailAndPassword : f.authMod.signInWithEmailAndPassword)(f.auth, email, password); }
  catch (e) { throw friendly(e); }
}
export async function resetPassword(email) { const f = await load(); try { await f.authMod.sendPasswordResetEmail(f.auth, email); } catch (e) { throw friendly(e); } }
export async function signInGuest() { const f = await load(); try { await f.authMod.signInAnonymously(f.auth); } catch (e) { throw friendly(e); } }
// For matchmaking: the loaded Firebase modules, with someone signed in (a guest account if needed)
export async function firebaseSignedIn() {
  const f = await load();
  if (!f.auth.currentUser) await f.authMod.signInAnonymously(f.auth);
  return f;
}
export async function signOut() { const f = await load(); await f.authMod.signOut(f.auth); }

function friendly(e) {
  const m = {
    'auth/invalid-email': 'That email address doesn\'t look right.', 'auth/missing-password': 'Enter a password.',
    'auth/weak-password': 'Use a password of at least 6 characters.', 'auth/email-already-in-use': 'There\'s already an account with that email. Sign in instead.',
    'auth/invalid-credential': 'Wrong email or password.', 'auth/wrong-password': 'Wrong email or password.', 'auth/user-not-found': 'No account with that email.',
    'auth/popup-closed-by-user': 'The sign-in window was closed.', 'auth/network-request-failed': 'Couldn\'t reach the sign-in service.',
    'auth/too-many-requests': 'Too many tries. Wait a moment and try again.', 'auth/unauthorized-domain': 'Sign-in isn\'t allowed on this website address yet (add it under Authentication > Settings > Authorized domains).',
  };
  return new Error(m[e.code] || e.message || String(e));
}

function ref() { return fb.fsMod.doc(fb.db, 'players', user.uid); }

// On sign-in: combine the account's save with this browser's, then store the result in both places
async function pullAndMerge() {
  tell('syncing');
  const snap = await fb.fsMod.getDoc(ref());
  const local = Store.snapshot();
  const remote = snap.exists() ? JSON.parse(snap.data().save || '{}') : null;
  const merged = remote && remote.v === 1 ? Store.merge(local, remote) : local;
  Store.restore(merged);
  await push(merged);
  tell('synced');
}

function schedulePush() { clearTimeout(saving); saving = setTimeout(() => push().catch(e => tell('error:' + e.message)), 1500); }

async function push(s = Store.snapshot()) {
  if (!user) return;
  const save = JSON.stringify(s);
  if (save === lastPushed) return;
  if (save.length > 900000) throw new Error('Your save is too large to sync.');
  await fb.fsMod.setDoc(ref(), { save, updatedAt: fb.fsMod.serverTimestamp(), name: s.name || '' });
  lastPushed = save;
  tell('synced');
}

// Security rules to paste into Firebase (Firestore > Rules)
// A bug report goes to the bugReports collection; anyone can send one, nobody can read them back from the game
export async function sendBugReport(r) {
  if (!enabled()) throw new Error('Bug reports need the online service, which is not set up.');
  const f = await load();
  const u = user;
  await f.fsMod.addDoc(f.fsMod.collection(f.db, 'bugReports'), {
    text: String(r.text).slice(0, 4000), screen: String(r.screen || '').slice(0, 60), browser: String(r.browser || '').slice(0, 300),
    url: String(r.url || '').slice(0, 300), version: String(r.version || '').slice(0, 40), uid: u ? u.uid : '', name: String(r.name || '').slice(0, 80),
    createdAt: f.fsMod.serverTimestamp(),
  });
}

const STAT_FIELDS = ['visitors', 'newVisitors', 'signedIn', 'journey', 'packs', 'shop', 'decks', 'collection', 'duelAI', 'duelOnline', 'daily'];   // same as stats.js FIELDS
export const RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Each player has one document, named after their account id. Only they can see or change it.
    match /players/{uid} {
      allow read, delete: if request.auth != null && request.auth.uid == uid;
      allow create, update: if request.auth != null && request.auth.uid == uid
        && request.resource.data.keys().hasOnly(['save', 'updatedAt', 'name'])
        && request.resource.data.save is string
        && request.resource.data.save.size() < 900000;
    }
    // Matchmaking: one small "I'm waiting in room X" note per player. Anyone signed in can read
    // the queue and remove a note (that's how a waiting room is claimed); only you can write yours.
    match /queue/{uid} {
      allow read, delete: if request.auth != null;
      allow create, update: if request.auth != null && request.auth.uid == uid
        && request.resource.data.keys().hasOnly(['name', 'rules', 'dataHash', 'room', 't', 'seen'])
        && request.resource.data.room is string && request.resource.data.room.size() <= 12
        && request.resource.data.name is string && request.resource.data.name.size() <= 24
        && request.resource.data.rules is string && request.resource.data.rules.size() <= 8
        && request.resource.data.dataHash is string && request.resource.data.dataHash.size() <= 80;
    }
    // Anonymous play counts (js/stats.js): one document per day (YYYY-MM-DD) or month (YYYY-MM), holding counters only.
    // Anyone may add exactly 1 to one known counter per write; nobody can read them from the game, only you in the console.
    match /stats/{period} {
      allow read: if request.auth != null && request.auth.token.email == 'thiago.castenetto@gmail.com' && request.auth.token.email_verified == true;
      allow delete: if false;
      allow create: if period.matches('^[0-9]{4}-[0-9]{2}(-[0-9]{2})?$')
        && request.resource.data.keys().size() == 1 && request.resource.data.keys().hasOnly(${JSON.stringify(STAT_FIELDS)})
        && request.resource.data[request.resource.data.keys()[0]] == 1;
      // one counter changed, and every counter either stayed the same or went up by exactly 1
      function step(f) { return request.resource.data.get(f, 0) == resource.data.get(f, 0) || request.resource.data.get(f, 0) == resource.data.get(f, 0) + 1; }
      allow update: if request.resource.data.diff(resource.data).affectedKeys().size() == 1
        && request.resource.data.keys().hasOnly(${JSON.stringify(STAT_FIELDS)})
        && ${STAT_FIELDS.map(f => `step('${f}')`).join(' && ')};
    }
    // Learning (js/learn.js): finished games as anonymous numbers. Anyone may add one record (never change or delete
    // it); anyone may read them, which is how the daily retraining job (tools/learn.mjs) collects them.
    match /learn/{id} {
      allow read: if true;
      allow update, delete: if false;
      allow create: if request.resource.data.keys().hasOnly(['v', 'rules', 'mode', 'level', 'human', 'n', 'f', 't', 'd0', 'd1', 'ms', 'c0', 'c1'])
        && (!('c0' in request.resource.data) || (request.resource.data.c0 is string && request.resource.data.c0.size() <= 2000))
        && (!('c1' in request.resource.data) || (request.resource.data.c1 is string && request.resource.data.c1.size() <= 2000))
        && (!('d0' in request.resource.data) || (request.resource.data.d0 is string && request.resource.data.d0.size() <= 24))
        && (!('d1' in request.resource.data) || (request.resource.data.d1 is string && request.resource.data.d1.size() <= 24))
        && (!('ms' in request.resource.data) || (request.resource.data.ms is string && request.resource.data.ms.size() == request.resource.data.n && request.resource.data.ms.matches('^[01]*$')))
        && request.resource.data.n is int && request.resource.data.n >= 4 && request.resource.data.n <= 100
        && request.resource.data.f is list && request.resource.data.f.size() == request.resource.data.n * 21
        && request.resource.data.mode in ['ai', 'online'] && request.resource.data.rules is string && request.resource.data.rules.size() <= 8
        && request.resource.data.level is string && request.resource.data.level.size() <= 10
        && request.resource.data.t == request.time;
    }
    // How players chose at their plays and boosts (learn.js): anyone can add one, nobody can change it
    match /choices/{id} {
      allow read: if true;
      allow update, delete: if false;
      allow create: if request.resource.data.keys().hasOnly(['v', 'rules', 'mode', 'level', 'won', 'k', 'd', 't', 'deck', 'foe', 'cards', 'foeCards'])
        && (!('cards' in request.resource.data) || (request.resource.data.cards is string && request.resource.data.cards.size() <= 2000))
        && (!('foeCards' in request.resource.data) || (request.resource.data.foeCards is string && request.resource.data.foeCards.size() <= 2000))
        && (!('deck' in request.resource.data) || (request.resource.data.deck is string && request.resource.data.deck.size() <= 24))
        && (!('foe' in request.resource.data) || (request.resource.data.foe is string && request.resource.data.foe.size() <= 24))
        && request.resource.data.k is int && request.resource.data.k >= 3 && request.resource.data.k <= 60
        && request.resource.data.d is list && request.resource.data.d.size() >= 3 && request.resource.data.d.size() <= 7300
        && request.resource.data.won in [0, 1]
        && request.resource.data.mode in ['ai', 'online'] && request.resource.data.rules is string && request.resource.data.rules.size() <= 8
        && request.resource.data.level is string && request.resource.data.level.size() <= 10
        && request.resource.data.t == request.time;
    }
    // Bug reports: anyone can send one; only you read them, in the Firebase console
    match /bugReports/{id} {
      allow read, update, delete: if false;
      allow create: if request.resource.data.keys().hasOnly(['text', 'screen', 'browser', 'url', 'version', 'uid', 'name', 'createdAt'])
        && request.resource.data.text is string && request.resource.data.text.size() > 0 && request.resource.data.text.size() <= 4000
        && request.resource.data.createdAt == request.time;
    }
  }
}`;
