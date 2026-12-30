// The rules engine. It knows nothing about graphics: the screen reads `game.s` (the state),
// listens to `game.events`, and answers `game.prompt` (the decision the game is waiting for).
// Every input is an action, so replaying the same seed and actions gives the same game:
// that's what online play will send between the two players.

import { makeRng, shuffle } from './rng.js?v=myahcq7p';
import { RULESETS, CONSTANTS } from './rules.js?v=myahcq7p';
import { compileEffect, compileStatic, compileItem, normalize, parseCond, parseFilter, parseCost, retarget } from './compile.js?v=myahcq7p';
import { fixCard } from './overrides.js?v=myahcq7p';

export class GameOver extends Error {
  constructor(winner, reason) { super(reason); this.winner = winner; this.reason = reason; }
}

const STAGE = ['I', 'II', 'III', 'IV'];
const _filterCache = new Map();
const compileFilterCached = t => { if (!_filterCache.has(t)) _filterCache.set(t, parseFilter(t)); return _filterCache.get(t); };

// What each Present does when it's unwrapped (official rules 207.2.2c)
const PRESENTS = {
  'twilight sparkle': compileEffect('Reveal the top 2 cards of your Deck, choose 1 card from them, add it to Hand, move the rest to the bottom of the Deck.'),
  fluttershy: compileEffect('Choose 1 Character with Cost of Force of Harmony 3 or less in your Retirement Area, add it to Hand.'),
  'pinkie pie': [{ op: 'targetBuff', n: 1, until: 'turn' }],
  applejack: [],
  'rainbow dash': [{ op: 'targetMove' }],
  rarity: compileEffect("Choose 1 Character in Rival's Adventure Area, it gets -1 Inspiration until the end of turn."),
};

// Deep copy of plain data (objects, arrays, numbers, strings): the game state holds nothing else, and this is
// several times faster than structuredClone for the look-ahead's many copies.
function plainCopy(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) { const n = v.length, a = new Array(n); for (let i = 0; i < n; i++) a[i] = plainCopy(v[i]); return a; }
  const o = {}; for (const k in v) o[k] = plainCopy(v[k]); return o;
}

export class Game {
  constructor({ db, decks, names = ['Player 1', 'Player 2'], rules = 'v1.3', seed = 1, first = null }) {
    this.db = db;                         // Map id -> card definition
    this.rules = RULESETS[rules];
    this.rng = makeRng(seed);
    this.events = [];                     // drained by the screen
    this.log = [];                        // every action, for replays and online sync
    this.queue = [];                      // triggered abilities waiting to resolve
    this.listeners = [];
    this.s = {
      rules, seed, turn: 0, active: 0, first: 0, phase: 'setup', winner: null, reason: '',
      cards: {}, players: [0, 1].map(i => ({
        i, name: names[i], main: [], sceneDeck: [], hand: [], scenes: [], slots: [null, null, null],
        story: [], plans: [null, null, null, null], mc: null, stage: -1, retired: [], mcTapped: false, mulliganed: false,
      })),
      lane: null, contact: null,
    };
    this.nextId = 1;
    this.prompt = null;
    this._deckSpecs = decks;
    this._first = first;
  }

  /* ---------- small helpers ---------- */
  P(i) { return this.s.players[i]; }
  C(iid) { return this.s.cards[iid]; }
  D(iid) { return this.db.get(this.s.cards[iid].id); }
  rival(i) { return 1 - i; }
  on(fn) { this.listeners.push(fn); }
  // every event raised while an ability resolves carries that ability's card as `src`, so the table can show who did what
  emit(type, data = {}) { const e = { type, ...(this.curSrc != null && data.src == null && type !== 'ability' ? { src: this.curSrc } : {}), ...data }; this.events.push(e); this.listeners.forEach(f => f(e)); }
  // Each log line carries the cards it names (taken from the ability's card and the events just raised), so the log can show them
  say(text, data = {}) {
    if (!data.iids) {
      const cands = new Set([this.curSrc, ...this.events.slice(-10).flatMap(e => [e.iid, e.a, e.b, e.holder, e.src])].filter(x => x != null && this.s.cards[x]));
      data = { ...data, iids: [...cands].filter(x => text.includes(this.name(x))).sort((x, y) => text.indexOf(this.name(x)) - text.indexOf(this.name(y))) };
    }
    this.emit('log', { text, turn: this.s.turn, ...data });
  }
  name(iid) { return iid ? this.D(iid).name : '?'; }

  make(id, owner) {
    if (!this.db.has(id)) throw new Error('Unknown card ' + id);
    fixCard(this.db.get(id));
    const iid = 'c' + this.nextId++;
    this.s.cards[iid] = { iid, id, owner, tapped: false, faceUp: true, mods: [], item: null, holder: null, zone: 'none', treat: false, presents: [], tempActs: [], tempTrig: [], tempKw: [] };
    return iid;
  }

  zoneOf(iid) {
    // A card is only ever in one place, so the small zones (asked about most) are checked first.
    const c = this.C(iid), p = this.P(c.owner);
    if (p.slots.includes(iid)) return 'adventure';
    if (p.hand.includes(iid)) return 'hand';
    if (p.plans.includes(iid)) return 'plan';
    if (p.scenes.includes(iid)) return 'scenes';
    if (p.retired.includes(iid)) return 'retired';
    if (p.main.includes(iid)) return 'main';
    if (p.sceneDeck.includes(iid)) return 'sceneDeck';
    if (c.holder) return 'item';
    return c.zone;
  }

  detach(iid) {
    const c = this.C(iid), p = this.P(c.owner);
    for (const z of ['main', 'sceneDeck', 'hand', 'scenes', 'retired']) { const k = p[z].indexOf(iid); if (k >= 0) p[z].splice(k, 1); }
    const sl = p.slots.indexOf(iid); if (sl >= 0) p.slots[sl] = null;
    const pl = p.plans.indexOf(iid); if (pl >= 0) p.plans[pl] = null;
    if (c.holder) { const h = this.C(c.holder); if (h) h.item = null; c.holder = null; }
  }

  move(iid, zone, opts = {}) {
    const c = this.C(iid), p = this.P(c.owner), from = this.zoneOf(iid);
    const leavingPlay = from === 'adventure' && zone !== 'adventure';
    if (leavingPlay) this.leavePlay(iid);
    this.detach(iid);
    c.zone = zone;
    if (zone === 'adventure') { p.slots[opts.slot] = iid; c.tapped = false; c.faceUp = true; }
    else if (zone === 'bottom') { p.main.unshift(iid); c.zone = 'main'; }
    else if (zone === 'top') { p.main.push(iid); c.zone = 'main'; }
    else if (zone === 'scenes') { p.scenes.push(iid); c.faceUp = opts.faceUp ?? true; c.tapped = false; }
    else if (zone === 'plan') { p.plans[opts.slot] = iid; c.faceUp = false; }
    else p[zone].push(iid);
    if (zone !== 'adventure') { c.mods = []; c.tapped = false; c.tempTrig = []; c.tempKw = []; c.noPromote = null; }
    this.emit('move', { iid, from, to: c.zone, owner: c.owner, slot: opts.slot, cause: opts.cause });
    if (zone === 'adventure' && from !== 'adventure') this.fire('entered', { iid });
    if (from === 'item' && c.zone === 'retired') this.fire('itemRetired', { iid, player: c.owner });
    return leavingPlay;
  }

  leavePlay(iid) {
    const c = this.C(iid);
    if (c.item) { const it = c.item; this.detach(it); this.C(it).zone = 'retired'; this.P(this.C(it).owner).retired.push(it); this.emit('move', { iid: it, from: 'item', to: 'retired', owner: this.C(it).owner }); this.fire('itemRetired', { iid: it, player: this.C(it).owner }); }
    c.lastPresents = c.presents.slice(); c.treat = false; c.presents = []; c.tempActs = [];
  }

  /* ---------- numbers: inspiration and cost, with every effect applied ---------- */
  statics() {
    const out = [];
    for (const p of this.s.players) for (const iid of p.slots) {
      if (!iid) continue;
      for (const ab of this.abilities(iid)) if (ab.trigger === 'passive' && ab.static) out.push({ src: iid, owner: p.i, st: ab.static });
      const it = this.C(iid).item;
      if (it) { const ic = this.itemProg(it); if (ic) for (const st of ic.statics || []) out.push({ src: it, holder: iid, owner: p.i, st }); }
    }
    return out;
  }

  insp(iid, raw = false) {
    const d = this.D(iid), c = this.C(iid);
    let v = (d.insp || 0) + c.mods.reduce((a, m) => a + m.n, 0);
    if (!raw && this.zoneOf(iid) === 'adventure') {
      for (const { src, holder, owner, st } of this.statics()) {
        if (st.kind !== 'insp' || !this.staticLive(st, owner, holder || src)) continue;
        const amt = st.per ? (st.base || 0) + (this._inStatic ? 0 : st.n * this.guarded(() => this.find(st.per.filter, st.per.side, st.per.zone, { p: owner, src: holder || src, raw: true }).length)) : st.n;
        if (st.who === 'self' && src === iid) v += amt;
        else if (st.who === 'holder' && holder === iid && (!st.holderFilter || this.match(iid, st.holderFilter, { raw: true }))) v += amt;
        else if (st.who === 'adjacent') {
          const base = holder || src, P = this.P(owner), k = P.slots.indexOf(base), j = P.slots.indexOf(iid);
          if (k >= 0 && j >= 0 && Math.abs(k - j) === 1) v += amt;
        }
        else if (st.who === 'opposing') {
          const base = holder || src, P = this.P(owner), k = P.slots.indexOf(base);
          if (k >= 0 && this.P(this.rival(owner)).slots[k] === iid) v += amt;
        }
        else if (st.who === 'filter') {
          const side = st.side === 'rival' ? this.rival(owner) : owner;
          if (c.owner === side && this.match(iid, st.filter, { src: holder || src, raw: true })) v += amt;
        }
      }
    }
    return this.rules.clampInspirationAtZero ? Math.max(0, v) : v;
  }

