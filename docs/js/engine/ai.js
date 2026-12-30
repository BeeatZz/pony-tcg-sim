import { compileEffect } from './compile.js?v=myahcq7p';
import { CONSTANTS } from './rules.js?v=myahcq7p';
// The computer opponent, at four levels.
//   easy    makes casual choices and mistakes: plays what it likes, often ends its turn early
//   normal  rules of thumb: plans each turn lane by lane (open lanes, kills, blocks), boosts to win contacts.
//           Its weights were tuned over thousands of simulated games.
//   hard    the same rules of thumb, plus a short look ahead before each choice (search.js, small budget)
//   expert  plays out many futures before each choice, with the cards it can't see shuffled so it never peeks,
//           and keeps the move that wins most often (search.js, full budget)
export const LEVELS = [
  { id: 'easy', name: 'Easy', blurb: 'Relaxed, makes mistakes.' },
  { id: 'normal', name: 'Normal', blurb: 'Plays sensibly.' },
  { id: 'hard', name: 'Hard', blurb: 'Looks ahead before each move.' },
  { id: 'expert', name: 'Expert', blurb: 'Plays out many futures before each move. Takes a moment.' },
];

// Synchronous choice with the rules of thumb. Hard and Expert also look ahead: use chooseActionSearch (search.js).
export function chooseAction(game, prompt, level = 'normal') {
  if (level === 'easy') return easy(game, prompt);
  if (level === 'casual') return normal(game, prompt);   // the earlier Normal, which Easy leans on
  return hard(game, prompt);
}

const val = (g, iid) => (g.D(iid).cost || 0) + (g.D(iid).insp || 0) * 0.5;
const endKey = prompt => (prompt.options.find(o => o.type === 'end' || o.key === 'done') || prompt.options[0]).key;

/* ---------------- Casual (the earlier Normal; Easy uses it for its sensible moves) ---------------- */
function normal(g, prompt) {
  const p = prompt.player;
  const opt = k => prompt.options.find(o => o.key === k);
  switch (prompt.kind) {
    case 'mulligan': {
      const cheap = g.P(p).hand.filter(x => g.D(x).type === 'character' && (g.D(x).cost || 0) <= 3).length;
      return { key: cheap >= 2 ? 'keep' : 'mulligan' };
    }
    case 'main': case 'leap': {
      let best = null, bestScore = 0.5;
      for (const o of prompt.options) { const s = scoreMain(g, p, o); if (s > bestScore) { best = o; bestScore = s; } }
      return { key: best ? best.key : endKey(prompt) };
    }
    case 'boost': {
      const c = g.s.contact; if (!c) return { key: 'done' };
      const mine = prompt.contactChar, theirs = mine === c.a ? c.b : c.a;
      if (g.insp(mine) > g.insp(theirs)) return { key: 'done' };
      const useful = prompt.options.find(o => o.iid && boostGain(g, o.iid, mine) > 0);
      return { key: useful ? useful.key : 'done' };
    }
    case 'action': return { key: opt('promote') ? 'promote' : 'intervene' };
    default: return common(g, prompt);
  }
}

// Answers shared by all levels for small decisions
function common(g, prompt) {
  const p = prompt.player;
  switch (prompt.kind) {
    case 'presents': return { keys: prompt.options.map(o => o.key) };
    case 'look': return { key: 'ok' };
    case 'choice': return { key: (prompt.options.find(o => ['yes', 'top', 'swap'].includes(o.key)) || prompt.options[0]).key };
    case 'lane': return { key: prompt.options[0].key };
    case 'discard': {
      const sorted = [...prompt.options].sort((a, b) => val(g, a.iid) - val(g, b.iid));
      return { keys: sorted.slice(0, prompt.min).map(o => o.key) };
    }
    case 'target': return { keys: pickTargets(g, prompt, p) };
    default:
      if (prompt.multi) return { keys: prompt.options.slice(0, prompt.min).map(o => o.key) };
      return { key: prompt.options[0].key };
  }
}

