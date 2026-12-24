// In-game chat for online duels: a small panel with quick phrases, a text box, and a basic bad-language filter.
// Messages travel over the same peer-to-peer channel as the game. Both sides filter: what you send is
// censored before it leaves, and what arrives is censored again in case the other copy of the game doesn't.

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAX = 160;
const QUICK = ['Hi!', 'Good luck!', 'Nice play!', 'Oops!', 'One moment…', 'Well played!', 'Good game!', 'Thanks!'];

/* ---------- the filter ---------- */
// Word stems that are censored wherever they appear inside a word (after undoing l33t spellings, dots and repeats)
const STEMS = ['fuck', 'fuk', 'fck', 'shit', 'shite', 'cunt', 'bitch', 'biatch', 'nigg', 'nigga', 'fagg', 'faggot', 'retard', 'whore', 'slut', 'cock', 'pussy', 'asshole', 'arsehole', 'bastard', 'dickhead', 'wank', 'twat', 'bollock', 'motherf', 'tranny', 'nazi',
  // Spanish
  'puta', 'puto', 'mierda', 'joder', 'jodete', 'gilipolla', 'cabron', 'maricon', 'polla', 'coño', 'pendejo', 'zorra', 'culero', 'verga', 'chinga', 'marica', 'subnormal', 'mamon', 'capullo', 'hijoputa', 'hdp'];
// Short words that are only censored as whole words (so "class", "Dickens" and "Scunthorpe" stay as they are)
const WHOLE = ['ass', 'asses', 'arse', 'dick', 'dicks', 'fag', 'fags', 'tit', 'tits', 'cum', 'jizz', 'kys', 'stfu', 'wtf', 'gtfo', 'fu', 'nig', 'coon', 'hoe', 'hoes', 'damn', 'crap', 'culo', 'teta', 'tetas', 'idiota', 'idiot', 'moron', 'stupid', 'loser', 'kike', 'kikes', 'spic', 'spics', 'chink', 'chinks', 'rape', 'raped', 'rapist', 'pedo', 'pedos'];
// Ordinary words that happen to contain a censored stem
const ALLOW = ['scunthorpe', 'cocktail', 'cockpit', 'peacock', 'hancock', 'cockatoo', 'cockroach', 'cockerel', 'shiitake', 'computa', 'disputa', 'imputa', 'reputa', 'amputa', 'diputa', 'escupita'];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', '@': 'a', $: 's', '!': 'i', '|': 'i', '€': 'e', '¡': 'i' };
const norm = w => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[0-9@$!|€¡]/g, c => LEET[c] || c).replace(/[^a-zñ]/g, '').replace(/(.)\1{2,}/g, '$1$1');
const squeeze = w => w.replace(/(.)\1+/g, '$1');
function bad(word) {
  let n = norm(word); if (!n) return false;
  for (const a of ALLOW) n = n.split(a).join('');
  if (!n) return false;
  const sq = squeeze(n);
  if (WHOLE.includes(n) || WHOLE.includes(sq)) return true;
  return STEMS.some(s => n.includes(s) || sq.includes(squeeze(s)));
}
const stars = w => w.replace(/[^\s]/g, (ch, i) => (i === 0 ? ch : '*'));
export function filterText(text) {
  let t = String(text || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX);
  // words, and words spaced out letter by letter ("f u c k", "f.u.c.k")
  t = t.replace(/\b(?:[a-z0-9@$](?:[\s._\-*]+|$)){3,}/gi, m => (bad(m.replace(/[\s._\-*]+/g, '')) ? stars(m.trim()) + (/\s$/.test(m) ? ' ' : '') : m));
  t = t.replace(/[^\s]+/g, w => (bad(w) ? stars(w) : w));
  return t;
}

/* ---------- the panel ---------- */
let send = null, rival = 'Rival', online = false, unread = 0, muted = false, sentAt = [];
const log = [];

