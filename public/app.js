// App shell: sign-in screens, navigation and data loading. Pages live in pages.js.
import { html, raw, icon, crest, $, $$, api, toast } from './lib.js';
import { makeCalc } from './calc.js';
import { PAGES, refreshAll } from './pages.js';
import { MOBILE, MOBILE_NAV } from './mobile.js';
import { debt, calendar, subscriptions, report } from './plan.js';
import { transfers } from './transfers.js';

// Phones get the glanceable app (mobile.js); laptops get the full editor (pages.js).
const isMobile = () => window.matchMedia('(max-width: 860px)').matches;

const root = $('#root');
const NAV = [
  ['dashboard', 'Dashboard', 'home'],
  ['transactions', 'Transactions', 'list'],
  ['bills', 'Bills', 'cal'],
  ['transfers', 'Payday transfers', 'sync'],
  ['calendar', 'Calendar', 'grid'],
  ['debt', 'Debt payoff', 'card'],
  ['subscriptions', 'Subscriptions', 'sync'],
  ['report', 'Monthly report', 'list'],
  ['budget', 'Budget', 'pie'],
  ['goals', 'Goals', 'goal'],
  ['business', 'Business', 'paw'],
  ['accounts', 'Accounts', 'bank'],
  ['settings', 'Settings', 'gear'],
];

const state = { data: null, calc: null, page: 'dashboard' };

// ---------- auth screens ----------
function authScreen({ title, sub, fields, button, foot, onSubmit }) {
  root.innerHTML = html`
    <main class="auth">
      <div class="auth-card">
        ${crest(72)}
        <h1>${title}</h1>
        <p class="sub">${sub}</p>
        <form id="authForm" novalidate>
          ${fields.map((f) => html`<label class="field">${f.label}<input name="${f.name}" type="${f.type}" autocomplete="${f.ac || 'off'}" ${f.value ? raw(`value="${f.value}"`) : ''} required></label>`)}
          ${foot || ''}
          <button class="btn primary block" type="submit">${button}</button>
          <p class="auth-msg" role="alert"></p>
        </form>
      </div>
    </main>`;
  const form = $('#authForm');
  $('input', form)?.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const btn = $('button[type=submit]', form);
    btn.disabled = true;
    try { await onSubmit(values); } catch (err) { $('.auth-msg', form).textContent = err.message; } finally { btn.disabled = false; }
  });
}

const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function showLogin() {
  authScreen({
    title: 'The Wiebes', sub: 'Household ledger · please sign in',
    fields: [{ name: 'email', label: 'Email', type: 'email', ac: 'username' }, { name: 'password', label: 'Password', type: 'password', ac: 'current-password' }],
    button: 'Sign in',
    onSubmit: async (v) => { await api('/api/auth/login', { method: 'POST', body: v }); start(); },
  });
}

function showSetup() {
  authScreen({
    title: 'Welcome', sub: 'Create the first account for the Wiebe household. You can invite your spouse right after.',
    fields: [
      { name: 'name', label: 'Your first name', type: 'text', ac: 'given-name' },
      { name: 'email', label: 'Email', type: 'email', ac: 'username' },
      { name: 'password', label: 'Password (10+ characters)', type: 'password', ac: 'new-password' },
    ],
    foot: html`<details class="hint"><summary>Have a setup code?</summary><input name="setupCode" type="text" placeholder="Only if you set SETUP_CODE in Cloudflare" style="margin-top:6px"></details>`,
    button: 'Create our household',
    onSubmit: async (v) => { await api('/api/auth/register', { method: 'POST', body: { ...v, timezone: timezone() } }); location.hash = '#/settings'; start(); },
  });
}

function showInvite(code) {
  authScreen({
    title: 'Join the Wiebes', sub: 'You’ve been invited to the household ledger. Set up your login.',
    fields: [
      { name: 'name', label: 'Your first name', type: 'text', ac: 'given-name' },
      { name: 'email', label: 'Email', type: 'email', ac: 'username' },
      { name: 'password', label: 'Password (10+ characters)', type: 'password', ac: 'new-password' },
    ],
    button: 'Join',
    foot: html`<p class="auth-foot" style="margin:0">Already have a login? <a href="#" id="toLogin">Sign in</a></p>`,
    onSubmit: async (v) => { await api('/api/auth/register', { method: 'POST', body: { ...v, invite: code } }); location.hash = '#/dashboard'; start(); },
  });
  $('#toLogin').addEventListener('click', (e) => { e.preventDefault(); location.hash = ''; showLogin(); });
}

// ---------- shell ----------
function shell() {
  const me = state.data.me;
  const unc = state.calc.uncategorized.length;
  const name = state.data.settings.household_name || 'The Wiebes';
  root.innerHTML = html`
    <div class="shell">
      <aside class="side">
        <a class="brand" href="#/dashboard">${crest(40)}<span><span class="wordmark">${name}</span><br><span class="tag">Household ledger</span></span></a>
        <nav class="nav">
          ${NAV.map(([id, label, ic]) => html`<a href="#/${id}" data-nav="${id}">${icon(ic)}${label}${id === 'transactions' && unc ? html`<span class="badge" title="Need a category">${unc}</span>` : ''}</a>`)}
        </nav>
        <div class="me">
          <span class="avatar" style="background:${me.color}">${me.name.slice(0, 1).toUpperCase()}</span>
          <span class="who">${me.name}<small>${me.email}</small></span>
          <button class="icon-btn" id="logout" title="Sign out" aria-label="Sign out">${icon('out')}</button>
        </div>
      </aside>
      <header class="mobile-top">${crest(28)}<span class="wordmark">${name}</span></header>
      <div class="scroller">
        <main class="content" id="page"></main>
      </div>
      <nav class="tabbar">
        ${MOBILE_NAV.map(([id, label, ic]) => html`<a href="#/${id}" data-nav="${id}">${icon(ic)}${label}${id === 'transactions' && unc ? html`<span class="tab-dot"></span>` : ''}</a>`)}
      </nav>
    </div>`;
  $('#logout').addEventListener('click', async () => { await api('/api/auth/logout', { method: 'POST' }); location.hash = ''; showLogin(); });
  pullToRefresh($('.scroller'));
}

