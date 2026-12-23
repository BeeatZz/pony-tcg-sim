// "Find a match": pairs two players through a tiny Firestore queue, then they connect directly
// with PeerJS like a normal room. Each waiting player has one document, queue/{uid}, holding the
// room code they host. A player looking for a game claims the oldest compatible waiting room by
// deleting its document in a transaction (so two people can't take the same one), then joins it.
import * as Account from './account.js?v=my0bpwt2';

const STALE = 60000, BEAT = 20000, POLL = 3000;

export class Matchmaker {
  // host(code) opens a room and resolves once it is listening; join(code) connects to one
  constructor({ rules, dataHash, name, host, join, status, connected }) {
    Object.assign(this, { rules, dataHash, name, hostFn: host, joinFn: join, status, connected });
    this.stopped = false; this.timers = [];
  }

  async start() {
    this.status('Looking for an opponent…');
    const f = this.f = await Account.firebaseSignedIn();
    this.uid = f.auth.currentUser.uid;
    const { fsMod: F, db } = f;
    this.col = F.collection(db, 'queue');
    this.me = F.doc(db, 'queue', this.uid);
    await F.deleteDoc(this.me).catch(() => {});
    if (await this.tryClaim()) return;
    if (this.stopped) return;
    // nobody waiting: open a room and wait in the queue
    this.code = await this.hostFn();
    if (this.stopped) return;
    this.t = Date.now();
    await F.setDoc(this.me, { name: this.name.slice(0, 24), rules: this.rules, dataHash: this.dataHash, room: this.code, t: this.t, seen: Date.now() });
    this.status('Waiting for an opponent… Keep this page open.');
    this.timers.push(setInterval(() => F.updateDoc(this.me, { seen: Date.now() }).catch(() => {}), BEAT));
    // two players can start waiting at the same moment; the newer one gives up its room and joins the older
    const tick = async () => {
      if (this.stopped || this.connected()) return this.leaveQueue();
      if (await this.tryClaim(true)) return;
      this.timers.push(setTimeout(tick, POLL));
    };
    this.timers.push(setTimeout(tick, POLL));
  }

  async waiting() {
    const { fsMod: F } = this.f;
    const snap = await F.getDocs(F.query(this.col, F.where('rules', '==', this.rules), F.limit(25)));
    const now = Date.now(), out = [];
    for (const d of snap.docs) {
      if (d.id === this.uid) continue;
      const v = d.data();
      if (now - (v.seen || 0) > STALE) { F.deleteDoc(d.ref).catch(() => {}); continue; }   // tidy up rooms nobody is minding
      if (v.dataHash !== this.dataHash) continue;                                           // different card data: can't play together
      out.push({ id: d.id, ref: d.ref, ...v });
    }
    return out.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
  }

  // Take the oldest waiting room. When we're waiting ourselves (onlyOlder), only take rooms older than ours.
  async tryClaim(onlyOlder = false) {
    const { fsMod: F, db } = this.f;
    let list;
    try { list = await this.waiting(); } catch (e) { this.status("Couldn't reach matchmaking: " + e.message); return false; }
    if (onlyOlder) list = list.filter(x => x.t < this.t || (x.t === this.t && x.id < this.uid));
    for (const cand of list) {
      if (this.stopped) return false;
      let room = null;
      try {
        room = await F.runTransaction(db, async tx => {
          const s = await tx.get(cand.ref);
          if (!s.exists()) return null;
          tx.delete(cand.ref);
          return s.data().room;
        });
      } catch (e) { room = null; }
      if (!room) continue;
      this.status(`Found ${cand.name || 'a player'}. Connecting…`);
      await this.leaveQueue();
      try { await this.joinFn(room); this.stop(false); return true; }
      catch (e) { this.status('That player had left. Still looking…'); }
    }
    return false;
  }

  async leaveQueue() {
    this.timers.forEach(t => { clearTimeout(t); clearInterval(t); }); this.timers = [];
    if (this.f) await this.f.fsMod.deleteDoc(this.me).catch(() => {});
  }

  stop(closeRoom = true) { this.stopped = true; this.leaveQueue(); if (closeRoom && this.onCancel) this.onCancel(); }
}