export function initChat() {
  const panel = document.createElement('section');
  panel.id = 'chat'; panel.hidden = true; panel.setAttribute('aria-label', 'Chat');
  panel.innerHTML = `<header><b>Chat</b><label class="chmute"><input type="checkbox" id="chMute"> Mute rival</label><button class="chx" id="chClose" aria-label="Close chat">×</button></header>
    <ol id="chLog" aria-live="polite"></ol>
    <div class="chquick">${QUICK.map(q => `<button data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    <form id="chForm"><input id="chText" maxlength="${MAX}" autocomplete="off" placeholder="Say something nice" aria-label="Message"><button class="go" type="submit">Send</button></form>
    <p class="chnote">Bad language is filtered for both players.</p>`;
  document.body.appendChild(panel);
  const pop = document.createElement('div'); pop.id = 'chPop'; pop.hidden = true; pop.setAttribute('role', 'status'); document.body.appendChild(pop);
  $('chClose').onclick = () => setOpen(false);
  $('chMute').onchange = e => { muted = e.target.checked; render(); };
  panel.querySelector('.chquick').onclick = e => { const b = e.target.closest('[data-q]'); if (b) post(b.dataset.q); };
  $('chForm').onsubmit = e => { e.preventDefault(); const v = $('chText').value; if (post(v)) $('chText').value = ''; };
  pop.onclick = () => setOpen(true);
  for (const id of ['chatBtn', 'mChatBtn']) { const b = $(id); if (b) b.onclick = () => setOpen($('chat').hidden); }
  addEventListener('keydown', e => { if (e.key === 'Escape' && !$('chat').hidden && $('chat').contains(document.activeElement)) { setOpen(false); e.stopPropagation(); } }, true);
}

export function setOnline(on, name, sender) {
  online = !!on; send = sender || null; rival = name || 'Rival'; unread = 0; log.length = 0; muted = false;
  if ($('chMute')) $('chMute').checked = false;
  document.body.classList.toggle('chat-on', online);
  if (!online) setOpen(false);
  render(); badge();
}

export function isOpen() { return !$('chat').hidden; }
export function setOpen(open) {
  if (!online && open) return;
  $('chat').hidden = !open; $('chPop').hidden = true;
  if (open) { unread = 0; badge(); render(); $('chText').focus(); const l = $('chLog'); l.scrollTop = l.scrollHeight; }
  for (const id of ['chatBtn', 'mChatBtn']) { const b = $(id); if (b) b.setAttribute('aria-expanded', open); }
}

function post(raw) {
  if (!online || !send) return false;
  const text = filterText(raw); if (!text) return false;
  const now = Date.now(); sentAt = sentAt.filter(t => now - t < 10000);
  if (sentAt.length >= 5 || (sentAt.length && now - sentAt[sentAt.length - 1] < 1000)) { note('Slow down a little. You can send another message in a moment.'); return false; }
  sentAt.push(now);
  try { send({ t: 'chat', text }); } catch (e) { note("Couldn't send that. The connection may have dropped."); return false; }
  log.push({ me: true, text }); render(); return true;
}

export function receive(raw) {
  if (!online) return;
  const text = filterText(raw); if (!text) return;
  log.push({ me: false, text }); if (log.length > 120) log.shift();
  if (muted) return;
  render();
  if ($('chat').hidden) {
    unread++; badge();
    const p = $('chPop'); p.innerHTML = `<b>${esc(rival)}</b> ${esc(text)}`; p.hidden = false;
    clearTimeout(p.t); p.t = setTimeout(() => { p.hidden = true; }, 4500);
  }
}

function note(text) { log.push({ sys: true, text }); render(); }

function render() {
  const l = $('chLog'); if (!l) return;
  const shown = log.filter(m => m.me || m.sys || !muted);
  l.innerHTML = shown.length ? shown.map(m => `<li class="${m.sys ? 'sys' : m.me ? 'me' : 'them'}">${m.sys ? '' : `<b>${m.me ? 'You' : esc(rival)}</b>`}${esc(m.text)}</li>`).join('') : `<li class="sys">Say hi to ${esc(rival)}! Messages only go to your rival in this game.</li>`;
  l.scrollTop = l.scrollHeight;
}
function badge() {
  for (const id of ['chatBtn', 'mChatBtn']) { const b = $(id); if (!b) continue; b.dataset.unread = unread ? (unread > 9 ? '9+' : unread) : ''; b.setAttribute('aria-label', unread ? `Chat, ${unread} new` : 'Chat'); }
}