function renderPage() {
  const set = isMobile() ? { ...PAGES, debt, calendar, subscriptions, report, transfers, ...MOBILE } : { ...PAGES, debt, calendar, subscriptions, report, transfers };
  const page = set[state.page] ? state.page : 'dashboard';
  const active = isMobile() && ['budget', 'accounts', 'settings', 'business'].includes(page) ? 'more' : page;
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === active));
  document.body.classList.toggle('is-mobile', isMobile());
  const el = $('#page');
  const ctx = { data: state.data, calc: state.calc, refresh, mobile: isMobile(), go: (p) => { location.hash = '#/' + p; } };
  el.innerHTML = set[page].render(ctx).s;
  set[page].bind?.(el, ctx);
}

async function load() {
  state.data = await api('/api/data');
  state.calc = makeCalc(state.data);
}

// Phone: drag down from the top of the page to sync the bank and reload the numbers.
function pullToRefresh(scroller) {
  if (!scroller) return;
  const tip = document.createElement('div');
  tip.className = 'ptr';
  tip.innerHTML = icon('sync', 18).s ?? icon('sync', 18);
  scroller.prepend(tip);
  let startY = null, dy = 0, busy = false;
  const reset = () => { startY = null; dy = 0; tip.style.height = '0px'; tip.classList.remove('ready'); };
  scroller.addEventListener('touchstart', (e) => { if (!busy && isMobile() && scroller.scrollTop <= 0) startY = e.touches[0].clientY; }, { passive: true });
  scroller.addEventListener('touchmove', (e) => {
    if (startY === null) return;
    dy = e.touches[0].clientY - startY;
    if (dy <= 0 || scroller.scrollTop > 0) { tip.style.height = '0px'; return; }
    tip.style.height = Math.min(dy * 0.5, 64) + 'px';
    tip.classList.toggle('ready', dy > 110);
  }, { passive: true });
  scroller.addEventListener('touchend', async () => {
    if (startY === null) return;
    if (dy <= 110) return reset();
    busy = true; startY = null; tip.style.height = '48px'; tip.classList.add('busy');
    try {
      await refreshAll({ data: state.data, refresh });
    } catch (err) { toast(err.message, true); }
    busy = false;
    const t = $('.ptr'); if (t) { t.style.height = '0px'; t.classList.remove('busy', 'ready'); }
  });
}
window.__ledgerData = () => state.data;

// Size the app to the window iOS actually draws. iOS can shrink a home-screen app's window after the
// keyboard opens, so re-measure (and undo any leftover page shift) whenever the keyboard closes.
function fitHeight() {
  const h = window.visualViewport ? Math.round(window.visualViewport.height) : window.innerHeight;
  document.documentElement.style.setProperty('--app-h', Math.max(h, window.innerHeight) + 'px');
}
fitHeight();
window.addEventListener('resize', fitHeight);
window.visualViewport?.addEventListener('resize', fitHeight);
document.addEventListener('focusout', () => setTimeout(() => { window.scrollTo(0, 0); fitHeight(); }, 120));
window.addEventListener('orientationchange', () => setTimeout(fitHeight, 300));

// Reload data and redraw the current page (and the nav badge).
export async function refresh() {
  try {
    await load();
    const scroll = scrollPos();
    shell();
    renderPage();
    scrollPos(scroll);
  } catch (e) { toast(e.message, true); }
}

function route() {
  const h = location.hash;
  if (h.startsWith('#invite=')) return;
  state.page = (h.match(/^#\/(\w+)/) || [])[1] || 'dashboard';
  if (state.data) { renderPage(); scrollPos(0); }
}

// On the phone the page scrolls inside .scroller (so the tab bar stays put);
// on the laptop the window scrolls. Read with no argument, set with one.
function scrollPos(y) {
  const el = document.querySelector('.scroller');
  const inner = el && el.scrollHeight > el.clientHeight;
  if (y === undefined) return inner ? el.scrollTop : window.scrollY;
  if (el) el.scrollTop = y;
  window.scrollTo(0, y);
}

async function start() {
  const invite = (location.hash.match(/^#invite=([\w-]+)/) || [])[1];
  let status;
  try { status = await api('/api/auth/status'); } catch (e) {
    root.innerHTML = html`<main class="auth"><div class="auth-card">${crest(64)}<h1>Can’t reach the server</h1><p class="sub">${e.message}</p></div></main>`.s;
    return;
  }
  if (!status.user) {
    if (status.needsSetup) return showSetup();
    if (invite) return showInvite(invite);
    return showLogin();
  }
  if (invite) location.hash = '#/dashboard';
  await load();
  if (!state.data.settings.timezone) api('/api/settings', { method: 'PATCH', body: { timezone: timezone() } }).catch(() => {});
  state.page = (location.hash.match(/^#\/(\w+)/) || [])[1] || 'dashboard';
  shell();
  renderPage();
}

window.addEventListener('hashchange', route);
// Redraw charts when the width changes (not on height-only changes like a phone keyboard opening).
let resizeTimer, lastWidth = window.innerWidth;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (!state.data || Math.abs(window.innerWidth - lastWidth) < 40 || $('#modal').open) return;
    lastWidth = window.innerWidth;
    renderPage();
  }, 250);
});
start();
