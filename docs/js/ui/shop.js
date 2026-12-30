// Flim & Flam's trading stand: the shop screen (Journey only). Rules live in ../shop.js.
// The stall (awning, brothers, counter, decorations) is drawn once; only the shelves and the chalkboard change,
// so the brothers keep bobbing. Coins and sparkles fly on their own layer (#shopfx) above everything.
import * as Shop from '../shop.js?v=my9nuc44';
import * as Journey from '../journey.js?v=my9nuc44';
import { RARITY_NAME, RARITY_COLOR, loadCollection } from '../packs.js?v=my9nuc44';
import { sfx } from './sfx.js?v=my9nuc44';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pickOne = a => a[Math.floor(Math.random() * a.length)];
const HELLO = ["Step right up, step right up! Feast your eyes on today's finest cards!", "Well, brother, looks like we've got ourselves a customer! Have a look, friend, everything's fresh today.", "Got spare cards gathering dust? We'll take them off your hooves, and that's a promise!", "Why, you've got a keen eye for a bargain, friend. Today's deals won't last past midnight!"];
const SUNDAY = "It's Colorful Sunday, folks! Three extra Colorful Rares on the counter, today only!";
const SOLD = ["Sold! A pleasure doing business, friend!", "Ooh, a fine choice! You've got an eye for quality.", "Another satisfied customer, brother!", "Wrap it up, brother, this one's going home!"];
const SOLD_BIG = ["Well, would you look at that! The finest card on the counter!", "Brother, I do believe we've just made history!"];
const TRADED = ["We'll take those off your hooves! Here are your tickets, friend.", "Spares in, tickets out! Now that's the Flim Flam way!"];
const SWAPPED = "Now THAT'S what I call a deal! Enjoy your new Colorful Rare, friend!";
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const sign = (t, sub) => `<div class="hsign"><i class="rope l"></i><i class="rope r"></i><h2>${t}</h2></div>${sub ? `<p class="ssub">${sub}</p>` : ''}`;

/* ---------- effects ---------- */
function fxLayer() { let l = document.getElementById('shopfx'); if (!l) { l = document.createElement('div'); l.id = 'shopfx'; l.setAttribute('aria-hidden', 'true'); document.body.appendChild(l); } return l; }
const centre = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
const bump = to => { if (!to) return; to.classList.remove('bump'); void to.offsetWidth; to.classList.add('bump'); };
// coins burst out of `from`, arc up, then pour into `to` (the ticket counter)
function coinBurst(from, to, n = 14) {
  if (!from || reduced()) return; const L = fxLayer(), a = centre(from), b = to ? centre(to) : null;
  for (let i = 0; i < n; i++) {
    const c = document.createElement('i'); c.className = 'coin'; L.appendChild(c);
    const ang = -Math.PI / 2 + (Math.random() - .5) * 2.2, sp = 90 + Math.random() * 120, mx = a.x + Math.cos(ang) * sp, my = a.y + Math.sin(ang) * sp;
    const frames = [{ transform: `translate(${a.x}px,${a.y}px) scale(.4) rotateY(0)`, opacity: 1 }, { transform: `translate(${mx}px,${my}px) scale(1) rotateY(540deg)`, opacity: 1, offset: .4 }];
    frames.push(b ? { transform: `translate(${b.x}px,${b.y}px) scale(.5) rotateY(1080deg)`, opacity: .9 } : { transform: `translate(${mx}px,${my + 160}px) scale(.8) rotateY(900deg)`, opacity: 0 });
    c.animate(frames, { duration: 900 + Math.random() * 300, delay: i * 25, easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'forwards' }).onfinish = () => c.remove();
  }
  if (to) setTimeout(() => { bump(to); sfx.shopCoin(); }, 950);
}
// coins pop up across the screen and pour into the ticket counter (trade-ins)
function coinRain(to, n = 22) {
  if (!to || reduced()) return; const L = fxLayer(), b = centre(to);
  for (let i = 0; i < n; i++) {
    const c = document.createElement('i'); c.className = 'coin'; L.appendChild(c);
    const x = innerWidth * (.15 + Math.random() * .7), y = innerHeight * (.35 + Math.random() * .4);
    c.animate([{ transform: `translate(${x}px,${y}px) scale(0)`, opacity: 0 }, { transform: `translate(${x}px,${y - 40}px) scale(1) rotateY(360deg)`, opacity: 1, offset: .3 }, { transform: `translate(${b.x}px,${b.y}px) scale(.5) rotateY(1080deg)`, opacity: .9 }],
      { duration: 1000 + Math.random() * 400, delay: i * 40, easing: 'cubic-bezier(.5,0,.6,1)', fill: 'forwards' }).onfinish = () => c.remove();
  }
  setTimeout(() => bump(to), 1300);
}
// sparkles (rainbow for Colorful) around an element
function sparkle(el, rainbow = false, n = 18) {
  if (!el || reduced()) return; const L = fxLayer(), r = el.getBoundingClientRect();
  const cols = rainbow ? ['#ff7eb6', '#ffb347', '#ffe066', '#7ee0a1', '#6fc3ff', '#b58cff'] : ['#ffe27a', '#fff6c8', '#ffd04d'];
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i'); s.className = 'spk'; s.style.background = pickOne(cols); L.appendChild(s);
    const x = r.left + Math.random() * r.width, y = r.top + Math.random() * r.height, d = 30 + Math.random() * 60, ang = Math.random() * Math.PI * 2;
    s.animate([{ transform: `translate(${x}px,${y}px) scale(0) rotate(0)`, opacity: 1 }, { transform: `translate(${x + Math.cos(ang) * d}px,${y + Math.sin(ang) * d}px) scale(1.2) rotate(180deg)`, opacity: 1, offset: .5 }, { transform: `translate(${x + Math.cos(ang) * d * 1.4}px,${y + Math.sin(ang) * d * 1.4}px) scale(0) rotate(270deg)`, opacity: 0 }],
      { duration: 800 + Math.random() * 500, delay: Math.random() * 200, easing: 'ease-out', fill: 'forwards' }).onfinish = () => s.remove();
  }
}