function pickTargets(g, prompt, p) {
  const st = prompt.effect || {};
  const act = st.acts && st.acts[0];
  const sorted = [...prompt.options];
  const strength = iid => (iid && g.s.cards[iid] && g.zoneOf(iid) === 'adventure' ? g.insp(iid) : iid && g.s.cards[iid] ? val(g, iid) : 0);
  const owner = o => (o.iid && g.s.cards[o.iid] ? g.C(o.iid).owner : p);
  const harmful = act && (act.act === 'retire' || (act.act === 'buff' && act.n < 0) || act.act === 'tap' || act.act === 'faceDown');
  const mineFirst = o => (owner(o) === p ? 0 : 1);
  if (harmful) sorted.sort((a, b) => mineFirst(b) - mineFirst(a) || strength(b.iid) - strength(a.iid));
  else if (act && (act.act === 'buff' || act.act === 'buffIf')) {
    const inContact = g.s.contact ? [g.s.contact.a, g.s.contact.b] : [];
    sorted.sort((a, b) => mineFirst(a) - mineFirst(b) || (inContact.includes(b.iid) - inContact.includes(a.iid)) || strength(b.iid) - strength(a.iid));
  } else sorted.sort((a, b) => mineFirst(a) - mineFirst(b) || strength(b.iid) - strength(a.iid));
  const n = Math.max(prompt.min, Math.min(prompt.max, sorted.length));
  return sorted.slice(0, n).map(o => o.key);
}

export function boostGain(g, sceneIid, mine) {
  const prog = g.boostProg(sceneIid);
  if (!prog) return 0;
  return prog.reduce((a, st) => a + (st.op === 'contactBuff' && st.n > 0 && g.match(mine, st.filter, {}) ? st.n : st.op === 'choose' && st.acts?.some(x => x.act === 'buff' && x.n > 0) ? 1 : 0), 0);
}

function scoreMain(g, p, o) {
  const r = 1 - p, them = g.P(r), me = g.P(p);
  if (o.type === 'end') return 0;
  const d = o.iid ? g.D(o.iid) : null;
  if (o.type === 'play' || o.type === 'replace') {
    const mine = g.insp(o.iid, true) || d.insp || 0;
    const opp = them.slots[o.slot];
    let lane = opp ? (mine > g.insp(opp) ? 3 : mine === g.insp(opp) ? 1 : -1) : 2.5;
    if (o.type === 'replace') { const old = me.slots[o.slot]; if (mine <= g.insp(old) + 1) return -1; lane -= 1; }
    return 1 + mine * 0.6 + lane + (d.cost || 0) * 0.3;
  }
  if (o.type === 'event') return g.eventProg(o.iid).prog ? 2 : 0.6;
  if (o.type === 'adorn') { const h = me.slots[o.slot]; return 1.5 + g.insp(h) * 0.2; }
  if (o.type === 'act' || o.type === 'itemact' || o.type === 'temp') return 1.4 - costPenalty(g, o);
  if (o.type === 'explore') return exploreValue(g, p, o.iid) > 0 ? 1 : 0;
  return 0;
}

/* ---------------- Easy ---------------- */
function easy(g, prompt) {
  const r = Math.random();
  switch (prompt.kind) {
    case 'mulligan': return { key: 'keep' };
    case 'main': case 'leap': {
      const plays = prompt.options.filter(o => o.type !== 'end' && o.key !== 'done' && o.type !== 'replace');
      if (!plays.length || r < 0.3) return { key: endKey(prompt) };
      // usually a reasonable play, sometimes just any play
      if (Math.random() < 0.55) { const n = normal(g, prompt); if (n.key !== endKey(prompt)) return n; }
      return { key: plays[Math.floor(Math.random() * plays.length)].key };
    }
    case 'boost': return { key: 'done' };
    case 'action': return { key: prompt.options[Math.floor(r * prompt.options.length)].key };
    case 'target': {
      if (r < 0.6) return common(g, prompt);
      const shuffled = [...prompt.options].sort(() => Math.random() - 0.5);
      return { keys: shuffled.slice(0, Math.max(prompt.min, Math.min(prompt.max, 1))).map(o => o.key) };
    }
    default: return common(g, prompt);
  }
}

