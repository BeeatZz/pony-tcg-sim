// Pick a starter deck: one tile per deck with its main character's art. Resolves with the deck id, or null if closed.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function pickStarter({ starters, db, img, title, note, owned = {}, confirm = 'Choose', cancel = 'Cancel', required = false }) {
  return new Promise(res => {
    const el = document.createElement('div'); el.id = 'starterPick';
    let pick = null;
    const draw = () => {
      el.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="spTitle"><h2 id="spTitle">${esc(title)}</h2>${note ? `<p class="spnote">${note}</p>` : ''}
        <div class="spgrid" role="radiogroup" aria-labelledby="spTitle">${starters.map(d => { const c = db.get(d.mainCharacter) || {}, n = owned['*'] ? 1 : owned[d.id] || 0;
          return `<button role="radio" aria-checked="${pick === d.id}" data-id="${esc(d.id)}" class="${pick === d.id ? 'on' : ''}"><img alt="" data-fid="${esc(c.id || '')}" src="${esc(img(c))}"><b>${esc((c.name || d.name).replace(/ starter deck$/i, ''))}</b>${n ? `<small>You have ${n === 1 ? '1 copy' : n + ' copies'}</small>` : ''}</button>`; }).join('')}</div>
        <div class="sprow">${required ? '' : `<button class="alt" data-sp="cancel">${esc(cancel)}</button>`}<button class="go" data-sp="ok" ${pick ? '' : 'disabled'}>${esc(confirm)}</button></div></div>`;
    };
    const done = v => { el.remove(); document.removeEventListener('keydown', key); res(v); };
    const key = e => { if (e.key === 'Escape' && !required) done(null); };
    el.onclick = e => {
      const b = e.target.closest('button');
      if (e.target === el && !required) return done(null);
      if (!b) return;
      if (b.dataset.sp === 'cancel') return done(null);
      if (b.dataset.sp === 'ok') return pick && done(pick);
      if (b.dataset.id) { pick = b.dataset.id; draw(); el.querySelector(`[data-id="${CSS.escape(pick)}"]`)?.focus(); }
    };
    document.addEventListener('keydown', key);
    draw(); document.body.appendChild(el);
    setTimeout(() => el.querySelector('.spgrid button')?.focus({ preventScroll: true }), 30);
  });
}
