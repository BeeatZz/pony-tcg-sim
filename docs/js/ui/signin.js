// The welcome sign-in window: shown when the sim opens and nobody is signed in (a guest account counts as
// not signed in). Google, or email and password (sign in or create an account), or carry on as a guest.
// "Don't ask again" is remembered on this device.
import * as Account from '../account.js?v=my210gug';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SKIP = 'ponytcg.skipSignin';

export async function maybeAskSignIn({ toast } = {}) {
  if (!Account.enabled()) return;
  try { if (localStorage.getItem(SKIP) === '1') return; } catch (e) { /* private mode */ }
  await Promise.race([Account.ready(), new Promise(r => setTimeout(r, 5000))]);
  const u = Account.current(); if (u && !u.isAnonymous) return;
  open(toast);
}

export function open(toast) {
  let el = $('signin');
  if (!el) { el = document.createElement('div'); el.id = 'signin'; document.body.appendChild(el); }
  const back = document.activeElement;
  el.innerHTML = `<div class="sisheet" role="dialog" aria-modal="true" aria-labelledby="siTitle">
    <h2 id="siTitle">Welcome to Pony Sim!</h2>
    <p>Sign in to keep your decks and both collections (your real cards and your pulls) on every device you use.</p>
    <button type="button" class="sigo" data-a="google"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z" fill="#4285f4"/><path d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z" fill="#34a853"/><path d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2z" fill="#fbbc05"/><path d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10c.8-2.4 3-4.1 5.6-4.1z" fill="#ea4335"/></svg>Continue with Google</button>
    <div class="sior"><span>or use your email</span></div>
    <form id="siForm" novalidate>
      <label for="siEmail">Email</label><input id="siEmail" type="email" autocomplete="email" inputmode="email" required>
      <label for="siPass">Password</label><input id="siPass" type="password" autocomplete="current-password" minlength="6" required>
      <div class="sirow"><button type="submit" class="sialt" data-a="in">Sign in</button><button type="button" class="sialt" data-a="new">Create account</button></div>
      <button type="button" class="silink" data-a="reset">Forgot your password?</button>
    </form>
    <p class="sierr" id="siErr" role="alert"></p>
    <div class="sifoot"><button type="button" class="silink strong" data-a="guest">Play as a guest</button><label><input type="checkbox" id="siSkip"> Don't ask again on this device</label></div>
    <p class="sinote">As a guest everything is saved in this browser only. To move it to another device or keep a copy, go to Settings and use <b>Copy backup code</b>: it holds your decks and both collections, and <b>Restore from a code</b> brings them back. You can also sign in any time from Settings.</p></div>`;
  el.hidden = false;
  const err = t => { $('siErr').textContent = t || ''; };
  const busy = on => el.querySelectorAll('button').forEach(b => { b.disabled = on; });
  const close = () => { el.hidden = true; try { if ($('siSkip').checked) localStorage.setItem(SKIP, '1'); } catch (e) { /* private mode */ } if (back && back.focus) back.focus(); };
  const done = () => { const u = Account.current(); if (u && !u.isAnonymous) { close(); toast && toast(`Signed in as ${u.displayName || u.email}. Your decks and collections now sync.`); } };
  Account.onChange(u => { if (!el.hidden && u && !u.isAnonymous) done(); });
  const act = async (a) => {
    const email = $('siEmail').value.trim(), pass = $('siPass').value;
    if ((a === 'in' || a === 'new') && (!email || pass.length < 6)) { err(!email ? 'Type your email address first.' : 'Your password needs at least 6 characters.'); (!email ? $('siEmail') : $('siPass')).focus(); return; }
    if (a === 'reset' && !email) { err('Type your email address first, then press "Forgot your password?" again.'); $('siEmail').focus(); return; }
    err(''); busy(true);
    try {
      if (a === 'google') await Account.signInGoogle();
      else if (a === 'in' || a === 'new') { await Account.signInEmail(email, pass, a === 'new'); $('siPass').value = ''; }
      else if (a === 'reset') { await Account.resetPassword(email); err(''); toast && toast(`Password reset email sent to ${email}.`); }
      done();
    } catch (e) { err(/dynamically imported module|Failed to fetch|NetworkError/i.test(e.message) ? "Couldn't reach the sign-in service. Check your connection and try again." : e.message); }
    busy(false);
  };
  el.onclick = e => { const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; if (b.dataset.a === 'guest') return close(); if (!(b.type === 'submit' && b.closest('form'))) act(b.dataset.a); };   // the form's own Sign in button goes through submit
  $('siForm').onsubmit = e => { e.preventDefault(); act('in'); };
  el.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  el.querySelector('.sigo').focus();
}