export function openShop(o) {
  const { db, pools, img, toast, details } = o;
  let el = document.getElementById('shop'); if (!el) { el = document.createElement('div'); el.id = 'shop'; document.body.appendChild(el); }
  const picks = {};   // trade-in picks: id -> count
  let choosing = false, filter = '', day = Shop.todayKey(), timer = null;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const rtag = r => `<span class="rtag" style="--rc:${RARITY_COLOR[r] || '#8e6ccf'}">${esc(RARITY_NAME[r] || r)}</span>`;
  const cardImg = c => `<img alt="${esc(c.name)}" data-fid="${esc(c.id)}" src="${esc(img(c))}" loading="lazy">`;
  const fallback = root => { for (const im of root.querySelectorAll('img[data-fid]')) im.onerror = () => { im.onerror = null; if (o.face) im.src = o.face(db.get(im.dataset.fid)); }; };
  const untilMidnight = () => { const n = new Date(), m = new Date(n); m.setHours(24, 0, 0, 0); const s = Math.max(0, Math.floor((m - n) / 1000)); return [s / 3600, s / 60 % 60, s % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':'); };

  // the brothers bob along, hop when something sells, and the chalkboard says something about it
  const say = (t, cheer = false) => {
    const ch = el.querySelector('.chalk p'); if (ch) { ch.textContent = t; ch.classList.remove('write'); void ch.offsetWidth; ch.classList.add('write'); }
    if (cheer) { const k = el.querySelector('.keepers'); if (k) { k.classList.remove('cheer'); void k.offsetWidth; k.classList.add('cheer'); } }
  };

  const frame = off => `<div class="shtop"><button class="back" data-s="back">‹ Back</button>${off ? '' : '<span class="shtix" aria-live="polite"></span>'}</div>
    <div class="sky" aria-hidden="true"><i class="cloud c1"></i><i class="cloud c2"></i><i class="cloud c3"></i></div>
    <div class="awning" aria-hidden="true"></div>
    <div class="bunting" aria-hidden="true">${Array.from({ length: 24 }, (_, i) => `<i style="--d:${(i % 6) * .3}s"></i>`).join('')}</div>
    <div class="shwrap"><div class="namesign"><h1>Flim &amp; Flam's Trading Stand</h1></div>
      <div class="stall${off ? ' closed' : ''}">
        <div class="deco left" aria-hidden="true"><div class="crate"><span>Cards</span></div><div class="crate small"><span>Fragile</span></div></div>
        <div class="mid"><div class="keepers" role="img" aria-label="Flim and Flam, standing behind the counter"><img class="flim" src="assets/flim.webp" alt=""><img class="flam" src="assets/flam.webp" alt=""></div>
          <div class="counter"><div class="chalk"><b>Flim &amp; Flam</b><p></p></div></div></div>
        <div class="deco right" aria-hidden="true">${off ? '' : '<div class="post"><div class="cdsign"><small>Fresh deals in</small><b class="cd"></b></div></div>'}<div class="barrel"><span>Cider</span></div></div>
      </div>
      <div class="shbody"></div></div>`;

  // a shelf: three cards a row, each row standing on its own plank
  const shelf = (title, sub, list, cls = '') => {
    const tix = Journey.tickets(), col = loadCollection('journey'), have = id => (col.byId || {})[id] || 0, rows = [];
    for (let i = 0; i < list.length; i += 3) rows.push(list.slice(i, i + 3));
    return `<section class="shsec ${cls}">${sign(title, sub)}${rows.map(r => `<div class="shelfrow">${r.map(d => { const c = db.get(d.id), bought = Shop.isBought(d.i);
      return `<div class="deal r-${d.rarity}${bought ? ' sold' : ''}${d.sunday ? ' sun' : ''}" data-deal="${d.i}"><button class="dimg" data-s="info" data-id="${esc(c.id)}" aria-label="${esc(c.name)}: card details">${cardImg(c)}<i class="shine"></i>${bought ? '<i class="soldtag">Sold</i>' : ''}</button>
        <span class="ptag" aria-hidden="true">${d.price}<small>${d.price === 1 ? 'ticket' : 'tickets'}</small></span>
        <b>${esc(c.name)}</b><span class="dmeta">${rtag(d.rarity)}${have(c.id) ? `<small>You have ${have(c.id)}</small>` : '<small class="new">New for you</small>'}</span>
        <button class="buy" data-s="buy" data-i="${d.i}" ${bought || tix < d.price ? 'disabled' : ''}>${bought ? 'Bought' : tix < d.price ? `Needs ${plural(d.price, 'ticket')}` : `Buy for ${plural(d.price, 'ticket')}`}</button></div>`; }).join('')}</div>`).join('')}</section>`;
  };

  const body = () => {
    const sunday = Shop.isColorfulSunday(), deals = Shop.stock(db), credit = Shop.credit();
    const col = loadCollection('journey'), have = id => (col.byId || {})[id] || 0;
    const req = Shop.request(db), reqCard = db.get(req.id), canGive = have(req.id) > 0;
    const spares = Shop.spares(db, pools), pts = spares.reduce((a, x) => a + Math.min(picks[x.id] || 0, x.spare) * x.value, 0), total = pts + credit;
    const daysToSunday = (7 - new Date().getDay()) % 7;
    const cheap = deals.filter(d => ['C', 'U', 'SPR'].includes(d.rarity)), fancy = deals.filter(d => !d.sunday && ['GR', 'CR'].includes(d.rarity)), extra = deals.filter(d => d.sunday);
    return `${sunday ? '<p class="sunday">✦ Colorful Sunday: 3 extra Colorful Rares today ✦</p>' : ''}
      ${shelf('Bargain barrel', `1 ticket each · New cards every day at midnight${sunday ? '' : ` · Colorful Sunday in ${plural(daysToSunday, 'day')}`}`, cheap)}
      ${shelf('Fancy goods', 'Gold Rares 4 tickets · Colorful Rares 6 tickets', fancy, 'fancy')}
      ${extra.length ? shelf('Colorful Sunday special', 'Today only: 3 extra Colorful Rares', extra, 'fancy sunshelf') : ''}
      <section class="shsec req">${sign('Wanted!', 'One trade a day')}
        <div class="reqrow"><div class="poster"><span>Wanted</span><button class="dimg" data-s="info" data-id="${esc(reqCard.id)}" aria-label="${esc(reqCard.name)}: card details">${cardImg(reqCard)}<i class="shine"></i></button><em>Reward: any Colorful Rare</em></div><div>
          <p class="say">“Brother, I do believe we're in the market for <b>${esc(reqCard.name)}</b> (${esc(reqCard.id)})! Bring it to us, friend, and you can pick <b>any</b> Colorful Rare you like.”</p>
          ${req.done ? `<p class="done">Traded! You chose ${esc((db.get(req.got) || {}).name || '')}. The brothers will want something new tomorrow.</p>`
            : canGive ? `<p class="muted">You have ${plural(have(req.id), 'copy')}.</p><button class="go" data-s="choose">Trade it: choose a Colorful Rare</button>`
            : `<p class="muted">You don't have this one yet. The brothers will want something new tomorrow.</p>`}</div></div>
        ${choosing ? `<div class="crpick"><input type="search" placeholder="Search Colorful Rares" value="${esc(filter)}" data-s="filter" aria-label="Search Colorful Rares"><div class="crgrid">${Shop.colorfuls(db).filter(c => c.id !== req.id && (!filter || (c.name + ' ' + c.id).toLowerCase().includes(filter.toLowerCase()))).map(c => `<button data-s="take" data-id="${esc(c.id)}" title="${esc(c.name)} · ${esc(c.id)}">${cardImg(c)}<span>${esc(c.name)}${have(c.id) ? ` · ×${have(c.id)}` : ''}</span></button>`).join('')}</div><button class="alt" data-s="nochoose">Cancel</button></div>` : ''}
      </section>
      <section class="shsec trade">${sign('We buy spares', 'Copies beyond 4, which no deck can use')}
        <p class="rates">Worth: Common/Uncommon 1 · Sapphire/Silver 3 · Gold/Ruby 10 · Colorful 20 · Shining 30 points. 10 points = 1 pack ticket; leftover points stay as credit.</p>
        ${spares.length ? `<div class="sprows">${spares.map(x => `<div class="sprow"><span class="spn"><b>${esc(x.name)}</b> ${rtag(x.rarity)} <small>${esc(x.id)}</small></span><span class="spc">${x.spare} spare${x.spare === 1 ? '' : 's'} · ${x.value} pt${x.value === 1 ? '' : 's'} each${x.shining ? ` (${x.shining} Shining, worth ${Shop.POINTS.shining})` : ''}</span>
            <span class="step"><button data-s="dec" data-id="${esc(x.id)}" aria-label="One fewer">−</button><output>${picks[x.id] || 0}</output><button data-s="inc" data-id="${esc(x.id)}" aria-label="One more">+</button></span></div>`).join('')}</div>
          <div class="trrow"><button class="alt" data-s="all">Add all spares</button><span class="trsum">${pts} point${pts === 1 ? '' : 's'}${credit ? ` + ${credit} credit` : ''} → <b>${plural(Math.floor(total / 10), 'ticket')}</b>${total % 10 ? `, ${total % 10} left as credit` : ''}</span><button class="go" data-s="trade" ${pts ? '' : 'disabled'}>Trade in</button></div>`
          : '<p class="muted">No spares yet. Once you have more than 4 copies of a card, the extras can be traded here.</p>'}
      </section>`;
  };

  const update = () => {
    const tix = Journey.tickets(), credit = Shop.credit(), t = el.querySelector('.shtix');
    if (t) t.innerHTML = `<i class="tcoin" aria-hidden="true"></i><b>${tix}</b> pack ticket${tix === 1 ? '' : 's'}${credit ? ` · ${credit}/10 credit` : ''}`;
    const b = el.querySelector('.shbody'); b.innerHTML = body(); fallback(b);
  };

  const render = () => {
    const off = !Journey.isOn();
    el.innerHTML = frame(off); el.hidden = false; fallback(el);
    if (off) {
      el.querySelector('.chalk p').textContent = 'Sorry, friend, we only trade in Journey pack tickets! Switch Journey on from the main menu or Settings and come right back.';
      el.querySelector('.shbody').innerHTML = '<p class="offnote">In free play every card is already yours, so the stand is closed. <button class="go" data-s="back">Back to the menu</button></p>';
      return;
    }
    say(Shop.isColorfulSunday() ? SUNDAY : HELLO[new Date().getDate() % HELLO.length]);
    update();
    const tick = () => { const cd = el.querySelector('.cd'); if (cd) cd.textContent = untilMidnight(); if (Shop.todayKey() !== day) { day = Shop.todayKey(); choosing = false; update(); say('Fresh stock, folks! Brand new deals on the counter!', true); } };
    clearInterval(timer); tick(); timer = setInterval(() => { if (el.hidden) return clearInterval(timer); tick(); }, 1000);
  };

  el.onclick = e => {
    const b = e.target.closest('[data-s]'); if (!b) return; const a = b.dataset.s, id = b.dataset.id;
    if (a === 'back') { sfx.click(); clearInterval(timer); el.hidden = true; o.onClose?.(); return; }
    if (a === 'info') { sfx.cardTap(); details(db.get(id)); return; }
    if (a === 'buy') {
      const i = +b.dataset.i, deal = Shop.stock(db).find(x => x.i === i), r = Shop.buy(db, pools, i);
      if (!r.ok) { toast(r.why); return; }
      const big = deal.rarity === 'CR', rect = b.getBoundingClientRect(), from = { getBoundingClientRect: () => rect };
      sfx.kaching(); if (big || deal.rarity === 'GR') setTimeout(() => sfx.upgrade(), 260);
      update(); o.onChange?.();
      const dealEl = el.querySelector(`[data-deal="${i}"]`);
      coinBurst(from, el.querySelector('.shtix'), big ? 22 : 14); sparkle(dealEl?.querySelector('.dimg'), big, big ? 30 : 16);
      dealEl?.classList.add('justsold');
      say(pickOne(big ? SOLD_BIG : SOLD), true); toast(`${db.get(deal.id).name} is in your Journey collection.`);
      return;
    }
    if (a === 'choose') { sfx.pop(); choosing = true; update(); el.querySelector('.crpick input')?.focus(); return; }
    if (a === 'nochoose') { sfx.click(); choosing = false; update(); return; }
    if (a === 'take') {
      const c = db.get(id); if (!confirm(`Give Flim & Flam your ${db.get(Shop.request(db).id).name} for ${c.name} (${c.id})?`)) return;
      const r = Shop.tradeColorful(db, pools, id); if (!r.ok) { toast(r.why); return; }
      choosing = false; update(); o.onChange?.(); sfx.fanfare();
      const poster = el.querySelector('.poster'); poster?.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' }); setTimeout(() => sparkle(poster, true, 40), 350);
      say(SWAPPED, true); toast(`A pleasure doing business! ${c.name} is yours.`); return;
    }
    const sp = Shop.spares(db, pools), row = sp.find(x => x.id === id);
    if (a === 'inc' && row) { sfx.shopCoin(); picks[id] = Math.min(row.spare, (picks[id] || 0) + 1); update(); return; }
    if (a === 'dec' && row) { sfx.click(); picks[id] = Math.max(0, (picks[id] || 0) - 1); update(); return; }
    if (a === 'all') { sfx.shopCoin(); for (const x of sp) picks[x.id] = x.spare; update(); return; }
    if (a === 'trade') {
      const r = Shop.tradeIn(db, pools, picks); for (const k of Object.keys(picks)) delete picks[k];
      if (!r.ok) { toast(r.why); return; }
      update(); o.onChange?.(); sfx.coinShower(Math.min(14, 4 + r.cards)); if (r.tickets) setTimeout(() => sfx.kaching(), 1250);
      coinRain(el.querySelector('.shtix'), Math.min(30, 8 + r.points)); say(pickOne(TRADED), true);
      toast(`Traded ${plural(r.cards, 'card')} for ${r.points} point${r.points === 1 ? '' : 's'}${r.tickets ? `: +${plural(r.tickets, 'pack ticket')}` : ''}${r.credit ? ` (${r.credit}/10 credit kept)` : ''}.`);
    }
  };
  // a soft paper rustle as the mouse passes over a card
  el.onpointerover = e => { const d = e.target.closest('.dimg'); if (d && e.pointerType === 'mouse' && !d.contains(e.relatedTarget)) sfx.cardHover(); };
  el.oninput = e => { if (e.target.dataset.s === 'filter') { filter = e.target.value; const pos = e.target.selectionStart; update(); const i = el.querySelector('.crpick input'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } } };
  render();
}
