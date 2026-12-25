// Online play without a game server.
// Two browsers connect directly (WebRTC through PeerJS's free public broker, which only introduces them).
// Both run the same rules engine with the same seed and send each other their moves ("lockstep").
// The seed is agreed with commit-reveal, so neither player can pick a shuffle that favours them.
// Every move carries a fingerprint of the game state; if the two copies ever differ, both players are told.

export const PROTOCOL = 1;
const PREFIX = 'ponytcg-v1-';
const PEERJS_URL = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';

export function makeCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(5)), b => A[b % A.length]).join('');
}

export async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export const randomU32 = () => crypto.getRandomValues(new Uint32Array(1))[0];

// Fingerprint of everything both players should agree on
export function stateHash(game) {
  const s = game.s;
  const parts = [s.turn, s.active, s.phase, s.winner ?? '-'];
  for (const p of s.players) parts.push(p.main.length, p.sceneDeck.length, p.hand.join(','), p.scenes.join(','), p.slots.join(','), p.plans.join(','), p.retired.length, p.stage);
  parts.push(Object.values(s.cards).map(c => `${c.iid}${c.tapped ? 't' : ''}${c.faceUp ? 'u' : ''}${c.mods.length}${c.treat ? 'T' : ''}${c.presents.length}`).join(''));
  let h = 2166136261; const str = parts.join('|');
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

/* ---------- transports ---------- */
let peerLib = null;
async function loadPeerJS() {
  if (window.Peer) return window.Peer;
  if (!peerLib) peerLib = new Promise((res, rej) => { const s = document.createElement('script'); s.src = PEERJS_URL; s.onload = () => res(window.Peer); s.onerror = () => rej(new Error("Couldn't load the connection library.")); document.head.appendChild(s); });
  return peerLib;
}

class Channel {
  constructor() { this.handlers = []; this.closers = []; }
  onMessage(fn) { this.handlers.push(fn); }
  onClose(fn) { this.closers.push(fn); }
  emit(msg) { this.handlers.forEach(f => f(msg)); }
  closed(why) { if (this.isClosed) return; this.isClosed = true; this.closers.forEach(f => f(why)); }
}

// Internet: WebRTC via PeerJS
export async function hostInternet(code, onGuest) {
  const Peer = await loadPeerJS();
  const peer = new Peer(PREFIX + code);
  await new Promise((res, rej) => { peer.on('open', res); peer.on('error', e => rej(new Error(e.type === 'unavailable-id' ? 'That room code is taken; try again.' : e.type === 'network' || e.type === 'server-error' ? "Couldn't reach the connection service." : e.message || String(e)))); });
  peer.on('connection', conn => {
    const ch = new Channel();
    conn.on('open', () => { ch.send = m => conn.open && conn.send(m); ch.close = () => conn.close(); onGuest(ch); });
    conn.on('data', m => ch.emit(m));
    conn.on('close', () => ch.closed('closed'));
    conn.on('error', () => ch.closed('error'));
  });
  peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* ignore */ } });
  return { close: () => peer.destroy(), kind: 'internet' };
}

export async function joinInternet(code) {
  const Peer = await loadPeerJS();
  const peer = new Peer();
  await new Promise((res, rej) => { peer.on('open', res); peer.on('error', e => rej(new Error(e.message || String(e)))); });
  const conn = peer.connect(PREFIX + code.toUpperCase(), { reliable: true });
  const ch = new Channel();
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('No game found with that code. Check it and that the host is still waiting.')), 12000);
    conn.on('open', () => { clearTimeout(t); res(); });
    peer.on('error', e => { clearTimeout(t); rej(new Error(e.type === 'peer-unavailable' ? 'No game found with that code.' : e.message || String(e))); });
  });
  ch.send = m => conn.open && conn.send(m); ch.close = () => { conn.close(); peer.destroy(); };
  conn.on('data', m => ch.emit(m));
  conn.on('close', () => ch.closed('closed'));
  return ch;
}

