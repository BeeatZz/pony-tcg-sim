// Turns printed card text into a small program the engine can run.
// Card text in this game is very regular ("Choose 1 [Pet] in your Adventure Area, it gets
// +2 Inspiration until the end of turn."), so most cards are scripted by these patterns.
// Anything that doesn't match returns null and is listed as "not scripted yet".

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
const num = s => (s in NUM ? NUM[s] : parseInt(s, 10));

export function normalize(t) {
  return (t || '')
    .replace(/[｢「“”"]/g, m => (m === '｢' || m === '「' ? '[' : m === '“' || m === '”' || m === '"' ? '"' : m))
    .replace(/[｣」]/g, ']')
    .replace(/’/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/\bContract\b/g, 'Contact')          // known typo in some scene texts
    .replace(/Cost of Force of (\d)/g, 'Cost of Force of Harmony $1')
    .replace(/;\s*/g, ', ')
    .replace(/\{(?:treat for (?:you|me)!?|deliver present|unwrap present)\}\s*/gi, '')
    .replace(/\s*\(trigger the present's effect, then remove it\.?\)/gi, '')
    .replace(/(\d)\[/g, '$1 [')
    .replace(/<treat>/gi, 'Treat')
    .replace(/<([^>]+?)'s present>/gi, (m, w) => `Present:${w.trim()}`)
    .replace(/\byou can choose (\d+)/gi, 'choose up to $1')
    .replace(/\bmove the rest to the bottom of (?:the|your) deck\b/gi, 'move the rest to the bottom of the deck')
    .replace(/\bchoose (\d+) (face-up |face-down )?scenes?,/gi, 'choose $1 $2Scene in your Scene Area,')
    .replace(/\badorning items?\b/gi, 'Item')
    .replace(/ without "?everyday"? mark/gi, ' non-everyday')
    .replace(/\bInspo\b/gi, 'Inspiration')
    // v2.0 (SD02/BP05) English uses different words for the same things
    .replace(/\s*This effect cannot stack\.?/gi, '')
    .replace(/\bwith a Harmony cost of (\d+) or (less|more)/gi, 'with Cost of Force of Harmony $1 or $2')
    .replace(/\bHarmony cost\b/gi, 'Cost of Force of Harmony')
    .replace(/\bcosts? (\d+) less Harmony(?: to play)?(?: from (?:your )?Hand)?/gi, 'gets -$1 Cost of Force of Harmony')
    .replace(/\bcosts? 1 less Harmony to play from your Hand for each\b/gi, 'gets -1 Cost of Force of Harmony for each')
    .replace(/\bExchanges?\b/g, 'Contact')
    .replace(/\bwill not retire from (?:an? )?Contact( this turn)?/gi, (m, t) => 'will not retire in Contact' + (t ? ' until the end of turn' : ''))
    .replace(/\bput (it|them) into (?:your|the) (Adventure|Retirement) Area\b/gi, 'move $1 to $2 Area')
    .replace(/\bput (it|them) into (?:your|the) Story Area as (?:a|the) Plans?\b/gi, 'move $1 to Story Area, $1 becomes the Plan')
    .replace(/\bput the top card of your Deck into your Story Area as a Plan\b/gi, 'put the top card of your deck into your story area, it becomes the Plan')
    .replace(/\bput the top (\d+) cards? of your Deck into your Retirement Area\b/gi, 'move the top $1 cards of your deck to retirement area')
    .replace(/\b(?:flip|turn) (it|them) back face-up\b/gi, 'turn $1 up')
    .replace(/\bswap (?:their )?positions\b/gi, 'switch positions')
    .replace(/\bSwitches Positions\b/g, 'switches positions')
    .replace(/\b(?:can only be used|only usable) while\b/gi, 'only use when')
    .replace(/\bcan only be played if\b/gi, 'can only be played if')
    .replace(/\badorned\b/g, 'Adorned').replace(/\bAdorned with\b/g, 'adorned with')
    .replace(/\bput it on the bottom of the Deck\b/gi, 'put it on the bottom of the deck')
    .replace(/\bin random order\b/gi, '')
    .replace(/\s*\((?:At the start of the Rival's Contact Phase|Triggers? when)[^)]*\)\s*/gi, ' ')
    .replace(/\.\s+If you do(?: so)?,\s*/gi, ', if you do, ')
    .replace(/\.\s+If ([^.]+?), ([^.]+?) instead\./gi, ', if $1, $2 instead.')
    .replace(/\.\s+Unwrap it\./gi, ', unwrap it.')
    .replace(/\badditionally,? /gi, '')
    .replace(/\bswapped positions\b/gi, 'switched positions')
    .replace(/\bduring this Contact\b/gi, 'until the end of this Contact')
    .replace(/ from them and (add|move|put) /gi, ' from them, $1 ')
    .replace(/,? (?:move|put) the rest (?:on|to) the bottom of (?:the|your) Deck(?: in any order)?/gi, ', move the rest to the bottom of the deck')
    .replace(/,? put the rest into your Retirement Area/gi, ', move the rest to retirement area')
    .replace(/ in any order\b/gi, '')
    .replace(/(story area),? (?:and )?(?:it|they) becomes? (?:the|a) plans?/gi, '$1 as a Plan')
    .replace(/\bgets ([+-]\d+) Inspiration until the end of turn for each ([^.]+?)(?=\.|$)/gi, 'gets $1 Inspiration for each $2 until the end of turn')
    .replace(/\bThe next (.+?) you play from your Hand this turn gets\b/gi, 'The next $1 gets')
    .replace(/\bchoose (\d+) of your ((?:face-up |face-down )?(?:Everyday )?)Scenes,/gi, 'choose $1 $2Scene in your Scene Area,')
    .replace(/\bOnly an? (.+?) can be adorned with this Item\./gi, 'Only adorn $1.')
    .replace(/\bput them back on top of your Deck\b/gi, 'put them on the top of your deck')
    .replace(/\bmove it to 1 empty Slot\b/gi, 'move it to an empty slot')
    .replace(/\s+,/g, ',').replace(/\s+\./g, '.')
    .trim();
}

const ZONES = { adventure: 'adventure', retirement: 'retired', scene: 'scenes', story: 'plans', hand: 'hand' };

// "other [Earth Pony] with Cost of Force of Harmony 3 or less" -> filter object
export function parseFilter(src) {
  let s = ' ' + src.trim().replace(/\.$/, '') + ' ';
  const f = {};
  const take = (re, fn) => { const m = s.match(re); if (m) { fn(m); s = s.replace(re, ' '); return true; } return false; };
  take(/ other /i, () => (f.other = true));
  take(/ non-everyday /i, () => (f.everyday = false));
  take(/ non \[([^\]]+)\] /i, m => (f.kwNot = m[1].trim()));
  take(/ untapped /i, () => (f.tapped = false));
  take(/ tapped /i, () => (f.tapped = true));
  take(/ face-up /i, () => (f.faceUp = true));
  take(/ face-down /i, () => (f.faceUp = false));
  take(/\[([^\]]+)\](?: or \[([^\]]+)\])+/, m => (f.kwAny = m[0].match(/\[([^\]]+)\]/g).map(x => x.slice(1, -1).trim())));
  take(/\[([^\]]+)\](?:,? \[([^\]]+)\])+,? and \[([^\]]+)\]/, m => (f.kwAny = m[0].match(/\[([^\]]+)\]/g).map(x => x.slice(1, -1).trim())));
  take(/\[([^\]]+)\](?: and \[([^\]]+)\])+/, m => (f.kwAny = m[0].match(/\[([^\]]+)\]/g).map(x => x.slice(1, -1).trim())));
  while (take(/\[([^\]]+)\]/, m => (f.kw = f.kw || []).push(m[1].trim()))) { /* keywords */ }
  take(/ (?:that has|with) no item /i, () => (f.adorned = false));
  take(/ with (?:a )?cost of force of harmony (\d+) or (less|more) /i, m => (m[2].toLowerCase() === 'less' ? (f.costLE = +m[1]) : (f.costGE = +m[1])));
  take(/ with (?:an? )?inspiration (\d+) or (less|more) /i, m => (m[2].toLowerCase() === 'less' ? (f.inspLE = +m[1]) : (f.inspGE = +m[1])));
  take(/ adorned with (?:an? )?items? /i, () => (f.adorned = true));
  take(/ (events?|items?|characters?) or (events?|items?|characters?) /i, m => (f.typeAny = [m[1], m[2]].map(x => x.toLowerCase().replace(/s$/, ''))));
  take(/ not adorned with an item /i, () => (f.adorned = false));
  take(/ with (?:a|an) \{(\w+)\} or \{(\w+)\} (?:effect|ability) /i, m => (f.triggerAny = [m[1].toLowerCase(), m[2].toLowerCase()]));
  take(/ with (?:a|an) \{(\w+)\} (?:effect|ability) /i, m => (f.trigger = m[1].toLowerCase()));
  take(/ with different names /i, () => (f.agg = 'distinct'));
  take(/ with the same name /i, () => (f.agg = 'same'));
  take(/ with odd inspiration /i, () => (f.odd = true));
  take(/ with even inspiration /i, () => (f.odd = false));
  take(/ that has (?:moved|been moved) or switched positions this turn /i, () => (f.movedThisTurn = true));
  take(/ of yours /i, () => {});
  take(/ (?:with a|that has an?) treat /i, () => (f.treat = true));
  take(/ (?:that has |with )?no treat /i, () => (f.treat = false));
  take(/ (?:with a|that has an?) present /i, () => (f.present = true));
  take(/ (?:that has |with )?no present /i, () => (f.present = false));
  take(/ with \{inspiration boost\} /i, () => (f.hasBoost = true));
  take(/ everyday /i, () => (f.everyday = true));
  take(/ plans? /i, () => (f.type = 'plan'));
  take(/ empty slots? /i, () => (f.type = 'empty'));
  take(/ (characters?|items?|events?|scenes?|cards?|presents?) /i, m => (f.type = m[1].toLowerCase().replace(/s$/, '')));
  if (f.type === 'present') { f.type = 'character'; f.present = true; }
  if (s.trim()) return null;                         // something we don't understand
  if (f.type === 'card') delete f.type;
  if (!f.type && (f.kw || f.kwAny)) { f.type = 'character'; f.named = true; }   // a bare [Name] can also name an Event or Item card
  return f;
}