/* ---------------- Rules of thumb (Normal, and the player inside every look-ahead) ---------------- */
function hard(g, prompt) {
  const p = prompt.player;
  switch (prompt.kind) {
    case 'mulligan': {
      const hand = g.P(p).hand, chars = hand.filter(x => g.D(x).type === 'character');
      const curve = new Set(chars.map(x => Math.min(4, g.D(x).cost || 0)).filter(c => c <= 4));
      return { key: chars.length >= 3 && curve.size >= 2 ? 'keep' : chars.length >= 2 && [...curve].some(c => c <= 2) ? 'keep' : 'mulligan' };
    }
    case 'main': case 'leap': {
      let best = null, bestScore = W.thresh;
      for (const o of prompt.options) { const s = scoreMainHard(g, p, o, prompt.kind === 'leap'); if (s > bestScore) { best = o; bestScore = s; } }
      return { key: best ? best.key : endKey(prompt) };
    }
    case 'boost': {
      // spend the smallest boost that turns a loss or tie into a win; never waste one
      const c = g.s.contact; if (!c) return { key: 'done' };
      const mine = prompt.contactChar, theirs = mine === c.a ? c.b : c.a;
      const gap = g.insp(theirs) - g.insp(mine);
      if (gap < 0) {
        // Ahead. The attacker boosts first, so if the defender still holds boosts to answer with, one more boost
        // now (when I have boosts to spare) makes their answer cost more than it gains.
        const attacker = g.s.active === p, theirUp = g.P(1 - p).scenes.filter(x => g.C(x).faceUp && g.D(x).boost).length;
        const spare = prompt.options.filter(o => o.iid && boostGain(g, o.iid, mine) > 0);
        if (W.pre && attacker && theirUp > 0 && -gap <= W.preMargin && spare.length >= W.preSpare) return { key: spare.sort((a, b) => boostGain(g, b.iid, mine) - boostGain(g, a.iid, mine))[0].key };
        return { key: 'done' };
      }
      const opts = prompt.options.filter(o => o.iid).map(o => ({ o, n: boostGain(g, o.iid, mine) })).filter(x => x.n > 0);
      const total = opts.reduce((a, x) => a + x.n, 0);
      if (total <= gap - 1 && gap > 0) return { key: 'done' };      // can't save it: keep the scenes
      // as the defender, saving a character is worth a boost or two, not the whole stack
      if (g.s.active !== p) { let need = 0, got = 0; for (const x of [...opts].sort((a, b) => b.n - a.n)) { if (got > gap) break; got += x.n; need++; } if (need > W.defMax) return { key: 'done' }; }
      opts.sort((a, b) => a.n - b.n);
      const enough = opts.find(x => x.n > gap) || opts[opts.length - 1];
      return { key: enough ? enough.o.key : 'done' };
    }
    case 'action': {
      if (!prompt.options.some(o => o.key === 'promote')) return { key: 'intervene' };
      return { key: 'promote' };
    }
    case 'discard': {
      // keep characters that can be played soon; drop duplicates of expensive cards first
      const h = g.harmony(p) + 1;
      const keep = iid => (g.D(iid).type === 'character' ? 2 : 1) + ((g.D(iid).cost || 0) <= h ? 1.5 : 0) + (g.D(iid).insp || 0) * 0.2;
      const sorted = [...prompt.options].sort((a, b) => keep(a.iid) - keep(b.iid));
      return { keys: sorted.slice(0, prompt.min).map(o => o.key) };
    }
    case 'target': return { keys: pickTargetsHard(g, prompt, p) };
    default: return common(g, prompt);
  }
}

// Removal and weakening go where they swing a lane; boosts go where they win a contact
function pickTargetsHard(g, prompt, p) {
  const st = prompt.effect || {}, act = st.acts && st.acts[0];
  const live = iid => iid && g.s.cards[iid];
  const r = 1 - p, me = g.P(p), them = g.P(r);
  const laneOf = iid => (live(iid) ? g.P(g.C(iid).owner).slots.indexOf(iid) : -1);
  const harmful = act && (act.act === 'retire' || (act.act === 'buff' && act.n < 0));
  const score = o => {
    const iid = o.iid; if (!live(iid)) return 0;
    const own = g.C(iid).owner === p, inPlay = g.zoneOf(iid) === 'adventure', v = inPlay ? g.insp(iid) : val(g, iid);
    if (harmful) {
      if (own) return -100 - v;
      if (!inPlay) return v;
      const k = laneOf(iid), mine = k >= 0 ? me.slots[k] : null;
      // a rival character with nobody facing it is about to score: top priority
      return v + (mine ? (g.insp(mine) <= v ? 4 : 1) : 8);
    }
    if (act && (act.act === 'buff' || act.act === 'buffIf')) {
      if (!own) return -100;
      const k = laneOf(iid), foe = k >= 0 ? them.slots[k] : null, n = act.n || 0;
      if (!foe) return 1 + v * 0.1;
      const before = g.insp(iid) - g.insp(foe), after = before + n;
      return (before <= 0 && after > 0 ? 10 : before === 0 || after === 0 ? 5 : 2) + v * 0.1;
    }
    return (own ? 10 : 0) + v;
  };
  const sorted = [...prompt.options].sort((a, b) => score(b) - score(a));
  let n = Math.max(prompt.min, Math.min(prompt.max, sorted.length));
  if (harmful) n = Math.max(prompt.min, sorted.filter(o => score(o) > 0).length >= n ? n : prompt.min);
  return sorted.slice(0, n).map(o => o.key);
}

