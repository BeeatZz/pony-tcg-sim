// The game log, built from the engine's events as they happen (so nothing is left out), seen from one player's
// side: their own cards are always named; the rival's cards are named only once they are public (in play, in a
// retirement area, revealed, or a Plan turned over). Every entry keeps pictures of the cards it names, and the
// results of an ability (cards moved, added to hand, Inspiration changes, Treats...) are listed under it.
//
// Entry: { turn, who (player index or null), kind, text (HTML), cards: [{iid, id, img, hidden, tag}], note, sub: [] }

const PUBLIC = new Set(['adventure', 'retired', 'revealed', 'resolving', 'item']);
const KIND = { appear: 'Appear', farewell: 'Farewell', activated: 'Ability', boost: 'Boost', explore: 'Explore', story: 'Story', preplan: 'Pre-plan',
  event: 'Event', item: 'Item', promote: 'Promote', intervene: 'Intervene', triumph: 'Triumph', endturn: 'End of turn', present: 'Present', delayed: 'Delayed', replace: 'Replace',
  leap: 'Leap', passive: 'Passive', enlightenment: 'Enlightenment' };
const STAGE = ['I', 'II', 'III', 'IV'];
const ZONE = { hand: 'hand', retired: 'retirement area', main: 'deck', bottom: 'bottom of the deck', top: 'top of the deck', scenes: 'scenes', plan: 'Plans', adventure: 'play', sceneDeck: 'scene deck' };
// engine text lines that the events below already describe
const DUP = /^(.* goes first\.|Turn \d+:|.* plays |.* adorns |.* retires\.$|.* meets |.* promotes their story|.* intervenes:|.* reveals |.* unwraps |.* adds a Plan\.|.* discards .* at random|.* is protected and stays\.|.* rearranges two Plans)/;

