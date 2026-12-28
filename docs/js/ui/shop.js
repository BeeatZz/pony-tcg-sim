// The Carousel Boutique: Rarity's shop screen (Journey only). Rules live in ../shop.js.
import * as Shop from '../shop.js?v=my6prz3b';
import * as Journey from '../journey.js?v=my6prz3b';
import { RARITY_NAME, RARITY_COLOR, loadCollection } from '../packs.js?v=my6prz3b';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEEPER = ['BP01-GR06', 'BP01-CR06', 'BP01-SR06'];   // a Rarity card for her portrait
const HELLO = ["Welcome to the Carousel Boutique, darling! Everything here is one of a kind… well, today it is.", "Ah, a customer! Do have a look. I simply adore a good trade.", "Spare cards cluttering your collection? Bring them here, I'll make it worth your while.", "Oh, you have impeccable timing. Today's pieces are divine!"];
const SUNDAY = "It's Colorful Sunday! I've put out three extra Colorful Rares. Aren't they dazzling?";

export function openShop(o) {
  const { db, pools, img, toast, details } = o;
  let el = document.getElementById('shop'); if (!el) { el = document.createElement('div'); el.id = 'shop'; document.body.appendChild(el); }
  const picks = {};   // trade-in picks: id -> count
  let choosing = false, filter = '';
  const keeper = KEEPER.map(id => db.get(id)).find(Boolean);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const rtag = r => `<span class="rtag" style="--rc:${RARITY_COLOR[r] || '#8e6ccf'}">${esc(RARITY_NAME[r] || r)}</span>`;
  const cardImg = c => `<img alt="${esc(c.name)}" data-fid="${esc(c.id)}" src="${esc(img(c))}" loading="lazy">`;

  const render = () => {
    if (!Journey.isOn()) {
      el.innerHTML = `<div class="shwrap"><header class="shhead"><button class="back" data-s="back">‹ Back</button><h1>Carousel Boutique</h1></header>
        <div class="shoff">${keeper ? `<div class="keeper">${cardImg(keeper)}</div>` : ''}<div><h2>The boutique trades in Journey pack tickets</h2><p>Switch Journey on (main menu or Settings) to buy daily deals, trade in spare cards and take Rarity's Colorful trade. In free play every card is already yours.</p><button class="go" data-s="back">Back to the menu</button></div></div></div>`;
      el.hidden = false; return;
    }
    const sunday = Shop.isColorfulSunday(), deals = Shop.stock(db), tix = Journey.tickets(), credit = Shop.credit();
    const col = loadCollection('journey'), have = id => (col.byId || {})[id] || 0;
    const req = Shop.request(db), reqCard = db.get(req.id), canGive = have(req.id) > 0;
    const spares = Shop.spares(db, pools), pts = spares.reduce((a, x) => a + Math.min(picks[x.id] || 0, x.spare) * x.value, 0), total = pts + credit;
    const daysToSunday = (7 - new Date().getDay()) % 7;
    const hello = sunday ? SUNDAY : HELLO[new Date().getDate() % HELLO.length];
    el.innerHTML = `<div class="shwrap"><header class="shhead"><button class="back" data-s="back">‹ Back</button><h1>Carousel Boutique</h1>
        <span class="shtix"><b>${tix}</b> pack ticket${tix === 1 ? '' : 's'}${credit ? ` · ${credit}/10 credit` : ''}</span></header>
      <section class="shkeep">${keeper ? `<div class="keeper" title="${esc(keeper.name)}">${cardImg(keeper)}</div>` : ''}<div class="bubble"><b>Rarity</b><p>${esc(hello)}</p></div></section>
      ${sunday ? '<p class="sunday">✦ Colorful Sunday: 3 extra Colorful Rares today ✦</p>' : ''}
      <section class="shsec"><h2>Today's deals <small>New pieces every day at midnight${sunday ? '' : ` · Colorful Sunday in ${plural(daysToSunday, 'day')}`}</small></h2>
        <div class="deals">${deals.map(d => { const c = db.get(d.id), bought = Shop.isBought(d.i);
          return `<div class="deal${bought ? ' sold' : ''}${d.sunday ? ' sun' : ''}"><button class="dimg" data-s="info" data-id="${esc(c.id)}">${cardImg(c)}${bought ? '<i class="soldtag">Sold</i>' : ''}</button>
            <b>${esc(c.name)}</b><span class="dmeta">${rtag(d.rarity)}${have(c.id) ? `<small>You have ${have(c.id)}</small>` : '<small class="new">New for you</small>'}</span>
            <button class="buy" data-s="buy" data-i="${d.i}" ${bought || tix < d.price ? 'disabled' : ''}>${bought ? 'Bought' : plural(d.price, 'ticket')}</button></div>`; }).join('')}</div></section>
      <section class="shsec req"><h2>Rarity's request <small>Once a day</small></h2>
        <div class="reqrow"><button class="dimg" data-s="info" data-id="${esc(reqCard.id)}">${cardImg(reqCard)}</button><div>
          <p class="say">“I've been <i>longing</i> for <b>${esc(reqCard.name)}</b> (${esc(reqCard.id)}). Bring it to me and you may choose <b>any</b> Colorful Rare in return.”</p>
          ${req.done ? `<p class="done">Traded! You chose ${esc((db.get(req.got) || {}).name || '')}. Come back tomorrow for a new request.</p>`
            : canGive ? `<p class="muted">You have ${plural(have(req.id), 'copy')}.</p><button class="go" data-s="choose">Trade it: choose a Colorful Rare</button>`
            : `<p class="muted">You don't have this one yet. Rarity asks for a new card tomorrow.</p>`}</div></div>
        ${choosing ? `<div class="crpick"><input type="search" placeholder="Search Colorful Rares" value="${esc(filter)}" data-s="filter" aria-label="Search Colorful Rares"><div class="crgrid">${Shop.colorfuls(db).filter(c => c.id !== req.id && (!filter || (c.name + ' ' + c.id).toLowerCase().includes(filter.toLowerCase()))).map(c => `<button data-s="take" data-id="${esc(c.id)}" title="${esc(c.name)} · ${esc(c.id)}">${cardImg(c)}<span>${esc(c.name)}${have(c.id) ? ` · ×${have(c.id)}` : ''}</span></button>`).join('')}</div><button class="alt" data-s="nochoose">Cancel</button></div>` : ''}
      </section>
      <section class="shsec trade"><h2>Trade in spares <small>Copies beyond 4, which no deck can use</small></h2>
        <p class="rates">Worth: Common/Uncommon 1 · Sapphire/Silver 3 · Gold/Ruby 10 · Colorful 20 · Shining 30 points. 10 points = 1 pack ticket; leftover points stay as credit.</p>
        ${spares.length ? `<div class="sprows">${spares.map(x => `<div class="sprow"><span class="spn"><b>${esc(x.name)}</b> ${rtag(x.rarity)} <small>${esc(x.id)}</small></span><span class="spc">${x.spare} spare${x.spare === 1 ? '' : 's'} · ${x.value} pt${x.value === 1 ? '' : 's'} each${x.shining ? ` (${x.shining} Shining, worth ${Shop.POINTS.shining})` : ''}</span>
            <span class="step"><button data-s="dec" data-id="${esc(x.id)}" aria-label="One fewer">−</button><output>${picks[x.id] || 0}</output><button data-s="inc" data-id="${esc(x.id)}" aria-label="One more">+</button></span></div>`).join('')}</div>
          <div class="trrow"><button class="alt" data-s="all">Add all spares</button><span class="trsum">${pts} point${pts === 1 ? '' : 's'}${credit ? ` + ${credit} credit` : ''} → <b>${plural(Math.floor(total / 10), 'ticket')}</b>${total % 10 ? `, ${total % 10} left as credit` : ''}</span><button class="go" data-s="trade" ${pts ? '' : 'disabled'}>Trade in</button></div>`
          : '<p class="muted">No spares yet. Once you have more than 4 copies of a card, the extras can be traded here.</p>'}
      </section></div>`;
    el.hidden = false;
    for (const im of el.querySelectorAll('img[data-fid]')) im.onerror = () => { im.onerror = null; if (o.face) im.src = o.face(db.get(im.dataset.fid)); };
  };

  el.onclick = e => {
    const b = e.target.closest('[data-s]'); if (!b) return; const a = b.dataset.s, id = b.dataset.id;
    if (a === 'back') { el.hidden = true; o.onClose?.(); return; }
    if (a === 'info') { details(db.get(id)); return; }
    if (a === 'buy') { const r = Shop.buy(db, pools, +b.dataset.i); toast(r.ok ? 'Bought! It\'s in your Journey collection.' : r.why); render(); o.onChange?.(); return; }
    if (a === 'choose') { choosing = true; render(); el.querySelector('.crpick input')?.focus(); return; }
    if (a === 'nochoose') { choosing = false; render(); return; }
    if (a === 'take') { const c = db.get(id); if (!confirm(`Give Rarity your ${db.get(Shop.request(db).id).name} for ${c.name} (${c.id})?`)) return; const r = Shop.tradeColorful(db, pools, id); toast(r.ok ? `Lovely doing business with you! ${c.name} is yours.` : r.why); choosing = false; render(); o.onChange?.(); return; }
    const sp = Shop.spares(db, pools), row = sp.find(x => x.id === id);
    if (a === 'inc' && row) { picks[id] = Math.min(row.spare, (picks[id] || 0) + 1); render(); return; }
    if (a === 'dec' && row) { picks[id] = Math.max(0, (picks[id] || 0) - 1); render(); return; }
    if (a === 'all') { for (const x of sp) picks[x.id] = x.spare; render(); return; }
    if (a === 'trade') { const r = Shop.tradeIn(db, pools, picks); for (const k of Object.keys(picks)) delete picks[k];
      toast(r.ok ? `Traded ${plural(r.cards, 'card')} for ${r.points} point${r.points === 1 ? '' : 's'}${r.tickets ? `: +${plural(r.tickets, 'pack ticket')}` : ''}${r.credit ? ` (${r.credit}/10 credit kept)` : ''}.` : r.why); render(); o.onChange?.(); }
  };
  el.oninput = e => { if (e.target.dataset.s === 'filter') { filter = e.target.value; const pos = e.target.selectionStart; render(); const i = el.querySelector('.crpick input'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } } };
  render();
}