// Same device: two browser tabs talk through a BroadcastChannel (handy for testing)
export async function hostLocal(code, onGuest) {
  const bc = new BroadcastChannel(PREFIX + code), chans = new Map();
  bc.onmessage = e => {
    const { from, to, msg, knock } = e.data;
    if (to !== 'host') return;
    if (knock) { const ch = new Channel(); ch.send = m => bc.postMessage({ from: 'host', to: from, msg: m }); ch.close = () => bc.postMessage({ from: 'host', to: from, bye: true }); chans.set(from, ch); bc.postMessage({ from: 'host', to: from, welcome: true }); onGuest(ch); return; }
    const ch = chans.get(from); if (!ch) return;
    if (e.data.bye) ch.closed('closed'); else ch.emit(msg);
  };
  return { close: () => bc.close(), kind: 'local' };
}

export async function joinLocal(code) {
  const bc = new BroadcastChannel(PREFIX + code.toUpperCase()), me = 'g' + randomU32().toString(36), ch = new Channel();
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('No game found with that code in another tab.')), 4000);
    bc.onmessage = e => {
      const d = e.data; if (d.to !== me) return;
      if (d.welcome) { clearTimeout(t); res(); return; }
      if (d.bye) ch.closed('closed'); else ch.emit(d.msg);
    };
    bc.postMessage({ from: me, to: 'host', knock: true });
  });
  ch.send = m => bc.postMessage({ from: me, to: 'host', msg: m });
  ch.close = () => { bc.postMessage({ from: me, to: 'host', bye: true }); bc.close(); };
  return ch;
}

/* ---------- match setup (commit-reveal seed) ---------- */
// The site version, from this file's own ?v= stamp; both players must be on the same one
export const BUILD = new URL(import.meta.url).searchParams.get('v') || 'dev';
const OLD_BUILD = "You and your opponent are on different versions of Pony Sim. Both of you refresh the page (Ctrl+F5 / pull down to reload), then try again.";
// Host side: wait for the guest's hello, agree on a seed, send start
export function hostHandshake(ch, { dataHash, deck, rules, name }) {
  return new Promise((resolve, reject) => {
    const hostSeed = randomU32();
    ch.onMessage(async m => {
      try {
        if (m.t === 'hello') {
          if (m.v !== PROTOCOL) throw new Error('Your opponent is running a different version of the game.');
          if (m.dataHash !== dataHash) throw new Error('Your opponent has different card data. Both players need the same version.');
          if (m.build && m.build !== BUILD && BUILD !== 'dev') throw new Error(OLD_BUILD);
          ch.guest = { name: m.name, deck: m.deck };
          ch.send({ t: 'commit', hash: await sha256('seed:' + hostSeed), rules, hostName: name });
        } else if (m.t === 'guestSeed') {
          const seed = (hostSeed ^ m.seed) >>> 0;
          const first = seed & 1;
          ch.send({ t: 'start', hostSeed, rules, decks: [deck, ch.guest.deck], names: [name, ch.guest.name], first });
          resolve({ seed, rules, decks: [deck, ch.guest.deck], names: [name, ch.guest.name], first, me: 0 });
        }
      } catch (e) { ch.send({ t: 'error', message: e.message }); reject(e); }
    });
  });
}

// Guest side
export function guestHandshake(ch, { dataHash, deck, name }) {
  return new Promise((resolve, reject) => {
    let commit = null; const guestSeed = randomU32();
    ch.onMessage(async m => {
      try {
        if (m.t === 'error') throw new Error(m.message);
        if (m.t === 'commit') { commit = m.hash; ch.send({ t: 'guestSeed', seed: guestSeed }); }
        else if (m.t === 'start') {
          if (await sha256('seed:' + m.hostSeed) !== commit) throw new Error("The host's shuffle didn't match what it promised, so the game was stopped.");
          const seed = (m.hostSeed ^ guestSeed) >>> 0;
          if ((seed & 1) !== m.first) throw new Error('Setup mismatch.');
          resolve({ seed, rules: m.rules, decks: m.decks, names: m.names, first: m.first, me: 1 });
        }
      } catch (e) { reject(e); }
    });
    ch.send({ t: 'hello', v: PROTOCOL, dataHash, deck, name, build: BUILD });
  });
}

export async function dataFingerprint(cardsText) { return (await sha256(cardsText)).slice(0, 16); }
