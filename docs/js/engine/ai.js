// A simple computer opponent. It looks one step ahead with plain rules of thumb:
// play the strongest affordable character where it will win or score, boost when a boost
// changes the result, and aim removal at the biggest threat.

export function chooseAction(game, prompt) {
  const p = prompt.player, g = game;
  const opt = k => prompt.options.find(o => o.key === k);
  const val = iid => (g.D(iid).cost || 0) + (g.D(iid).insp || 0) * 0.5;

  switch (prompt.kind) {
    case 'mulligan': {
      const cheap = g.P(p).hand.filter(x => g.D(x).type === 'character' && (g.D(x).cost || 0) <= 3).length;
      return { key: cheap >= 2 ? 'keep' : 'mulligan' };
    }
    case 'main': case 'leap': {
      let best = null, bestScore = 0.5;
      for (const o of prompt.options) {
        const s = scoreMain(g, p, o);
        if (s > bestScore) { best = o; bestScore = s; }
      }
      return { key: best ? best.key : prompt.options.find(o => o.type === 'end' || o.key === 'done').key };
    }
    case 'boost': {
      const c = g.s.contact; if (!c) return { key: 'done' };
      const mine = prompt.contactChar, theirs = mine === c.a ? c.b : c.a;
      const im = g.insp(mine), it = g.insp(theirs);
      if (im > it) return { key: 'done' };
      const useful = prompt.options.find(o => o.iid && boostHelps(g, o.iid, mine));
      return { key: useful ? useful.key : 'done' };
    }
    case 'action': return { key: opt('promote') ? 'promote' : 'intervene' };
    case 'presents': return { keys: prompt.options.map(o => o.key) };
    case 'look': return { key: 'ok' };
    case 'choice': return { key: (prompt.options.find(o => ['yes', 'top'].includes(o.key)) || prompt.options[0]).key };
    case 'lane': return { key: prompt.options[0].key };
    case 'discard': {
      const sorted = [...prompt.options].sort((a, b) => val(a.iid) - val(b.iid));
      return { keys: sorted.slice(0, prompt.min).map(o => o.key) };
    }
    case 'target': {
      const st = prompt.effect || {};
      const act = st.acts && st.acts[0];
      let sorted = [...prompt.options];
      const strength = iid => (g.zoneOf(iid) === 'adventure' ? g.insp(iid) : val(iid));
      const harmful = act && (act.act === 'retire' || (act.act === 'buff' && act.n < 0));
      const mineFirst = o => (g.C(o.iid).owner === p ? 0 : 1);
      if (harmful) sorted.sort((a, b) => mineFirst(b) - mineFirst(a) || strength(b.iid) - strength(a.iid));
      else if (act && act.act === 'buff') {
        const inContact = g.s.contact ? [g.s.contact.a, g.s.contact.b] : [];
        sorted.sort((a, b) => mineFirst(a) - mineFirst(b) || (inContact.includes(b.iid) - inContact.includes(a.iid)) || strength(b.iid) - strength(a.iid));
      } else sorted.sort((a, b) => mineFirst(a) - mineFirst(b) || val(b.iid) - val(a.iid));
      const n = Math.max(prompt.min, Math.min(prompt.max, sorted.length));
      return { keys: sorted.slice(0, n).map(o => o.key) };
    }
    default:
      if (prompt.multi) return { keys: prompt.options.slice(0, prompt.min).map(o => o.key) };
      return { key: prompt.options[0].key };
  }
}

function boostHelps(g, sceneIid, mine) {
  const prog = g.boostProg(sceneIid);
  if (!prog) return false;
  return prog.some(st => st.op === 'contactBuff' && st.n > 0 && g.match(mine, st.filter, {}));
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
  if (o.type === 'act' || o.type === 'itemact') return 1.4;
  if (o.type === 'explore') return 1;
  return 0;
}
