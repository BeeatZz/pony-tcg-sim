// Collection: two separate collections side by side.
//   In Pony Sim  - the cards you've pulled from packs in the game.
//   Real cards   - a tracker for the physical cards you own, counted per printing (Shining versions too).
// Plus account, Journey and backup codes.
import * as Learn from '../learn.js?v=myafj6is';
import { CONFIG } from '../config.js?v=myafj6is';
import { sortCards, savedSort, saveSort, sortOptions } from './sorts.js?v=myafj6is';
import { faceCanvas, bodyText } from './cardart.js?v=myafj6is';
import * as Store from '../store.js?v=myafj6is';
import * as Journey from '../journey.js?v=myafj6is';
import * as Account from '../account.js?v=myafj6is';
import { sfx, getVolume, setVolume, isMuted, setMuted } from './sfx.js?v=myafj6is';
import { anim, setAnimations, PACES, setPace, setTips } from './fx.js?v=myafj6is';
import { musicCtl } from './music.js?v=myafj6is';
import { MATS, matPref, setMatPref, customMat, readMatFile, saveCustomMat, oppCosmetics, setOppCosmetics } from './mats.js?v=myafj6is';
import { PRODUCTS, RANKS, RARITY_NAME, RARITY_COLOR, loadCollection, loadIrl, setIrlNum, setIrlMany, addIrlDeck, clearIrl, numToId } from '../packs.js?v=myafj6is';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SET_ORDER = ['SD01', 'SD02', 'BP01', 'BP02', 'BP03', 'BP04', 'BP05', 'TR01', 'PR'];
const SET_NAME = Object.fromEntries([...PRODUCTS.map(p => [p.set, p.name]), ['PR', 'Promo cards']]);
const RANK = r => { const i = RANKS.indexOf(r); return i < 0 ? 99 : i; };