  cost(iid) {
    const d = this.D(iid);
    let v = (d.cost || 0) + this.C(iid).mods.filter(m => m.cost).reduce((a, m) => a + m.cost, 0);
    const owner = this.C(iid).owner;
    if (d.type === 'item') { const ic = this.itemProg(iid); for (const st of (ic && ic.statics) || []) if (st.kind === 'cost' && st.per && !this._inStatic) v += st.n * this.guarded(() => this.find(st.per.filter, st.per.side, st.per.zone, { p: owner, src: iid, raw: true }).length); }
    if (d.type === 'event' && !this._inStatic) { const em = normalize(d.text || '').match(/this event gets ([+-]\d+) cost of force of harmony for each (.+?) in (your|rival's) (adventure|retirement|hand) area/i); if (em) { const f = compileFilterCached(em[2]); if (f) v += +em[1] * this.guarded(() => this.find(f, /rival/i.test(em[3]) ? 'rival' : 'self', em[4].toLowerCase() === 'retirement' ? 'retired' : em[4].toLowerCase(), { p: owner, src: iid, raw: true }).length); } }
    for (const ab of this.abilities(iid)) if (ab.trigger === 'passive' && ab.static && ab.static.kind === 'cost' && ab.static.perRetired && this.staticLive(ab.static, owner, iid))
      v += ab.static.n * Object.values(this.s.retiredThisTurn || {}).reduce((a, b) => a + b, 0);
    for (const ab of this.abilities(iid)) if (ab.trigger === 'passive' && ab.static && ab.static.kind === 'cost' && !ab.static.perRetired && this.staticLive(ab.static, owner, iid))
      v += ab.static.per ? (this._inStatic ? 0 : ab.static.n * this.guarded(() => this.find(ab.static.per.filter, ab.static.per.side, ab.static.per.zone, { p: owner, src: iid, raw: true }).length)) : ab.static.n;
    if (this.zoneOf(iid) === 'hand') for (const nc of this.s.nextCost || []) if (nc.p === owner && this.match(iid, nc.filter, { p: owner, raw: true })) v += nc.n;
    return Math.max(0, v);
  }

  staticLive(st, owner, src) {
    if (st.yourTurn === true && this.s.active !== owner) return false;
    if (st.yourTurn === 'rival' && this.s.active === owner) return false;
    if (!st.cond) return true;
    if (this._inStatic) return false;          // a condition can't depend on other ongoing effects (stops loops)
    this._inStatic = true;
    try { return this.cond(st.cond, { p: owner, src, raw: true }); } finally { this._inStatic = false; }
  }

  guarded(fn) { this._inStatic = true; try { return fn(); } finally { this._inStatic = false; } }

  addMod(iid, n, until, source) {
    const c = this.C(iid);
    if (n < 0 && source && this.s.cards[source] && this.C(source).owner !== c.owner && c.mods.some(m => m.shield)) { this.emit('protected', { iid }); this.say(`${this.name(iid)}'s Inspiration can't be lowered.`); return; }
    c.mods.push({ n, until, source, exp: until === 'next' ? this.s.turn + 1 : undefined }); this.emit('buff', { iid, n, until });
    if (n < 0 && this.zoneOf(iid) === 'adventure') this.fire('reduced', { iid });
  }

  /* ---------- reacting abilities ("When a Treat is put on this Character, ...") ---------- */
  fire(ev, data) {
    if (ev === 'moved' && data.iid) this.C(data.iid).movedTurn = this.s.turn;
    const subjOwner = data.iid && this.C(data.iid) ? this.C(data.iid).owner : data.player;
    for (const p of this.s.players) for (const src of p.slots) {
      if (!src) continue;
      this.abilities(src).forEach((ab, k) => {
        if (ab.trigger !== 'on' || ab.on.ev !== ev) return;
        const w = ab.on.who;
        const ok = w === 'byPlayer' ? data.player === p.i && data.by === p.i : w === 'self' ? data.iid === src : w === 'own' ? subjOwner === p.i : w === 'any' ? true : w === 'player' ? data.player === p.i : w === 'rivalPlayer' ? data.player != null && data.player !== p.i : w === 'rival' ? subjOwner !== p.i : false;
        if (!ok) return;
        if (ab.on.filter && !(data.iid && this.match(data.iid, ab.on.filter, { p: p.i }))) return;
        const c = this.C(src);
        if (ab.on.once) { c.once = c.once || {}; if (c.once[k] === this.s.turn) return; c.once[k] = this.s.turn; }
        this.queue.push({ player: p.i, iid: src, ab, target: data.iid });
      });
    }
  }

  addTreat(iid) { const c = this.C(iid); if (this.zoneOf(iid) !== 'adventure' || c.treat) return; c.treat = true; this.emit('token', { iid, token: 'treat' }); this.fire('treatPut', { iid }); }
  removeTreat(iid) { const c = this.C(iid); if (!c.treat) return; c.treat = false; this.emit('token', { iid, token: 'treat', removed: true }); this.fire('treatRemoved', { iid }); }
  addPresent(iid, kind) { if (this.zoneOf(iid) !== 'adventure') return; this.C(iid).presents.push(kind); this.emit('token', { iid, token: 'present', kind }); }

  // "Becomes a Plan": goes on the highest story stage without a Plan (rule 604.1.0)
  placePlan(iid, owner) {
    const P = this.P(owner); let k = -1;
    for (let j = 3; j >= 0; j--) if (P.plans[j] == null) { k = j; break; }
    if (k < 0) { this.say('No room for another Plan.'); return false; }
    const left = this.move(iid, 'plan', { slot: k, cause: 'becomesPlan' });
    if (left) this.queueTrigger(iid, 'farewell');
    this.say(`${P.name} adds a Plan.`);
    return true;
  }

  *unwrap(holder, kind) {
    const c = this.C(holder), i = c.presents.indexOf(kind); if (i < 0) return;
    c.presents.splice(i, 1);
    this.emit('unwrap', { iid: holder, kind }); this.say(`${this.name(holder)} unwraps ${kind}'s Present.`);
    const p = c.owner, ctx = { p, src: holder, target: holder, text: kind + "'s Present", kind: 'present', present: kind };
    const prog = PRESENTS[kind.toLowerCase()];
    if (prog) yield* this.run(prog, ctx);
    if (/applejack/i.test(kind) && this.zoneOf(holder) === 'adventure') c.tempActs.push({ until: 'turn', text: 'Choose 1 Scene in your Scene Area, untap it.', prog: compileEffect('Choose 1 Scene in your Scene Area, untap it.') });
    this.fire('unwrap', { iid: holder });
  }

  // Start of each turn: turn player picks Presents to open, then Rival; Rival's resolve first (rule 207.2.2d)
  *openPresents(order) {
    const plans = [];
    for (const i of order) {
      const opts = [];
      for (const x of this.P(i).slots) if (x) this.C(x).presents.forEach((k, j) => opts.push({ key: `${x}:${j}`, iid: x, kind: k, label: `${this.name(x)}: ${k}'s Present` }));
      if (!opts.length) continue;
      const pick = yield* this.ask(i, 'presents', 'Open Presents?', opts, { multi: true, min: 0, max: opts.length, auto: false });
      plans.push([i, pick]);
    }
    for (const [, pick] of plans.reverse()) for (const o of pick) yield* this.unwrap(o.iid, o.kind);
    yield* this.resolveTriggers();
  }

  /* ---------- compiled abilities ---------- */
  abilities(iid) {
    const d = this.D(iid), c0 = this.C(iid);
    if (c0 && c0.item && this.zoneOf(iid) === 'adventure') {
      const ip = this.itemProg(c0.item);
      if (ip && ip.grantsOn) return [...this.baseAbilities(iid), { trigger: 'on', on: ip.grantsOn.on, text: ip.grantsOn.text, prog: ip.grantsOn.prog }];
    }
    return this.baseAbilities(iid);
  }
  baseAbilities(iid) {
    const d = this.D(iid);
    if (!d._abs) {
      d._abs = (d.abilities || []).map(a0 => {
        const rt = retarget(a0.trigger, a0.text);
        let a = rt ? { ...a0, ...rt, cost: null } : a0;
        // an "Adventure" line with no cost printed is a continuous effect, not something to activate
        if (a.trigger === 'activated' && !a.cost && compileStatic(a.text)) a = { ...a, trigger: 'passive' };
        const trig = a.trigger;
        if (trig === 'activated') { const pc = parseCost(a.cost || 'Tap'); return { ...a, pay: pc, prog: pc ? compileEffect(a.text) : null }; }
        if (trig === 'passive') { const st = compileStatic(a.text); return { ...a, static: st, prog: st ? null : compileEffect(a.text) }; }
        return { ...a, prog: compileEffect(a.text) };
      });
    }
    return d._abs;
  }
  itemProg(iid) { const d = this.D(iid); if (d._item === undefined) d._item = d.text ? compileItem(d.text) : null; return d._item; }
  eventProg(iid) {
    const d = this.D(iid);
    if (d._ev === undefined) {
      const prog = compileEffect(d.text);
      d._ev = { req: prog && prog[0] && prog[0].op === 'require' ? prog[0].cond : null, prog };
    }
    return d._ev;
  }
  storyProg(iid) { const d = this.D(iid); if (d._st === undefined) d._st = d.story ? compileEffect(normalize(d.story).replace(/^when promoted to this stage,\s*/i, '')) : []; return d._st; }
  // Whether flipping this scene would do anything for the character in this contact (a [Pinkie Pie] boost does nothing for Gummy)
  boostApplies(scene, mine, p) {
    const prog = this.boostProg(scene); if (!prog) return false;
    const mineAdv = this.P(p).slots.filter(Boolean);
    return prog.some(st => {
      if (st.op === 'contactBuff' || st.op === 'contactTreat') return this.match(mine, st.filter, { p, src: scene });
      if (st.op === 'choose') return (st.side === 'rival' ? this.P(1 - p).slots.filter(Boolean) : mineAdv).some(x => this.match(x, st.filter, { p, src: scene }));
      if (st.filter && st.filter.type === 'character') return this.match(mine, st.filter, { p, src: scene });
      return true;
    });
  }
  boostProg(iid) { const d = this.D(iid); if (d._bo === undefined) d._bo = d.boost ? compileEffect(d.boost) : null; return d._bo; }

  /* ---------- finding cards for effects ---------- */
  match(iid, f, ctx = {}) {
    if (!f) return true;
    const d = this.D(iid), c = this.C(iid), zone = this.zoneOf(iid);
    if (f.type === 'plan') return zone === 'plan';
    if (f.type === 'item' && zone === 'item' && !f.kw) return true;
    if (f.type && d.type !== f.type && !(f.named && [...(f.kw || []), ...(f.kwAny || [])].some(k => d.name.toLowerCase() === k.toLowerCase()))) return false;
    if (f.typeAny && !f.typeAny.includes(d.type)) return false;
    const kws = c.tempKw && c.tempKw.length ? [...(d.kw || []), ...c.tempKw] : (d.kw || []);
    if (f.kw && !f.kw.every(k => kws.some(x => x.toLowerCase() === k.toLowerCase()) || d.name.toLowerCase() === k.toLowerCase())) return false;
    if (f.samePeek && !(ctx.peeked && this.D(ctx.peeked).type === d.type)) return false;
    if (f.hasBoost && !d.boost) return false;
    if (f.everyday === true && !d.everyday) return false;
    if (f.kwNot && (d.kw || []).some(x => x.toLowerCase() === f.kwNot.toLowerCase())) return false;
    if (f.kwAny && !f.kwAny.some(k => kws.some(x => x.toLowerCase() === k.toLowerCase()) || d.name.toLowerCase() === k.toLowerCase())) return false;
    if (f.other && iid === ctx.src) return false;
    if (f.tapped != null && c.tapped !== f.tapped) return false;
    if (f.faceUp != null && c.faceUp !== f.faceUp) return false;
    if (f.adorned != null && !!c.item !== f.adorned) return false;
    if (f.trigger && !this.hasTrigger(iid, f.trigger)) return false;
    if (f.triggerAny && !f.triggerAny.some(t => this.hasTrigger(iid, t))) return false;
    if (f.movedThisTurn && c.movedTurn !== this.s.turn) return false;
    const cost = (zone === 'adventure' || zone === 'hand') && !ctx.raw && !this._inStatic ? this.cost(iid) : d.cost || 0;
    if (f.costLE != null && cost > f.costLE) return false;
    if (f.costGE != null && cost < f.costGE) return false;
    const insp = zone === 'adventure' ? this.insp(iid, ctx.raw) : d.insp || 0;
    if (f.inspLE != null && insp > f.inspLE) return false;
    if (f.inspGE != null && insp < f.inspGE) return false;
    if (f.inspLEDiscard && !(this.s.lastDiscard && insp <= (this.D(this.s.lastDiscard).insp || 0))) return false;
    if (f.odd != null && (Math.abs(insp) % 2 === 1) !== f.odd) return false;
    if (f.everyday === false && d.everyday) return false;
    if (f.treat === true && !c.treat) return false;
    if (f.treat === false && c.treat) return false;
    if (f.present != null && (c.presents.length > 0) !== f.present) return false;
    return true;
  }

  // "{Leap}" may also be granted by an ongoing effect (BP05)
  hasTrigger(iid, t) {
    t = t === 'preplan' || t === 'pre-plan' ? 'preplan' : t === 'revelation' ? 'enlightenment' : t;
    if ((this.D(iid).abilities || []).some(a => a.trigger === t || (t === 'enlightenment' && /\{(?:revelation|enlightenment)\}/i.test(a.text || '')))) return true;
    if (t === 'triumph' && (this.C(iid).tempTrig || []).some(x => x.trigger === 'triumph')) return true;
    return t === 'leap' && this.zoneOf(iid) === 'hand' && !this._inStatic && this.grantedLeap(iid);
  }

  grantedLeap(iid) {
    const owner = this.C(iid).owner;
    for (const ab of this.abilities(iid)) if (ab.trigger === 'passive' && ab.static && ab.static.kind === 'leap' && this.staticLive(ab.static, owner, iid)) return true;
    for (const { src, owner: o, st } of this.statics()) if (st.kind === 'grantLeap' && o === owner && this.staticLive(st, o, src) && this.match(iid, st.filter, { p: o, raw: true })) return true;
    return false;
  }

  find(filter, side, zone, ctx) {
    const who = side === 'any' ? [0, 1] : [side === 'rival' ? this.rival(ctx.p) : ctx.p];
    const out = [];
    for (const i of who) {
      const p = this.P(i);
      if (filter && filter.type === 'empty') { p.slots.forEach((x, k) => { if (!x && zone === 'adventure') out.push('empty:' + i + ':' + k); }); continue; }
      if (filter && filter.type === 'item' && zone === 'adventure') { for (const x of p.slots) if (x && this.C(x).item && this.match(this.C(x).item, filter, ctx)) out.push(this.C(x).item); continue; }
      const list = zone === 'adventure' ? p.slots.filter(Boolean) : zone === 'retired' ? p.retired : zone === 'scenes' ? p.scenes : zone === 'hand' ? p.hand : zone === 'plans' ? p.plans.filter(Boolean) : [];
      for (const iid of list) if (this.match(iid, filter, ctx)) out.push(iid);
    }
    return out;
  }

  // how many cards match, with "different names" / "the same name" handled
  countOf(cnt, ctx) {
    const list = this.find(cnt.filter, cnt.side, cnt.zone, ctx);
    if (cnt.filter && cnt.filter.agg === 'distinct') return new Set(list.map(x => this.D(x).name)).size;
    if (cnt.filter && cnt.filter.agg === 'same') { const m = {}; for (const x of list) m[this.D(x).name] = (m[this.D(x).name] || 0) + 1; return Math.max(0, ...Object.values(m)); }
    return list.length;
  }

  cond(c, ctx) {
    if (!c) return true;
    if (c.turn) return c.turn === 'self' ? this.s.active === ctx.p : this.s.active !== ctx.p;
    if (c.hand) { const n = this.P(ctx.p).hand.length; return c.hand.op === '>=' ? n >= c.hand.n : n <= c.hand.n; }
    if (c.morePlans) { const me = this.P(ctx.p).plans.filter(Boolean).length, them = this.P(this.rival(ctx.p)).plans.filter(Boolean).length; return c.morePlans === 'rival' ? them > me : me > them; }
    if (c.selfHas) { const x = this.C(ctx.src); const has = c.selfHas === 'treat' ? !!x.treat : x.presents.length > 0; return c.not ? !has : has; }
    if (c.scenesBalance) { const sc = this.P(ctx.p).scenes; const down = sc.filter(x => !this.C(x).faceUp).length; return down <= sc.length - down; }
    if (c.rivalOnly) return this.P(this.rival(ctx.p)).slots.some(Boolean) && !this.P(ctx.p).slots.some(Boolean);
    if (c.handLess) return this.P(ctx.p).hand.length < this.P(this.rival(ctx.p)).hand.length;
    if (c.fewerChars) return this.P(ctx.p).slots.filter(Boolean).length < this.P(this.rival(ctx.p)).slots.filter(Boolean).length;
    if (c.selfAdorned) return !!this.C(ctx.src).item;
    if (c.lastInsp) { const x = ctx.last; if (!x || this.zoneOf(x) !== 'adventure') return false; const v = this.insp(x); return c.lastInsp.op === '>=' ? v >= c.lastInsp.n : v <= c.lastInsp.n; }
    if (c.allKw) return c.allKw.every(k => this.find({ kw: [k], type: 'character' }, 'self', 'adventure', ctx).length > 0);
    if (c.lastDiscard) return !!this.s.lastDiscard && this.match(this.s.lastDiscard, c.lastDiscard, ctx);
    if (c.all) return c.all.every(x => this.cond(x, ctx));
    if (c.replaced) return !!ctx.replaced && this.match(ctx.replaced, c.replaced, { ...ctx, raw: true });
    if (c.lastMoved) return !!ctx.last && this.C(ctx.last).movedTurn === this.s.turn;
    if (c.compare) { const [a, op, b] = c.compare, x = this.countOf(a, ctx), y = this.countOf(b, ctx); return op === '<=' ? x <= y : op === '>=' ? x >= y : op === '<' ? x < y : op === '>' ? x > y : x === y; }
    if (c.retiredThisTurn) return (this.s.retiredThisTurn || {})[ctx.p] >= c.n;
    if (c.lastExists) return !!ctx.last;
    if (c.movedThisTurn) { const who = this.C(ctx.src).holder || ctx.src; return this.C(who).movedTurn === this.s.turn; }
    if (c.sceneTurnedUp) return (this.s.scenesUp || {})[ctx.p] === this.s.turn;
    if (c.preplanIs) return !!ctx.preplan && this.D(ctx.preplan).name.toLowerCase() === c.preplanIs.toLowerCase();
    if (c.count) {
      const n = this.countOf(c.count, ctx);
      return c.op === '>=' ? n >= c.n : c.op === '<=' ? n <= c.n : n === c.n;
    }
    return true;
  }

  /* ---------- harmony ---------- */
  mcHarmonyOK(i) {
    return this.rules.mainCharacterHarmony && i !== this.s.first && this.s.active === i
      && Math.ceil(this.s.turn / 2) <= CONSTANTS.mcHarmonyRounds && !this.P(i).mcTapped;
  }
  harmony(i) { return this.P(i).scenes.filter(x => !this.C(x).tapped).length + (this.mcHarmonyOK(i) ? 1 : 0); }
  pay(i, n) {
    const p = this.P(i);
    const free = p.scenes.filter(x => !this.C(x).tapped).sort((a, b) => this.C(a).faceUp - this.C(b).faceUp);
    for (const x of free.slice(0, n)) { this.C(x).tapped = true; this.emit('tap', { iid: x }); }
    if (n > free.length && this.mcHarmonyOK(i)) { p.mcTapped = true; this.emit('tap', { iid: p.mc }); }
    if (n) this.emit('pay', { player: i, n });
  }

  /* ---------- running the game ---------- */
  start() { this.gen = this.flow(); this.advance(undefined); return this; }

  // Fast copies for the computer's look-ahead. A snapshot can only be taken while the game waits on a main-phase
  // choice (nothing is half-resolved then); the copy picks the turn up again from its main phase.
  canSnapshot() { return !!this.prompt && this.prompt.kind === 'main' && !this.queue.length && this.s.winner == null; }
  snapshot() {
    if (!this.canSnapshot()) throw new Error('No snapshot here');
    return { s: plainCopy(this.s), rng: this.rng.state, nextId: this.nextId, log: this.log.slice() };
  }
  static fromSnapshot(snap, { db, decks, first, quiet = false }) {
    const g = new Game({ db, decks, rules: snap.s.rules, seed: snap.s.seed, first });
    if (quiet) { g.emit = () => {}; g.say = () => {}; }   // a look-ahead copy: no screen, no written log
    g.s = plainCopy(snap.s); g.rng.state = snap.rng; g.nextId = snap.nextId; g.log = snap.log.slice();
    g.gen = (function* (G) { yield* G.turnRest(); while (true) yield* G.turn(); })(g);
    g.advance(undefined);
    return g;
  }

  advance(input) {
    try {
      const r = this.gen.next(input);
      this.prompt = r.done ? null : r.value;
      if (this.prompt) this.emit('prompt', { prompt: this.prompt });
    } catch (e) {
      if (e instanceof GameOver) {
        this.s.winner = e.winner; this.s.reason = e.reason; this.s.phase = 'over'; this.prompt = null;
        this.emit('gameover', { winner: e.winner, reason: e.reason });
      } else throw e;
    }
  }

  concede(player, reason = 'Conceded') {
    if (this.s.winner != null) return;
    this.s.winner = this.rival(player); this.s.reason = reason; this.s.phase = 'over'; this.prompt = null;
    this.emit('gameover', { winner: this.s.winner, reason });
  }

  // action: { key } for one choice, { keys: [...] } for several
  submit(player, action) {
    const pr = this.prompt;
    if (!pr) throw new Error('The game is not waiting for anything');
    if (pr.player !== player) throw new Error('Not your decision');
    let pick;
    if (pr.multi) {
      const keys = action.keys || [];
      if (keys.length < pr.min || keys.length > pr.max || new Set(keys).size !== keys.length) throw new Error('Wrong number of choices');
      pick = keys.map(k => { const o = pr.options.find(x => x.key === k); if (!o) throw new Error('Not an option: ' + k); return o; });
    } else {
      pick = pr.options.find(x => x.key === action.key);
      if (!pick) throw new Error('Not an option: ' + action.key);
    }
    this.log.push({ player, action });
    this.advance(pick);
  }

  *ask(player, kind, title, options, extra = {}) {
    if (extra.multi) {
      if (!options.length) return [];
      const max = Math.min(extra.max ?? options.length, options.length);
      const min = Math.min(extra.min ?? max, max);
      if (extra.auto !== false && min === options.length) return options;    // nothing to decide
      return yield { player, kind, title, options, multi: true, min, max, ...extra };
    }
    if (!options.length) return null;
    return yield { player, kind, title, options, ...extra };
  }

  *flow() {
    const s = this.s;
    // build decks
    this._deckSpecs.forEach((spec, i) => {
      const p = this.P(i);
      for (const { id, count } of spec.main) for (let k = 0; k < count; k++) p.main.push(this.make(id, i));
      for (const { id, count } of spec.scenes) for (let k = 0; k < count; k++) p.sceneDeck.push(this.make(id, i));
      p.mc = this.make(spec.mainCharacter, i);
      p.story = spec.story.map(id => this.make(id, i)).sort((a, b) => STAGE.indexOf(this.D(a).stage) - STAGE.indexOf(this.D(b).stage));
      shuffle(p.main, this.rng); shuffle(p.sceneDeck, this.rng);
      p.main.forEach(x => (this.C(x).zone = 'main')); p.sceneDeck.forEach(x => (this.C(x).zone = 'sceneDeck'));
    });
    s.first = this._first ?? this.rng.int(2);
    s.active = s.first;
    this.emit('setup', { first: s.first });
    this.say(`${this.P(s.first).name} goes first.`);
    for (const i of [0, 1]) for (let k = 0; k < CONSTANTS.startingHand; k++) this.draw(i, true);
    for (const i of [s.first, this.rival(s.first)]) {
      const o = yield* this.ask(i, 'mulligan', 'Keep this hand?', [{ key: 'keep', label: 'Keep' }, { key: 'mulligan', label: 'Mulligan' }]);
      if (o.key === 'mulligan') {
        const p = this.P(i);
        for (const x of [...p.hand]) this.move(x, 'bottom', { cause: 'mulligan' });
        for (let k = 0; k < CONSTANTS.startingHand; k++) this.draw(i, true);
        p.mulliganed = true;
        this.say(`${p.name} takes a mulligan.`);
      }
    }
    for (const i of [0, 1]) {
      const p = this.P(i);
      for (let k = 0; k < 4; k++) { const x = p.main.pop(); if (x) this.move(x, 'plan', { slot: k }); }
      const sc = p.sceneDeck.pop(); if (sc) this.move(sc, 'scenes', { faceUp: i !== s.first });
    }
    s.turn = 1;
    while (true) yield* this.turn();
  }

  draw(i, setup = false) {
    const p = this.P(i);
    if (!p.main.length) throw new GameOver(this.rival(i), `${p.name} had to draw from an empty deck`);
    const x = p.main.pop();
    this.move(x, 'hand', { cause: setup ? 'deal' : 'draw' });
    return x;
  }

  *turn(from = 'start') {
    const s = this.s, a = s.active, P = this.P(a);
    if (from === 'start') yield* this.turnStart();
    yield* this.turnRest();
  }

  // the start of a turn: untap, draw, add a scene, open Presents
  *turnStart() {
    const s = this.s, a = s.active, P = this.P(a);
    s.phase = 'start';
    this.emit('turn', { player: a, turn: s.turn });
    this.say(`Turn ${s.turn}: ${P.name}.`);
    for (const x of [...P.slots, ...P.scenes]) if (x && this.C(x).tapped) { this.C(x).tapped = false; this.emit('untap', { iid: x }); }
    P.mcTapped = false; s.retiredThisTurn = {};
    if (s.turn !== 1) this.draw(a);
    if (P.sceneDeck.length) this.move(P.sceneDeck.pop(), 'scenes', { faceUp: true, cause: 'addScene' });
    yield* this.openPresents([a, this.rival(a)]);
  }

  // main phase, contact phase and end of turn
  *turnRest() {
    const s = this.s, a = s.active, P = this.P(a);
    s.phase = 'main'; this.emit('phase', { phase: 'main' });
    while (true) {
      const o = yield* this.ask(a, 'main', 'Main phase', this.mainOptions(a));
      if (o.type === 'end') break;
      yield* this.doMain(a, o);
      yield* this.resolveTriggers();
    }

    if (s.turn > CONSTANTS.noContactTurns) {
      s.phase = 'contact'; this.emit('phase', { phase: 'contact' });
      if (this.rules.leap) yield* this.leapWindow(this.rival(a));
      for (let L = 0; L < CONSTANTS.lanes; L++) { s.lane = L; yield* this.contactLane(L); }
      s.lane = null;
    }

    s.phase = 'end'; this.emit('phase', { phase: 'end' });
    for (const x of P.slots) if (x) this.queueTrigger(x, 'endturn');
    yield* this.resolveTriggers();
    for (const c of Object.values(s.cards)) {
      c.mods = c.mods.filter(m => m.until !== 'turn' && !(m.until === 'next' && m.exp <= s.turn));
      if (c.tempTrig && c.tempTrig.length) c.tempTrig = c.tempTrig.filter(t => t.until !== 'turn');
      if (c.tempKw && c.tempKw.length) c.tempKw = [];
      if (c.noPromote === s.turn) c.noPromote = null;
      if (c.noBoostTurn === s.turn) c.noBoostTurn = null;
    }
    s.delayed = (s.delayed || []).filter(d => d.until !== 'turn');
    s.nextCost = []; s.flags = {};
    for (const c of Object.values(s.cards)) c.tempActs = (c.tempActs || []).filter(t => t.until !== 'turn');
    const noLimit = this.statics().some(x => x.owner === a && x.st.kind === 'noHandLimit' && this.staticLive(x.st, a, x.holder || x.src));
    if (!noLimit && P.hand.length > CONSTANTS.handLimit) {
      const n = P.hand.length - CONSTANTS.handLimit;
      const pick = yield* this.ask(a, 'discard', `Discard ${n} card${n > 1 ? 's' : ''} (hand limit ${CONSTANTS.handLimit})`, P.hand.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: n, max: n });
      for (const o of pick) this.move(o.iid, 'retired', { cause: 'discard' });
    }
    s.turn++; s.active = this.rival(a);
  }

  mainOptions(a) {
    const P = this.P(a), opts = [], h = this.harmony(a);
    for (const x of P.hand) {
      const d = this.D(x), c = this.cost(x);
      if (c > h) continue;
      if (d.type === 'character') {
        P.slots.forEach((occ, slot) => {
          if (!occ) opts.push({ key: `play:${x}:${slot}`, type: 'play', iid: x, slot, label: `Play ${d.name} to lane ${slot + 1}` });
          else if (this.rules.replace) opts.push({ key: `replace:${x}:${slot}`, type: 'replace', iid: x, slot, label: `Replace ${this.name(occ)} with ${d.name}` });
        });
      } else if (d.type === 'event') {
        const ev = this.eventProg(x);
        if (ev.req && !this.cond(ev.req, { p: a, src: x })) continue;
        opts.push({ key: `event:${x}`, type: 'event', iid: x, label: `Play ${d.name}` });
      } else if (d.type === 'item') {
        const ip = this.itemProg(x);
        P.slots.forEach((occ, slot) => {
          if (occ && (!ip || !ip.req || this.match(occ, ip.req))) opts.push({ key: `adorn:${x}:${slot}`, type: 'adorn', iid: x, slot, label: `Adorn ${this.name(occ)} with ${d.name}` });
        });
      }
    }
    for (const x of P.slots) {
      if (!x) continue;
      this.abilities(x).forEach((ab, k) => {
        if (ab.trigger === 'activated' && ab.prog && this.canPayCost(x, ab.pay) && !(ab.prog[0] && ab.prog[0].op === 'require' && !this.cond(ab.prog[0].cond, { p: a, src: x }))) opts.push({ key: `act:${x}:${k}`, type: 'act', iid: x, ab: k, label: `Use ${this.name(x)}'s ability${ab.cost && !/^tap$/i.test(ab.cost) ? ` (${ab.cost.toLowerCase()})` : ''}` });
      });
    }
    for (const x of P.slots) {
      if (!x || this.C(x).tapped || !this.C(x).item) continue;
      const ip = this.itemProg(this.C(x).item);
      (ip && ip.grantsActs || []).forEach((ga, k) => {
        if (!ga.prog[0] || ga.prog[0].op !== 'require' || this.cond(ga.prog[0].cond, { p: a, src: x }))
          opts.push({ key: `itemact:${x}:${k}`, type: 'itemact', iid: x, k, label: `Use ${this.name(this.C(x).item)} on ${this.name(x)}${ip.grantsActs.length > 1 ? ' (' + (k + 1) + ')' : ''}` });
      });
    }
    for (const x of P.slots) {
      if (!x || this.C(x).tapped) continue;
      this.C(x).tempActs.forEach((t, k) => opts.push({ key: `temp:${x}:${k}`, type: 'temp', iid: x, k, label: `Use ${this.name(x)}'s Present ability` }));
    }
    for (const x of P.scenes) {
      const d = this.D(x);
      if (this.C(x).faceUp && d.explore) opts.push({ key: `explore:${x}`, type: 'explore', iid: x, label: `Explore with ${d.name}` });
    }
    opts.push({ key: 'end', type: 'end', label: this.s.turn > CONSTANTS.noContactTurns ? 'Go to Contact' : 'End turn' });
    return opts;
  }

  *doMain(a, o) {
    const P = this.P(a), x = o.iid;
    let paid = null;
    if (['play', 'replace', 'event', 'adorn'].includes(o.type)) {
      const used = (this.s.nextCost || []).findIndex(nc => nc.p === a && this.match(x, nc.filter, { p: a }));
      if (used >= 0) { paid = this.cost(x); this.s.nextCost.splice(used, 1); }
    }
    const payFor = id => (paid != null ? paid : this.cost(id));
    if (o.type === 'play' || o.type === 'replace') {
      this.pay(a, payFor(x));
      let replaced = null;
      if (o.type === 'replace') { replaced = P.slots[o.slot]; this.leavePlay(replaced); this.detach(replaced); this.C(replaced).zone = 'retired'; P.retired.push(replaced); this.emit('move', { iid: replaced, from: 'adventure', to: 'retired', owner: a, cause: 'replaced' }); }
      this.move(x, 'adventure', { slot: o.slot, cause: 'play' });
      this.emit('play', { iid: x, player: a, slot: o.slot });
      this.say(`${P.name} plays ${this.name(x)}.`);
      this.queueTrigger(x, replaced ? 'replace' : 'appear', replaced ? { replaced } : {});
      this.fire('enterHand', { iid: x });
      if (replaced) this.fire('replaced', { player: a, iid: x });
    } else if (o.type === 'event') {
      this.pay(a, payFor(x));
      this.detach(x); this.C(x).zone = 'resolving';
      this.emit('play', { iid: x, player: a, event: true });
      this.fire('eventPlayed', { player: a, iid: x });
      this.say(`${P.name} plays ${this.name(x)}.`);
      yield* this.run(this.eventProg(x).prog, { p: a, src: x, text: this.D(x).text, kind: 'event' });
      this.C(x).zone = 'retired'; P.retired.push(x); this.emit('move', { iid: x, from: 'resolving', to: 'retired', owner: a });
    } else if (o.type === 'adorn') {
      this.pay(a, payFor(x));
      const holder = P.slots[o.slot], h = this.C(holder);
      if (h.item) this.move(h.item, 'retired', { cause: 'replacedItem' });
      this.detach(x); this.C(x).zone = 'item'; this.C(x).holder = holder; h.item = x;
      this.emit('adorn', { iid: x, holder, player: a });
      this.say(`${P.name} adorns ${this.name(holder)} with ${this.name(x)}.`);
      const ip = this.itemProg(x);
      if (ip === null) yield* this.run(null, { p: a, src: x, text: this.D(x).text, kind: 'item' });
      else if (ip.onAdorn) yield* this.run(ip.onAdorn, { p: a, src: holder, text: this.D(x).text, kind: 'item' });
      this.fire('adornHand', { iid: holder });
    } else if (o.type === 'act') {
      const ab = this.abilities(x)[o.ab];
      yield* this.payCost(a, x, ab.pay || { tap: true });
      this.emit('activate', { iid: x, player: a });
      yield* this.run(ab.prog, { p: a, src: x, text: ab.text, kind: 'activated' });
    } else if (o.type === 'itemact') {
      const ip = this.itemProg(this.C(x).item);
      this.C(x).tapped = true; this.emit('tap', { iid: x });
      this.emit('activate', { iid: x, player: a });
      const ga = ip.grantsActs[o.k || 0];
      yield* this.run(ga.prog, { p: a, src: x, text: ga.text, kind: 'activated' });
    } else if (o.type === 'temp') {
      const t = this.C(x).tempActs[o.k];
      this.C(x).tapped = true; this.emit('tap', { iid: x });
      yield* this.run(t.prog, { p: a, src: x, text: t.text, kind: 'activated' });
    } else if (o.type === 'explore') {
      this.C(x).faceUp = false; this.emit('flip', { iid: x, faceUp: false });
      yield* this.run(compileEffect(this.D(x).explore), { p: a, src: x, text: this.D(x).explore, kind: 'explore' });
    }
  }

  queueTrigger(iid, trigger, extra = {}) {
    for (const ab of this.abilities(iid)) if (ab.trigger === trigger) this.queue.push({ player: this.C(iid).owner, iid, ab, ...extra });
    for (const t of this.C(iid).tempTrig || []) if (t.trigger === trigger) this.queue.push({ player: this.C(iid).owner, iid, ab: t, ...extra });
    const it = this.C(iid).item;
    if (it) { const ip = this.itemProg(it); if (ip && ip.grantsTrig && ip.grantsTrig.trigger === trigger) this.queue.push({ player: this.C(iid).owner, iid, ab: ip.grantsTrig }); }
  }

  *resolveTriggers() {
    while (this.queue.length) {
      // v1.3: the non-active player's abilities resolve first (501.1.1b); v2.0: the Active Player's do
      const a = this.rules.activeFirst ? this.s.active : this.rival(this.s.active);
      const k = this.queue.findIndex(t => t.player === a);
      const t = this.queue.splice(k >= 0 ? k : 0, 1)[0];
      this.emit('trigger', { iid: t.iid, trigger: t.ab.trigger });
      yield* this.run(t.ab.prog, { p: t.player, src: t.iid, text: t.ab.text, target: t.target, replaced: t.replaced, kind: t.ab.trigger });
    }
  }

  contactRetire(iid) {
    const c = this.C(iid);
    const stProtect = this.abilities(iid).some(ab => ab.trigger === 'passive' && ab.static && ab.static.kind === 'protect' && this.staticLive(ab.static, c.owner, iid));
    if (c.mods.some(m => m.protect) || stProtect) { this.emit('protected', { iid }); this.say(`${this.name(iid)} is protected and stays.`); return; }
    const ip = c.item ? this.itemProg(c.item) : null;
    if (ip && ip.saveHolder) { const it = c.item; this.move(it, 'retired', { cause: 'saved' }); this.emit('protected', { iid }); this.say(`${this.name(it)} retires instead of ${this.name(iid)}.`); if (ip.saveProg) this.queue.push({ player: c.owner, iid, ab: { trigger: 'item', text: this.D(it).text, prog: ip.saveProg } }); return; }
    const owner = c.owner;
    const bouncer = this.P(owner).slots.find(x => x && x !== iid && this.abilities(x).some(ab => ab.trigger === 'passive' && ab.static && ab.static.kind === 'bounceOthers' && this.staticLive(ab.static, owner, x)));
    if (bouncer) { this.move(iid, 'hand', { cause: 'bounced' }); this.queueTrigger(iid, 'farewell'); this.say(`${this.name(bouncer)} sends ${this.name(iid)} back to hand instead.`); return; }
    if (ip && ip.onHolderRetire) this.queue.push({ player: owner, iid, ab: { trigger: 'item', text: this.D(c.item).text, prog: ip.onHolderRetire } });
    this.retire(iid, 'contact');
    this.fire('retireContact', { iid });
    for (const dl of this.s.delayed || []) if (dl.on === 'retireContact' && (dl.side === 'rival' ? owner !== dl.p : owner === dl.p)) this.queue.push({ player: dl.p, iid: dl.src, ab: { trigger: 'delayed', text: '', prog: dl.prog } });
  }

  discardCard(iid) {
    const owner = this.C(iid).owner;
    this.move(iid, 'retired', { cause: 'discard' });
    this.s.lastDiscard = iid;
    this.fire('discard', { player: owner, iid });
  }

  retire(iid, cause = 'effect') {
    if (this.zoneOf(iid) !== 'adventure') return;
    const it = this.C(iid).item, ip = it ? this.itemProg(it) : null;
    if (ip && ip.grantsTrig && ip.grantsTrig.trigger === 'farewell') this.queue.push({ player: this.C(iid).owner, iid, ab: ip.grantsTrig });
    const own = this.C(iid).owner;
    this.move(iid, 'retired', { cause });
    (this.s.retiredThisTurn = this.s.retiredThisTurn || {})[own] = (this.s.retiredThisTurn[own] || 0) + 1;
    this.fire('retired', { iid, player: own });
    this.emit('retire', { iid, cause });
    this.say(`${this.name(iid)} retires.`);
    this.queueTrigger(iid, 'farewell');
  }

  /* ---------- ability costs ---------- */
  costCands(x, pay) {
    const owner = this.C(x).owner, P = this.P(owner);
    return { other: pay.retireOther ? P.slots.filter(y => y && y !== x && this.match(y, pay.retireOther.filter, { p: owner, src: x })) : [] };
  }
  canPayCost(x, pay) {
    if (!pay) return false;
    const c = this.C(x), P = this.P(c.owner);
    if (pay.tap && c.tapped) return false;
    if (pay.discard && P.hand.length < pay.discard) return false;
    if (pay.removeTreat && !c.treat) return false;
    if (pay.plans && P.plans.filter(Boolean).length < pay.plans) return false;
    if (pay.retireOther && this.costCands(x, pay).other.length < pay.retireOther.n) return false;
    return true;
  }
  *payCost(p, x, pay) {
    const P = this.P(p);
    if (pay.tap) { this.C(x).tapped = true; this.emit('tap', { iid: x }); }
    if (pay.discard) {
      const pick = yield* this.ask(p, 'discard', `Discard ${pay.discard} card${pay.discard > 1 ? 's' : ''} to use ${this.name(x)}`, P.hand.map(y => ({ key: y, iid: y, label: this.name(y) })), { multi: true, min: pay.discard, max: pay.discard, src: x });
      for (const o of pick) this.discardCard(o.iid);
    }
    if (pay.plans) {
      const pick = yield* this.ask(p, 'target', `Move ${pay.plans} of your Plans to the Retirement Area`, P.plans.filter(Boolean).map(y => ({ key: y, iid: y, label: 'Plan' })), { multi: true, min: pay.plans, max: pay.plans, src: x });
      for (const o of pick) this.move(o.iid, 'retired', { cause: 'cost' });
    }
    if (pay.retireOther) {
      const cands = this.costCands(x, pay).other;
      const pick = yield* this.ask(p, 'target', `Retire ${pay.retireOther.n} Character${pay.retireOther.n > 1 ? 's' : ''} to use ${this.name(x)}`, cands.map(y => ({ key: y, iid: y, label: this.name(y) })), { multi: true, min: pay.retireOther.n, max: pay.retireOther.n, src: x });
      for (const o of pick) this.retire(o.iid, 'cost');
    }
    if (pay.removeTreat) this.removeTreat(x);
    if (pay.retireSelf) this.retire(x, 'cost');
  }

  /* ---------- Contact Phase ---------- */
  *leapWindow(r) {
    while (true) {
      const opts = this.P(r).hand.filter(x => this.D(x).type === 'character' && this.hasTrigger(x, 'leap') && this.cost(x) <= this.harmony(r))
        .flatMap(x => this.P(r).slots.map((occ, slot) => (!occ ? { key: `play:${x}:${slot}`, type: 'play', iid: x, slot, label: `Leap ${this.name(x)} into lane ${slot + 1}` } : null)).filter(Boolean));
      if (!opts.length) return;
      opts.push({ key: 'done', type: 'end', label: 'Done' });
      const o = yield* this.ask(r, 'leap', 'Play a Leap character?', opts);
      if (o.type === 'end') return;
      yield* this.doMain(r, o);
      yield* this.resolveTriggers();
    }
  }

  *boostStep(i, mine) {
    while (true) {
      const opts = this.P(i).scenes.filter(x => this.C(x).faceUp && this.D(x).boost && this.C(x).noBoostTurn !== this.s.turn && this.boostApplies(x, mine, i)).map(x => ({ key: `boost:${x}`, iid: x, label: `Flip ${this.name(x)}`, text: this.D(x).boost }));
      if (!opts.length) return;
      opts.push({ key: 'done', label: 'No more boosts' });
      const o = yield* this.ask(i, 'boost', 'Inspiration Boost', opts, { contactChar: mine });
      if (o.key === 'done') return;
      this.C(o.iid).faceUp = false; this.emit('flip', { iid: o.iid, faceUp: false, cause: 'boost' });
      yield* this.run(this.boostProg(o.iid), { p: i, src: o.iid, contactChar: mine, text: this.D(o.iid).boost, kind: 'boost' });
      // anything the boost set off (Applejack's "when a Treat is put on this Character") resolves now, before the contact is decided
      yield* this.resolveTriggers();
    }
  }

  *contactLane(L) {
    const a = this.s.active, r = this.rival(a);
    const A = this.P(a).slots[L], B = this.P(r).slots[L];
    this.emit('lane', { lane: L });
    if (!A) { this.emit('skip', { lane: L }); return; }
    if (B) {
      this.s.contact = { lane: L, a: A, b: B };
      this.emit('contact', { lane: L, a: A, b: B });
      yield* this.boostStep(a, A);
      yield* this.boostStep(r, B);
      const ia = this.insp(A), ib = this.insp(B);
      this.emit('contactResult', { lane: L, a: A, b: B, ia, ib });
      this.say(`${this.name(A)} (${ia}) meets ${this.name(B)} (${ib}).`);
      const lose = ia > ib ? [B] : ib > ia ? [A] : [A, B];
      for (const x of lose) this.contactRetire(x);
      if (this.rules.triumph && lose.length === 1) { const w = lose[0] === A ? B : A; if (this.zoneOf(w) === 'adventure') this.queueTrigger(w, 'triumph'); }
      yield* this.resolveTriggers();
      for (const c of Object.values(this.s.cards)) c.mods = c.mods.filter(m => m.until !== 'contact');
      this.s.contact = null;
      return;
    }
    // Take Action
    const me = this.P(a), them = this.P(r), next = me.stage + 1;
    const blocked = them.plans[next] != null, anyPlan = them.plans.some(Boolean);
    const opts = [];
    if (!blocked && next <= 3 && this.C(A).noPromote !== this.s.turn) opts.push({ key: 'promote', label: `Promote your story to stage ${STAGE[next]}` });
    if (anyPlan) opts.push({ key: 'intervene', label: blocked ? `Intervene the Plan (stage ${STAGE[next]} is blocked)` : 'Intervene the Plan' });
    if (!opts.length) return;
    const o = opts.length === 1 ? opts[0] : yield* this.ask(a, 'action', `Lane ${L + 1} is open`, opts, { lane: L });
    if (o.key === 'promote') { yield* this.promote(a); this.queueTrigger(A, 'promote'); }
    else { yield* this.intervene(a, r); this.queueTrigger(A, 'intervene'); }
    yield* this.resolveTriggers();
  }

  *promote(i) {
    const p = this.P(i);
    p.stage++;
    this.emit('promote', { player: i, stage: p.stage });
    this.say(`${p.name} promotes their story to stage ${STAGE[p.stage]}.`);
    if (p.stage >= 3) throw new GameOver(i, p.name === 'You' ? 'You completed your story' : `${p.name} completed their story`);
    yield* this.run(this.storyProg(p.story[p.stage]), { p: i, src: p.story[p.stage], text: this.D(p.story[p.stage]).story, kind: 'story' });
  }

  *intervene(a, r) {
    const them = this.P(r), k = them.plans.findIndex(Boolean);
    if (k < 0) return;
    const x = them.plans[k];
    them.plans[k] = null;
    this.C(x).faceUp = true;
    this.emit('reveal', { iid: x, player: r, stage: k });
    this.say(`${this.P(a).name} intervenes: ${them.name} reveals ${this.name(x)}.`);
    yield* this.removePlan(x, r);
  }

  *removePlan(x, r) {
    this.fire('planRemoved', { player: r });
    const blocked = Object.values(this.s.flags || {}).some(f => f.noPreplan && f.p !== r);
    const pre = blocked ? null : this.abilities(x).find(ab => ab.trigger === 'preplan');
    if (pre) {
      const RP = this.P(r);
      const ctx = { p: r, src: x, text: pre.text, kind: 'preplan', preplan: x, enlight: !!this.rules.enlightenment && !RP.plans.some(Boolean) && !RP.preplanUsed };
      if (this.rules.preplanMustResolve || this.canDo(pre.prog, ctx)) {
        this.emit('trigger', { iid: x, trigger: 'preplan' });
        this.C(x).zone = 'resolving';
        this.fire('preplan', { player: r, iid: x });
        yield* this.run(pre.prog, ctx);
        RP.preplanUsed = true;
        if (this.C(x).zone === 'resolving') { this.C(x).zone = 'retired'; this.P(r).retired.push(x); this.emit('move', { iid: x, from: 'plan', to: 'retired', owner: r }); }
        yield* this.resolveTriggers();
        return;
      }
    }
    this.C(x).zone = 'hand'; this.P(r).hand.push(x); this.emit('move', { iid: x, from: 'plan', to: 'hand', owner: r });
  }

  pinned(iid) { return this.C(iid).mods.some(m => m.pin); }

  /* ---------- running card programs ---------- */
  canDo(prog, ctx) {
    if (!prog) return false;
    return prog.some(st => {
      if (st.op === 'choose') return this.find(st.filter, st.side, st.zone, ctx).length > 0;
      if (st.op === 'draw') return this.P(ctx.p).main.length > 0;
      if (st.op === 'selfToAdventure') return this.P(ctx.p).slots.includes(null);
      if (st.op === 'require') return this.cond(st.cond, ctx) && this.canDo(st.then, ctx);
      if (st.op === 'if') return this.cond(st.cond, ctx) && this.canDo(st.then, ctx);
      if (st.op === 'enlighten') return !!ctx.enlight && this.canDo(st.then, ctx);
      if (st.op === 'clearLast') return false;
      return true;
    });
  }

  *run(prog, ctx) {
    const prev = this.curSrc;
    this.curSrc = ctx.src;
    this.emit('ability', { src: ctx.src, kind: ctx.kind || null, text: ctx.text || '', player: ctx.p, contactChar: ctx.contactChar, present: ctx.present });
    try { yield* this.runInner(prog, ctx); } finally { this.curSrc = prev; }
  }
  *runInner(prog, ctx) {
    if (prog == null) {
      this.emit('unscripted', { iid: ctx.src, text: ctx.text });
      this.say(`(${this.name(ctx.src)}: this effect isn't scripted yet, so it was skipped.)`);
      return;
    }
    for (const st of prog) yield* this.step(st, ctx);
  }

  *step(st, ctx) {
    const p = ctx.p, P = this.P(p);
    switch (st.op) {
      case 'draw': { const n = st.per ? st.n * this.find(st.per.filter, st.per.side, st.per.zone, ctx).length : st.n; for (let k = 0; k < n; k++) this.draw(st.who === 'rival' ? this.rival(p) : p); break; }
      case 'discard': {
        const pool = st.filter ? P.hand.filter(x => this.match(x, st.filter, ctx)) : P.hand;
        const n = Math.min(st.n, pool.length);
        const pick = yield* this.ask(p, 'discard', `Discard ${n} card${n > 1 ? 's' : ''}`, pool.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: n, max: n, src: ctx.src });
        for (const o of pick) this.discardCard(o.iid);
        break;
      }
      case 'addScene': {
        const Q = st.who === 'rival' ? this.P(this.rival(p)) : P;
        for (let k = 0; k < st.n; k++) if (Q.sceneDeck.length) { const x = Q.sceneDeck.pop(); this.move(x, 'scenes', { faceUp: st.faceUp !== false, cause: 'addScene' }); if (st.tapped) { this.C(x).tapped = true; this.emit('tap', { iid: x }); } }
        break;
      }
      case 'win': throw new GameOver(p, `${P.name} won with ${this.name(ctx.src)}`);
      case 'selfBuff': if (this.zoneOf(ctx.src) === 'adventure') this.addMod(ctx.src, st.per ? st.n * this.find(st.per.filter, st.per.side, st.per.zone, ctx).length : st.n, st.until, ctx.src); break;
      case 'targetBuff': if (ctx.target && this.zoneOf(ctx.target) === 'adventure') this.addMod(ctx.target, st.n, st.until, ctx.src); break;
      case 'instead': if (this.cond(st.cond, ctx)) { for (const s2 of st.then) yield* this.step(s2, ctx); } else for (const s2 of st.else) yield* this.step(s2, ctx); break;
      case 'selfToAdventure': {
        const free = P.slots.map((o, k) => (o ? null : k)).filter(k => k != null);
        if (!free.length) { this.say('No empty lane.'); break; }
        let slot = free[0];
        if (free.length > 1) { const o = yield* this.ask(p, 'lane', `Choose a lane for ${this.name(ctx.src)}`, free.map(k => ({ key: 'lane' + k, slot: k, label: `Lane ${k + 1}` }))); slot = o.slot; }
        this.C(ctx.src).zone = 'none'; this.move(ctx.src, 'adventure', { slot, cause: 'effect' }); this.queueTrigger(ctx.src, 'appear');
        break;
      }
      case 'selfToPlan': if (this.zoneOf(ctx.src) === 'adventure') this.placePlan(ctx.src, p); break;
      case 'deckToPlan': if (P.main.length) this.placePlan(P.main[P.main.length - 1], p); break;
      case 'handToPlan': {
        if (!P.hand.length) break;
        const n = Math.min(st.n, P.hand.length);
        const pick = yield* this.ask(p, 'target', `Choose ${n} card${n > 1 ? 's' : ''} from your hand to become a Plan`, P.hand.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: n, max: n, src: ctx.src });
        for (const o of pick) this.placePlan(o.iid, p);
        break;
      }
      case 'lookPlans': {
        const Q = this.P(st.side === 'rival' ? this.rival(p) : p), ps = Q.plans.filter(Boolean); if (!ps.length) break;
        if (!st.reorder || ps.length < 2) { yield* this.ask(p, 'look', 'Looking at Plans', [{ key: 'ok', label: 'Done' }], { show: ps, src: ctx.src }); break; }
        // "return them in any order": switch two at a time until done
        for (let guard = 0; guard < 8; guard++) {
          const now = Q.plans.filter(Boolean);
          const o = yield* this.ask(p, 'choice', 'Your Plans, stage I first. Rearrange them?', [{ key: 'done', label: 'Keep this order' }, { key: 'switch', label: 'Switch two Plans' }], { show: now, src: ctx.src, private: true });
          if (o.key !== 'switch') break;
          const ks = Q.plans.map((x, k) => (x ? k : -1)).filter(k => k >= 0);
          const pick = yield* this.ask(p, 'target', 'Choose 2 Plans to switch', ks.map(k => ({ key: 'plan' + k, iid: Q.plans[k], k, label: `Stage ${STAGE[k]}: ${this.name(Q.plans[k])}` })), { multi: true, min: 2, max: 2, src: ctx.src, private: true });
          if (pick.length === 2) { const [a1, b1] = pick.map(x => x.k); [Q.plans[a1], Q.plans[b1]] = [Q.plans[b1], Q.plans[a1]]; this.emit('planSwap', { player: p }); }
        }
        break;
      }
      case 'randomDiscard': { const Q = this.P(this.rival(p)); for (let k = 0; k < st.n && Q.hand.length; k++) { const x = Q.hand[this.rng.int(Q.hand.length)]; this.move(x, 'retired', { cause: 'randomDiscard' }); this.say(`${Q.name} discards ${this.name(x)} at random.`); } break; }
      case 'moveSelf': yield* this.apply(ctx.src, { act: 'moveSlot' }, ctx); break;
      case 'targetMove': if (ctx.target && this.zoneOf(ctx.target) === 'adventure' && P.slots.includes(null)) { const o = yield* this.ask(p, 'choice', `Move ${this.name(ctx.target)} to an empty lane?`, [{ key: 'yes', label: 'Move it' }, { key: 'no', label: 'Stay' }]); if (o.key === 'yes') yield* this.apply(ctx.target, { act: 'moveSlot' }, ctx); } break;
      case 'optDiscard': {
        const cands = P.hand.filter(x => this.match(x, st.filter, ctx));
        if (!cands.length) break;
        const pick = yield* this.ask(p, 'target', `You may discard ${st.n} to use ${this.name(ctx.src)}'s effect`, cands.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 0, max: Math.min(st.n, cands.length), src: ctx.src, auto: false, effect: { acts: [{ act: 'discard' }] } });
        if (pick.length) { for (const o of pick) this.discardCard(o.iid); for (const s2 of st.then) yield* this.step(s2, ctx); }
        break;
      }
      case 'modal': {
        const o = yield* this.ask(p, 'choice', `${this.name(ctx.src)}: choose 1`, st.modes.map((m, k) => ({ key: 'mode' + k, k, label: m.name, text: m.text })), { src: ctx.src });
        for (const s2 of st.modes[o.k].prog) yield* this.step(s2, ctx);
        break;
      }
      case 'handToBottom': {
        if (!P.hand.length) break;
        const n = Math.min(st.n, P.hand.length);
        const pick = yield* this.ask(p, 'target', `Put ${n} card${n > 1 ? 's' : ''} on the bottom of your deck`, P.hand.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: n, max: n, src: ctx.src });
        for (const o of pick) this.move(o.iid, 'bottom', { cause: 'effect' });
        break;
      }
      case 'discardAll': for (const x of [...P.hand]) this.discardCard(x); break;
      case 'discardUpTo': {
        if (!P.hand.length) break;
        const pick = yield* this.ask(p, 'discard', `Discard up to ${st.n} (draw ${st.drawPer} for each)`, P.hand.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 0, max: Math.min(st.n, P.hand.length), src: ctx.src, auto: false });
        for (const o of pick) this.discardCard(o.iid);
        for (let k = 0; k < pick.length * st.drawPer; k++) this.draw(p);
        break;
      }
      case 'drawToMatch': { const want = this.P(this.rival(p)).hand.length; while (P.hand.length < want) this.draw(p); break; }
      case 'drawCostOfLast': { const x = ctx.last; const n = x ? (this.D(x).cost || 0) : 0; for (let k = 0; k < n; k++) this.draw(p); break; }
      case 'massProtect': for (const x of this.find({ type: 'character' }, st.side, 'adventure', ctx)) yield* this.apply(x, { act: 'protect', until: 'turn' }, ctx); break;
      case 'swapPair': {
        const Q = this.P(st.side === 'rival' ? this.rival(p) : p), cs = Q.slots.filter(x => x && !this.pinned(x) && (!st.filter || this.match(x, st.filter, ctx)));
        if (cs.length < 2) break;
        const pick = yield* this.ask(p, 'target', 'Choose 2 Characters to switch', cs.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: st.optional || st.upTo ? 0 : 2, max: 2, src: ctx.src, auto: !(st.optional || st.upTo) });
        if (pick.length !== 2) break;
        ctx.last = pick[0].iid;
        const [a1, b1] = pick.map(o => Q.slots.indexOf(o.iid)); [Q.slots[a1], Q.slots[b1]] = [Q.slots[b1], Q.slots[a1]];
        for (const o of pick) { this.emit('move', { iid: o.iid, from: 'adventure', to: 'adventure', owner: Q.i }); this.fire('moved', { iid: o.iid }); }
        break;
      }
      case 'rivalMayDraw': {
        const r2 = this.rival(p);
        if (!this.P(r2).main.length) break;
        const o = yield* this.ask(r2, 'choice', `Draw 1 card? (${P.name} will draw 1 more if you do)`, [{ key: 'yes', label: 'Draw' }, { key: 'no', label: 'No thanks' }]);
        if (o.key === 'yes') { this.draw(r2); this.draw(p); }
        break;
      }
      case 'retireOwnItem': { const it = this.C(ctx.src).item; if (it) { ctx.last = it; this.move(it, 'retired', { cause: 'effect' }); } break; }
      case 'nextCost': (this.s.nextCost = this.s.nextCost || []).push({ p, filter: st.filter, n: st.n }); this.say('The next matching card costs less this turn.'); break;
      case 'flag': (this.s.flags = this.s.flags || {})[ctx.src] = { p, [st.flag]: true }; break;
      case 'massToken': for (const x of this.find(st.filter, st.side, 'adventure', ctx)) { if (st.token === 'treat') this.addTreat(x); else this.addPresent(x, st.kind); } break;
      case 'contactToken': if (ctx.contactChar && this.match(ctx.contactChar, st.filter, ctx)) { if (st.token === 'treat') this.addTreat(ctx.contactChar); else this.addPresent(ctx.contactChar, st.kind); } break;
      case 'targetToken': if (ctx.target) { if (st.token === 'treat') this.addTreat(ctx.target); else this.addPresent(ctx.target, st.kind); } break;
      case 'unwrapOn': { /* on a Scene or Event, "this Character" is the one just chosen */ const h = st.who === 'self' && this.zoneOf(ctx.src) === 'adventure' ? ctx.src : ctx.last; if (h && this.zoneOf(h) === 'adventure') yield* this.apply(h, { act: 'unwrap' }, ctx); break; }
      case 'movePresent': {
        const kinds = this.C(ctx.src).lastPresents || this.C(ctx.src).presents.slice(); if (!kinds.length) break;
        const cands = P.slots.filter(x => x && x !== ctx.src); if (!cands.length) break;
        const pick = yield* this.ask(p, 'target', 'Move the Present to which Character?', cands.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 1, max: 1, src: ctx.src });
        for (const k of kinds) this.addPresent(pick[0].iid, k);
        break;
      }
      case 'revealScene': {
        const top = P.sceneDeck.splice(Math.max(0, P.sceneDeck.length - st.n)).reverse();
        top.forEach(x => (this.C(x).zone = 'revealed')); this.emit('revealTop', { player: p, iids: top });
        const ok = top.filter(x => this.match(x, st.filter, ctx));
        const n = Math.min(st.pick, ok.length);
        const pick = ok.length ? yield* this.ask(p, 'target', `Choose ${n} Scene`, ok.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: n, max: n, src: ctx.src, revealed: top, auto: false }) : [];
        if (!ok.length && top.length) yield* this.ask(p, 'look', 'None of these can be chosen', [{ key: 'ok', label: 'OK' }], { show: top, src: ctx.src });
        const chosen = new Set(pick.map(o => o.iid));
        for (const x of top) {
          if (chosen.has(x)) { this.C(x).zone = 'none'; this.move(x, 'scenes', { faceUp: true, cause: 'addScene' }); if (st.tapped) { this.C(x).tapped = true; this.emit('tap', { iid: x }); } }
          else { this.C(x).zone = 'sceneDeck'; P.sceneDeck.unshift(x); this.emit('move', { iid: x, from: 'revealed', to: 'sceneDeck', owner: p }); }
        }
        break;
      }
      case 'untapSelf': if (this.C(ctx.src).tapped) { this.C(ctx.src).tapped = false; this.emit('untap', { iid: ctx.src }); } break;
      case 'if': if (this.cond(st.cond, ctx)) for (const s2 of st.then) yield* this.step(s2, ctx); break;
      case 'require': if (this.cond(st.cond, ctx)) for (const s2 of st.then) yield* this.step(s2, ctx); else this.say('Its condition is not met.'); break;
      case 'mill': for (let k = 0; k < st.n && P.main.length; k++) this.move(P.main[P.main.length - 1], 'retired', { cause: 'mill' }); break;
      case 'delayed': (this.s.delayed = this.s.delayed || []).push({ ...st, p, src: ctx.src }); break;
      case 'massRetire': for (const x of this.find(st.filter, st.side, 'adventure', ctx)) this.retire(x); break;
      case 'revealIf': {
        const x = P.main[P.main.length - 1]; if (!x) break;
        this.emit('revealTop', { player: p, iids: [x], peek: true }); this.say(`${P.name} reveals ${this.name(x)}.`);
        if (this.match(x, st.filter, ctx)) for (const s2 of st.then) yield* this.step(s2, ctx);
        break;
      }
      case 'topOrBottom': {
        const pile = st.scene ? P.sceneDeck : P.main;
        const x = pile[pile.length - 1]; if (!x) break;
        if (!st.private) { this.emit('revealTop', { player: p, iids: [x], peek: true }); this.say(`${P.name} reveals ${this.name(x)}.`); }
        const o = yield* this.ask(p, 'choice', `Put ${this.name(x)} on top or bottom of your ${st.scene ? 'scene deck' : 'deck'}?`, [{ key: 'top', label: 'Keep on top' }, { key: 'bottom', label: 'Put on the bottom' }], { src: ctx.src, show: x });
        if (o.key === 'bottom') { pile.pop(); pile.unshift(x); this.emit('move', { iid: x, from: 'deck', to: 'deck', owner: p }); }
        break;
      }
      case 'massBuff': for (const x of this.find(st.filter, st.side, 'adventure', ctx)) this.addMod(x, st.n, st.until, ctx.src); break;
      case 'contactBuff': if (ctx.contactChar && this.match(ctx.contactChar, st.filter, ctx)) this.addMod(ctx.contactChar, st.n, st.until, ctx.src); break;
      case 'choose': {
        if (st.side === 'each') {
          for (const i of [p, this.rival(p)]) {
            const cs = this.find(st.filter, i === p ? 'self' : 'rival', st.zone, ctx); if (!cs.length) continue;
            const n = Math.min(st.n, cs.length);
            const pick = yield* this.ask(p, 'target', this.targetTitle(st) + (i === p ? ' (yours)' : " (rival's)"), cs.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: st.upTo ? 0 : n, max: n, src: ctx.src, effect: st });
            for (const o of pick) { ctx.last = o.iid; for (const act of st.acts) yield* this.apply(o.iid, act, ctx); }
          }
          break;
        }
        const cands = this.find(st.filter, st.side, st.zone, ctx);
        if (!cands.length) { this.say('No valid targets.'); break; }
        const n = Math.min(st.n, cands.length);
        const pick = yield* this.ask(p, 'target', this.targetTitle(st), cands.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: st.upTo ? 0 : n, max: n, src: ctx.src, effect: st });
        for (const o of pick) { ctx.last = o.iid; for (const act of st.acts) yield* this.apply(o.iid, act, ctx); }
        break;
      }
      case 'reveal': {
        const top = P.main.splice(Math.max(0, P.main.length - st.n)).reverse();
        top.forEach(x => (this.C(x).zone = 'revealed'));
        this.emit('revealTop', { player: p, iids: top });
        let pick = [];
        if (st.picks) {
          for (const pk of st.picks) {
            const ok = top.filter(x => this.match(x, pk.filter, ctx) && !pick.some(o => o.iid === x));
            if (ok.length) pick = pick.concat(yield* this.ask(p, 'target', `Choose up to ${pk.n} to add to your hand`, ok.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 0, max: Math.min(pk.n, ok.length), src: ctx.src, revealed: top, auto: false }));
          }
        } else {
          const ok = top.filter(x => this.match(x, st.filter, ctx));
          const verb = st.dest === 'adventure' ? 'to put into play' : st.dest === 'plan' ? 'to make a Plan' : 'to add to your hand';
          pick = ok.length ? yield* this.ask(p, 'target', `Choose ${st.upTo === false ? '' : 'up to '}${st.pick} ${verb}`, ok.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: st.upTo === false ? Math.min(st.pick, ok.length) : 0, max: Math.min(st.pick, ok.length), src: ctx.src, revealed: top, auto: false }) : [];
        }
        // nothing could be chosen: still let the player see what was revealed before the cards go
        if (!pick.length && !top.some(x => (st.picks || [{ filter: st.filter }]).some(pk => this.match(x, pk.filter, ctx))))
          yield* this.ask(p, 'look', top.length > 1 ? 'None of these can be chosen' : "This card can't be chosen", [{ key: 'ok', label: 'OK' }], { show: top, src: ctx.src });
        const chosen = new Set(pick.map(o => o.iid));
        if (st.rest === 'top') {
          // back on top in any order: the player picks the new top card, then the next, and so on
          let left = top.filter(y => !chosen.has(y)); const order = [];
          while (left.length > 1) {
            const o = yield* this.ask(p, 'target', order.length ? 'Choose the next card down' : 'Choose the card to put on top of your deck', left.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 1, max: 1, src: ctx.src, revealed: left, private: true });
            order.push(o[0].iid); left = left.filter(x => x !== o[0].iid);
          }
          order.push(...left);
          for (const x of order.slice().reverse()) { this.C(x).zone = 'main'; P.main.push(x); this.emit('move', { iid: x, from: 'revealed', to: 'main', owner: p }); }
        }
        for (const x of top) {
          if (st.rest === 'top' && !chosen.has(x)) continue;
          if (chosen.has(x) && st.dest === 'plan') { this.C(x).zone = 'none'; if (!this.placePlan(x, p)) { this.C(x).zone = 'main'; P.main.unshift(x); } }
          else if (chosen.has(x) && st.dest === 'adventure') { this.C(x).zone = 'none'; yield* this.apply(x, { act: 'toAdventure' }, ctx); if (this.C(x).zone === 'none') { this.C(x).zone = 'retired'; P.retired.push(x); } }
          else if (chosen.has(x)) { this.C(x).zone = 'hand'; P.hand.push(x); this.emit('move', { iid: x, from: 'revealed', to: 'hand', owner: p }); }
          else if (st.rest === 'retired') { this.C(x).zone = 'retired'; P.retired.push(x); this.emit('move', { iid: x, from: 'revealed', to: 'retired', owner: p }); }
          else { this.C(x).zone = 'main'; P.main.unshift(x); this.emit('move', { iid: x, from: 'revealed', to: 'main', owner: p }); }
        }
        break;
      }
      case 'clearLast': ctx.last = null; break;
      case 'enlighten': if (ctx.enlight) { this.emit('trigger', { iid: ctx.src, trigger: 'enlightenment' }); this.say(`Enlightenment: ${this.name(ctx.src)} was ${P.name}'s only Plan and first Pre-plan.`); for (const s2 of st.then) yield* this.step(s2, ctx); } break;
      case 'lastAct': if (ctx.last) yield* this.apply(ctx.last, st.act, ctx); break;
      case 'selfAct': yield* this.apply(ctx.src, st.act, ctx); break;
      case 'swapPlans': {
        const ks = P.plans.map((x, k) => (x ? k : -1)).filter(k => k >= 0); if (ks.length < 2) break;
        const pick = yield* this.ask(p, 'target', `Look at ${st.n} of your Plans`, ks.map(k => ({ key: 'plan' + k, iid: P.plans[k], k, label: `Stage ${STAGE[k]}` })), { multi: true, min: Math.min(st.n, ks.length), max: Math.min(st.n, ks.length), src: ctx.src, private: true });
        const o = yield* this.ask(p, 'choice', 'Switch these Plans?', [{ key: 'swap', label: 'Switch them' }, { key: 'keep', label: 'Leave them' }], { show: pick.map(x => x.iid), src: ctx.src, private: true });
        if (o.key === 'swap' && pick.length === 2) { const [a1, b1] = pick.map(x => x.k); [P.plans[a1], P.plans[b1]] = [P.plans[b1], P.plans[a1]]; this.emit('planSwap', { player: p }); this.say(`${P.name} rearranges two Plans.`); }
        break;
      }
      case 'peekPlan': {
        const ks = P.plans.map((x, k) => (x ? k : -1)).filter(k => k >= 0); if (!ks.length) break;
        const o = yield* this.ask(p, 'target', 'Choose 1 of your Plans to reveal', ks.map(k => ({ key: 'plan' + k, iid: P.plans[k], k, label: `Stage ${STAGE[k]}` })), { multi: true, min: 1, max: 1, src: ctx.src });
        const x = P.plans[o[0].k];
        this.emit('revealTop', { player: p, iids: [x], peek: true }); this.say(`${P.name} reveals the Plan ${this.name(x)}, then puts it back.`);
        if (st.n && this.abilities(x).some(ab => ab.trigger === 'preplan') && this.zoneOf(ctx.src) === 'adventure') this.addMod(ctx.src, st.n, 'turn', ctx.src);
        break;
      }
      case 'sameNameRetire': {
        const mine = P.slots.filter(Boolean), theirs = this.P(this.rival(p)).slots.filter(Boolean);
        if (!mine.length || !theirs.length) break;
        const a1 = yield* this.ask(p, 'target', 'Choose 1 of your Characters', mine.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 1, max: 1, src: ctx.src });
        const b1 = yield* this.ask(p, 'target', "Choose 1 of Rival's Characters", theirs.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 1, max: 1, src: ctx.src, effect: { acts: [{ act: 'retire' }] } });
        if (this.D(a1[0].iid).name === this.D(b1[0].iid).name) this.retire(b1[0].iid); else this.say('They have different names: nothing happens.');
        break;
      }
      case 'chooseSameInsp': {
        const cs = P.slots.filter(Boolean), by = {};
        for (const x of cs) (by[this.insp(x)] = by[this.insp(x)] || []).push(x);
        const ok = cs.filter(x => by[this.insp(x)].length >= 2); if (!ok.length) { this.say('No two Characters share an Inspiration.'); break; }
        const a1 = yield* this.ask(p, 'target', 'Choose the first Character', ok.map(x => ({ key: x, iid: x, label: `${this.name(x)} (${this.insp(x)})` })), { multi: true, min: 1, max: 1, src: ctx.src });
        const v = this.insp(a1[0].iid), rest = ok.filter(x => x !== a1[0].iid && this.insp(x) === v);
        const b1 = yield* this.ask(p, 'target', 'Choose the second Character', rest.map(x => ({ key: x, iid: x, label: `${this.name(x)} (${this.insp(x)})` })), { multi: true, min: 1, max: 1, src: ctx.src });
        for (const x of [a1[0].iid, b1[0].iid]) this.addMod(x, st.n, 'turn', ctx.src);
        break;
      }
      case 'moveItem': {
        const Q = this.P(st.side === 'rival' ? this.rival(p) : p);
        const items = Q.slots.filter(x => x && this.C(x).item).map(x => this.C(x).item); if (!items.length) break;
        const o = yield* this.ask(p, 'target', 'Choose an Item to move', items.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 1, max: 1, src: ctx.src });
        const it = o[0].iid, from = this.C(it).holder, ip = this.itemProg(it);
        const dest = Q.slots.filter(x => x && x !== from && !this.C(x).item && (!ip || !ip.req || this.match(x, ip.req)));
        if (!dest.length) { this.say('No other Character can take it.'); break; }
        const d1 = yield* this.ask(p, 'target', `Move ${this.name(it)} to…`, dest.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 1, max: 1, src: ctx.src });
        this.C(from).item = null; this.C(it).holder = d1[0].iid; this.C(d1[0].iid).item = it;
        this.emit('adorn', { iid: it, holder: d1[0].iid, player: Q.i }); this.say(`${this.name(it)} moves to ${this.name(d1[0].iid)}.`);
        break;
      }
      case 'revealHand': {
        if (!P.hand.length) break;
        const max = Math.min(st.n, P.hand.length);
        const pick = yield* this.ask(p, 'target', `Reveal up to ${max} cards from your hand`, P.hand.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 0, max, src: ctx.src, auto: false });
        const shown = pick.map(o => o.iid); if (!shown.length) break;
        this.emit('revealTop', { player: p, iids: shown, peek: true }); this.say(`${P.name} reveals ${shown.map(x => this.name(x)).join(', ')}.`);
        if (st.count) { const k = shown.filter(x => this.match(x, st.count, ctx)).length; for (const s2 of st.then) if (s2.perRevealed) { for (const x of this.find(s2.filter, s2.side, 'adventure', ctx)) this.addMod(x, s2.n * k, s2.until, ctx.src); } else yield* this.step(s2, ctx); }
        else if (st.distinct) { const chars = shown.filter(x => this.D(x).type === 'character'); if (chars.length >= st.need && new Set(chars.map(x => this.D(x).name)).size >= st.need) for (const s2 of st.then) yield* this.step(s2, ctx); }
        break;
      }
      case 'revealHandSameName': {
        const chars = P.hand.filter(x => this.D(x).type === 'character' && P.retired.some(y => this.D(y).name === this.D(x).name)); if (!chars.length) break;
        const o = yield* this.ask(p, 'target', 'You may reveal 1 Character from your hand', chars.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 0, max: 1, src: ctx.src, auto: false });
        if (!o.length) break;
        const nm = this.D(o[0].iid).name; this.emit('revealTop', { player: p, iids: [o[0].iid], peek: true });
        const cands = P.retired.filter(y => this.D(y).type === 'character' && this.D(y).name === nm);
        const g = yield* this.ask(p, 'target', `Add a ${nm} from your Retirement Area to hand`, cands.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 1, max: 1, src: ctx.src });
        yield* this.apply(g[0].iid, { act: 'toHand' }, ctx);
        break;
      }
      case 'peekRandom': {
        const Q = this.P(this.rival(p)); if (!Q.hand.length) break;
        const x = Q.hand[this.rng.int(Q.hand.length)]; ctx.peeked = x;
        yield* this.ask(p, 'look', `A random card from ${Q.name}'s hand`, [{ key: 'ok', label: 'Done' }], { show: x, src: ctx.src, private: true });
        break;
      }
      case 'rivalReveal': {
        const r2 = this.rival(p), Q = this.P(r2); if (!Q.hand.length) break;
        const o = yield* this.ask(r2, 'target', 'Reveal 1 card from your hand', Q.hand.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 1, max: 1, src: ctx.src });
        ctx.peeked = o[0].iid; this.emit('revealTop', { player: r2, iids: [ctx.peeked], peek: true }); this.say(`${Q.name} reveals ${this.name(ctx.peeked)}.`);
        break;
      }
      case 'eachHandToBottom': for (const i of [p, this.rival(p)]) {
        const Q = this.P(i); if (!Q.hand.length) continue;
        const o = yield* this.ask(i, 'target', `Put ${st.n} card on the bottom of your deck`, Q.hand.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: Math.min(st.n, Q.hand.length), max: Math.min(st.n, Q.hand.length), src: ctx.src });
        for (const x of o) this.move(x.iid, 'bottom', { cause: 'effect' });
      } break;
      case 'adornFromPlan': {
        const x = ctx.src, cs = P.slots.filter(y => y && (!this.itemProg(x) || !this.itemProg(x).req || this.match(y, this.itemProg(x).req)));
        if (!cs.length || this.D(x).type !== 'item') break;
        const o = yield* this.ask(p, 'target', `Adorn which Character with ${this.name(x)}?`, cs.map(y => ({ key: y, iid: y, label: this.name(y) })), { multi: true, min: 1, max: 1, src: ctx.src });
        const h = o[0].iid; if (this.C(h).item) this.move(this.C(h).item, 'retired', { cause: 'replacedItem' });
        this.C(x).zone = 'item'; this.C(x).holder = h; this.C(h).item = x; this.emit('adorn', { iid: x, holder: h, player: p });
        break;
      }
      case 'revealSplit': {
        const top = P.main.splice(Math.max(0, P.main.length - st.n)).reverse(); if (!top.length) break;
        top.forEach(x => (this.C(x).zone = 'revealed')); this.emit('revealTop', { player: p, iids: top });
        let left = top.slice();
        const h = yield* this.ask(p, 'target', 'Choose 1 to add to your hand', left.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 1, max: 1, src: ctx.src, revealed: top, auto: false });
        left = left.filter(x => x !== h[0].iid); this.C(h[0].iid).zone = 'hand'; P.hand.push(h[0].iid); this.emit('move', { iid: h[0].iid, from: 'revealed', to: 'hand', owner: p });
        if (left.length) { const rr = yield* this.ask(p, 'target', 'Choose 1 to put in your Retirement Area', left.map(x => ({ key: x, iid: x, label: this.name(x) })), { multi: true, min: 1, max: 1, src: ctx.src, revealed: left, auto: false }); left = left.filter(x => x !== rr[0].iid); this.C(rr[0].iid).zone = 'retired'; P.retired.push(rr[0].iid); this.emit('move', { iid: rr[0].iid, from: 'revealed', to: 'retired', owner: p }); }
        for (const x of left) { this.C(x).zone = 'main'; P.main.unshift(x); this.emit('move', { iid: x, from: 'revealed', to: 'main', owner: p }); }
        break;
      }
      default: this.emit('unscripted', { iid: ctx.src, text: ctx.text });
    }
  }

  targetTitle(st) {
    const a = st.acts[0]?.act;
    const verb = { buff: st.acts[0]?.n > 0 ? 'to boost' : 'to weaken', retire: 'to retire', toHand: 'to add to hand', toAdventure: 'to put into play', untap: 'to untap', tap: 'to tap', toDeckBottom: 'to put on the bottom of the deck' }[a] || '';
    return `Choose ${st.upTo ? 'up to ' : ''}${st.n} ${verb}`.trim();
  }

  *apply(iid, act, ctx) {
    const c = this.C(iid);
    switch (act.act) {
      case 'buff': if (this.zoneOf(iid) === 'adventure') this.addMod(iid, act.per ? act.n * this.find(act.per.filter, act.per.side, act.per.zone, ctx).length : act.n, act.until, ctx.src); break;
      case 'selfBuff': if (this.zoneOf(ctx.src) === 'adventure') this.addMod(ctx.src, act.n, act.until, ctx.src); break;
      case 'retire': {
        if (this.zoneOf(iid) === 'item') { this.move(iid, 'retired', { cause: 'effect' }); break; }
        const fromEvent = this.D(ctx.src).type === 'event';
        if (fromEvent && this.abilities(iid).some(ab => ab.trigger === 'passive' && ab.static && ab.static.kind === 'eventImmune' && this.staticLive(ab.static, c.owner, iid))) { this.emit('protected', { iid }); this.say(`${this.name(iid)} can't be retired by Events.`); break; }
        this.retire(iid); break;
      }
      case 'treat': this.addTreat(iid); break;
      case 'removeTreat': this.removeTreat(iid); break;
      case 'present': {
        let kind = act.kind;
        if (act.kinds) { const o = yield* this.ask(ctx.p, 'choice', `Which Present for ${this.name(iid)}?`, act.kinds.map(k => ({ key: k, token: k, label: `${k}'s Present` }))); kind = o ? o.key : act.kinds[0]; }
        this.addPresent(iid, kind); break;
      }
      case 'unwrap': {
        const ks = c.presents; if (!ks.length) break;
        let kind = ks[0];
        if (new Set(ks).size > 1) { const o = yield* this.ask(ctx.p, 'choice', `Unwrap which Present on ${this.name(iid)}?`, [...new Set(ks)].map(k => ({ key: 'k:' + k, kind: k, label: `${k}'s Present` }))); kind = o.kind; }
        yield* this.unwrap(iid, kind); break;
      }
      case 'remove': if (this.zoneOf(iid) === 'plan') { const owner = c.owner, P2 = this.P(owner); P2.plans[P2.plans.indexOf(iid)] = null; c.faceUp = true; this.emit('reveal', { iid, player: owner }); yield* this.removePlan(iid, owner); } break;
      case 'look': yield* this.ask(ctx.p, 'look', `Looking at ${this.name(iid)}`, [{ key: 'ok', label: 'Done' }], { show: iid, src: ctx.src }); break;
      case 'toPlan': this.placePlan(iid, c.owner); break;
      case 'swapSelf': {
        const P2 = this.P(c.owner), a1 = P2.slots.indexOf(ctx.src), b1 = P2.slots.indexOf(iid);
        if (a1 < 0 || b1 < 0 || this.pinned(iid) || this.pinned(ctx.src)) break;
        P2.slots[a1] = iid; P2.slots[b1] = ctx.src;
        this.emit('move', { iid, from: 'adventure', to: 'adventure', owner: c.owner }); this.emit('move', { iid: ctx.src, from: 'adventure', to: 'adventure', owner: c.owner });
        this.fire('moved', { iid }); this.fire('moved', { iid: ctx.src }); break;
      }
      case 'toSceneBottom': if (this.zoneOf(iid) === 'scenes') { this.detach(iid); c.zone = 'sceneDeck'; this.P(c.owner).sceneDeck.unshift(iid); this.emit('move', { iid, from: 'scenes', to: 'sceneDeck', owner: c.owner }); } break;
      case 'toHand': {
        const fromRetired = this.zoneOf(iid) === 'retired';
        const left = this.move(iid, 'hand', { cause: 'effect' }); if (left) this.queueTrigger(iid, 'farewell');
        if (fromRetired && this.D(iid).type === 'event') this.fire('eventFromRetired', { player: c.owner, iid });
        break;
      }
      case 'toRetiredItem': break;
      case 'toRetired': { const left = this.move(iid, 'retired', { cause: 'effect' }); if (left) this.queueTrigger(iid, 'farewell'); break; }
      case 'toAdventure': {
        const P = this.P(c.owner), free = P.slots.map((o, k) => (o ? null : k)).filter(k => k != null);
        if (!free.length) { this.say('No empty lane.'); break; }
        let slot = free[0];
        if (free.length > 1) { const o = yield* this.ask(c.owner, 'lane', `Choose a lane for ${this.name(iid)}`, free.map(k => ({ key: 'lane' + k, slot: k, label: `Lane ${k + 1}` }))); slot = o.slot; }
        this.move(iid, 'adventure', { slot, cause: 'effect' });
        this.queueTrigger(iid, 'appear');
        break;
      }
      case 'protect': if (this.zoneOf(iid) === 'adventure') { c.mods.push({ n: 0, until: act.until, protect: true }); this.emit('buff', { iid, n: 0, protect: true }); } break;
      case 'moveSlot': {
        const P = this.P(c.owner), free = P.slots.map((o, k) => (o ? null : k)).filter(k => k != null);
        if (!free.length || this.zoneOf(iid) !== 'adventure' || this.pinned(iid)) break;
        let slot = free[0];
        if (free.length > 1) { const o = yield* this.ask(c.owner, 'lane', `Move ${this.name(iid)} to which lane?`, free.map(k => ({ key: 'lane' + k, slot: k, label: `Lane ${k + 1}` }))); slot = o.slot; }
        P.slots[P.slots.indexOf(iid)] = null; P.slots[slot] = iid; this.emit('move', { iid, from: 'adventure', to: 'adventure', owner: c.owner, slot });
        this.fire('moved', { iid });
        break;
      }
      case 'untap': if (c.tapped) { c.tapped = false; this.emit('untap', { iid }); if (this.zoneOf(iid) === 'scenes') this.fire('untapScene', { player: ctx.p }); } break;
      case 'tap': if (!c.tapped) { c.tapped = true; this.emit('tap', { iid }); } break;
      case 'toDeckBottom': { const left = this.move(iid, 'bottom', { cause: 'effect' }); if (left) this.queueTrigger(iid, 'farewell'); break; }
      case 'toDeckTop': { const left = this.move(iid, 'top', { cause: 'effect' }); if (left) this.queueTrigger(iid, 'farewell'); break; }
      case 'faceDown': c.faceUp = false; this.emit('flip', { iid, faceUp: false }); break;
      case 'buffIf': if (this.zoneOf(iid) === 'adventure') this.addMod(iid, this.cond(act.cond, { ...ctx, last: iid }) ? act.n2 : act.n, act.until, ctx.src); break;
      case 'adornSelf': {
        const h = ctx.src; if (this.zoneOf(h) !== 'adventure' || this.D(iid).type !== 'item') break;
        const ip = this.itemProg(iid); if (ip && ip.req && !this.match(h, ip.req)) { this.say(`${this.name(iid)} can't adorn ${this.name(h)}.`); break; }
        if (this.C(h).item) this.move(this.C(h).item, 'retired', { cause: 'replacedItem' });
        this.detach(iid); c.zone = 'item'; c.holder = h; this.C(h).item = iid; this.emit('adorn', { iid, holder: h, player: c.owner });
        break;
      }
      case 'gainKw': {
        const x = this.s.lastDiscard; if (!x || this.D(x).type !== 'character' || this.zoneOf(iid) !== 'adventure') break;
        c.tempKw = [...new Set([...(c.tempKw || []), ...(this.D(x).kw || [])])]; this.say(`${this.name(iid)} gains ${this.name(x)}'s keywords this turn.`); break;
      }
      case 'noBoost': c.noBoostTurn = this.s.turn; this.say(`${this.name(iid)}'s Inspiration Boost can't be used this turn.`); break;
      case 'shield': if (this.zoneOf(iid) === 'adventure') { c.mods.push({ n: 0, until: 'next', exp: this.s.turn + 1, shield: true }); this.emit('buff', { iid, n: 0, protect: true }); } break;
      case 'pin': if (this.zoneOf(iid) === 'adventure') c.mods.push({ n: 0, until: 'next', exp: this.s.turn + 1, pin: true }); break;
      case 'tempTrigger': if (this.zoneOf(iid) === 'adventure') c.tempTrig.push({ trigger: act.trigger, text: act.text, prog: act.prog, until: 'turn' }); break;
      case 'noPromote': c.noPromote = this.s.turn; break;
      case 'discard': if (this.zoneOf(iid) === 'hand') this.discardCard(iid); break;
      case 'faceUp': if (!c.faceUp) { c.faceUp = true; this.emit('flip', { iid, faceUp: true }); if (this.zoneOf(iid) === 'scenes') { (this.s.scenesUp = this.s.scenesUp || {})[c.owner] = this.s.turn; this.fire('sceneUp', { iid, player: c.owner, by: ctx.p }); } } break;
    }
  }
}

// Which cards have every ability scripted (used by the deck builder and the coverage report)
export function scriptStatus(def) {
  fixCard(def);
  const parts = [];
  for (const a0 of def.abilities || []) {
    const rt = retarget(a0.trigger, a0.text), a = rt ? { ...a0, ...rt } : a0;
    if (a.trigger === 'passive') parts.push(!!(compileStatic(a.text) || compileEffect(a.text)));
    else if (a.trigger === 'item' && def.type === 'item') continue;   // counted with the item text below
    else parts.push(!!compileEffect(a.text));
  }
  if (def.type === 'event' && def.text) parts.push(!!compileEffect(def.text));
  if (def.type === 'item' && def.text) parts.push(!!compileItem(def.text));
  if (def.story) parts.push(!!compileEffect(normalize(def.story).replace(/^when promoted to this stage,\s*/i, '')));
  if (def.boost) parts.push(!!compileEffect(def.boost));
  if (def.explore) parts.push(!!compileEffect(def.explore));
  return { total: parts.length, ok: parts.filter(Boolean).length };
}
