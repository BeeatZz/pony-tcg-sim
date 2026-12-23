// "My collection": track the real cards you own, see what you've pulled from packs,
// sign in to sync, and make or restore backup codes.
import { CONFIG } from '../config.js?v=my0ck2ee';
import { faceCanvas, bodyText } from './cardart.js?v=my0ck2ee';
import * as Store from '../store.js?v=my0ck2ee';
import * as Journey from '../journey.js?v=my0ck2ee';
import * as Account from '../account.js?v=my0ck2ee';
import { loadCollection, ownedById, loadIrl, setIrl, addIrlDeck, clearIrl } from '../packs.js?v=my0ck2ee';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class CollectionScreen {
  constructor({ db, starters, toast, onClose, savedDecks }) {
    this.db = db; this.starters = starters; this.toast = toast; this.onClose = onClose; this.savedDecks = savedDecks;
    this.cards = [...db.values()].filter(c => c.set !== 'TK' && c.status === 'released');
    this.tab = 'real';
    const el = $('collection');
    el.addEventListener('click', e => this.onClick(e));
    el.addEventListener('input', e => { if (['cText', 'cSet', 'cType', 'cShow'].includes(e.target.id)) this.renderGrid(); });
    this.io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { this.paint(en.target); this.io.unobserve(en.target); } }), { rootMargin: '300px' });
    Account.onChange((user, status) => { if (!$('collection').hidden && this.tab === 'account') this.renderAccount(status); if (status === 'synced' && !$('collection').hidden) this.render(); });
    addEventListener('ponytcg:changed', e => { if (e.detail && e.detail.key === 'all' && !$('collection').hidden) this.render(); });
  }

  open(tab = this.tab) { this.tab = tab; $('collection').hidden = false; document.body.dataset.screen = 'collection'; this.render(); }
  close() { $('collection').hidden = true; this.onClose(); }

  render() {
    const sets = [...new Set(this.cards.map(c => c.set))];
    $('collection').innerHTML = `<header class="bhead"><button class="alt" data-a="back">Back</button><h2 class="ctitle">My collection</h2>
      <nav class="tabs" role="tablist">${[['real', 'Real cards'], ['packs', 'Opened packs'], ['account', 'Account & backup']].map(([k, l]) => `<button role="tab" aria-selected="${this.tab === k}" class="tab ${this.tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</nav></header>
      <div class="cbody">${this.tab === 'account' ? '<div id="acct"></div>' : `
        <div class="filters">
          <input id="cText" type="search" placeholder="Search cards" aria-label="Search cards" autocomplete="off">
          <select id="cSet" aria-label="Set"><option value="">All sets</option>${sets.map(s => `<option>${esc(s)}</option>`).join('')}</select>
          <select id="cType" aria-label="Type"><option value="">All types</option><option value="character">Characters</option><option value="event">Events</option><option value="item">Items</option><option value="scene">Scenes</option><option value="story">Story</option><option value="main-character">Main Characters</option></select>
          <select id="cShow" aria-label="Show"><option value="all">All cards</option><option value="owned">Only cards I have</option><option value="missing">Only cards I'm missing</option></select>
        </div>
        <div id="cProgress" class="progress"></div>
        ${this.tab === 'real' ? `<div class="row tight"><select id="cAddDeck" aria-label="Add a whole deck you own"><option value="">Add a whole deck I own…</option>${this.starters.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}${this.savedDecks().map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</select><button class="alt" data-a="clearIrl">Clear real collection</button></div>
          <p class="muted hint">Use + and − to record the physical cards you own. The deck builder can then show only these cards, so you can test decks you can actually build.</p>` : '<p class="muted hint">Cards you\'ve pulled from packs in this game.</p>'}
        <div id="cGrid" class="cgrid"></div>`}</div>`;
    if (this.tab === 'account') this.renderAccount();
    else { this.renderGrid(); $('cAddDeck') && $('cAddDeck').addEventListener('change', e => this.addDeck(e.target.value)); }
  }

  counts() { return this.tab === 'real' ? loadIrl().byId : ownedById(loadCollection()); }

  renderGrid() {
    const q = ($('cText').value || '').toLowerCase(), set = $('cSet').value, type = $('cType').value, show = $('cShow').value, own = this.counts();
    const list = this.cards.filter(c => (!set || c.set === set) && (!type || c.type === type) && (show === 'all' || (show === 'owned' ? own[c.id] : !own[c.id])) && (!q || `${c.name} ${c.id} ${(c.kw || []).join(' ')} ${bodyText(c)}`.toLowerCase().includes(q)));
    const real = this.tab === 'real';
    $('cGrid').innerHTML = list.map(c => `<div class="ctile ${own[c.id] ? 'have' : ''}" data-id="${esc(c.id)}"><button class="art" data-info="${esc(c.id)}" aria-label="${esc(c.name)} details"></button>
      <div class="cn"><span class="nm">${esc(c.name)}</span><span class="muted id">${esc(c.id)}</span></div>
      <div class="ctl">${real ? `<button class="mini" data-dec="${esc(c.id)}" aria-label="One fewer">−</button>` : ''}<b class="q">${own[c.id] || 0}</b>${real ? `<button class="mini" data-inc="${esc(c.id)}" aria-label="One more">+</button>` : ''}</div></div>`).join('') || '<p class="muted">No cards match.</p>';
    $('cGrid').querySelectorAll('.ctile').forEach(t => this.io.observe(t));
    // progress for the chosen set (or all)
    const pool = this.cards.filter(c => !set || c.set === set), have = pool.filter(c => own[c.id]).length;
    const sets = new Set(pool.filter(c => ['character', 'event', 'item'].includes(c.type)).map(c => c.id));
    const playsets = [...sets].filter(id => (own[id] || 0) >= 4 || (this.db.get(id).everyday && own[id])).length;
    const pct = pool.length ? Math.round((100 * have) / pool.length) : 0;
    $('cProgress').innerHTML = `<div class="bar"><span style="width:${pct}%"></span></div><p><b>${have} of ${pool.length}</b> ${set ? set + ' ' : ''}cards (${pct}%) · <b>${playsets}</b> with 4 copies · ${Object.values(own).reduce((a, n) => a + n, 0)} cards in total</p>`;
  }

  paint(t) {
    const c = this.db.get(t.dataset.id), art = t.querySelector('.art');
    const fallback = () => { const im = new Image(); im.alt = ''; im.src = faceCanvas(c).toDataURL('image/webp', 0.8); art.replaceChildren(im); };
    if (CONFIG.useCardImages && c.thumb) { const im = new Image(); im.alt = ''; im.loading = 'lazy'; im.onerror = fallback; im.src = c.thumb; art.replaceChildren(im); } else fallback();
  }

  update(id) {
    const n = loadIrl().byId[id] || 0, t = $('cGrid').querySelector(`.ctile[data-id="${CSS.escape(id)}"]`);
    if (t) { t.querySelector('.q').textContent = n; t.classList.toggle('have', n > 0); }
    const keep = $('cGrid').scrollTop; this.renderProgressOnly(); $('cGrid').scrollTop = keep;
  }
  renderProgressOnly() {
    const set = $('cSet').value, own = this.counts(), pool = this.cards.filter(c => !set || c.set === set), have = pool.filter(c => own[c.id]).length;
    const pct = pool.length ? Math.round((100 * have) / pool.length) : 0;
    const bar = $('cProgress').querySelector('.bar span'); if (bar) bar.style.width = pct + '%';
    const p = $('cProgress').querySelector('p b'); if (p) p.textContent = `${have} of ${pool.length}`;
  }

  addDeck(id) {
    if (!id) return;
    const d = [...this.starters, ...this.savedDecks()].find(x => x.id === id); if (!d) return;
    addIrlDeck(d); this.toast(`Added every card of "${d.name}" to your real collection.`); this.renderGrid();
  }

  async onClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'back') return this.close();
    if (b.dataset.tab) { this.tab = b.dataset.tab; return this.render(); }
    if (b.dataset.inc) { const id = b.dataset.inc; setIrl(id, (loadIrl().byId[id] || 0) + 1); return this.update(id); }
    if (b.dataset.dec) { const id = b.dataset.dec; setIrl(id, Math.max(0, (loadIrl().byId[id] || 0) - 1)); return this.update(id); }
    if (b.dataset.info) return this.showCard(b.dataset.info);
    if (a === 'clearIrl') return this.confirm('Clear your real collection?', 'This sets every real card count back to 0 in this browser (and your account, if you\'re signed in). Make a backup code first if you might want it back.', 'Clear it', () => { clearIrl(); this.renderGrid(); this.toast('Real collection cleared.'); });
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
    el.innerHTML = `<section class="card2"><h3>Account</h3>
      ${!on ? '<p class="muted">Accounts aren\'t set up for this copy of the game. Everything is saved in this browser.</p>' : u ? `<p>Signed in as <b>${who}</b>. Your collection and decks sync to your account and follow you to other devices where you sign in.</p>${statusText}<div class="row"><button class="alt" data-a="signout">Sign out</button></div>`
        : `<p>You're playing as a guest: everything is saved in this browser only. Sign in to keep your collection and decks on every device.</p>
        <div class="row"><button class="go" data-a="google">Sign in with Google</button><button class="alt" data-a="guest">Use a guest account</button></div>
        <details><summary>Use email and password</summary><label class="f" for="acEmail">Email</label><input id="acEmail" type="email" autocomplete="email"><label class="f" for="acPass">Password</label><input id="acPass" type="password" autocomplete="current-password" minlength="6">
        <div class="row"><button class="go" data-a="emailIn">Sign in</button><button class="alt" data-a="emailNew">Create account</button><button class="alt" data-a="reset">Forgot password</button></div></details>
        <p class="bad" id="acErr"></p><p class="muted small">Signing in merges what's in this browser with your account; nothing is lost. Sign-in may not work inside the Claude preview; it works on the hosted game.</p>`}
      </section>
      <section class="card2"><h3>Journey</h3><p>A just-for-fun progression mode. With Journey on, your decks can only use cards you've unlocked: the starter decks' cards plus what you pull from packs. Each pack costs one pack ticket; you get ${Journey.WELCOME_PACKS} to start and ${Journey.DAILY_PACKS} for every daily challenge you complete.</p>
        <label class="ck"><input type="checkbox" id="acJourney" ${Journey.isOn() ? 'checked' : ''}> Journey on</label><p class="muted small">Pack tickets: ${Journey.tickets()}</p></section>
      <section class="card2"><h3>Backup code</h3><p>A code that holds your whole collection (real cards and opened packs) and your saved decks. Copy it somewhere safe, or paste it on another device or browser to bring everything over. No account needed.</p>
        <div class="row"><button class="go" data-a="export">Copy backup code</button><button class="alt" data-a="import">Restore from a code</button></div></section>`;
    this.bindJourney();
  }

  bindJourney() {
    const cb = $('acJourney'); if (!cb) return;
    cb.onchange = () => { Journey.setOn(cb.checked); this.renderAccount(); this.toast(cb.checked ? "Journey on: decks use only cards you've unlocked." : 'Journey off: every card is available and packs are free.'); };
  }

  async exportCode() {
    const code = await Store.exportCode();
    try { await navigator.clipboard.writeText(code); this.toast(`Backup code copied (${Math.round(code.length / 1024)} KB of text).`); }
    catch (e) { this.modal(`<h2>Your backup code</h2><textarea readonly rows="6">${esc(code)}</textarea><p class="muted">Select it all and copy it.</p><div class="row"><button class="alt" data-m="close">Close</button></div>`); }
  }

  importCode() {
    this.modal(`<h2>Restore from a backup code</h2><label class="f" for="bkText">Paste the code</label><textarea id="bkText" rows="6" placeholder="PTCGBAK1…"></textarea>
      <p class="muted">Merge keeps everything you have here and adds what's in the code. Replace makes this browser match the code exactly.</p><p class="bad" id="bkErr"></p>
      <div class="row"><button class="go" data-m="merge">Merge</button><button class="alt" data-m="replace">Replace</button><button class="alt" data-m="close">Cancel</button></div>`, async m => {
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
    this.modal(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row"><button class="go" data-m="yes">${esc(yes)}</button><button class="alt" data-m="close">Keep it</button></div>`, m => { if (m === 'yes') fn(); return true; });
  }

  modal(html, onPick = () => true) {
    const el = $('cardModal');
    el.innerHTML = `<div class="sheet small">${html}</div>`; el.hidden = false;
    el.onclick = async e => { const m = e.target.dataset && e.target.dataset.m; if (e.target === el) { el.hidden = true; return; } if (!m) return; if (await onPick(m)) el.hidden = true; };
  }

  showCard(id) {
    const c = this.db.get(id);
    this.modal(`<img alt="" src="${faceCanvas(c).toDataURL()}"><h2>${esc(c.name)}</h2><p class="muted">${esc(c.id)} · ${esc(c.type)}</p><p>${esc(bodyText(c)).replace(/\n/g, '<br>')}</p><div class="row"><button class="alt" data-m="close">Close</button></div>`);
  }
}