export function createLog({ me, esc, imgOf, backImg }) {
  const entries = [];
  let open = null, contact = null, pay = null, tapped = [], g = null, lane = null, replaced = null, promoted = null;
  const who = p => (p === me ? 'You' : esc(g.P(p).name));
  const v = (p, you, they) => (p === me ? you : they);
  const name = iid => esc(g.name(iid));
  const nm = (iid, show) => (show ? `<b>${name(iid)}</b>` : 'a card');
  const card = (iid, show = true, tag = '') => ({ iid, id: g.C(iid).id, img: show ? imgOf(iid) : backImg(), hidden: !show, tag, name: show ? g.name(iid) : 'Hidden card' });
  const seen = iid => { const c = g.C(iid), z = g.zoneOf(iid); return c.owner === me || PUBLIC.has(z) || ((z === 'scenes' || z === 'plan') && c.faceUp); };
  const top = e => { entries.push(e); if (entries.length > 1500) entries.shift(); return e; };
  const add = (e, nest = true) => {
    e.turn = g.s.turn; e.sub = e.sub || [];
    const parent = nest ? (open || contact) : null;
    if (parent) parent.sub.push(e); else top(e);
    return e;
  };
  const close = () => { open = null; };
  const ownerOf = iid => g.C(iid).owner;

  function onEvent(game, e) {
    g = game;
    switch (e.type) {
      case 'setup': top({ turn: 0, who: e.first, kind: 'turn', text: `${who(e.first)} ${v(e.first, 'go', 'goes')} first.`, cards: [], sub: [] }); break;
      case 'turn': close(); contact = null; top({ turn: e.turn, who: e.player, kind: 'turn', text: `Turn ${e.turn}: ${e.player === me ? 'your turn' : `${who(e.player)}'s turn`}`, cards: [], sub: [] }); break;
      case 'phase': close(); contact = null; lane = null; if (e.phase === 'contact') add({ who: g.s.active, kind: 'phase', text: 'Contact phase', cards: [] }, false); break;
      case 'lane': close(); contact = null; lane = e.lane; break;
      case 'pay': pay = e.n; break;
      case 'play': {
        close(); contact = null;
        const p = e.player, cost = pay ? ` <small>(${pay} harmony)</small>` : ''; pay = null;
        if (e.event) open = add({ who: p, kind: 'play', text: `${who(p)} ${v(p, 'play', 'plays')} the Event ${nm(e.iid, true)}${cost}`, cards: [card(e.iid)], note: g.D(e.iid).text || '' }, false);
        else if (replaced && g.s.cards[replaced]) { open = add({ who: p, kind: 'play', text: `${who(p)} ${v(p, 'replace', 'replaces')} ${name(replaced)} with ${nm(e.iid, true)} in lane ${e.slot + 1}${cost}`, cards: [card(e.iid), card(replaced)] }, false); }
        else open = add({ who: p, kind: 'play', text: `${who(p)} ${v(p, 'play', 'plays')} ${nm(e.iid, true)} into lane ${e.slot + 1}${cost}`, cards: [card(e.iid)] }, false);
        replaced = null;
        break;
      }
      case 'adorn': { close(); const p = e.player, cost = pay ? ` <small>(${pay} harmony)</small>` : ''; pay = null;
        open = add({ who: p, kind: 'play', text: `${who(p)} ${v(p, 'adorn', 'adorns')} ${name(e.holder)} with ${nm(e.iid, true)}${cost}`, cards: [card(e.iid), card(e.holder)], note: g.D(e.iid).text || '' }, false); break; }
      case 'activate': close(); open = add({ who: e.player, kind: 'ability', text: `${who(e.player)} ${v(e.player, 'use', 'uses')} ${name(e.iid)}'s ability${tapped.includes(e.iid) ? ' <small>(tapped)</small>' : ''}`, cards: [card(e.iid)] }, false); tapped = []; break;
      case 'ability': {
        if (!e.src || !g.s.cards[e.src]) break;
        const k = KIND[e.kind] || 'Effect', src = e.src, p = e.player;
        const text = (e.text || '').trim();
        // an Event's or activated ability's own text goes on the entry that played it
        if (open && open.cards[0] && open.cards[0].iid === src && (e.kind === 'event' || e.kind === 'activated' || e.kind === 'item')) { if (text && !open.note) open.note = text; break; }
        if (e.kind === 'boost') { add({ who: p, kind: 'boost', text: `${who(p)} ${v(p, 'boost', 'boosts')} ${e.contactChar && g.s.cards[e.contactChar] ? name(e.contactChar) : ''} with ${nm(src, true)}`, cards: [card(src)], note: text }); break; }
        // a story stage's effect belongs to the promote that reached it
        if (e.kind === 'story' && promoted && promoted.cards[0] && promoted.cards[0].iid === src) { open = promoted; break; }
        const lab = e.kind === 'story' ? `Story stage ${STAGE[g.P(p).stage] || ''}` : k;
        const ent = { who: p, kind: 'ability', text: `<span class="lk">${esc(lab)}</span> ${nm(src, seen(src))}${e.present ? ` <small>(${esc(e.present)}'s Present)</small>` : ''}`, cards: [card(src, seen(src))], note: text };
        if (contact) add(ent); else { close(); open = add(ent, false); }
        break;
      }
      case 'trigger': if (e.trigger === 'enlightenment' || e.trigger === 'triumph') add({ who: ownerOf(e.iid), kind: 'ability', text: `<span class="lk">${KIND[e.trigger]}!</span> ${name(e.iid)}`, cards: [card(e.iid)] }); break;
      case 'contact': {
        close();
        contact = add({ who: g.s.active, kind: 'contact', text: `Lane ${e.lane + 1}: ${name(e.a)} meets ${name(e.b)}`, cards: [card(e.a, true, String(g.insp(e.a))), card(e.b, true, String(g.insp(e.b)))] }, false);
        break;
      }
      case 'contactResult': {
        if (!contact) break;
        const out = e.ia > e.ib ? `${name(e.b)} retires` : e.ib > e.ia ? `${name(e.a)} retires` : 'a tie: both retire';
        contact.text = `Lane ${e.lane + 1}: ${name(e.a)} <b>${e.ia}</b> vs <b>${e.ib}</b> ${name(e.b)}, ${out}`;
        contact.cards = [card(e.a, true, String(e.ia)), card(e.b, true, String(e.ib))];
        break;
      }
      case 'skip': break;
      case 'promote': close(); contact = null; open = promoted = add({ who: e.player, kind: 'promote', text: `${lane != null ? `Lane ${lane + 1} is open: ` : ''}${who(e.player)} ${v(e.player, 'promote', 'promotes')} ${v(e.player, 'your', 'their')} story to stage <b>${STAGE[e.stage]}</b>`, cards: g.P(e.player).story[e.stage] ? [card(g.P(e.player).story[e.stage])] : [], note: g.P(e.player).story[e.stage] ? (g.D(g.P(e.player).story[e.stage]).story || '') : '' }, false); break;
      case 'reveal': {   // a Plan turned face-up (Intervene, or an effect)
        close(); contact = null;
        const p = e.player;
        const by = g.s.phase === 'contact' && lane != null && g.s.active !== p ? `Lane ${lane + 1} is open: ${who(g.s.active)} ${v(g.s.active, 'intervene', 'intervenes')}. ` : '';
        open = add({ who: by ? g.s.active : p, kind: 'reveal', text: `${by}${p === me ? 'Your' : `${who(p)}'s`} Plan${e.stage != null ? ` (stage ${STAGE[e.stage]})` : ''} is revealed: ${nm(e.iid, true)}`, cards: [card(e.iid)], note: g.D(e.iid).text || '' }, false);
        break;
      }
      case 'revealTop': {
        const p = e.player, list = e.iids.filter(x => g.s.cards[x]);
        if (!list.length) break;
        add({ who: p, kind: 'reveal', text: `${who(p)} ${v(p, 'reveal', 'reveals')} ${list.length > 1 ? `${list.length} cards` : nm(list[0], true)}`, cards: list.map(x => card(x)) });
        break;
      }
      case 'move': {
        const iid = e.iid; if (!g.s.cards[iid]) break;
        const c = g.C(iid), p = e.owner ?? c.owner, from = e.from, to = e.to;
        const show = p === me || PUBLIC.has(from) || PUBLIC.has(to) || (to === 'scenes' && c.faceUp) || (from === 'plan' && c.faceUp) || from === 'revealed';
        if (e.cause === 'play' || e.cause === 'deal' || e.cause === 'mulligan') break;           // told by 'play' / setup
        if (e.cause === 'replaced') { replaced = iid; break; }                                      // told with the play that replaced it
        if (from === 'resolving' && to === 'retired') break;                                       // an Event finishing
        if (from === 'item' && to === 'retired' && !e.src) { add({ who: p, kind: 'move', text: `${nm(iid, true)} retires with its holder`, cards: [card(iid)] }); break; }
        if (g.s.turn === 0) break;                                                                 // opening Plans and scene
        if (e.cause === 'draw') { add({ who: p, kind: 'draw', text: `${who(p)} ${v(p, 'draw', 'draws')} ${nm(iid, show)}`, cards: [card(iid, show)] }, !!e.src); break; }
        if (e.cause === 'addScene') { add({ who: p, kind: 'scene', text: `${who(p)} ${v(p, 'add', 'adds')} a scene: ${nm(iid, show)}`, cards: [card(iid, show)] }, !!e.src); break; }
        let text;
        if (to === 'hand') text = from === 'adventure' ? `${nm(iid, true)} returns to ${v(p, 'your', 'their')} hand` : `${who(p)} ${v(p, 'add', 'adds')} ${nm(iid, show)} to ${v(p, 'your', 'their')} hand${from && from !== 'revealed' && from !== 'main' ? ` <small>(from ${esc(ZONE[from] || from)})</small>` : from === 'main' ? ' <small>(from the deck)</small>' : ''}`;
        else if (to === 'retired') text = e.cause === 'discard' || e.cause === 'randomDiscard' ? `${who(p)} ${v(p, 'discard', 'discards')} ${nm(iid, true)}${e.cause === 'randomDiscard' ? ' <small>(at random)</small>' : ''}`
          : e.cause === 'mill' ? `${nm(iid, true)} goes from the deck to the retirement area`
          : e.cause === 'contact' ? `${nm(iid, true)} retires` : from === 'plan' ? `${p === me ? 'Your' : `${who(p)}'s`} Plan ${nm(iid, true)} retires`
          : from === 'hand' ? `${who(p)} ${v(p, 'put', 'puts')} ${nm(iid, true)} from hand into the retirement area` : `${nm(iid, true)} retires${e.cause && !['effect', 'cost', 'replaced', 'saved', 'replacedItem'].includes(e.cause) ? '' : e.cause === 'cost' ? ' <small>(to pay a cost)</small>' : e.cause === 'replaced' ? ' <small>(replaced)</small>' : ''}`;
        else if (to === 'main') text = from === 'revealed' ? `${nm(iid, true)} goes back on ${v(p, 'your', 'their')} deck` : from === 'deck' ? `${who(p)} ${v(p, 'put', 'puts')} ${nm(iid, show)} on the bottom of the deck` : `${nm(iid, show)} goes into ${v(p, 'your', 'their')} deck`;
        else if (to === 'sceneDeck') text = `${nm(iid, show)} goes to the bottom of the scene deck`;
        else if (to === 'plan') text = `${who(p)} ${v(p, 'make', 'makes')} a Plan${show && p === me ? `: ${nm(iid, true)}` : ' (face-down)'}`;
        else if (to === 'scenes') text = `${nm(iid, show)} becomes a scene${c.faceUp ? '' : ' (face-down)'}`;
        else if (to === 'adventure') text = `${nm(iid, true)} comes into play${e.slot != null ? ` in lane ${e.slot + 1}` : ''}`;
        else text = `${nm(iid, show)} moves to ${esc(ZONE[to] || to)}`;
        add({ who: p, kind: to === 'hand' ? 'hand' : to === 'retired' ? 'out' : 'move', text, cards: [card(iid, show || to === 'retired')] });
        break;
      }
      case 'buff': {
        if (!g.s.cards[e.iid]) break;
        const until = e.until === 'turn' ? ' until end of turn' : e.until === 'contact' ? ' for this contact' : e.until === 'next' ? ' until the next turn' : '';
        if (e.protect) add({ who: ownerOf(e.iid), kind: 'buff', text: `${name(e.iid)} is protected${until}`, cards: [card(e.iid)] });
        else if (e.n) add({ who: ownerOf(e.iid), kind: 'buff', text: `${name(e.iid)} gets <b>${e.n > 0 ? '+' : ''}${e.n}</b> Inspiration${until} <small>(now ${g.insp(e.iid)})</small>`, cards: [card(e.iid, true, String(g.insp(e.iid)))] });
        break;
      }
      case 'token': if (g.s.cards[e.iid]) add({ who: ownerOf(e.iid), kind: 'buff', text: e.token === 'treat' ? `${name(e.iid)} ${e.removed ? 'loses its' : 'gets a'} Treat` : `${name(e.iid)} gets ${esc(e.kind || 'a')}'s Present`, cards: [card(e.iid)] }); break;
      case 'unwrap': if (g.s.cards[e.iid]) add({ who: ownerOf(e.iid), kind: 'buff', text: `${name(e.iid)} unwraps ${esc(e.kind)}'s Present`, cards: [card(e.iid)] }); break;
      case 'protected': if (g.s.cards[e.iid]) add({ who: ownerOf(e.iid), kind: 'buff', text: `${name(e.iid)} is protected and stays`, cards: [card(e.iid)] }); break;
      case 'tap': if (g.s.cards[e.iid] && g.zoneOf(e.iid) === 'adventure') { if (e.src) add({ who: ownerOf(e.iid), kind: 'move', text: `${name(e.iid)} is tapped`, cards: [card(e.iid)] }); else tapped.push(e.iid); } break;
      case 'untap': if (e.src && g.s.cards[e.iid]) add({ who: ownerOf(e.iid), kind: 'move', text: `${nm(e.iid, seen(e.iid))} untaps`, cards: [card(e.iid, seen(e.iid))] }); break;
      case 'flip': if (e.src && g.s.cards[e.iid] && e.cause !== 'boost') add({ who: ownerOf(e.iid), kind: 'move', text: `${nm(e.iid, true)} turns face-${e.faceUp ? 'up' : 'down'}`, cards: [card(e.iid)] }); break;
      case 'planSwap': add({ who: e.player, kind: 'move', text: `${who(e.player)} ${v(e.player, 'switch', 'switches')} two Plans`, cards: [] }); break;
      case 'gameover': close(); contact = null; top({ turn: g.s.turn, who: e.winner, kind: 'over', text: `${esc(e.reason)}. ${e.winner === me ? 'You win!' : `${who(e.winner)} wins.`}`, cards: [], sub: [] }); break;
      case 'log': if (!DUP.test(e.text)) add({ who: null, kind: 'note', text: esc(e.text), cards: (e.iids || []).filter(x => g.s.cards[x] && seen(x)).slice(0, 4).map(x => card(x)) }); break;
    }
  }

  return { entries, onEvent, clear() { entries.length = 0; open = contact = promoted = replaced = null; pay = lane = null; tapped = []; } };
}

// The side panel: the newest few top-level entries, one line each with a small picture
export function renderSide(el, entries, esc) {
  const last = entries.filter(e => e.kind !== 'turn' || true).slice(-40).reverse();
  el.innerHTML = last.map(e => `<li class="lg-${e.kind}${e.who == null ? '' : ''}">${e.cards[0] ? `<img alt="" src="${esc(e.cards[0].img)}">` : ''}<span>${e.text}${e.sub.length ? ` <small class="more">+${e.sub.length}</small>` : ''}</span></li>`).join('');
}

// The full window: turns as sections (newest first), each entry with its cards, its text and what it caused
export function renderFull(el, entries, esc, me) {
  const byTurn = new Map(); for (const e of entries) { if (!byTurn.has(e.turn)) byTurn.set(e.turn, []); byTurn.get(e.turn).push(e); }
  const cards = cs => (cs.length ? `<div class="lfc">${cs.map(c => `<button data-cid="${esc(c.id)}" data-iid="${esc(c.iid)}" ${c.hidden ? 'data-hidden="1" tabindex="-1"' : ''} title="${esc(c.name)}"><img alt="${esc(c.name)}" src="${esc(c.img)}">${c.tag ? `<i>${esc(c.tag)}</i>` : ''}</button>`).join('')}</div>` : '');
  const one = (e, sub) => `<div class="lfl k-${e.kind} ${e.who == null ? '' : e.who === me ? 'mine' : 'theirs'}${sub ? ' sub' : ''}">${cards(e.cards)}<div class="lft"><p>${e.text}</p>${e.note ? `<p class="note">${esc(e.note)}</p>` : ''}</div></div>`;
  el.innerHTML = [...byTurn].reverse().map(([t, es]) => {
    const head = es.find(e => e.kind === 'turn');
    return `<section><h3>${head ? head.text : t ? `Turn ${t}` : 'Setup'}</h3>${es.filter(e => e !== head).map(e => `<div class="lfg">${one(e, false)}${e.sub.map(s => one(s, true)).join('')}</div>`).join('')}</section>`;
  }).join('');
}
