// Log pulls: the quickest way to record real cards on a phone, e.g. at a tournament after opening a pack.
// Pick the set once, type the card number (or a bit of the name), tap the card. Every tap adds one copy to
// "My real cards" straight away; the session list at the bottom shows what you logged and can undo it.
// Open it directly with the address ending in #log (handy as a bookmark or home-screen shortcut).
import { CONFIG } from '../config.js?v=my2jzs03';
import { faceCanvas } from './cardart.js?v=my2jzs03';
import { sfx } from './sfx.js?v=my2jzs03';
import { RARITY_NAME, RARITY_COLOR, loadIrl, setIrlNum } from '../packs.js?v=my2jzs03';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SET_ORDER = ['SD01', 'SD02', 'BP01', 'BP02', 'BP03', 'BP04', 'BP05', 'TR01', 'PR'];
const RCH = [['', 'All'], ['C', 'Common'], ['U', 'Uncommon'], ['SPR', 'Sapphire'], ['ER', 'Emerald'], ['SR', 'Silver'], ['GR', 'Gold'], ['CR', 'Colorful'], ['RR', 'Ruby'], ['※', 'Shining']];
const KEY = 'ponytcg.logger';
const BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export class Logger {
  constructor({ db, pools = {}, setNames = {}, toast, onClose, details }) {
    Object.assign(this, { db, pools, setNames, toast, onClose, details });
    const out = new Map();
    for (const c of db.values()) if (c.set !== 'TK' && c.status === 'released') out.set(c.id, { num: c.id, id: c.id, set: c.set, rarity: c.rarity || 'C', img: c.thumb || c.img });
    for (const set of Object.values(pools)) for (const [rar, list] of Object.entries(set)) for (const x of list) if (x.num !== x.id && !out.has(x.num) && db.get(x.id)) out.set(x.num, { num: x.num, id: x.id, set: db.get(x.id).set, rarity: rar, img: x.img, alt: /D$/.test(x.num) ? 'day' : /N$/.test(x.num) ? 'night' : '' });
    // the short code printed on the card: "C12", "SR03", "ER01 day"
    for (const p of out.values()) { const m = p.num.replace(/^※/, '').match(/-([A-Z]+)(\d+)([A-Z]?)$/); p.code = m ? m[1] + m[2] : p.num; p.n = m ? +m[2] : 0; p.letters = m ? m[1].toLowerCase() : ''; }
    this.prints = [...out.values()].sort((a, b) => a.letters.localeCompare(b.letters) || a.n - b.n || a.num.startsWith('※') - b.num.startsWith('※') || a.num.localeCompare(b.num));
    this.sets = SET_ORDER.filter(s => this.prints.some(p => p.set === s));
    let saved = {}; try { saved = JSON.parse(sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || '{}'); } catch (e) { /* private mode */ }
    this.set = this.sets.includes(saved.set) ? saved.set : this.sets[0]; this.rar = ''; this.q = '';
    this.session = Array.isArray(saved.session) ? saved.session : []; this.packStart = saved.packStart || 0; this.packCount = saved.packCount || 0;
    this.io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { this.paint(en.target); this.io.unobserve(en.target); } }), { rootMargin: '300px' });
  }

  save() { const v = JSON.stringify({ set: this.set, session: this.session, packStart: this.packStart, packCount: this.packCount }); try { sessionStorage.setItem(KEY, v); localStorage.setItem(KEY, JSON.stringify({ set: this.set })); } catch (e) { /* private mode */ } }

  open() {
    let el = $('logger');
    if (!el) {
      el = document.createElement('section'); el.id = 'logger'; el.setAttribute('aria-label', 'Log pulls'); document.body.appendChild(el);
      el.innerHTML = `<header class="lghead"><button class="lgback" data-a="back">${BACK}Back</button><h2>Log pulls</h2><span class="lgsum" id="lgSum"></span></header>
        <div class="lgsets" id="lgSets" role="tablist" aria-label="Set"></div>
        <div class="lgsearch"><input id="lgQ" type="search" inputmode="search" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Card number (12, C12) or name" aria-label="Card number or name"><button data-a="clear" aria-label="Clear search">×</button></div>
        <div class="lgrars" id="lgRars" role="radiogroup" aria-label="Rarity"></div>
        <p class="lghint" id="lgHint"></p>
        <div class="lggrid" id="lgGrid"></div>
        <section class="lgtray" id="lgTray" aria-label="Logged this session"></section>`;
      el.addEventListener('click', e => this.onClick(e));
      $('lgQ').addEventListener('input', () => { this.q = $('lgQ').value.trim(); this.renderGrid(); });
      $('lgQ').addEventListener('keydown', e => { if (e.key === 'Enter') { const first = $('lgGrid').querySelector('.lgc'); if (first && this.matches().length === 1) { this.add(first.dataset.num); $('lgQ').select(); } } });
      this.bindHold();
      el.addEventListener('contextmenu', e => { const t = e.target.closest('.lgc'); if (t) { e.preventDefault(); this.showCard(t.dataset.num); } });
    }
    el.hidden = false; document.body.dataset.screen = 'logger';
    if (location.hash !== '#log') history.replaceState(null, '', '#log');
    this.render();
    setTimeout(() => $('lgQ').focus({ preventScroll: true }), 60);
  }
  close() {
    $('logger').hidden = true; if (location.hash === '#log') history.replaceState(null, '', location.pathname + location.search);
    this.onClose && this.onClose();
  }

  render() {
    $('lgSets').innerHTML = this.sets.map(s => `<button role="tab" aria-selected="${s === this.set}" data-a="set" data-s="${s}"><b>${s}</b>${this.setNames[s] ? `<small>${esc(this.setNames[s])}</small>` : ''}</button>`).join('');
    $('lgRars').innerHTML = RCH.filter(([r]) => !r || this.prints.some(p => p.set === this.set && (r === '※' ? p.rarity.startsWith('※') : p.rarity === r))).map(([r, l]) => `<button role="radio" aria-checked="${r === this.rar}" data-a="rar" data-r="${r}" style="--rc:${RARITY_COLOR[r] || (r === '※' ? '#e06ad0' : '#8e6ccf')}">${esc(l)}</button>`).join('');
    $('lgQ').value = this.q;
    const sel = $('lgSets').querySelector('[aria-selected=true]'); if (sel) sel.scrollIntoView({ inline: 'center', block: 'nearest' });
    this.renderGrid(); this.renderTray();
  }

  matches() {
    const q = this.q.toLowerCase().replace(/\s+/g, ''), digits = /^\d+$/.test(q), code = q.match(/^([a-z]+)(\d+)$/), sh = this.rar === '※';
    return this.prints.filter(p => {
      if (p.set !== this.set) return false;
      if (this.rar && (sh ? !p.rarity.startsWith('※') : p.rarity !== this.rar)) return false;
      if (!q) return true;
      if (digits) return p.n === +q;
      if (code) return p.letters === code[1] && p.n === +code[2];
      const c = this.db.get(p.id); return `${c.name} ${c.title || ''} ${p.code}`.toLowerCase().replace(/\s+/g, '').includes(q);
    });
  }

  renderGrid() {
    const own = loadIrl().byNum, list = this.matches();
    $('lgHint').textContent = list.length ? (this.q ? `${list.length} match${list.length === 1 ? '' : 'es'}. Tap a card to add one.` : 'Tap a card to add one copy. Hold (or right-click) for details.') : 'No card with that number or name in this set. Check the set above.';
    $('lgGrid').innerHTML = list.slice(0, 300).map(p => { const c = this.db.get(p.id), n = own[p.num] || 0; return `<button class="lgc${n ? ' have' : ''}" data-num="${esc(p.num)}" style="--rc:${RARITY_COLOR[p.rarity] || '#b9aecf'}" aria-label="Add ${esc(c.name)}, ${esc(RARITY_NAME[p.rarity] || p.rarity)} ${esc(p.code)}${p.alt ? ' ' + p.alt : ''}. You have ${n}">
      <span class="lgimg"></span><span class="lgn">${n ? `×${n}` : ''}</span><span class="lgt"><b>${esc(c.name)}</b><small><i></i>${esc(p.code)}${p.rarity.startsWith('※') ? ' · Shining' : ''}${p.alt ? ' · ' + p.alt : ''}</small></span></button>`; }).join('');
    $('lgGrid').querySelectorAll('.lgc').forEach(t => this.io.observe(t));
  }
  paint(t) {
    const p = this.prints.find(x => x.num === t.dataset.num), c = this.db.get(p.id), box = t.querySelector('.lgimg');
    const im = new Image(); im.alt = ''; im.decoding = 'async';
    im.onerror = () => { im.onerror = null; im.src = faceCanvas(c).toDataURL('image/webp', 0.7); };
    im.src = CONFIG.useCardImages && p.img ? p.img : faceCanvas(c).toDataURL('image/webp', 0.7);
    box.replaceChildren(im);
  }
  // press and hold a card for its details (taps add)
  bindHold() {
    let timer = null, held = false;
    const g = $('lgGrid');
    g.onpointerdown = e => { const t = e.target.closest('.lgc'); if (!t) return; held = false; clearTimeout(timer); timer = setTimeout(() => { held = true; this.showCard(t.dataset.num); }, 550); };
    g.onpointerup = g.onpointercancel = g.onpointerleave = () => clearTimeout(timer);
    g.addEventListener('click', e => { if (held) { e.stopPropagation(); e.preventDefault(); held = false; } }, true);
  }

  add(num, d = 1) {
    const cur = loadIrl().byNum[num] || 0, n = Math.max(0, cur + d); if (n === cur) return;
    setIrlNum(num, n);
    if (d > 0) this.session.push(num); else { const i = this.session.lastIndexOf(num); if (i >= 0) { this.session.splice(i, 1); if (i < this.packStart) this.packStart--; } }
    this.save();
    const t = $('lgGrid').querySelector(`.lgc[data-num="${CSS.escape(num)}"]`);
    if (t) { t.classList.toggle('have', n > 0); t.querySelector('.lgn').textContent = n ? `×${n}` : ''; t.classList.remove('pop'); void t.offsetWidth; t.classList.add('pop'); }
    if (d > 0) { sfx.cardPick(); try { navigator.vibrate && navigator.vibrate(12); } catch (e) { /* not supported */ } }
    this.renderTray();
  }
  undo() { const num = this.session[this.session.length - 1]; if (num) { this.add(num, -1); this.toast && this.toast('Removed the last card you logged.'); } }

  renderTray() {
    const s = this.session, inPack = s.length - this.packStart, packNo = (this.packCount || 0) + 1;
    $('lgSum').textContent = s.length ? `${s.length} logged` : '';
    const groups = new Map(); for (const num of s) groups.set(num, (groups.get(num) || 0) + 1);
    const items = [...groups].reverse().map(([num, n]) => { const p = this.prints.find(x => x.num === num), c = p && this.db.get(p.id); return p ? `<li><span class="lgdot" style="--rc:${RARITY_COLOR[p.rarity] || '#b9aecf'}"></span><b>${esc(c.name)}</b><small>${esc(p.set)} ${esc(p.code)}${p.alt ? ' ' + p.alt : ''}</small><em>×${n}</em><button data-a="minus" data-num="${esc(num)}" aria-label="Remove one ${esc(c.name)}">−</button></li>` : ''; }).join('');
    $('lgTray').innerHTML = `<div class="lgbar"><span><b>${s.length ? `Pack ${packNo}` : 'Nothing logged yet'}</b>${s.length ? ` · ${inPack} card${inPack === 1 ? '' : 's'} in this pack · ${s.length} this session` : ''}</span>
        <button data-a="undo" ${s.length ? '' : 'disabled'}>Undo</button><button data-a="pack" ${inPack ? '' : 'disabled'}>Next pack</button><button data-a="tray" aria-expanded="${!!this.trayOpen}">${this.trayOpen ? 'Hide' : 'List'}</button></div>
      ${this.trayOpen ? `<ul class="lglist">${items || '<li class="lgempty">Cards you add show up here.</li>'}</ul><div class="lgfoot"><button data-a="newsession" ${s.length ? '' : 'disabled'}>Start a new session</button><button class="go" data-a="back">Done</button></div>` : ''}`;
  }

  showCard(num) {
    const p = this.prints.find(x => x.num === num), c = p && this.db.get(p.id); if (!c || !this.details) return;
    const n = loadIrl().byNum[num] || 0;
    this.details({ ...c, img: p.img || c.img }, CONFIG.useCardImages && p.img ? p.img : undefined, [{ label: 'Add one', go: true, fn: () => { this.add(num, 1); this.showCard(num); } }, { label: `Remove one (you have ${n})`, off: !n, fn: () => { this.add(num, -1); this.showCard(num); } }], `${RARITY_NAME[p.rarity] || p.rarity} · ${p.num}${p.alt ? ' (' + p.alt + ' version)' : ''}`);
  }

  onClick(e) {
    const b = e.target.closest('[data-a]'), card = e.target.closest('.lgc');
    if (card && !b) { this.add(card.dataset.num, 1); return; }
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'back') return this.close();
    if (a === 'set') { this.set = b.dataset.s; this.rar = ''; this.save(); this.render(); $('lgQ').focus({ preventScroll: true }); return; }
    if (a === 'rar') { this.rar = b.dataset.r; this.render(); return; }
    if (a === 'clear') { this.q = ''; $('lgQ').value = ''; this.renderGrid(); $('lgQ').focus(); return; }
    if (a === 'undo') return this.undo();
    if (a === 'minus') return this.add(b.dataset.num, -1);
    if (a === 'pack') { this.packCount = (this.packCount || 0) + 1; this.packStart = this.session.length; this.save(); this.renderTray(); this.q = ''; $('lgQ').value = ''; this.renderGrid(); this.toast && this.toast(`Pack ${this.packCount} logged. Next pack!`); $('lgQ').focus({ preventScroll: true }); return; }
    if (a === 'tray') { this.trayOpen = !this.trayOpen; this.renderTray(); return; }
    if (a === 'newsession') { this.session = []; this.packStart = 0; this.packCount = 0; this.save(); this.renderTray(); this.toast && this.toast('New session started. Your real cards are kept.'); return; }
  }
}