export class CollectionScreen {
  constructor({ db, pools = {}, starters, toast, onClose, savedDecks, details, onPacks, onBuild, levels = [], randomName, onProfile, onMat, onLog }) {
    Object.assign(this, { db, pools, starters, toast, onClose, savedDecks, details, onPacks, onBuild, levels, randomName, onProfile, onMat, onLog });
    this.mode = 'real'; this.view = 'cards'; this.f = { q: '', set: '', type: '', rar: '', show: 'all', print: 'all', sort: savedSort('collection') }; this.collapsed = new Set();
    // every printing: each card as printed, plus the Shining parallel arts that only exist in the pack lists
    const out = new Map();
    for (const c of db.values()) if (c.set !== 'TK' && c.status === 'released') out.set(c.id, { num: c.id, id: c.id, set: c.set, rarity: c.rarity || 'C', img: c.thumb || c.img, shining: String(c.rarity).startsWith('※') });
    for (const set of Object.values(pools)) for (const [rar, list] of Object.entries(set)) for (const x of list) if (x.num !== x.id && !out.has(x.num) && db.get(x.id)) out.set(x.num, { num: x.num, id: x.id, set: db.get(x.id).set, rarity: rar, img: x.img, shining: true, alt: /D$/.test(x.num) ? 'day' : /N$/.test(x.num) ? 'night' : '' });
    // and every other printing PonyRec lists: promos, signed and Japanese promos, day/night and bundle arts
    for (const c of db.values()) if (c.status === 'released') for (const pr of c.printings || []) if (pr.img && !out.has(pr.num)) out.set(pr.num, { num: pr.num, id: c.id, set: c.set, rarity: (pr.num.startsWith('※') ? '※' : '') + String(c.rarity || 'C').replace('※', ''), img: pr.thumb || pr.img, shining: pr.num.startsWith('※'), alt: pr.label || '' });
    this.prints = [...out.values()].sort((a, b) => (SET_ORDER.indexOf(a.set) + 1 || 99) - (SET_ORDER.indexOf(b.set) + 1 || 99) || a.id.localeCompare(b.id, undefined, { numeric: true }) || a.shining - b.shining || a.num.localeCompare(b.num));
    const el = $('collection');
    el.addEventListener('click', e => this.onClick(e));
    el.addEventListener('input', e => { const k = e.target.dataset.f; if (k) { this.f[k] = e.target.value; if (k === 'sort') saveSort('collection', e.target.value); this.renderGrid(); } });
    el.addEventListener('change', e => { if (e.target.id === 'cAddDeck') this.addDeck(e.target.value); if (e.target.id === 'cCsvFile') this.importCsv(e.target.files[0]); });
    this.io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { this.paint(en.target); this.io.unobserve(en.target); } }), { rootMargin: '400px' });
    Account.onChange((user, status) => { if (!$('collection').hidden && this.view === 'account') this.renderAccount(status); if (status === 'synced' && !$('collection').hidden && this.view === 'cards') this.renderGrid(); });
    addEventListener('ponytcg:changed', e => { if (e.detail && e.detail.key === 'all' && !$('collection').hidden && this.view === 'cards') this.renderGrid(); });
  }

  // open('real' | 'packs' | 'account')
  open(which = this.mode) {
    if (which === 'account') { this.view = 'account'; this.acctFrom = 'home'; } else { this.view = 'cards'; this.mode = which === 'packs' || which === 'game' ? 'game' : 'real'; }
    $('collection').hidden = false; document.body.dataset.screen = 'collection'; this.render();
  }
  close() { $('collection').hidden = true; this.onClose(); }

  counts() {
    if (this.mode === 'real') return loadIrl().byNum;
    const c = loadCollection(); return c.cards || {};
  }

  render() {
    const el = $('collection'), real = this.mode === 'real', acct = this.view === 'account';
    el.className = acct ? 'acct' : real ? 'mreal' : 'mgame';
    const sets = SET_ORDER.filter(s => this.prints.some(p => p.set === s));
    el.innerHTML = `<header class="chead"><button class="cback" data-a="${acct && this.acctFrom !== 'home' ? 'cards' : 'back'}">${BACK}${acct && this.acctFrom !== 'home' ? 'Collection' : 'Back'}</button><h2>${acct ? 'Settings' : 'Collection'}</h2>
        ${acct ? '' : '<button class="cpill" data-a="account"><span class="wide">Settings &amp; backup</span><span class="narrow">Settings</span></button>'}</header>
      ${acct ? '<div class="cacct" id="acct"></div>' : `
      <div class="cmodes" role="tablist" aria-label="Which collection">
        <button role="tab" class="cmode real" data-a="mode" data-m="real" aria-selected="${real}"><b>My real cards</b><small>Track the physical cards you own</small></button>
        <button role="tab" class="cmode game" data-a="mode" data-m="game" aria-selected="${!real}"><b>In Pony Sim</b><small>${Journey.isOn() ? 'Your Journey pulls (Journey is on)' : 'Free-play pulls (Journey is off)'}</small></button>
      </div>
      <section class="csum" id="cSum" aria-live="polite"></section>
      <div class="ctools">${real ? `
        <button class="cbtn go" data-a="log">Log pulls</button>
        <select id="cAddDeck" aria-label="Add every card of a deck you own"><option value="">Add a deck I own…</option><optgroup label="Starter decks">${this.starters.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</optgroup>${this.savedDecks().length ? `<optgroup label="My decks">${this.savedDecks().map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</optgroup>` : ''}</select>
        <button class="cbtn" data-a="build">Build a deck from my real cards</button>
        <button class="cbtn" data-a="csv">Export list (CSV)</button>
        <label class="cbtn">Import list (CSV)<input type="file" id="cCsvFile" accept=".csv,text/csv,text/plain" hidden></label>
        <button class="cbtn warn" data-a="clearIrl">Clear real cards</button>` : `
        <button class="cbtn go" data-a="packs">Open packs</button>
        <button class="cbtn" data-a="build">Build a deck from my pulls</button>`}
      </div>
      <div class="cfilters">
        <input type="search" data-f="q" placeholder="Search name, number or text" aria-label="Search cards" value="${esc(this.f.q)}" autocomplete="off">
        <select data-f="set" aria-label="Set"><option value="">All sets</option>${sets.map(s => `<option value="${s}" ${this.f.set === s ? 'selected' : ''}>${esc(s)}${SET_NAME[s] ? ' · ' + esc(SET_NAME[s]) : ''}</option>`).join('')}</select>
        <select data-f="type" aria-label="Type">${[['', 'All types'], ['character', 'Characters'], ['event', 'Events'], ['item', 'Items'], ['scene', 'Scenes'], ['story', 'Story'], ['main-character', 'Leaders']].map(([v, l]) => `<option value="${v}" ${this.f.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select data-f="rar" aria-label="Rarity"><option value="">All rarities</option>${['C', 'U', 'SPR', 'ER', 'SR', 'GR', 'CR', 'RR', 'PR'].map(r => `<option value="${r}" ${this.f.rar === r ? 'selected' : ''}>${RARITY_NAME[r]}</option>`).join('')}</select>
        <select data-f="print" aria-label="Printings">${[['all', 'All printings'], ['regular', 'Regular only'], ['shining', 'Shining only']].map(([v, l]) => `<option value="${v}" ${this.f.print === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select data-f="sort" aria-label="Sort cards">${sortOptions(this.f.sort)}</select>
        <select data-f="show" aria-label="Show">${[['all', 'Have and missing'], ['have', 'Only ones I have'], ['missing', 'Only missing'], ['dupes', 'Spares (2 or more)']].map(([v, l]) => `<option value="${v}" ${this.f.show === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      </div>
      <div class="cgrid2" id="cGrid"></div>`}`;
    if (acct) this.renderAccount(); else this.renderGrid();
  }

  match(p, own) {
    const f = this.f, c = this.db.get(p.id); if (!c) return false;
    if (f.set && p.set !== f.set) return false;
    if (f.type && c.type !== f.type) return false;
    if (f.rar && p.rarity.replace('※', '') !== f.rar) return false;
    if (f.print === 'regular' && p.shining) return false;
    if (f.print === 'shining' && !p.shining) return false;
    const n = own[p.num] || 0;
    if (f.show === 'have' && !n) return false;
    if (f.show === 'missing' && n) return false;
    if (f.show === 'dupes' && n < 2) return false;
    if (f.q) { const q = f.q.toLowerCase(); if (!`${c.name} ${p.num} ${c.title || ''} ${(c.kw || []).join(' ')} ${bodyText(c)}`.toLowerCase().includes(q)) return false; }
    return true;
  }

  renderGrid() {
    const own = this.counts(), real = this.mode === 'real', sort = this.f.sort || 'set';
    const list = sortCards(this.prints.filter(p => this.match(p, own)), sort, p => this.db.get(p.id), p => ({ set: p.set, num: p.num, rarity: p.rarity, shining: p.shining, owned: own[p.num] || 0 }));
    this.renderSum(own);
    const grid0 = $('cGrid');
    if (sort !== 'set' && grid0) {   // any other order: one list across every set
      grid0.innerHTML = list.length ? `<section class="cset" data-set="all"><div class="ctiles">${list.map(p => this.tile(p, own[p.num] || 0, real)).join('')}</div></section>` : '<p class="cempty">No cards match these filters.</p>';
      grid0.querySelectorAll('.ctile').forEach(t => this.io.observe(t)); return;
    }
    const bySet = new Map(); for (const p of list) (bySet.get(p.set) || bySet.set(p.set, []).get(p.set)).push(p);
    const grid = $('cGrid'); if (!grid) return;
    grid.innerHTML = [...bySet].map(([set, ps]) => {
      const all = this.prints.filter(p => p.set === set), have = all.filter(p => own[p.num]).length, pct = Math.round((100 * have) / all.length), shut = this.collapsed.has(set);
      return `<section class="cset${shut ? ' shut' : ''}" data-set="${set}"><header><button class="csethd" data-a="toggle" data-set="${set}" aria-expanded="${!shut}"><span class="cchev" aria-hidden="true"></span><b>${esc(set)}</b>${SET_NAME[set] ? `<span>${esc(SET_NAME[set])}</span>` : ''}</button>
        <span class="csetp"><span class="cbar"><i style="width:${pct}%"></i></span>${have} of ${all.length}</span>${!real && this.pools[set] ? `<button class="clink" data-a="packs" data-set="${set}">Open packs</button>` : ''}</header>
        <div class="ctiles">${shut ? '' : ps.map(p => this.tile(p, own[p.num] || 0, real)).join('')}</div></section>`;
    }).join('') || `<p class="cempty">${real && !Object.keys(own).length ? 'No real cards recorded yet. Use + on a card, or add a whole starter deck you own from the menu above.' : 'No cards match these filters.'}</p>`;
    grid.querySelectorAll('.ctile').forEach(t => this.io.observe(t));
  }

  tile(p, n, real) {
    const c = this.db.get(p.id), label = `${c.name}, ${RARITY_NAME[p.rarity] || p.rarity}${p.alt ? ' (' + p.alt + ')' : ''}, ${p.num}`;
    return `<div class="ctile${n ? ' have' : ''}${p.shining ? ' shin' : ''}" data-num="${esc(p.num)}" style="--rc:${RARITY_COLOR[p.rarity] || '#b9aecf'}">
      <button class="cart" data-a="info" aria-label="${esc(label)}. Details"><span class="cimg"></span>${n ? `<span class="ccount">×${n}</span>` : ''}</button>
      <div class="cmeta"><span class="cn">${esc(c.name)}</span><span class="cr"><i></i>${esc(RARITY_NAME[p.rarity] || p.rarity)}${p.alt ? ' · ' + p.alt : ''}</span></div>
      ${real ? `<div class="cstep"><button data-a="dec" aria-label="One fewer ${esc(label)}" ${n ? '' : 'disabled'}>−</button><b aria-live="polite">${n}</b><button data-a="inc" aria-label="One more ${esc(label)}">+</button></div>` : ''}</div>`;
  }

  renderSum(own = this.counts()) {
    const el = $('cSum'); if (!el) return;
    const real = this.mode === 'real', pool = this.prints.filter(p => !this.f.set || p.set === this.f.set);
    const have = pool.filter(p => own[p.num]).length, total = pool.reduce((a, p) => a + (own[p.num] || 0), 0), pct = pool.length ? Math.round((100 * have) / pool.length) : 0;
    const shin = pool.filter(p => p.shining), shinHave = shin.filter(p => own[p.num]).length;
    const col = loadCollection(), setsDone = SET_ORDER.filter(s => { const ps = this.prints.filter(p => p.set === s && !p.shining); return ps.length && ps.every(p => own[p.num]); }).length;
    el.innerHTML = `<div class="cbig"><b>${have}</b><span>of ${pool.length} printings${this.f.set ? ' in ' + esc(this.f.set) : ''}</span><span class="cbar big"><i style="width:${pct}%"></i></span></div>
      <div class="cstat"><b>${total}</b><span>${real ? 'real cards in total' : 'cards pulled'}</span></div>
      <div class="cstat"><b>${shinHave}</b><span>of ${shin.length} Shining</span></div>
      ${real ? `<div class="cstat"><b>${setsDone}</b><span>set${setsDone === 1 ? '' : 's'} complete</span></div>` : `<div class="cstat"><b>${col.packs || 0}</b><span>packs opened</span></div>`}`;
  }

  paint(t) {
    const p = this.prints.find(x => x.num === t.dataset.num), c = this.db.get(p.id), box = t.querySelector('.cimg');
    const im = new Image(); im.alt = ''; im.decoding = 'async';
    im.onerror = () => { im.onerror = null; im.src = faceCanvas(c).toDataURL('image/webp', 0.8); };
    im.src = CONFIG.useCardImages && p.img ? p.img : faceCanvas(c).toDataURL('image/webp', 0.8);
    box.replaceChildren(im);
  }

  bump(num, d) {
    const n = Math.max(0, (loadIrl().byNum[num] || 0) + d); setIrlNum(num, n);
    const t = $('cGrid').querySelector(`.ctile[data-num="${CSS.escape(num)}"]`);
    if (t) {
      t.classList.toggle('have', n > 0); t.querySelector('.cstep b').textContent = n; t.querySelector('[data-a=dec]').disabled = !n;
      const art = t.querySelector('.cart'), cc = art.querySelector('.ccount');
      if (n && cc) cc.textContent = '×' + n; else if (n) art.insertAdjacentHTML('beforeend', `<span class="ccount">×${n}</span>`); else if (cc) cc.remove();
      t.classList.remove('pop'); void t.offsetWidth; t.classList.add('pop');
    }
    this.renderSum(); this.refreshSetBar(num);
  }
  refreshSetBar(num) {
    const p = this.prints.find(x => x.num === num), own = this.counts(), sec = $('cGrid').querySelector(`.cset[data-set="${p.set}"]`); if (!sec) return;
    const all = this.prints.filter(x => x.set === p.set), have = all.filter(x => own[x.num]).length;
    sec.querySelector('.csetp').innerHTML = `<span class="cbar"><i style="width:${Math.round((100 * have) / all.length)}%"></i></span>${have} of ${all.length}`;
  }

  showCard(num) {
    const p = this.prints.find(x => x.num === num), c = this.db.get(p.id); if (!c || !this.details) return;
    const src = CONFIG.useCardImages && p.img ? p.img : undefined;
    const acts = () => {
      if (this.mode !== 'real') { const n = (loadCollection().cards || {})[num] || 0; return [{ label: `Pulled ×${n}`, off: true, fn: () => {} }]; }
      const n = loadIrl().byNum[num] || 0;
      return [{ label: 'Add one real copy', go: true, fn: () => { this.bump(num, 1); this.showCard(num); } }, { label: `Remove one (you have ${n})`, off: !n, fn: () => { this.bump(num, -1); this.showCard(num); } }];
    };
    const own = this.counts(), list = sortCards(this.prints.filter(x => this.match(x, own)), this.f.sort || 'set', x => this.db.get(x.id), x => ({ set: x.set, num: x.num, rarity: x.rarity, shining: x.shining, owned: own[x.num] || 0 })).map(x => x.num), at = list.indexOf(num);   // arrows follow the order on screen
    this.details({ ...c, img: p.img || c.img }, src, acts(), `${RARITY_NAME[p.rarity] || p.rarity} · ${p.num}${p.alt ? ' (' + p.alt + ' version)' : ''}`, at < 0 ? null : { list, at, open: x => this.showCard(x) });
  }

  addDeck(id) {
    if (!id) return;
    const d = [...this.starters, ...this.savedDecks()].find(x => x.id === id); if (!d) return;
    addIrlDeck(d); this.toast(`Added every card of "${d.name}" to your real cards.`); $('cAddDeck').value = ''; this.renderGrid();
  }

  exportCsv() {
    const own = loadIrl().byNum, rows = [['Number', 'Name', 'Set', 'Rarity', 'Count']];
    for (const p of this.prints) if (own[p.num]) rows.push([p.num, this.db.get(p.id).name, p.set, RARITY_NAME[p.rarity] || p.rarity, own[p.num]]);
    for (const [num, n] of Object.entries(own)) if (n && !this.prints.some(p => p.num === num)) rows.push([num, (this.db.get(numToId(num)) || {}).name || '', '', '', n]);
    if (rows.length < 2) { this.toast('No real cards recorded yet, so there is nothing to export.'); return; }
    const csv = rows.map(r => r.map(v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'pony-sim-real-cards.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    this.toast(`Exported ${rows.length - 1} printings.`);
  }

  // reads our own export, or any CSV with a card number column and a count column
  async importCsv(file) {
    if (!file) return;
    const text = await file.text(); $('cCsvFile').value = '';
    const lines = text.split(/\r?\n/).filter(l => l.trim()), split = l => (l.match(/("([^"]|"")*"|[^,;\t]*)([,;\t]|$)/g) || []).map(x => x.replace(/[,;\t]$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim());
    let head = split(lines[0]).map(h => h.toLowerCase()), start = 1;
    let ni = head.findIndex(h => /number|num|code|id|card ?no/.test(h)), ci = head.findIndex(h => /count|qty|quantity|copies|owned|amount/.test(h));
    if (ni < 0) { ni = 0; ci = 1; start = 0; }
    const known = new Set([...this.prints.map(p => p.num), ...this.db.keys()]), map = {}; let bad = 0;
    for (const l of lines.slice(start)) {
      const r = split(l); let num = (r[ni] || '').toUpperCase().replace(/^X/, '※').replace(/^\*/, '※'); const n = parseInt(r[ci] ?? '1', 10);
      if (!known.has(num) && known.has('※' + num)) num = '※' + num;
      if (!known.has(num) || !(n >= 0)) { bad++; continue; }
      map[num] = (map[num] || 0) + n;
    }
    if (!Object.keys(map).length) { this.toast("Couldn't find any card numbers in that file. It needs a column of card numbers (like BP01-C12) and one of counts."); return; }
    this.modal(`<h2>Import ${Object.keys(map).length} printings?</h2><p>Merge adds these counts to what you have. Replace makes your real cards match the file exactly.${bad ? ` ${bad} line${bad === 1 ? '' : 's'} couldn't be read and will be skipped.` : ''}</p>
      <div class="crow"><button class="cbtn go" data-m="merge">Merge</button><button class="cbtn" data-m="replace">Replace</button><button class="cbtn" data-m="close">Cancel</button></div>`, m => {
      if (m === 'close') return true;
      if (m === 'merge') { const cur = loadIrl().byNum; for (const k of Object.keys(map)) map[k] += cur[k] || 0; }
      setIrlMany(map, m === 'replace'); this.renderGrid(); this.toast(m === 'replace' ? 'Real cards replaced from the file.' : 'File merged into your real cards.'); return true;
    });
  }

  async onClick(e) {
    const b = e.target.closest('[data-a]'); if (!b || b.tagName === 'LABEL') return;
    const a = b.dataset.a, tile = b.closest('.ctile');
    if (a === 'back') return this.close();
    if (a === 'cards') { this.view = 'cards'; return this.render(); }
    if (a === 'account') { this.view = 'account'; this.acctFrom = 'cards'; return this.render(); }
    if (a === 'mode') { if (this.mode !== b.dataset.m) { this.mode = b.dataset.m; this.render(); $('collection').querySelector(`.cmode[data-m="${this.mode}"]`).focus(); } return; }
    if (a === 'toggle') { const s = b.dataset.set; if (this.collapsed.has(s)) this.collapsed.delete(s); else this.collapsed.add(s); return this.renderGrid(); }
    if (a === 'inc' || a === 'dec') return this.bump(tile.dataset.num, a === 'inc' ? 1 : -1);
    if (a === 'info') return this.showCard(tile.dataset.num);
    if (a === 'packs') { $('collection').hidden = true; return this.onPacks && this.onPacks(b.dataset.set || this.f.set || ''); }
    if (a === 'build') { $('collection').hidden = true; return this.onBuild && this.onBuild(this.mode === 'real' ? 'real' : 'packs'); }
    if (a === 'csv') return this.exportCsv();
    if (a === 'log') { $('collection').hidden = true; return this.onLog && this.onLog(); }
    if (a === 'avatar') return this.pickAvatar();
    if (a === 'setavatar') { try { localStorage.setItem('ponytcg.avatar', b.dataset.id); } catch (err) { /* private mode */ } this.onProfile && this.onProfile(); this.renderAccount(); this.toast('Profile card changed.'); $('acct').querySelector('.savatar').focus(); return; }
    if (a === 'rname') { const n = this.randomName ? this.randomName() : ''; $('sName').value = n; $('sName').onchange(); return; }
    if (a === 'jrestart') { this.confirmRestart(); return; }
    if (a === 'jslot') { const i = +b.dataset.i, fresh = Journey.slotsInfo()[i].empty; Journey.switchSlot(i); this.renderAccount(); this.toast(fresh ? `Journey ${i + 1} started, with ${Journey.WELCOME_PACKS} pack tickets.` : `Now playing Journey ${i + 1}.`); return; }
    if (a === 'jundo') { if (Journey.undoRestart()) { this.toast('Your old Journey is back.'); this.renderAccount(); } else this.toast('The undo has run out.'); return; }
    if (a === 'pace') { setPace(+b.dataset.v); for (const x of $('acct').querySelectorAll('[data-a=pace]')) x.setAttribute('aria-checked', x === b); return; }
    if (a === 'mat') { setMatPref(b.dataset.id); this.onMat && this.onMat(); for (const x of $('acct').querySelectorAll('.smat[role=radio]')) x.setAttribute('aria-checked', x === b); return; }
    if (a === 'clearIrl') return this.confirm('Clear your real cards?', "This sets every real card count back to 0 in this browser, and in your account if you're signed in. Export the list or make a backup code first if you might want it back.", 'Clear real cards', () => { clearIrl(); this.renderGrid(); this.toast('Real cards cleared.'); });
    // account & backup
    try {
      if (a === 'google') { await Account.signInGoogle(); }
      else if (a === 'guest') { await Account.signInGuest(); this.toast('Signed in as a guest. Your collection now syncs, but only on this device unless you link an account later.'); }
      else if (a === 'signout') { await Account.signOut(); this.toast('Signed out. Your collection stays in this browser.'); }
      else if (a === 'emailIn' || a === 'emailNew') { await Account.signInEmail($('acEmail').value.trim(), $('acPass').value, a === 'emailNew'); $('acPass').value = ''; }
      else if (a === 'reset') { await Account.resetPassword($('acEmail').value.trim()); this.toast('Password reset email sent.'); }
      else if (a === 'export') await this.exportCode();
      else if (a === 'import') await this.importCode();
    } catch (err) { this.toast(err.message); if ($('acErr')) $('acErr').textContent = err.message; }
  }

  renderAccount(status = '') {
    const el = $('acct'); if (!el) return;
    const u = Account.current(), on = Account.enabled();
    const who = u ? (u.isAnonymous ? 'a guest account' : esc(u.email || u.displayName || 'your account')) : '';
    const statusText = status.startsWith('error:') ? `<p class="bad">${esc(status.slice(6))}</p>` : status === 'syncing' ? '<p class="muted">Syncing…</p>' : status === 'synced' ? '<p class="ok">Up to date.</p>' : '';
    const av = this.avatar(), real = loadIrl().byNum, col = loadCollection(), mv = musicCtl.ready ? musicCtl.get() : null, cur = matPref(), cm = customMat();
    const lv = Store.read('level', 'normal');
    const sw = (id, on, label, hint) => `<label class="sw"><input type="checkbox" role="switch" id="${id}" ${on ? 'checked' : ''}><span class="trk" aria-hidden="true"><span class="kn"></span></span><span class="swt">${label}${hint ? `<small>${hint}</small>` : ''}</span></label>`;
    el.innerHTML = `<section class="card2 sprof"><h3>Profile</h3>
        <div class="sprow"><button class="savatar" data-a="avatar" aria-label="Change your profile card">${av ? `<img alt="" src="${esc(av.src)}" data-fid="${esc(av.id)}">` : '<span aria-hidden="true">?</span>'}<em>Change</em></button>
          <div class="spname"><label class="f" for="sName">Your name</label><div class="sinline"><input id="sName" maxlength="20" autocomplete="nickname" value="${esc(Store.read('name', '') || (this.randomName ? (Store.write('name', this.randomName()), Store.read('name', '')) : ''))}" placeholder="Your name"><button class="cbtn" data-a="rname">Random name</button></div>
          <p class="muted small">Shown to your rival in online games.</p></div></div>
        <div class="sstats"><span><b>${Object.values(real).filter(n => n > 0).length}</b> real printings</span><span><b>${Object.keys(col.cards || {}).length}</b> printings pulled</span><span><b>${col.packs || 0}</b> packs opened</span><span><b>${this.savedDecks().length}</b> saved decks</span></div>
        <div class="spick" id="sPick" hidden></div></section>
      <section class="card2"><h3>Sound</h3>
        <div class="srange"><label for="sMusic">Music</label><input type="range" id="sMusic" min="0" max="100" value="${mv ? Math.round((mv.muted ? 0 : mv.vol) * 100) : 35}" ${mv ? '' : 'disabled'}><output id="sMusicV">${mv ? Math.round((mv.muted ? 0 : mv.vol) * 100) : 35}%</output></div>
        <div class="srange"><label for="sSfx">Sound effects</label><input type="range" id="sSfx" min="0" max="100" value="${isMuted() ? 0 : Math.round(getVolume() * 100)}"><output id="sSfxV">${isMuted() ? 0 : Math.round(getVolume() * 100)}%</output></div></section>
      <section class="card2"><h3>Duels</h3>
        ${sw('sAnim', !anim.reduced, 'Animations', 'Card moves, effects and celebrations. Turn off for a calmer, faster game.')}
        ${sw('sLearn', Learn.isOn(), 'Help the computer learn', 'After each game, send anonymous numbers about each turn\'s position (steps left to win, lanes held, cards in hand), how you chose at your plays and boosts, which cards each deck held, and who won. No names or accounts. The computer is retrained from them every day.')}
        ${sw('sTips', anim.tips, 'Effect pop-ups', 'The bubble with an effect\'s text when a card\'s ability goes off. Click anywhere to close one. Everything is also in the game log.')}
        <div class="space" id="sPaceRow" ${anim.reduced ? 'hidden' : ''}><p class="f" id="sPaceL">Animation speed</p><div class="seg" role="radiogroup" aria-labelledby="sPaceL">${PACES.map(([n, v]) => `<button role="radio" aria-checked="${(anim.pace || 1) === v}" data-a="pace" data-v="${v}">${n}</button>`).join('')}</div><p class="muted small">Slow gives you more time to follow effects and contacts. Tap the board during a duel to rush the current one.</p></div>
        ${sw('sRival', oppCosmetics(), "Show your rival's playmat, sleeves and custom art", 'Turn off to see the standard playmat and normal card art on their side.')}
        <label class="f" for="sLevel">Computer level</label><select id="sLevel">${this.levels.map(l => `<option value="${esc(l.id)}" ${l.id === lv ? 'selected' : ''}>${esc(l.name)}: ${esc(l.blurb)}</option>`).join('')}</select>
        <p class="f">Your playmat</p><div class="smats" role="radiogroup" aria-label="Your playmat">${MATS.map(m => `<button class="smat" role="radio" aria-checked="${m.id === cur}" data-a="mat" data-id="${m.id}"><span style="${m.src ? `background-image:url('${m.src}')` : ''}"></span>${esc(m.name)}</button>`).join('')}${cm ? `<button class="smat" role="radio" aria-checked="${cur === 'custom'}" data-a="mat" data-id="custom"><span style="background-image:url('${cm}')"></span>Your picture</button>` : ''}<label class="smat up"><span aria-hidden="true">+</span>Upload your own<input type="file" id="sMatFile" accept="image/*"></label></div></section>
      <section class="card2"><h3>Account</h3>
      ${!on ? '<p class="muted">Accounts aren\'t set up for this copy of the game. Everything is saved in this browser.</p>' : u ? `<p>Signed in as <b>${who}</b>. Both collections and your decks sync to your account and follow you to other devices where you sign in.</p>${statusText}<div class="crow"><button class="cbtn" data-a="signout">Sign out</button></div>`
        : `<p>You're playing as a guest: everything is saved in this browser only. Sign in to keep your collections and decks on every device.</p>
        <div class="crow"><button class="cbtn go" data-a="google">Sign in with Google</button><button class="cbtn" data-a="guest">Use a guest account</button></div>
        <details><summary>Use email and password</summary><label class="f" for="acEmail">Email</label><input id="acEmail" type="email" autocomplete="email"><label class="f" for="acPass">Password</label><input id="acPass" type="password" autocomplete="current-password" minlength="6">
        <div class="crow"><button class="cbtn go" data-a="emailIn">Sign in</button><button class="cbtn" data-a="emailNew">Create account</button><button class="cbtn" data-a="reset">Forgot password</button></div></details>
        <p class="bad" id="acErr"></p><p class="muted small">Signing in merges what's in this browser with your account; nothing is lost.</p>`}
      </section>
      <section class="card2"><h3>Journey</h3><p>A just-for-fun progression mode. With Journey on, your decks can only use cards you've unlocked: every starter deck's cards once (more copies from Packs → Open a starter) plus what you pull from packs in Journey. Journey keeps its own collection, so packs opened in free play don't count. Each pack costs one pack ticket; you get ${Journey.WELCOME_PACKS} to start, ${Journey.DAILY_PACKS} for every daily challenge you complete, and ${Journey.WIN_AI_PACKS} for each win against the computer (${Journey.WIN_ONLINE_PACKS} against a player).</p>
        ${sw('acJourney', Journey.isOn(), 'Journey', `Pack tickets: ${Journey.tickets()}`)}
        ${(() => { const u = Journey.undoInfo(); return u ? `<div class="jundo"><p><b>Journey ${u.slot + 1} restarted.</b> Changed your mind? You can bring back its old progress (${u.cards} pulled card${u.cards === 1 ? '' : 's'}, ${u.tickets} pack ticket${u.tickets === 1 ? '' : 's'}) until ${new Date(u.until).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.</p><button class="cbtn go" data-a="jundo">Undo restart</button></div>` : ''; })()}
        <h4 class="jsh">Save slots</h4>
        <div class="jslots">${Journey.slotsInfo().map(x => `<div class="jslot${x.active ? ' on' : ''}${x.empty ? ' empty' : ''}"><b>Journey ${x.i + 1}</b>${x.active ? '<span class="jtag">In use</span>' : ''}
          <p>${x.empty ? 'Empty' : `${x.cards} card${x.cards === 1 ? '' : 's'} pulled · ${x.tickets} ticket${x.tickets === 1 ? '' : 's'}${x.starters ? ` · ${x.starters} extra starter${x.starters === 1 ? '' : 's'}` : ''}`}</p>
          ${x.active ? '' : `<button class="cbtn${x.empty ? '' : ' go'}" data-a="jslot" data-i="${x.i}">${x.empty ? 'Start new' : 'Play this one'}</button>`}</div>`).join('')}</div>
        <div class="crow"><button class="cbtn danger" data-a="jrestart">Restart Journey ${Journey.activeSlot() + 1}…</button></div></section>
      <section class="card2"><h3>Backup code</h3><p>A code that holds both collections (real cards and pulls) and your saved decks. Copy it somewhere safe, or paste it on another device or browser to bring everything over. No account needed.</p>
        <div class="crow"><button class="cbtn go" data-a="export">Copy backup code</button><button class="cbtn" data-a="import">Restore from a code</button></div></section>
      <section class="card2"><h3>About</h3><p class="scredit">${CONFIG.creditHtml || esc(CONFIG.credit || '')}</p>
        ${sw('sDev', (() => { try { return localStorage.getItem('ponytcg.dev') === '1'; } catch (e) { return false; } })(), 'Developer tools', 'Adds a "Test pulls" button to the packs screen. Takes effect after reloading the page.')}</section>`;
    this.bindSettings();
    const cb = $('acJourney'); if (cb) cb.onchange = () => { Journey.setOn(cb.checked); this.renderAccount(); this.toast(cb.checked ? "Journey on: decks use only cards you've unlocked." : 'Journey off: every card is available and packs are free.'); };
  }

  avatar() {
    let id = null; try { id = localStorage.getItem('ponytcg.avatar'); } catch (e) { /* private mode */ }
    const c = id && this.db.get(id); if (!c) return null;
    return { id, src: CONFIG.useCardImages && (c.thumb || c.img) ? (c.thumb || c.img) : faceCanvas(c).toDataURL('image/webp', 0.8) };
  }
  // Restarting needs a deliberate second step: tick the box, then press the red button
  confirmRestart() {
    const el = document.createElement('div'); el.id = 'jreset';
    const tix = Journey.tickets(), cards = Object.values((loadCollection('journey').byId) || {}).reduce((x, n) => x + n, 0);
    el.innerHTML = `<div class="sheet" role="alertdialog" aria-modal="true" aria-labelledby="jrT" aria-describedby="jrD"><h2 id="jrT">Restart Journey ${Journey.activeSlot() + 1}?</h2>
      <p id="jrD">This starts Journey over from scratch: your Journey collection (${cards} pulled card${cards === 1 ? '' : 's'}), your ${tix} pack ticket${tix === 1 ? '' : 's'} and any extra starter decks are cleared, and you get ${Journey.WELCOME_PACKS} fresh pack tickets. Free play, your real-card collection and your saved decks aren't touched.</p>
      <p class="jrsafe">You can undo this from Settings for 2 days.</p>
      <label class="jrchk"><input type="checkbox" id="jrOk"> Yes, start my Journey over</label>
      <div class="jrrow"><button class="cbtn" data-r="no">Keep my Journey</button><button class="cbtn danger" data-r="yes" disabled>Restart Journey</button></div></div>`;
    document.body.appendChild(el);
    const ok = el.querySelector('#jrOk'), yes = el.querySelector('[data-r=yes]');
    ok.onchange = () => { yes.disabled = !ok.checked; };
    const close = () => { el.remove(); document.removeEventListener('keydown', key); };
    const key = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', key);
    el.onclick = e => { const b = e.target.closest('[data-r]'); if (e.target === el || (b && b.dataset.r === 'no')) return close();
      if (b && b.dataset.r === 'yes' && ok.checked) { Journey.restart(); close(); this.renderAccount(); this.toast(`Journey restarted. Here are ${Journey.WELCOME_PACKS} pack tickets. You can undo this for 2 days.`); } };
    setTimeout(() => el.querySelector('[data-r=no]').focus(), 30);
  }

  bindSettings() {
    const im = $('acct').querySelector('.savatar img'); if (im) im.onerror = () => { im.onerror = null; const c = this.db.get(im.dataset.fid); if (c) im.src = faceCanvas(c).toDataURL('image/webp', 0.8); };
    const name = $('sName'); name.onchange = () => { const v = name.value.trim().slice(0, 20); Store.write('name', v || (this.randomName ? this.randomName() : '')); name.value = Store.read('name', ''); this.onProfile && this.onProfile(); this.toast('Name saved.'); };
    const range = (id, out, fn) => { const r = $(id); r.oninput = () => { $(out).textContent = r.value + '%'; r.style.setProperty('--v', r.value + '%'); fn(r.value / 100); }; r.style.setProperty('--v', r.value + '%'); };
    range('sMusic', 'sMusicV', v => musicCtl.ready && musicCtl.setVol(v));
    range('sSfx', 'sSfxV', v => { setMuted(v === 0); setVolume(v); clearTimeout(this.sfxT); this.sfxT = setTimeout(() => { if (v > 0) sfx.pop(); }, 150); });
    $('sLearn').onchange = e => Learn.setOn(e.target.checked);
    $('sTips').onchange = e => { setTips(e.target.checked); const b = $('tipsBtn'); if (b) b.textContent = anim.tips ? 'Pop-ups on' : 'Pop-ups off'; };
    $('sAnim').onchange = e => { setAnimations(e.target.checked); $('sPaceRow').hidden = !e.target.checked; const b = $('speedBtn'); if (b) b.textContent = anim.reduced ? 'Animations off' : 'Animations on'; };
    $('sDev').onchange = e => { try { if (e.target.checked) localStorage.setItem('ponytcg.dev', '1'); else localStorage.removeItem('ponytcg.dev'); } catch (err) { /* private mode */ } this.toast('Reload the page to apply this.'); };
    $('sRival').onchange = e => { setOppCosmetics(e.target.checked); this.onMat && this.onMat(); };
    $('sLevel').onchange = e => { Store.write('level', e.target.value, { silent: true }); this.onProfile && this.onProfile(); };
    $('sMatFile').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try { saveCustomMat(await readMatFile(f)); setMatPref('custom'); this.onMat && this.onMat(); this.renderAccount(); this.toast('Your picture is now your playmat.'); }
      catch (err) { this.toast(/quota/i.test(err.name + err.message) ? 'That picture is too big to save here. Try a smaller one.' : err.message); }
    };
  }
  // pick the card that shows as your profile picture: any leader
  pickAvatar() {
    const box = $('sPick'); if (!box.hidden) { box.hidden = true; return; }
    const leaders = [...this.db.values()].filter(c => c.type === 'main-character' && c.status === 'released').sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    box.innerHTML = `<p class="f">Choose a leader for your profile card</p><div class="spgrid">${leaders.map(c => `<button data-a="setavatar" data-id="${esc(c.id)}" aria-label="${esc(c.name)} ${esc(c.id)}"><img alt="" data-fid="${esc(c.id)}" loading="lazy" src="${esc(CONFIG.useCardImages && (c.thumb || c.img) ? (c.thumb || c.img) : faceCanvas(c).toDataURL('image/webp', 0.7))}"></button>`).join('')}</div>`;
    for (const im of box.querySelectorAll('img')) im.onerror = () => { im.onerror = null; const c = this.db.get(im.dataset.fid); if (c) im.src = faceCanvas(c).toDataURL('image/webp', 0.7); };
    box.hidden = false; box.querySelector('button').focus();
  }

  async exportCode() {
    const code = await Store.exportCode();
    try { await navigator.clipboard.writeText(code); this.toast(`Backup code copied (${Math.round(code.length / 1024)} KB of text).`); }
    catch (e) { this.modal(`<h2>Your backup code</h2><textarea readonly rows="6">${esc(code)}</textarea><p class="muted">Select it all and copy it.</p><div class="crow"><button class="cbtn" data-m="close">Close</button></div>`); }
  }

  importCode() {
    this.modal(`<h2>Restore from a backup code</h2><label class="f" for="bkText">Paste the code</label><textarea id="bkText" rows="6" placeholder="PTCGBAK1…"></textarea>
      <p class="muted">Merge keeps everything you have here and adds what's in the code. Replace makes this browser match the code exactly.</p><p class="bad" id="bkErr"></p>
      <div class="crow"><button class="cbtn go" data-m="merge">Merge</button><button class="cbtn" data-m="replace">Replace</button><button class="cbtn" data-m="close">Cancel</button></div>`, async m => {
      if (m === 'close') return true;
      try {
        const s = await Store.importCode($('bkText').value);
        Store.restore(m === 'merge' ? Store.merge(Store.snapshot(), s) : s);
        this.toast(m === 'merge' ? 'Backup merged into your collection.' : 'Collection replaced with the backup.');
        return true;
      } catch (err) { $('bkErr').textContent = err.message; return false; }
    });
  }

  confirm(title, text, yes, fn) {
    this.modal(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="crow"><button class="cbtn warn" data-m="yes">${esc(yes)}</button><button class="cbtn" data-m="close">Keep them</button></div>`, m => { if (m === 'yes') fn(); return true; });
  }

  modal(html, onPick = () => true) {
    const el = $('cardModal'), back = document.activeElement;
    el.innerHTML = `<div class="sheet small" role="dialog" aria-modal="true">${html}</div>`; el.hidden = false;
    const shut = () => { el.hidden = true; if (back && back.focus) back.focus(); };
    el.onclick = async e => { const m = e.target.closest('[data-m]'); if (e.target === el) return shut(); if (!m) return; if (await onPick(m.dataset.m)) shut(); };
    const f = el.querySelector('button, textarea'); if (f) f.focus();
  }
}