function parseWhere(side, zone) {
  return {
    side: /each/i.test(side) ? 'each' : /your and your rival's|either|both|any/i.test(side) ? 'any' : /rival/i.test(side) ? 'rival' : 'self',
    zone: ZONES[zone.toLowerCase()],
  };
}

// "the number of [Pegasus] Characters in your Retirement Area" -> { filter, side, zone }
function parseCount(src) {
  const m = src.trim().match(/^(?:the number of )?(.+?) in (your and your rival's|your|rival's|either player's) (adventure|retirement|scene|story|hand)(?: areas?)?$/i);
  if (!m) return null;
  const filter = parseFilter(m[1]); if (!filter) return null;
  return { filter, ...parseWhere(m[2], m[3]) };
}
const CMP = { 'is less than or equal to': '<=', 'is greater than or equal to': '>=', 'is less than': '<', 'is greater than': '>', 'equals': '==', 'is equal to': '==', 'is fewer than': '<', 'is more than': '>' };
const CMP_RE = '(is less than or equal to|is greater than or equal to|is less than|is greater than|equals|is equal to|is fewer than|is more than)';

// "there is any other [Earth Pony] in your Adventure Area"
export function parseCond(src) {
  const c2 = parseCond2(src); if (c2) return c2;
  return parseCond1(src);
}
function parseCond2(src) {
  const s = src.trim().replace(/^(?:if|while|only use when|can only be played if|when)\s+/i, '').replace(/\.$/, '');
  let m;
  // "the number of X in Y is N or more" / "is 3 or more"
  if ((m = s.match(/^the number of (.+?) is (\d+) or (more|less)$/i))) { const c = parseCount(m[1]); return c ? { count: c, op: /more/i.test(m[3]) ? '>=' : '<=', n: +m[2] } : null; }
  // "the number of A ... <cmp> the number of B ..."
  if ((m = s.match(new RegExp('^the number of (.+?) ' + CMP_RE + ' the number of (.+)$', 'i')))) { const a = parseCount(m[1]), b = parseCount(m[3]); return a && b ? { compare: [a, CMP[m[2].toLowerCase()], b] } : null; }
  // "you have a [Twilight Sparkle] Character in your Adventure Area"
  if ((m = s.match(/^you have (?:an?|any) (.+?) in your (adventure|retirement|scene|hand|story)(?: area)?$/i))) { const c = parseCount(`${m[1]} in your ${m[2]}`); return c ? { count: c, op: '>=', n: 1 } : null; }
  if ((m = s.match(/^you have an? (.+?) character in your adventure area$/i))) { const f = parseFilter(`[${m[1]}] character`); return f ? { count: { filter: f, side: 'self', zone: 'adventure' }, op: '>=', n: 1 } : null; }
  if ((m = s.match(/^there is an? (.+?) in your (adventure|retirement|scene|hand|story)(?: area)?$/i))) { const c = parseCount(`${m[1]} in your ${m[2]}`); return c ? { count: c, op: '>=', n: 1 } : null; }
  if (/^(?:a|any) characters? of yours retired this turn$/i.test(s)) return { retiredThisTurn: 'self', n: 1 };
  if (/^a character retired this way$/i.test(s)) return { lastExists: true };
  if (/^you have a character with a \{(\w+)\} or \{(\w+)\} effect in your adventure area$/i.test(s)) { const mm = s.match(/\{(\w+)\} or \{(\w+)\}/); return { count: { filter: { type: 'character', triggerAny: [mm[1].toLowerCase(), mm[2].toLowerCase()] }, side: 'self', zone: 'adventure' }, op: '>=', n: 1 }; }
  if ((m = s.match(/^this character has (?:moved|been moved) or switched positions (?:in your adventure area )?this turn$/i)) || (m = s.match(/^it has moved or switched positions in this turn$/i)) || (m = s.match(/^the adorned character has moved or switched positions in your adventure area this turn$/i))) return { movedThisTurn: true };
  if (/^any face-down scene in your scene area is turned up in this turn$/i.test(s)) return { sceneTurnedUp: true };
  if (/^there is an untapped scene in your scene area$/i.test(s) || /^you have an untapped scene card$/i.test(s)) return { count: { filter: { type: 'scene', tapped: false }, side: 'self', zone: 'scenes' }, op: '>=', n: 1 };
  if (/^the (?:pre-plan|plan) is \[([^\]]+)\]$/i.test(s)) return { preplanIs: s.match(/\[([^\]]+)\]/)[1] };
  if (/^there is any character in rival's adventure area and no character in your adventure area$/i.test(s)) return { rivalOnly: true };
  if (/^this item adorns one of your characters$/i.test(s)) return null;
  return null;
}
function parseCond1(src) {
  const s = src.trim().replace(/^(?:if|while|only use when|can only be played if|when)\s+/i, '');
  let m;
  if ((m = s.match(/^it is (?:your|rival's) turn$/i))) return { turn: /your/i.test(s) ? 'self' : 'rival' };
  if ((m = s.match(/^there (?:is|are) (any|no|(\d+) or (more|less)|(\d+)) (.+?) in (your and your rival's|your|rival's|either player's) (adventure|retirement|scene|story|hand)(?: areas?)?$/i))) {
    const filter = parseFilter(m[5]);
    if (!filter) return null;
    const where = parseWhere(m[6], m[7]);
    let op = '>=', n = 1;
    if (/^no$/i.test(m[1])) { op = '=='; n = 0; }
    else if (m[2]) { n = +m[2]; op = m[3].toLowerCase() === 'more' ? '>=' : '<='; }
    else if (m[4]) { n = +m[4]; op = '=='; }
    return { count: { filter, ...where }, op, n };
  }
  if ((m = s.match(/^you have (\d+) or (more|less) cards in (?:your )?hand$/i))) return { hand: { op: m[2] === 'more' ? '>=' : '<=', n: +m[1] } };
  if (/^rival has more plans than you(?: in (?:the )?story area)?$/i.test(s)) return { morePlans: 'rival' };
  if (/^(?:the )?cards in your hand are (?:less|fewer) than (?:the )?cards in rival's hand$/i.test(s)) return { handLess: true };
  if (/^the number of characters in your adventure area is less than the number of characters in rival's adventure area$/i.test(s)) return { fewerChars: true };
  if ((m = s.match(/^this character is adorned with (?:an )?items?$/i))) return { selfAdorned: true };
  if (/^you have no more face-down scenes than face-up scenes in your scene area$/i.test(s)) return { scenesBalance: true };
  if (/^there is any character in rival's adventure area and no character in your adventure area$/i.test(s)) return { rivalOnly: true };
  if ((m = s.match(/^that character has inspiration (\d+) or (more|less)$/i))) return { lastInsp: { op: m[2] === 'more' ? '>=' : '<=', n: +m[1] } };
  if ((m = s.match(/^there are ((?:\[[^\]]+\],? )+and \[[^\]]+\]) in your adventure area(?: at the same time)?$/i))) return { allKw: m[1].match(/\[([^\]]+)\]/g).map(x => x.slice(1, -1)) };
  if (/^you have more plans than rival(?: in (?:the )?story area)?$/i.test(s)) return { morePlans: 'self' };
  if ((m = s.match(/^this character has (?:a|no) (treat|present)$/i))) return { selfHas: m[1].toLowerCase(), not: /no/i.test(s) };
  if ((m = s.match(/^the discarded card is (.+)$/i))) { const f = parseFilter(m[1]); return f ? { lastDiscard: f } : null; }
  return null;
}

const UNTIL = s => (!s ? 'perm' : /contact/i.test(s) ? 'contact' : 'turn');

// What happens to the chosen card(s): "it gets +2 Inspiration until the end of turn"
function parseAct(src) {
  const s = src.trim().replace(/^(?:and |then )/i, '');
  let m;
  if ((m = s.match(/^(?:it|they|them|each of them) gets? ([+-]\d+) inspiration(?: until the end of (turn|this contact))?$/i))) return { act: 'buff', n: +m[1], until: UNTIL(m[2]) };
  if (/^(?:to )?retire(?: it| them)?$/i.test(s) || /^(?:it|they) retires?$/i.test(s)) return { act: 'retire' };
  if (/^(?:add (?:it|them) to (?:your )?hand)$/i.test(s) || /^(?:return (?:it|them) to (?:its owner's |your )?hand)$/i.test(s)) return { act: 'toHand' };
  if (/^(?:move (?:it|them) to (?:your )?adventure area)$/i.test(s)) return { act: 'toAdventure' };
  if (/^(?:move (?:it|them) to (?:the |your )?retirement area)$/i.test(s)) return { act: 'toRetired' };
  if (/^untap (?:it|them)$/i.test(s)) return { act: 'untap' };
  if (/^tap (?:it|them)$/i.test(s)) return { act: 'tap' };
  if (/^(?:put|place) (?:it|them) (?:on|at) the bottom of (?:the|your) deck$/i.test(s)) return { act: 'toDeckBottom' };
  if (/^(?:put|place) (?:it|them) (?:on|at) the top of (?:the|your) deck$/i.test(s)) return { act: 'toDeckTop' };
  if ((m = s.match(/^this character gets ([+-]\d+) inspiration(?: until the end of (turn|this contact))?$/i))) return { act: 'selfBuff', n: +m[1], until: UNTIL(m[2]) };
  if ((m = s.match(/^(?:it|they|them) gets? ([+-]\d+) inspiration for each (.+?) in (your and your rival's|your|rival's) (adventure|retirement|scene|hand|story)(?: areas?)?(?: until the end of (turn|this contact))?$/i))) {
    const f = parseFilter(m[2]); if (!f) return null;
    return { act: 'buff', n: +m[1], until: UNTIL(m[5]), per: { filter: f, side: /and/i.test(m[3]) ? 'any' : /rival/i.test(m[3]) ? 'rival' : 'self', zone: ZONES[m[4].toLowerCase()] } };
  }
  if (/^put 1 treat on (?:it|them)(?: separately)?$/i.test(s)) return { act: 'treat' };
  if ((m = s.match(/^put 1 present:(.+?) or present:(.+?) on (?:it|them)$/i))) return { act: 'present', kinds: [m[1], m[2]] };   // the player picks one
  if ((m = s.match(/^put 1 present:(.+?) on (?:it|them)(?: separately)?$/i))) return { act: 'present', kind: m[1] };
  if (/^unwrap (?:it|them)$/i.test(s)) return { act: 'unwrap' };
  if (/^remove (?:it|them)$/i.test(s)) return { act: 'remove' };
  if (/^remove (?:the|its) treat(?: on (?:it|them))?$/i.test(s)) return { act: 'removeTreat' };
  if (/^look at (?:it|them)$/i.test(s)) return { act: 'look' };
  if (/^(?:move|put) (?:it|them) to (?:your )?story area as (?:the|a) plans?$/i.test(s)) return { act: 'toPlan' };
  if (/^remove (?:the|its) treat on this character$/i.test(s)) return { act: 'removeTreat' };
  if ((m = s.match(/^put 1 present:(.+?) on each of them$/i))) return { act: 'present', kind: m[1] };
  if (/^adorn this character with it$/i.test(s)) return { act: 'adornSelf' };
  if (/^move (?:it|them) to (?:an|1) empty slot in your adventure area$/i.test(s)) return { act: 'moveSlot' };
  if ((m = s.match(/^(?:it|they) gets? ([+-]\d+) inspiration until the end of turn,? if it has moved or switched positions in this turn,? it gets ([+-]\d+) inspiration instead$/i))) return { act: 'buffIf', n: +m[1], n2: +m[2], cond: { lastMoved: true }, until: 'turn' };
  if ((m = s.match(/^(?:it|they) gains? all of the discarded card's keywords until the end of turn$/i))) return { act: 'gainKw' };
  if (/^(?:it|they) will not retire in contact until the end of turn$/i.test(s)) return { act: 'protect', until: 'turn' };
  if (/^rival can ?not use its \{inspiration boost\} until the end of turn$/i.test(s)) return { act: 'noBoost' };
  if (/^(?:switch|switches) positions? with this character$/i.test(s)) return { act: 'swapSelf' };
  if (/^move (?:it|them) to the bottom of (?:its owner's |rival's |your )?scene deck$/i.test(s)) return { act: 'toSceneBottom' };
  if (/^(?:flip|turn) (?:it|them) (?:face-?)?down$/i.test(s)) return { act: 'faceDown' };
  if (/^(?:flip|turn) (?:it|them) (?:face-?)?up$/i.test(s)) return { act: 'faceUp' };
  if ((m = s.match(/^(?:it|they) (?:won't|will not|can't|cannot) retire in contact(?: until the end of (turn|this contact))?$/i))) return { act: 'protect', until: UNTIL(m[1] || 'turn') };
  if (/^move (?:it|them) to an empty slot in your adventure area$/i.test(s)) return { act: 'moveSlot' };
  if (/^flip (?:it|them) face-up$/i.test(s)) return { act: 'faceUp' };
  return null;
}

function parseActs(src) {
  const parts = src.split(/,\s*(?:and |then )?|\s+and\s+(?=(?:it|they|add|untap|tap|move|put)\b)/i).filter(Boolean);
  const acts = parts.map(parseAct);
  return acts.every(Boolean) ? acts : null;
}

// Newer and rarer sentence shapes
function parseSentenceV2(s) {
  let m;
  if ((m = s.match(/^if (.+?), (.+?),? otherwise,? (.+)$/i))) { const cond = parseCond(m[1]), a = parseSentence(m[2]), b = parseSentence(m[3]); if (cond && a && b) return [{ op: 'instead', cond, then: a, else: b }]; }
  if ((m = s.match(/^(?:you may|you can) (.+?),? if you do(?: so)?,? (.+)$/i)) && !/^discard/i.test(m[1])) {
    const first = parseSentence(m[1]), then = parseSentence(m[2]);
    if (first && then && first.length === 1 && ['choose', 'swapPair'].includes(first[0].op)) return [{ op: 'clearLast' }, { ...first[0], upTo: true }, { op: 'if', cond: { lastExists: true }, then }];
  }
  if ((m = s.match(/^(?:you may )?choose 2 (.+?) in your adventure area and switch positions$/i))) { const f = parseFilter(m[1]); return f ? [{ op: 'swapPair', side: 'self', filter: f, optional: /^you may/i.test(s) }] : null; }
  if ((m = s.match(/^retire (\d+) (.+?) in (your|rival's) adventure area$/i))) { const f = parseFilter(m[2]); return f ? [{ op: 'choose', n: +m[1], filter: f, side: /rival/i.test(m[3]) ? 'rival' : 'self', zone: 'adventure', acts: [{ act: 'retire' }] }] : null; }
  if ((m = s.match(/^each player draws (\d+) cards?$/i))) return [{ op: 'draw', n: +m[1] }, { op: 'draw', n: +m[1], who: 'rival' }];
  if ((m = s.match(/^this event gets ([+-]\d+) cost of force of harmony for each .+? in (?:your|rival's) (?:adventure|retirement|hand|scene) areas?(?:[,.]\s*(.+))?$/i))) return m[2] ? compileEffect(m[2]) : [];   // the discount is handled when paying
  if ((m = s.match(/^until the end phase of rival's next turn, all (.+?) in your adventure area get ([+-]\d+) inspiration$/i))) { const f = parseFilter(m[1]); return f ? [{ op: 'massBuff', filter: f, side: 'self', n: +m[2], until: 'next' }] : null; }
  if (/^until the end phase of rival's next turn, that character's inspiration cannot be lowered by rival's effects$/i.test(s)) return [{ op: 'lastAct', act: { act: 'shield' } }];
  if (/^until the end phase of rival's next turn, that character cannot move or switch positions$/i.test(s)) return [{ op: 'lastAct', act: { act: 'pin' } }];
  if (/^if that character's inspiration was reduced to 0(?: or less)? by this effect, retire it$/i.test(s)) return [{ op: 'if', cond: { lastInsp: { op: '<=', n: 0 } }, then: [{ op: 'lastAct', act: { act: 'retire' } }] }];
  if (/^this character (?:won't|will not|can't) retire in contact(?: until the end of turn)?$/i.test(s)) return [{ op: 'selfAct', act: { act: 'protect', until: 'turn' } }];
  if ((m = s.match(/^look at (\d+) of your plans,? then you may switch positions or return them to their original positions$/i))) return [{ op: 'swapPlans', n: +m[1] }];
  if (/^choose 1 of your plans,? reveal it,? then return it face-down,? if that plan has a \{pre-?plan\} effect,? this character gets ([+-]\d+) inspiration until the end of turn$/i.test(s)) return [{ op: 'peekPlan', n: +s.match(/([+-]\d+) inspiration/i)[1] }];
  if (/^choose 1 of your plans,? reveal it,? then return it face-down$/i.test(s)) return [{ op: 'peekPlan', n: 0 }];
  if ((m = s.match(/^if that plan has a \{pre-?plan\} effect,? this character gets ([+-]\d+) inspiration until the end of turn$/i))) return [{ op: 'peekPlanBuff', n: +m[1] }];
  if (/^if the discarded card is a character,? this character gains all of the discarded card's keywords until the end of turn$/i.test(s)) return [{ op: 'selfAct', act: { act: 'gainKw' } }];
  if ((m = s.match(/^discard 1 character card,? then choose 1 character in rival's adventure area with inspiration less than or equal to the discarded character's inspiration and retire it$/i))) return [{ op: 'discard', n: 1, filter: { type: 'character' } }, { op: 'choose', n: 1, filter: { type: 'character', inspLEDiscard: true }, side: 'rival', zone: 'adventure', acts: [{ act: 'retire' }] }];
  if ((m = s.match(/^discard 1 character card,? then (.+)$/i))) { const rest = parseSentence(m[1]); return rest ? [{ op: 'discard', n: 1, filter: { type: 'character' } }, ...rest] : null; }
  if (/^choose 1 character in each adventure area,? if the two chosen characters have the same name, retire the chosen character in rival's adventure area$/i.test(s)) return [{ op: 'sameNameRetire' }];
  if ((m = s.match(/^choose 2 characters that have the same inspiration in your adventure area,? they get ([+-]\d+) inspiration until the end of turn$/i))) return [{ op: 'chooseSameInsp', n: +m[1] }];
  if ((m = s.match(/^choose 1 item in rival's adventure area and move it to another character in rival's adventure area that can be adorned with it$/i))) return [{ op: 'moveItem', side: 'rival' }];
  if ((m = s.match(/^reveal up to (\d+) cards in your hand,? for each (.+?) revealed this way,? all (.+?) in your adventure area get ([+-]\d+) inspiration until the end of turn$/i))) { const f = parseFilter(m[2]), g = parseFilter(m[3]); return f && g ? [{ op: 'revealHand', n: +m[1], count: f, then: [{ op: 'massBuff', filter: g, side: 'self', n: +m[4], until: 'turn', perRevealed: true }] }] : null; }
  if ((m = s.match(/^you may reveal up to (\d+) cards in your hand,? if you revealed (\d+) characters with different names,? (.+)$/i))) { const then = parseSentence(m[3]); return then ? [{ op: 'revealHand', n: +m[1], need: +m[2], distinct: true, then }] : null; }
  if ((m = s.match(/^you may reveal 1 character in your hand,? then choose 1 character with the same name in your retirement area and add it to hand$/i))) return [{ op: 'revealHandSameName' }];
  if ((m = s.match(/^look at 1 random card in rival's hand,? you may discard 1 card of the same type as the card you looked at,? if you do,? (.+)$/i))) { const then = parseSentence(m[1]); return then ? [{ op: 'peekRandom' }, { op: 'optDiscard', n: 1, filter: { samePeek: true }, then }] : null; }
  if (/^look at 1 random card in rival's hand$/i.test(s)) return [{ op: 'peekRandom' }];
  if ((m = s.match(/^rival reveals 1 card from hand,? you can discard 1 card that shares the same type with that card,? if you do(?: so)?,? (.+)$/i))) { const then = parseSentence(m[1]); return then ? [{ op: 'rivalReveal' }, { op: 'optDiscard', n: 1, filter: { samePeek: true }, then }] : null; }
  if ((m = s.match(/^each player chooses (\d+) cards? in their hand and puts? (?:it|them) on the bottom of their deck,? then each player draws (\d+) cards?$/i))) return [{ op: 'eachHandToBottom', n: +m[1] }, { op: 'draw', n: +m[2] }, { op: 'draw', n: +m[2], who: 'rival' }];
  if (/^adorn 1 character in your adventure area with this item$/i.test(s)) return [{ op: 'adornFromPlan' }];
  if ((m = s.match(/^choose 1 character adorned with an item in your adventure area,? this turn, that character cannot advance the story, and it gains "\{triumph\} (.+?)\.?"$/i))) { const prog = compileEffect(m[1]); return prog ? [{ op: 'choose', n: 1, filter: { type: 'character', adorned: true }, side: 'self', zone: 'adventure', acts: [{ act: 'tempTrigger', trigger: 'triumph', text: m[1], prog }, { act: 'noPromote' }] }] : null; }
  if ((m = s.match(/^if this character replaced an? (.+?), (.+)$/i))) { const f = parseFilter(m[1]), then = parseSentence(m[2]); return f && then ? [{ op: 'if', cond: { replaced: f }, then }] : null; }
  return null;
}

// One sentence -> list of steps
function parseSentence(src) {
  let s = src.trim().replace(/\.$/, '');
  let m;
  const v2 = parseSentenceV2(s); if (v2) return v2;
  // conditional prefix
  if ((m = s.match(/^if (.+?), (.+)$/i))) {
    const cond = parseCond(m[1]);
    const then = cond && parseSentence(m[2]);
    if (cond && then) return [{ op: 'if', cond, then }];
  }
  if ((m = s.match(/^draw (\d+|a|an|one|two|three) cards?$/i))) return [{ op: 'draw', n: num(m[1].toLowerCase()) }];
  if ((m = s.match(/^rival draws (\d+|a|one) cards?$/i))) return [{ op: 'draw', n: num(m[1].toLowerCase()), who: 'rival' }];
  if ((m = s.match(/^discard (\d+|a|one) cards?(?:,? (?:then )?(.+))?$/i))) {
    const first = { op: 'discard', n: num(m[1].toLowerCase()) };
    if (!m[2]) return [first];
    const rest = parseSentence(m[2]);
    if (rest) return [first, ...rest];
  }
  if ((m = s.match(/^draw (\d+|a|one) cards?,? (?:then )?(.+)$/i))) {
    const rest = parseSentence(m[2]);
    if (rest) return [{ op: 'draw', n: num(m[1].toLowerCase()) }, ...rest];
  }
  if ((m = s.match(/^add (\d+|a|one) scenes?$/i))) return [{ op: 'addScene', n: num(m[1].toLowerCase()) }];
  if ((m = s.match(/^(?:move|put) the top (\d+) cards? of your deck (?:to|into) (?:your |the )?retirement area(?:,? (?:then )?(.+))?$/i))) {
    const first = { op: 'mill', n: +m[1] };
    if (!m[2]) return [first];
    const rest = parseSentence(m[2]);
    return rest ? [first, ...rest] : null;
  }
  if ((m = s.match(/^choose (\d+) (\[[^\]]+\]) and (\d+) (\[[^\]]+\]) in your adventure area,? (?:they|both) get ([+-]\d+) inspiration(?: until the end of (turn|this contact))?$/i))) {
    const a = parseFilter(m[2]), b = parseFilter(m[4]);
    const act = { act: 'buff', n: +m[5], until: UNTIL(m[6]) };
    return [{ op: 'choose', n: +m[1], filter: a, side: 'self', zone: 'adventure', acts: [act] }, { op: 'choose', n: +m[3], filter: b, side: 'self', zone: 'adventure', acts: [act] }];
  }
  if ((m = s.match(/^until the end of turn, (?:each time|whenever|when) a characters? in (rival's|your) adventure area retires? in contact, (.+)$/i)) || (m = s.match(/^until the end of turn, (?:each time|whenever|when) (rival's|your) characters? retires? in contact, (.+)$/i))) {
    const prog = parseSentence(m[2]);
    return prog ? [{ op: 'delayed', until: 'turn', on: 'retireContact', side: /rival/i.test(m[1]) ? 'rival' : 'self', prog }] : null;
  }
  if (/^you win the game$/i.test(s)) return [{ op: 'win' }];
  if ((m = s.match(/^this character gets ([+-]\d+) inspiration(?: until the end of (turn|this contact))?$/i))) return [{ op: 'selfBuff', n: +m[1], until: UNTIL(m[2]) }];
  if ((m = s.match(/^untap this character$/i))) return [{ op: 'untapSelf' }];
  if ((m = s.match(/^it gets ([+-]\d+) inspiration(?: until the end of (turn|this contact))?$/i))) return [{ op: 'targetBuff', n: +m[1], until: UNTIL(m[2] || 'turn') }];
  if ((m = s.match(/^choose (\d+) cards? (?:from|in) rival's hand randomly,? (?:and )?(?:move|put) (?:it|them) to (?:the |rival's )?retirement area$/i))) return [{ op: 'randomDiscard', n: +m[1] }];
  // "choose 2 ... in your and your Rival's ... Areas separately": one on each side
  if ((m = s.match(/^choose 2 (.+?) in your and your rival's (scene|adventure) areas separately,? (.+)$/i))) { const r = compileEffect('choose 1 ' + m[1].replace(/s$/, '') + ' in each ' + m[2] + ' area, ' + m[3]); if (r) return r; }
  if ((m = s.match(/^choose 1 (.+?) in your and your rival's (scene|adventure) areas separately,? (.+)$/i))) { const r = compileEffect('choose 1 ' + m[1] + ' in each ' + m[2] + ' area, ' + m[3].replace(/\bthem\b/, 'it')); if (r) return r; }
  // Choose N <filter> in <zone>, <acts> | Choose N <filter> in <zone> to Retire
  if ((m = s.match(/^choose (up to )?(\d+|a|one|two) (.+?) (?:in|from|on) (your and your rival's|your|rival's|either player's|any player's|each) (adventure|retirement|scene|story|hand)(?: areas?)?(?: separately)?(?: randomly)?(?:,| and|,? then)? ?(.*)$/i))) {
    const filter = parseFilter(m[3]);
    const where = parseWhere(m[4], m[5]);
    const acts = filter && parseActs(m[6]);
    if (filter && acts) return [{ op: 'choose', upTo: !!m[1], n: num(m[2].toLowerCase()), filter, ...where, acts }];
  }
  // All/Other <filter> in your Adventure Area get +N Inspiration [until end of turn]
  if ((m = s.match(/^(all|other|each) (.+?) in (your|rival's) adventure area gets? ([+-]\d+) inspiration(?: until the end of (turn|this contact))?$/i))) {
    const filter = parseFilter(m[2]);
    if (!filter) return null;
    if (/other/i.test(m[1])) filter.other = true;
    return [{ op: 'massBuff', filter, side: /rival/i.test(m[3]) ? 'rival' : 'self', n: +m[4], until: UNTIL(m[5]) }];
  }
  // Reveal the top N cards of your Deck, choose M <filter> from them, add them to Hand, move the rest to Retirement Area
  if ((m = s.match(/^reveal the top (\d+) cards? of (?:your|the) deck,? choose (up to )?(\d+|a|one|two) (.+?) from (?:them|among them),? add (?:it|them) to (?:your )?hand,? (?:and )?(?:move|put|place) the rest (?:to (?:the |your )?retirement area|on (?:the )?bottom of (?:the|your) deck(?: in any order)?)$/i))) {
    const filter = parseFilter(m[4]);
    if (!filter) return null;
    return [{ op: 'reveal', n: +m[1], pick: num(m[3].toLowerCase()), upTo: true, filter, rest: /retirement/i.test(s) ? 'retired' : 'bottom' }];
  }
  if ((m = s.match(/^reveal the top (\d+) cards? of (?:your|the) deck,? choose (?:(up to )?(\d+|a|one|two) )?(.+?) from (?:them|among them),? add (?:it|them) to (?:your )?hand$/i))) {
    const filter = parseFilter(m[4]); if (!filter) return null;
    return [{ op: 'reveal', n: +m[1], pick: m[3] ? num(m[3].toLowerCase()) : 1, upTo: true, filter, rest: 'bottom' }];
  }
  if ((m = s.match(/^reveal the top card of (?:your|the) deck,? if it is (?:an? )?(.+?), (.+)$/i))) {
    const filter = parseFilter(m[1]); const then = parseSentence(m[2]);
    return filter && then ? [{ op: 'revealIf', filter, then }] : null;
  }
  if (/^reveal the top card of (?:your|the) deck,? (?:and )?put it (?:at|on) the top or (?:the )?bottom of (?:your|the) deck$/i.test(s)) return [{ op: 'topOrBottom' }];
  if ((m = s.match(/^retire all (.+?) in (your|rival's|each player's|both players') adventure area$/i))) {
    const filter = parseFilter(m[1]); if (!filter) return null;
    return [{ op: 'massRetire', filter, side: /rival/i.test(m[2]) ? 'rival' : /your/i.test(m[2]) ? 'self' : 'any' }];
  }
  const per = (f, sd, z) => { const filter = parseFilter(f); return filter ? { filter, side: /and/i.test(sd) ? 'any' : /rival/i.test(sd) ? 'rival' : 'self', zone: ZONES[z.toLowerCase()] } : null; };
  if (/^then,? /i.test(s)) return parseSentence(s.replace(/^then,? /i, ''));
  if ((m = s.match(/^draw (\d+|a|one) cards? for each (.+?) in (your and your rival's|your|rival's) (adventure|retirement|scene|hand|story)(?: areas?)?$/i))) { const pp = per(m[2], m[3], m[4]); return pp ? [{ op: 'draw', n: num(m[1].toLowerCase()), per: pp }] : null; }
  if ((m = s.match(/^draw (\d+|a|one) cards?,? (?:and )?draw (\d+|a|one) more cards? for each (.+?) in (your and your rival's|your|rival's) (adventure|retirement|scene|hand|story)(?: areas?)?$/i))) { const pp = per(m[3], m[4], m[5]); return pp ? [{ op: 'draw', n: num(m[1].toLowerCase()) }, { op: 'draw', n: num(m[2].toLowerCase()), per: pp }] : null; }
  if ((m = s.match(/^(.+?),? if (.+?), (.+?) instead$/i))) {
    const base = parseSentence(m[1]), cond = parseCond(m[2]), alt = parseSentence(m[3]);
    if (!(base && cond && alt)) return null;
    const last = base[base.length - 1];
    if (alt.length === 1 && alt[0].op === 'targetBuff' && last.op === 'choose' && last.acts.length === 1 && last.acts[0].act === 'buff')
      return [...base.slice(0, -1), { ...last, acts: [{ act: 'buffIf', n: last.acts[0].n, n2: alt[0].n, cond, until: last.acts[0].until }] }];
    return [{ op: 'instead', cond, then: alt, else: base }];
  }
  if ((m = s.match(/^this character gets ([+-]\d+) inspiration for each (.+?) in (your and your rival's|your|rival's) (adventure|retirement|scene|hand|story)(?: areas?)?(?: until the end of (turn|this contact))?$/i))) { const pp = per(m[2], m[3], m[4]); return pp ? [{ op: 'selfBuff', n: +m[1], until: UNTIL(m[5] || 'turn'), per: pp }] : null; }
  if (/^(?:move|put) this character to (?:your )?adventure area$/i.test(s)) return [{ op: 'selfToAdventure' }];
  if (/^(?:move|put) this character to (?:your )?story area as (?:the|a) plan$/i.test(s)) return [{ op: 'selfToPlan' }];
  if (/^(?:move|put) the top card of your deck (?:to|into) (?:your )?story area as (?:the|a) plan$/i.test(s)) return [{ op: 'deckToPlan' }];
  if ((m = s.match(/^(?:move|put) (\d+) (?:cards? from (?:your )?)?hand to (?:your )?story area as (?:the|a) plans?$/i))) return [{ op: 'handToPlan', n: +m[1] }];
  // "then return them in any order" (the normaliser drops "in any order") lets you rearrange them; "in original order" doesn't
  if ((m = s.match(/^look at (?:each|all) plans? in (your|rival's) story area(?:,? then return them( in (?:original|the original) order)?)?$/i))) return [{ op: 'lookPlans', side: /rival/i.test(m[1]) ? 'rival' : 'self', ...(/then return them$/i.test(s) && !/rival/i.test(m[1]) ? { reorder: true } : {}) }];
  if ((m = s.match(/^(rival )?adds? (\d+|a|one) (face-up |face-down )?scenes?(?:,? (?:and )?tap (?:it|them))?$/i))) return [{ op: 'addScene', n: num(m[2].toLowerCase()), who: m[1] ? 'rival' : 'self', faceUp: !/face-down/i.test(m[3] || ''), tapped: /tap/i.test(s) }];
  if ((m = s.match(/^choose (\d+) rival's hands? randomly,? (?:and )?(?:move|put) (?:it|them) to (?:the |rival's )?retirement area$/i))) return [{ op: 'randomDiscard', n: +m[1] }];
  if ((m = s.match(/^this character switches positions with (\d+) (?:other )?(.+?) in your adventure area(?:,? these 2 characters get ([+-]\d+) inspiration until the end of turn)?$/i))) { const f = parseFilter(m[2]); const acts = [{ act: 'swapSelf' }]; if (m[3]) acts.push({ act: 'buff', n: +m[3], until: 'turn' }, { act: 'selfBuff', n: +m[3], until: 'turn' }); return f ? [{ op: 'choose', n: 1, filter: { ...f, other: true }, side: 'self', zone: 'adventure', acts }] : null; }
  if (/^move this character to an empty slot in your adventure area$/i.test(s)) return [{ op: 'moveSelf' }];
  if ((m = s.match(/^(?:you can|you may) discard (\d+|a|one) (.+?),? if you do(?: so)?,? (.+)$/i))) { const f = parseFilter(m[2]), then = parseSentence(m[3]); return f && then ? [{ op: 'optDiscard', n: num(m[1].toLowerCase()), filter: f, then }] : null; }
  if ((m = s.match(/^(?:the|your) next (.+?) gets? ([+-]\d+) cost of force of harmony(?: when played from (?:your )?hand)?(?: until the end of turn)?$/i)) || (m = s.match(/^until the end of turn, (?:the|your) next (.+?) gets? ([+-]\d+) cost of force of harmony(?: when played from (?:your )?hand)?$/i))) { const f = parseFilter(m[1]); return f ? [{ op: 'nextCost', filter: f, n: +m[2] }] : null; }
  if (/^until the end of turn, when rival's plan is removed, add it to (?:rival's )?hand instead of triggering (?:its )?pre-plan(?: effect)?$/i.test(s)) return [{ op: 'flag', flag: 'noPreplan', until: 'turn' }];
  // Treats and Presents
  if ((m = s.match(/^put 1 treat on each (.+?) in (your and your rival's|your|rival's) adventure areas?$/i))) { const f = parseFilter(m[1]); return f ? [{ op: 'massToken', token: 'treat', filter: f, side: /and/i.test(m[2]) ? 'any' : /rival/i.test(m[2]) ? 'rival' : 'self' }] : null; }
  if ((m = s.match(/^put 1 present:(.+?) on each (.+?) in (your and your rival's|your|rival's) adventure areas?$/i))) { const f = parseFilter(m[2]); return f ? [{ op: 'massToken', token: 'present', kind: m[1], filter: f, side: /and/i.test(m[3]) ? 'any' : /rival/i.test(m[3]) ? 'rival' : 'self' }] : null; }
  if ((m = s.match(/^put 1 treat on your (.+?) in this contact$/i))) { const f = parseFilter(m[1]); return f ? [{ op: 'contactToken', token: 'treat', filter: f }] : null; }
  if ((m = s.match(/^put 1 (treat|present:(.+?)) on it$/i))) return [{ op: 'targetToken', token: /treat/i.test(m[1]) ? 'treat' : 'present', kind: m[2] }];
  if ((m = s.match(/^choose (\d+) present on (this|that) character,? unwrap it$/i))) return [{ op: 'unwrapOn', who: /this/i.test(m[2]) ? 'self' : 'last' }];
  if (/^move the present on this character to (?:1|a) character in your adventure area$/i.test(s)) return [{ op: 'movePresent' }];
  // Reveal variants: scene deck, to Adventure Area
  if ((m = s.match(/^reveal the top (\d+) cards? of your scene deck,? choose (\d+|a|one) (.+?) from them,? add (?:it|them) to (?:your )?scene area(?: face-up)?,?( tap (?:it|them),?)? move the rest to the bottom of (?:the|your) scene deck$/i))) { const f = parseFilter(m[3]); return f ? [{ op: 'revealScene', n: +m[1], pick: num(m[2].toLowerCase()), filter: f, tapped: !!m[4] }] : null; }
  if ((m = s.match(/^reveal the top (\d+) cards? of (?:your|the) deck,? choose (?:(up to )?(\d+|a|one|two) )?(.+?) from (?:them|among them),? (?:move|put) (?:it|them) to (?:your )?adventure area,? (?:and )?(?:move|put) the rest (?:to (?:the |your )?retirement area|to the bottom of the deck)$/i))) { const f = parseFilter(m[4]); return f ? [{ op: 'reveal', n: +m[1], pick: m[3] ? num(m[3].toLowerCase()) : 1, upTo: true, filter: f, rest: /retirement/i.test(s) ? 'retired' : 'bottom', dest: 'adventure' }] : null; }
  if ((m = s.match(/^reveal the top (\d+) cards? of (?:your|the) deck,? choose (?:(up to )?(\d+|a|one|two) )?(.+?) from (?:them|among them),? add (?:it|them) to (?:your )?hand,? (?:and )?(?:move|put) the rest (?:to (?:the |your )?retirement area|to the bottom of the deck)$/i))) { const f = parseFilter(m[4]); return f ? [{ op: 'reveal', n: +m[1], pick: m[3] ? num(m[3].toLowerCase()) : 1, upTo: true, filter: f, rest: /retirement/i.test(s) ? 'retired' : 'bottom' }] : null; }
  if ((m = s.match(/^reveal the top (\d+) cards? of (?:your|the) deck,? choose (\d+) (.+?) and (\d+) (.+?) from them,? add them to (?:your )?hand,? (?:and )?move the rest to the (top|bottom) of the deck$/i))) { const a = parseFilter(m[3]), b = parseFilter(m[5]); return a && b ? [{ op: 'reveal', n: +m[1], picks: [{ filter: a, n: +m[2] }, { filter: b, n: +m[4] }], rest: m[6].toLowerCase() }] : null; }
  if ((m = s.match(/^reveal the top (\d+) cards? of (?:your|the) deck,? choose (\d+) to add to (?:your )?hand,? (?:and )?move the rest to (?:the bottom of the deck|retirement area)$/i))) return [{ op: 'reveal', n: +m[1], pick: +m[2], upTo: false, filter: null, rest: /retirement/i.test(s) ? 'retired' : 'bottom' }];
  if ((m = s.match(/^reveal the top (\d+) cards? of (?:your|the) deck,? choose 1 to add to hand,? choose 1 to put into your retirement area,? and choose 1 to put on the bottom of the deck$/i))) return [{ op: 'revealSplit', n: +m[1] }];
  if ((m = s.match(/^reveal the top (\d+) cards? of (?:your|the) deck,? choose (?:(up to )?(\d+|a|one) )?(.+?) from them,? move it to story area as a plan,? move the rest to the bottom of the deck$/i))) { const f = parseFilter(m[4]); return f ? [{ op: 'reveal', n: +m[1], pick: m[3] ? num(m[3].toLowerCase()) : 1, upTo: true, filter: f, rest: 'bottom', dest: 'plan' }] : null; }
  // Choose 1 A and 1 B in your <zone>, <acts>
  if ((m = s.match(/^choose (\d+) (.+?) and (\d+) (.+?) in (your|rival's) (adventure|retirement|scene|hand)(?: area)?,? (.+)$/i))) {
    const a = parseFilter(m[2]), b = parseFilter(m[4]), acts = parseActs(m[7]); const where = parseWhere(m[5], m[6]);
    return a && b && acts ? [{ op: 'choose', n: +m[1], filter: a, ...where, acts }, { op: 'choose', n: +m[3], filter: b, ...where, acts }] : null;
  }
  if ((m = s.match(/^choose 1: (.+)$/i))) {
    const parts = m[1].split(/(?:^|\.\s+)([A-Z][\w' -]{1,40}?):\s/).filter(Boolean);
    const modes = [];
    for (let i = 0; i + 1 < parts.length; i += 2) { const prog = compileEffect(parts[i + 1]); if (!prog) return null; modes.push({ name: parts[i].trim(), text: parts[i + 1].trim(), prog }); }
    return modes.length >= 2 ? [{ op: 'modal', modes }] : null;
  }
  if (/^discard all cards in your hand$/i.test(s)) return [{ op: 'discardAll' }];
  if ((m = s.match(/^(?:move|put) (\d+) (?:cards? from (?:your )?)?hand to the bottom of your deck$/i))) return [{ op: 'handToBottom', n: +m[1] }];
  if (/^look at the top card of your deck,? (?:and )?put it (?:at|on) the top or (?:the )?bottom of your deck$/i.test(s)) return [{ op: 'topOrBottom', private: true }];
  if (/^look at the top card of your scene deck,? (?:and )?(?:move|put) it (?:to|at|on) the top or (?:the )?bottom of (?:the|your) scene deck$/i.test(s)) return [{ op: 'topOrBottom', scene: true, private: true }];
  if ((m = s.match(/^discard up to (\d+) cards?,? (?:then )?draw (\d+|a|one) cards? for each card discarded$/i))) return [{ op: 'discardUpTo', n: +m[1], drawPer: num(m[2].toLowerCase()) }];
  if (/^draw cards until you have as many cards in (?:your )?hand as rival$/i.test(s)) return [{ op: 'drawToMatch' }];
  if (/^draw cards equal to the cost of force of harmony of that (?:item|card|character)$/i.test(s)) return [{ op: 'drawCostOfLast' }];
  if ((m = s.match(/^characters in (your and your rival's|your|rival's) adventure areas? (?:won't|will not|can't) retire in contact (?:this turn|until the end of turn)$/i))) return [{ op: 'massProtect', side: /and/i.test(m[1]) ? 'any' : /rival/i.test(m[1]) ? 'rival' : 'self' }];
  if ((m = s.match(/^choose 2 characters in (your|rival's) adventure area,? they switch positions$/i))) return [{ op: 'swapPair', side: /rival/i.test(m[1]) ? 'rival' : 'self' }];
  if (/^rival (?:can|may) draw 1 card,? if rival does(?: so)?,? you draw 1 more card$/i.test(s)) return [{ op: 'rivalMayDraw' }];
  if ((m = s.match(/^move the (\[[^\]]+\]|item) adorned (?:with|on) this character to (?:the |your )?retirement area$/i))) return [{ op: 'retireOwnItem' }];
  // Two clauses joined by a comma ("..., choose 1 Character ...")
  for (const cut of s.matchAll(/,\s*(?=(?:choose|draw|discard|this character|put|move|add|reveal|untap|retire|rival|then|each|all|look|you may)\b)/gi)) {
    const left = parseSentence(s.slice(0, cut.index)), right = parseSentence(s.slice(cut.index + cut[0].length));
    if (left && right) return [...left, ...right];
  }
  // Scene Inspo Boost: "Your [Twilight Sparkle] gets +1 Inspiration until the end of this Contact"
  if ((m = s.match(/^your (.+?) gets? ([+-]\d+) inspiration(?: until the end of (turn|this contact))?$/i))) {
    const filter = parseFilter(m[1]);
    if (!filter) return null;
    return [{ op: 'contactBuff', filter, n: +m[2], until: UNTIL(m[3] || 'contact') }];
  }
  return null;
}

// Split text into sentences, but never inside "quoted granted abilities"
// Ability costs printed before the effect, e.g. "Tap, discard 1 card" or "Retire this Character".
// Returns the parts to pay, or null when some part isn't understood (the ability is then not offered).
export function parseCost(src) {
  if (!src) return { tap: false };
  const out = { tap: false };
  for (let part of normalize(src).replace(/\.$/, '').split(/,\s*|\s+and\s+/)) {
    part = part.trim(); let m;
    if (!part) continue;
    if (/^\{?tap\}?$/i.test(part)) out.tap = true;
    else if ((m = part.match(/^discard (\d+) cards?$/i))) out.discard = +m[1];
    else if (/^retire this character$/i.test(part)) out.retireSelf = true;
    else if (/^remove (?:the|a|1) treat (?:on|from) this character$/i.test(part)) out.removeTreat = true;
    else if ((m = part.match(/^move (\d+) plans? (?:in|from) (?:your )?story area to (?:your )?retirement area$/i))) out.plans = +m[1];
    else if ((m = part.match(/^retire (\d+) (other )?(.+?) in your adventure area$/i))) { const f = /^characters?$/i.test(m[3]) ? {} : parseFilter(m[3]); if (!f) return null; out.retireOther = { n: +m[1], other: !!m[2] || true, filter: f }; }
    else return null;
  }
  return out;
}

export function splitSentences(t) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]; cur += ch;
    if (ch === '"') q = !q;
    if (!q && (ch === '.' || (ch === '"' && t[i - 1] === '.')) && /\s/.test(t[i + 1] || '') && /[A-Z{]/.test(t[i + 2] || '')) { out.push(cur.trim()); cur = ''; }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// Full effect text -> program (array of steps) or null
export function compileEffect(text) {
  let t = normalize(text);
  if (!t) return [];
  // "Only use when ..." can come first or last; it becomes a condition on the whole effect
  let req = null, m;
  if ((m = t.match(/(?:^|\s)(?:only use when|can only be played if|only playable if) ([^.]+)\.\s*/i))) {
    req = parseCond(m[1]); if (!req) return null;
    t = (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).trim();
    const body = compileEffect(t);
    return body ? [{ op: 'require', cond: req, then: body }] : null;
  }
  // Enlightenment (printed "{Revelation}"): the part after it only happens for a lone first Pre-plan
  const rv = t.match(/^((?:.*?\.)?)\s*\{(?:revelation|enlightenment)\}\s*(.+)$/i);
  if (rv) { const base = rv[1] ? compileEffect(rv[1]) : [], more = compileEffect(rv[2]); return base && more ? [...base, { op: 'enlighten', then: more }] : null; }
  if (/^choose 1: /i.test(t)) { const one = parseSentence(t); if (one) return one; }
  { const w = parseSentenceV2(t.replace(/\.\s*$/, '').replace(/\.\s+(?=[A-Z])/g, ', ')); if (w) return w; }
  const sentences = splitSentences(t);
  const out = [];
  for (const s of sentences) {
    const steps = parseSentence(s);
    if (!steps) return null;
    out.push(...steps);
  }
  return out;
}

// Some abilities are listed under one trigger but really fire at another moment
export function retarget(trigger, text) {
  const t = normalize(text);
  let m;
  if ((m = t.match(/^at the end of (?:your|each) turn, (.+)$/i))) return { trigger: 'endturn', text: m[1] };
  if ((m = t.match(/^when this character intervenes the plan, (.+)$/i))) return { trigger: 'intervene', text: m[1] };
  if ((m = t.match(/^when this character promotes the story, (.+)$/i))) return { trigger: 'promote', text: m[1] };
  if ((m = t.match(/^when this character wins (?:a |in )?contact, (.+)$/i))) return { trigger: 'triumph', text: m[1] };
  const ON = [
    [/^when a treat is put on this character, (.+)$/i, { ev: 'treatPut', who: 'self' }],
    [/^when a treat on this character is removed, (.+)$/i, { ev: 'treatRemoved', who: 'self' }],
    [/^when (?:the|a) present on this character is unwrapped, (.+)$/i, { ev: 'unwrap', who: 'self' }],
    [/^each time (?:1|a) present in your adventure area is unwrapped, (.+)$/i, { ev: 'unwrap', who: 'own' }],
    [/^when you adorn this character with an item (?:played )?from (?:your )?hand, (.+)$/i, { ev: 'adornHand', who: 'self' }],
    [/^when you adorn a character with an item (?:played )?from (?:your )?hand, (.+)$/i, { ev: 'adornHand', who: 'own' }],
    [/^each time a character retires in contact, (.+)$/i, { ev: 'retireContact', who: 'any' }],
    [/^each time you discard a card, (.+)$/i, { ev: 'discard', who: 'player' }],
    [/^when your plan is removed, (.+)$/i, { ev: 'planRemoved', who: 'player' }],
    [/^when this character moves or switches positions in (?:the |your )?adventure area(?: the first time in each turn)?, (.+)$/i, { ev: 'moved', who: 'self', once: true }],
    [/^when you trigger (?:a )?\{pre-?plan\} effect, (.+)$/i, { ev: 'preplan', who: 'player' }],
    [/^whenever one of your scenes is (?:flipped|turned) (?:back )?face-up by your effects?, (.+)$/i, { ev: 'sceneUp', who: 'byPlayer' }],
    [/^whenever you \{replace\}, (.+)$/i, { ev: 'replaced', who: 'player' }],
    [/^whenever an item of yours leaves your adventure area, (.+)$/i, { ev: 'itemRetired', who: 'player' }],
    [/^whenever a character of yours retires, (.+)$/i, { ev: 'retired', who: 'player' }],
    [/^when a character played from your hand enters (?:the )?adventure area, (.+)$/i, { ev: 'enterHand', who: 'own' }],
    [/^when you untap (?:a )?scenes? in your scene area by your effects?, (.+)$/i, { ev: 'untapScene', who: 'player' }],
    [/^when (?:a )?character in rival's adventure area has its inspiration reduced, (.+)$/i, { ev: 'reduced', who: 'rival' }],
    [/^when you trigger (?:a )?pre-plan(?: effect)?, (.+)$/i, { ev: 'preplan', who: 'player' }],
    [/^when (?:your|a) characters? moves? or switch(?:es)? positions? in your adventure area, (.+)$/i, { ev: 'moved', who: 'own' }],
    [/^when you (?:use|play) an event, (.+)$/i, { ev: 'eventPlayed', who: 'player' }],
    [/^when an item in your adventure area is moved to (?:the )?retirement area, (.+)$/i, { ev: 'itemRetired', who: 'own' }],
    [/^each time you add an event to (?:your )?hand from (?:your )?retirement area, (.+)$/i, { ev: 'eventFromRetired', who: 'player' }],
    [/^each time rival discards a card, (.+)$/i, { ev: 'discard', who: 'rivalPlayer' }],
  ];
  for (const [re, on] of ON) { const mm = t.match(re); if (mm) return { trigger: 'on', on, text: mm[1] }; }
  if ((m = t.match(/^(?:when|each time) (?:a|an) (.+?) in your adventure area retires in contact, (.+)$/i))) { const f = parseFilter(m[1]); if (f) return { trigger: 'on', on: { ev: 'retireContact', who: 'own', filter: f }, text: m[2] }; }
  if ((m = t.match(/^when the present on your (.+?) is unwrapped, (.+)$/i))) { const f = parseFilter(m[1]); if (f) return { trigger: 'on', on: { ev: 'unwrap', who: 'own', filter: f }, text: m[2] }; }
  if ((m = t.match(/^when an? (.+?) of yours enters your adventure area, (.+)$/i))) { const f = parseFilter(m[1]); if (f) return { trigger: 'on', on: { ev: 'entered', who: 'own', filter: f }, text: m[2] }; }
  return null;
}

// Passive "Adventure" abilities without a cost become continuous effects
export function compileStatic(text) {
  let t = normalize(text).replace(/\.$/, '');
  let m, cond = null, yourTurn = false;
  if ((m = t.match(/^(?:while |during )?(?:it is )?(?:in )?(your|rival's) turn, (?:the )?(.+)$/i))) { yourTurn = /your/i.test(m[1]) ? true : 'rival'; t = m[2]; }
  else if ((m = t.match(/^(?:while|as long as|if) (.+?), (this character .+|that character .+|the adorned character .+|adorned character .+|your hand .+)$/i)) || (m = t.match(/^(?:while|as long as) (.+?), (.+)$/i))) { cond = parseCond(m[1]); if (!cond) return null; t = m[2]; }
  if ((m = t.match(/^(.+?) while adorned with an item$/i))) { cond = cond ? { all: [cond, { selfAdorned: true }] } : { selfAdorned: true }; t = m[1]; }
  if ((m = t.match(/^for each character that retired this turn, this character gets ([+-]\d+) cost of force of harmony(?: when played from (?:your )?hand)?$/i))) return { kind: 'cost', who: 'self', n: +m[1], perRetired: true, cond, yourTurn };
  if (/^this character gains \{leap\}(?: while it is in your hand)?$/i.test(t)) return { kind: 'leap', who: 'self', cond, yourTurn };
  if ((m = t.match(/^(.+?) in your hand gains? \{leap\}$/i))) { const f = parseFilter(m[1]); return f ? { kind: 'grantLeap', filter: f, cond, yourTurn } : null; }
  if ((m = t.match(/^(?:that|the adorned) character gets ([+-]\d+) inspiration(?: until the end of turn)?$/i))) return { kind: 'insp', who: 'holder', n: +m[1], cond, yourTurn };
  if ((m = t.match(/^the character in the opposing slot(?: to the adorned character)? gets ([+-]\d+) inspiration$/i))) return { kind: 'insp', who: 'opposing', n: +m[1], cond, yourTurn };
  if (/^your hand has no maximum size$/i.test(t)) return { kind: 'noHandLimit', cond, yourTurn };
  if (/ (?:in|during) your turn$/i.test(t)) { yourTurn = true; t = t.replace(/ (?:in|during) your turn$/i, ''); }
  if (/ (?:in|during) rival's turn$/i.test(t)) { yourTurn = 'rival'; t = t.replace(/ (?:in|during) rival's turn$/i, ''); }
  if ((m = t.match(/^this character gets ([+-]\d+) inspiration$/i))) return { kind: 'insp', who: 'self', n: +m[1], cond, yourTurn };
  if ((m = t.match(/^this character gets ([+-]\d+) cost of force of harmony(?: when played from (?:your )?hand)?$/i))) return { kind: 'cost', who: 'self', n: +m[1], cond, yourTurn };
  if ((m = t.match(/^this character gets ([+-]\d+) cost of force of harmony(?: when played from (?:your )?hand)? for each (.+?) in (your and your rival's|your|rival's) (adventure|retirement|scene|hand|story)(?: areas?)?$/i))) {
    const filter = parseFilter(m[2]); if (!filter) return null;
    return { kind: 'cost', who: 'self', n: +m[1], per: { filter, side: /and/i.test(m[3]) ? 'any' : /rival/i.test(m[3]) ? 'rival' : 'self', zone: ZONES[m[4].toLowerCase()] }, cond, yourTurn };
  }
  if ((m = t.match(/^(?:this character|it) (?:won't|will not|can't) retire in contact$/i))) return { kind: 'protect', who: 'self', cond, yourTurn };
  if (/^if (?:an? )?other characters? in your adventure area would retire in contact, move (?:that character|it) to your hand instead$/i.test(t)) return { kind: 'bounceOthers', who: 'others', cond, yourTurn };
  if ((m = t.match(/^(?:this character|it) (?:won't|will not|can't) retire by (?:the )?effects? of events?$/i))) return { kind: 'eventImmune', who: 'self', cond, yourTurn };
  if ((m = t.match(/^each character in (your|rival's) adventure area gets? ([+-]\d+) inspiration$/i))) return { kind: 'insp', who: 'filter', filter: { type: 'character' }, side: /rival/i.test(m[1]) ? 'rival' : 'self', n: +m[2], cond, yourTurn };
  if ((m = t.match(/^(all|other|each) (.+?) in (your|rival's) adventure area gets? ([+-]\d+) inspiration$/i))) {
    const filter = parseFilter(m[2]); if (!filter) return null;
    if (/other/i.test(m[1])) filter.other = true;
    return { kind: 'insp', who: 'filter', filter, side: /rival/i.test(m[3]) ? 'rival' : 'self', n: +m[4], cond, yourTurn };
  }
  if ((m = t.match(/^adorned character gets ([+-]\d+) inspiration$/i))) return { kind: 'insp', who: 'holder', n: +m[1], cond, yourTurn };
  if ((m = t.match(/^adorned character (with .+?) gets ([+-]\d+) inspiration$/i))) { const hf = parseFilter('character ' + m[1]); return hf ? { kind: 'insp', who: 'holder', holderFilter: hf, n: +m[2], cond, yourTurn } : null; }
  if ((m = t.match(/^(\[.+\]) in (your|rival's) adventure area gets? ([+-]\d+) inspiration$/i))) {
    const filter = parseFilter(m[1]); if (!filter) return null;
    return { kind: 'insp', who: 'filter', filter, side: /rival/i.test(m[2]) ? 'rival' : 'self', n: +m[3], cond, yourTurn };
  }
  if ((m = t.match(/^(this|adorned) character gets ([+-]\d+) inspiration(?:,? and gets (\d+) more inspiration)? for each (.+?) in (your and your rival's|your|rival's) (adventure|retirement|scene|hand|story)(?: areas?)?$/i))) {
    const filter = parseFilter(m[4]); if (!filter) return null;
    // "+1 Inspiration, and 1 more for each X" is a flat +1 plus +1 per X
    return { kind: 'insp', who: /adorned/i.test(m[1]) ? 'holder' : 'self', n: m[3] ? +m[3] : +m[2], base: m[3] ? +m[2] : 0, per: { filter, side: /and/i.test(m[5]) ? 'any' : /rival/i.test(m[5]) ? 'rival' : 'self', zone: ZONES[m[6].toLowerCase()] }, cond, yourTurn };
  }
  if ((m = t.match(/^it gets ([+-]\d+) inspiration$/i))) return { kind: 'insp', who: 'self', n: +m[1], cond, yourTurn };
  if ((m = t.match(/^this item gets ([+-]\d+) cost of force of harmony(?: when played from (?:your )?hand)? for each (.+?) in (your and your rival's|your|rival's) (adventure|retirement|scene|hand|story)(?: areas?)?$/i))) {
    const filter = parseFilter(m[2]); if (!filter) return null;
    return { kind: 'cost', who: 'self', n: +m[1], per: { filter, side: /and/i.test(m[3]) ? 'any' : /rival/i.test(m[3]) ? 'rival' : 'self', zone: ZONES[m[4].toLowerCase()] }, cond, yourTurn };
  }
  if ((m = t.match(/^characters next to (this|adorned) character get ([+-]\d+) inspiration$/i))) return { kind: 'insp', who: 'adjacent', n: +m[2], cond, yourTurn, holderOf: /adorned/i.test(m[1]) };
  return null;
}

// Item text like "Only adorn [Pinkie Pie]. Adorned Character gets +2 Inspiration and gains "...""
export function compileItem(text) {
  let t = normalize(text).replace(/\s*pre-?plan:?\s.*$/i, '');
  const out = { req: null, statics: [] };
  let m = t.match(/^only adorn (.+?)(?:\.\s*|,\s*(?=if ))/i);
  if (m) { out.req = parseFilter(m[1]); if (!out.req) return null; t = t.slice(m[0].length); }
  if (!t) return out;
  const grant = g0 => {
    const g = g0.trim();
    const a = g.match(/^\{?adventure\}?\s*\{?tap\}?[:.]?\s*(.+)$/i);
    if (a && /\{?tap\}?/i.test(g.slice(0, 22))) { const prog = compileEffect(a[1]); if (!prog) return false; const ga = { trigger: 'activated', cost: 'Tap', text: a[1], prog }; (out.grantsActs = out.grantsActs || []).push(ga); out.grantsAct = out.grantsAct || ga; return true; }
    const tr = g.match(/^\{(appear|farewell|triumph)\}:?\s*(.+)$/i);
    if (tr) { const prog = compileEffect(tr[2]); if (!prog) return false; out.grantsTrig = { trigger: tr[1].toLowerCase(), text: tr[2], prog }; return true; }
    const body = g.replace(/^\{?adventure\}?\s*/i, '');
    const rt = retarget('passive', body);
    if (rt && rt.trigger === 'on') { const prog = compileEffect(rt.text); if (!prog) return false; out.grantsOn = { ...rt, prog }; return true; }
    const st = compileStatic(body);
    if (st) { out.statics.push({ ...st, who: st.who === 'self' ? 'holder' : st.who }); return true; }
    return false;
  };
  for (const sent of splitSentences(t)) {
    let x = sent.replace(/\.$/, '');
    if (/^when adorned character retires in contact, move this item to (?:the )?retirement area instead$/i.test(x)) { out.saveHolder = true; continue; }
    const sv = x.match(/^if adorned character would retire, move this item to (?:your |the )?retirement area,? (.+?) instead$/i);
    if (sv) { const prog = compileEffect(sv[1]); if (!prog) return null; out.saveHolder = true; out.saveProg = prog; continue; }
    const hr = x.match(/^when adorned character retires(?: in contact)?, move this item to (?:the )?retirement area and (.+?) instead$/i);
    if (hr) { const prog = compileEffect(hr[1]); if (!prog) return null; out.onHolderRetire = prog; continue; }
    if (/^while this item adorns one of your characters, your hand has no maximum size$/i.test(x)) { out.statics.push({ kind: 'noHandLimit' }); continue; }
    const two = x.match(/^adorned character gets ([+-]\d+) inspiration,? and gets (\d+) more inspiration if it has a \{(\w+)\} effect$/i);
    if (two) { out.statics.push({ kind: 'insp', who: 'holder', n: +two[1] }, { kind: 'insp', who: 'holder', holderFilter: { type: 'character', trigger: two[3].toLowerCase() }, n: +two[2] }); continue; }
    const opp = x.match(/^adorned character gets ([+-]\d+) inspiration,? and the character in the opposing slot gets ([+-]\d+) inspiration$/i);
    if (opp) { out.statics.push({ kind: 'insp', who: 'holder', n: +opp[1] }, { kind: 'insp', who: 'opposing', n: +opp[2] }); continue; }
    const rr2 = x.match(/^when adorned character retires in contact, (.+)$/i);
    if (rr2) { const prog = compileEffect(rr2[1]); if (!prog) return null; out.onHolderRetire = prog; continue; }
    const g = x.match(/^adorned character gains:? "(.+)"$/i);
    if (g) { if (!grant(g[1].replace(/\.$/, ''))) return null; continue; }
    const both = x.match(/^(adorned character gets [+-]\d+ inspiration(?: in (?:your|rival's) turn)?),? and gains:? "(.+)"$/i);
    if (both) { const st = compileStatic(both[1]); if (!st || !grant(both[2].replace(/\.$/, ''))) return null; out.statics.push(st); continue; }
    const st = compileStatic(x);
    if (st) { out.statics.push(st); continue; }
    const prog = compileEffect(x);
    if (prog && !out.onAdorn) { out.onAdorn = prog; continue; }
    return null;
  }
  return out;
}