// Main phase for Hard, in "steps": one open-lane action (a step towards winning) is worth 10.
// Each option is scored by what it does to the lanes this turn and next, plus the best second play the harmony
// left over still allows, so two plays that fill two lanes beat one big play that fills one.
export function scoreMainHard(g, p, o, leap) {
  if (o.type === 'end') return 0;
  const me = g.P(p), them = g.P(1 - p);
  const h = g.harmony(p);
  const cost = o.iid && ['play', 'replace', 'event', 'adorn'].includes(o.type) ? g.cost(o.iid) : 0;
  if (cost > h) return -1;
  const base = optionValue(g, p, o, leap);
  if (base <= -50) return base;
  // the best follow-up with what's left (characters into other free lanes)
  const left = h - cost, used = new Set([o.iid]), usedLane = o.type === 'play' ? o.slot : -1;
  let follow = 0;
  for (const x of me.hand) {
    if (used.has(x) || g.D(x).type !== 'character' || g.cost(x) > left) continue;
    for (let L = 0; L < 3; L++) if (L !== usedLane && !me.slots[L]) follow = Math.max(follow, laneGain(g, p, x, L, leap));
  }
  return base + W.follow * Math.max(0, follow);
}

// What playing character x into lane L is worth
function laneGain(g, p, x, L, leap) {
  const me = g.P(p), them = g.P(1 - p), d = g.D(x);
  const xi = (d.insp || 0) + g.C(x).mods.reduce((a, m) => a + m.n, 0);
  const foe = them.slots[L], fi = foe ? g.insp(foe) : 0;
  const contactNow = g.s.active === p && !leap && g.s.turn > CONSTANTS.noContactTurns;
  // boosts this character could actually get from my face-up scenes, biggest first
  const gains = g.P(p).scenes.filter(sc => g.C(sc).faceUp && g.D(sc).boost).map(sc => boostGain(g, sc, x)).filter(n => n > 0).sort((a, b) => b - a);
  const flipsFor = need => { let got = 0, k = 0; for (const n of gains) { if (got >= need) break; got += n; k++; } return got >= need ? k : Infinity; };
  let v;
  if (contactNow) {
    if (!foe) v = W.open + xi * W.insp;                             // an open lane: a step right now
    else if (xi > fi) v = W.kill + fi * W.killF + xi * W.insp;                  // wins the contact: theirs retires
    else if (xi === fi) v = W.tie + fi * W.tieF - xi * 0.2 + xi * W.insp * 0.3;              // both retire: at least it stops theirs
    else if (flipsFor(fi - xi + 1) < Infinity) v = W.kill + fi * W.killF + xi * W.insp * W.boostInsp - W.boostCost * flipsFor(fi - xi + 1);   // wins with boosts, saving harmony
    else v = W.feed + xi * 0.3;
  } else {
    // No contact this turn (the first two turns, or a Leap on the rival's turn). The rival attacks next.
    // Standing opposite a rival character blocks it: on its turn it has to fight instead of taking a free step,
    // even if mine loses that fight.
    if (!foe) v = W.open * W.openNC + xi * W.insp;
    else if (xi > fi) v = W.block + W.kill * 0.6 + fi * 0.4 + xi * W.insp;
    else if (xi === fi) v = W.block + 1 + fi * 0.3;
    else v = W.block - 2 - xi * 0.2;
  }
  return v + abilityBonus(d) * W.abil + (d.cost || 0) * W.cost;
}

// Weights, tuned by playing thousands of simulated games (tools/arena.mjs). Environment variables override them
// when tuning from the command line; in the browser the defaults apply.
const ENV = (typeof process !== 'undefined' && process.env) || {};
const W = { feed: +(ENV.FEED ?? -1.8), open: +(ENV.OPEN ?? 6), kill: +(ENV.KILL ?? 8.4), insp: +(ENV.INSPW ?? 2.86), follow: +(ENV.FOLLOW ?? 0.38), ev: +(ENV.EV ?? 1), cost: +(ENV.COSTW ?? 0), block: +(ENV.BLOCK ?? 5), pre: +(ENV.PRE ?? 1), defMax: +(ENV.DEFMAX ?? 9), preMargin: +(ENV.PREM ?? 2), preSpare: +(ENV.PRES ?? 2),
  killF: 0.425, tie: 2.5, tieF: 0.4, boostCost: 2.5, openNC: 0.5, abil: 1.5, evRival: 3, evMine: 1.5, evDraw: 1.5, evNow: 3.5,
  adorn: 3, adornClose: 3, act: 3.2, actPen: 2, expl: 4, thresh: 0.4, replace: 6, boostInsp: 0 };
// for tuning: change weights in place (tools)
export function setWeights(o) { Object.assign(W, o); }
export const weights = () => ({ ...W });
const myBoostTotal = (g, p) => g.P(p).scenes.filter(x => g.C(x).faceUp && g.D(x).boost).length;

function optionValue(g, p, o, leap) {
  const me = g.P(p), them = g.P(1 - p), d = o.iid ? g.D(o.iid) : null;
  if (o.type === 'play') return laneGain(g, p, o.iid, o.slot, leap);
  if (o.type === 'replace') {
    const old = me.slots[o.slot], gain = (d.insp || 0) - g.insp(old);
    if (gain < 2) return -60;
    return laneGain(g, p, o.iid, o.slot, leap) - W.replace + gain * 0.8;   // loses the old card
  }
  if (o.type === 'event') {
    const ev = g.eventProg(o.iid); if (!ev.prog) return 0.5;
    const text = (d.text || '').toLowerCase();
    let s = W.ev;
    if (/rival's adventure area|rival's character/.test(text)) s += them.slots.filter(Boolean).length ? W.evRival : -4;
    if (/in your adventure area|your character/.test(text)) s += me.slots.filter(Boolean).length ? W.evMine : -3;
    if (/draw/.test(text)) s += W.evDraw;
    if (/until the end of (the )?turn|this turn/.test(text) && (g.s.turn <= CONSTANTS.noContactTurns || g.s.active !== p)) s -= W.evNow;   // nothing to fight this turn
    return s;
  }
  if (o.type === 'adorn') {
    const hd = me.slots[o.slot]; if (g.C(hd).item) return 0.3;
    const foe = them.slots[o.slot];
    const close = foe && g.insp(foe) >= g.insp(hd) && g.insp(foe) - g.insp(hd) <= 2;   // may swing this lane
    return W.adorn + g.insp(hd) * 0.3 + (close ? W.adornClose : 0);
  }
  if (o.type === 'act' || o.type === 'itemact' || o.type === 'temp') return W.act - W.actPen * costPenalty(g, o);
  if (o.type === 'explore') return exploreValue(g, p, o.iid) * W.expl;
  return 0;
}

// Explore turns a scene face-down, so it costs a boost later. Worth it only when it changes something:
// a lasting effect (a Present), or a buff that turns this turn's contact into a win. A buff "until end of
// turn" does nothing when no contact is coming (first two turns, the rival's turn) or nobody stands
// opposite; that is the "boost with nothing in front" the expert used to make.
export function exploreValue(g, p, iid) {
  const prog = compileEffect(g.D(iid).explore || '') || [];
  const me = g.P(p), them = g.P(1 - p);
  const contactNow = g.s.active === p && g.s.turn > CONSTANTS.noContactTurns;
  let v = -0.5;   // the scene it costs
  for (const st of prog) {
    const acts = st.acts || [];
    if (acts.some(x => x.act === 'present' || x.act === 'treat')) v += 1.2;
    const buff = acts.find(x => x.act === 'buff' && x.n > 0);
    if (!buff || st.side !== 'self') continue;
    const lasting = buff.until && buff.until !== 'turn' && buff.until !== 'contact';
    if (lasting) { v += 0.8; continue; }
    if (!contactNow) continue;
    // a lane where the buff swings the contact: a loss or tie becomes a win
    let best = 0;
    me.slots.forEach((x, L) => {
      if (!x || !g.match(x, st.filter, { p, src: iid })) return;
      const foe = them.slots[L]; if (!foe) return;
      const a = g.insp(x), b = g.insp(foe);
      if (a <= b && a + buff.n > b) best = Math.max(best, a < b ? 2.5 : 1.8);
    });
    v += best;
  }
  return v;
}

function abilityBonus(d) {
  const ts = (d.abilities || []).map(a => a.trigger);
  return (ts.includes('appear') ? 0.6 : 0) + (ts.includes('passive') ? 0.4 : 0) + (ts.includes('activated') ? 0.3 : 0) + (ts.includes('farewell') ? 0.2 : 0);
}

// What paying an ability's cost gives up (beyond tapping), so the computer doesn't throw cards away for small effects
function costPenalty(g, o) {
  if (o.type !== 'act') return 0;
  const ab = g.abilities(o.iid)[o.ab], pay = ab && ab.pay; if (!pay) return 0;
  let v = 0;
  if (pay.discard) v += 0.7 * pay.discard;
  if (pay.retireSelf) v += 0.6 + g.insp(o.iid) * 0.25;
  if (pay.retireOther) v += 1.6 * pay.retireOther.n;
  if (pay.plans) v += 0.9 * pay.plans;
  if (pay.removeTreat) v += 0.4;
  return v;
}
