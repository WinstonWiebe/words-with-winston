// Phone version: fewer, bigger numbers you can read at a glance, plus the everyday edits
// (check off a bill, categorize a charge, add a transaction, add to a goal).
// Budgets, categories, rules, CSV import, charts and household setup live on the laptop version.
import { transferPlan } from './transfers.js';
import { debtCard } from './plan.js';
import { html, icon, $, $$, api, toast, money, today, thisMonth, addMonths, daysIn, monthName, shortDate, longDate, ordinal, ago, parseDate } from './lib.js';
import {
  halfCard, billRow, billForm, bindBills, txnForm, txMini, bindCommon, syncNow, catLabel, pct, txState, greeting, TYPE_ICON,
  goalSpotlight, bindSpotlight, leftLine, essentialBars, bizName, bizCsv,
} from './pages.js';

const desktopNote = (what) => html`<p class="m-note">💻 ${what} on the laptop version.</p>`;
const rerender = (name, ctx) => () => { const el = $('#page'); el.innerHTML = MOBILE[name].render(ctx).s; MOBILE[name].bind(el, ctx); };

// ---------- Home ----------
const home = {
  render(ctx) {
    const { data, calc } = ctx;
    const m = thisMonth();
    const which = calc.currentHalf();
    const half = calc.halfSummary(m, which);
    const other = calc.halfSummary(which === 1 ? m : addMonths(m, 1), which === 1 ? 2 : 1);
    const safe = calc.safeToSpend();
    const lts = calc.leftToSpend();
    const spent = calc.spendOf(calc.inMonth(m));
    const budgetTotal = data.categories.filter((c) => c.kind === 'expense').reduce((s, c) => s + c.budget, 0);
    const end = daysIn(m);
    const rangeLabel = `${monthName(m, { month: 'short' })} ${calc.halfLabel(m, which, false)}`;
    const nextM = which === 1 ? m : addMonths(m, 1);
    const nextLabel = `${monthName(nextM, { month: 'short' })} ${calc.halfLabel(nextM, which === 1 ? 2 : 1, false)}`;
    const unpaid = half.bills.filter((b) => !calc.payment(b, m));
    const cats = [...calc.byCategory(m).entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const s = data.settings;
    return html`
    <div class="m-greet"><div><div class="eyebrow">${longDate(today())}</div><h1>${greeting()}, ${data.me.name}</h1>
      ${s.bank_connected ? html`<div class="meta">Bank checked ${s.last_sync_at ? ago(Number(s.last_sync_at)) : 'never'} · pull down to refresh</div>` : ''}</div>
      <button class="icon-btn" id="syncNow" aria-label="Refresh" title="Refresh">${icon('sync', 20)}</button></div>

    <section class="m-hero">
      <div class="eyebrow">Safe to spend · ${rangeLabel}</div>
      <div class="m-big ${lts.left < 0 ? 'neg' : ''}">${money(lts.left, { whole: true })}</div>
      <div class="m-sub">${lts.income ? leftLine(lts) : 'No paychecks found in the bank yet.'}</div>
      ${essentialBars(lts)}
    </section>
    <div class="m-goal">${goalSpotlight(ctx)}</div>
    ${debtCard(ctx.data, { compact: true })}
    ${(() => { const tp = transferPlan(ctx.data, ctx.calc); return tp.todo.length && tp.doneCount < tp.todo.length
      ? html`<a class="nudge" href="#/transfers">🔁 <span><b>Payday transfers</b> · ${tp.doneCount} of ${tp.todo.length} done</span><span style="margin-left:auto">›</span></a>` : ''; })()}

    <div class="m-tiles">
      <a class="m-tile" href="#/bills"><span class="lbl">Left in bills · ${rangeLabel}</span><b>${half.total && !half.left ? 'All paid ✓' : money(half.left, { whole: true })}</b>
        <div class="progress ${half.total && half.paid >= half.total ? 'good' : ''}"><span style="width:${pct(half.paid, half.total)}%"></span></div></a>
      <a class="m-tile" href="#/bills"><span class="lbl">Left in bills · ${nextLabel}</span><b>${other.total && !other.left ? 'All paid ✓' : money(other.left, { whole: true })}</b>
        <div class="progress ${other.total && other.paid >= other.total ? 'good' : ''}"><span style="width:${pct(other.paid, other.total)}%"></span></div>
        <span class="lbl">of ${money(other.total, { whole: true })} · ${other.bills.length} bills</span></a>
      <a class="m-tile" href="#/budget"><span class="lbl">Spent in ${monthName(m, { month: 'long' })}</span><b>${money(spent, { whole: true })}</b>
        ${budgetTotal ? html`<div class="progress ${spent > budgetTotal ? 'over' : ''}"><span style="width:${pct(spent, budgetTotal)}%"></span></div>` : html`<span class="lbl">no budget set</span>`}</a>
      <a class="m-tile" href="#/accounts"><span class="lbl">Checking after bills</span><b>${money(safe.value, { whole: true })}</b><span class="lbl">${money(calc.cash, { whole: true })} in checking + savings</span></a>
    </div>

    ${calc.uncategorized.length ? html`<a class="nudge" href="#/transactions" data-unc>🏷️ <span><b>${calc.uncategorized.length}</b> to categorize</span><span style="margin-left:auto">›</span></a>` : ''}

    <section class="card m-card">
      <div class="card-head"><h2>Still to pay · ${rangeLabel}</h2><a class="meta" href="#/bills">All ›</a></div>
      ${unpaid.length ? html`<ul class="bills">${unpaid.slice(0, 6).map((b) => billRow(ctx, b, m))}</ul>` : html`<div class="empty">${half.bills.length ? 'Everything is paid for this half. 🎉' : 'No bills set up for this half yet.'}</div>`}
    </section>

    ${cats.length ? html`<section class="card m-card"><div class="card-head"><h2>Top spending</h2><a class="meta" href="#/budget">Budget ›</a></div>
      <div class="catbars">${cats.map(([id, v]) => { const c = calc.catById.get(id); const b = c?.budget || 0; return html`
        <div class="catbar"><span class="cname">${catLabel(c)}</span><span class="cval">${money(v, { whole: true })}${b ? html` <small>/ ${money(b, { whole: true })}</small>` : ''}</span>
        <div class="track"><div class="fill ${b && v > b ? 'over' : b && v > b * 0.85 ? 'warn' : ''}" style="width:${b ? pct(v, b) : 100}%"></div></div></div>`; })}</div></section>` : ''}

    <section class="card m-card">
      <div class="card-head"><h2>Recent</h2><a class="meta" href="#/transactions">All ›</a></div>
      ${calc.counted.length ? html`<ul class="tx-mini">${calc.counted.slice(0, 6).map((t) => txMini(ctx, t))}</ul>` : html`<div class="empty">No transactions yet.</div>`}
    </section>
    <button class="fab" id="fab" aria-label="Add transaction">${icon('plus', 26)}</button>`;
  },
  bind(el, ctx) {
    bindCommon(el, ctx);
    bindSpotlight(el, ctx);
    $('#fab', el).addEventListener('click', () => txnForm(ctx));
    $('#syncNow', el)?.addEventListener('click', (e) => syncNow(e.currentTarget, ctx));
    $('[data-unc]', el)?.addEventListener('click', () => { txState.cat = 'none'; txState.month = ''; });
  },
};

// ---------- Bills ----------
const mBillState = { month: '', half: 0 };
const bills = {
  render(ctx) {
    const m = mBillState.month || thisMonth();
    const which = mBillState.half || ctx.calc.currentHalf();
    const end = daysIn(m);
    return html`
    <div class="m-greet"><h1>Bills</h1><button class="btn small primary" data-add-bill="${which}">${icon('plus', 14)} Add</button></div>
    <div class="m-row">
      <div class="month-switch"><button class="icon-btn" data-step="-1" aria-label="Previous month">${icon('left')}</button><span>${monthName(m, { month: 'short', year: 'numeric' })}</span><button class="icon-btn" data-step="1" aria-label="Next month">${icon('right')}</button></div>
      <div class="seg"><button data-half="1" class="${which === 1 ? 'on' : ''}">${ctx.calc.halfLabel(m, 1)}</button><button data-half="2" class="${which === 2 ? 'on' : ''}">${ctx.calc.halfLabel(m, 2)}</button></div>
    </div>
    ${halfCard(ctx, m, which)}
    <p class="m-note">Tap the box to check a bill off. Tap a name to edit it.</p>`;
  },
  bind(el, ctx) {
    const re = rerender('bills', ctx);
    $$('[data-step]', el).forEach((b) => b.addEventListener('click', () => { mBillState.month = addMonths(mBillState.month || thisMonth(), Number(b.dataset.step)); re(); }));
    $$('[data-half]', el).forEach((b) => b.addEventListener('click', () => { mBillState.half = Number(b.dataset.half); re(); }));
    bindCommon(el, ctx);
  },
};

// ---------- Activity ----------
const mTx = { q: '', limit: 60 };
const activity = {
  render(ctx) {
    const { data, calc } = ctx;
    const q = mTx.q.toLowerCase();
    const onlyUnc = txState.cat === 'none';
    const list = calc.counted.filter((t) => (!onlyUnc || t.category_id === null) && (!q || t.description.toLowerCase().includes(q) || String(Math.abs(t.amount) / 100).includes(q)));
    const shown = list.slice(0, mTx.limit);
    const groups = [];
    for (const t of shown) { if (!groups.length || groups.at(-1).date !== t.date) groups.push({ date: t.date, items: [] }); groups.at(-1).items.push(t); }
    return html`
    <div class="m-greet"><h1>Activity</h1><button class="btn small primary" id="add">${icon('plus', 14)} Add</button></div>
    <div class="m-row"><input type="search" id="q" placeholder="Search…" value="${mTx.q}">
      <button class="btn small ${onlyUnc ? 'gold' : ''}" id="unc">🏷️ ${onlyUnc ? 'Showing uncategorized' : 'Uncategorized'}</button></div>
    ${groups.length ? groups.map((g) => html`<div class="m-day">${longDate(g.date)}</div><section class="card m-card m-tight"><ul class="tx-mini">${g.items.map((t) => txMini(ctx, t))}</ul></section>`)
      : html`<div class="empty">${onlyUnc ? 'All caught up. Every transaction has a category. ✓' : 'Nothing here yet.'}</div>`}
    ${list.length > shown.length ? html`<button class="btn block" id="more">Show more</button>` : ''}
    ${desktopNote('CSV import and filters by month, account and category are')}`;
  },
  bind(el, ctx) {
    const re = rerender('transactions', ctx);
    let t;
    $('#q', el).addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { mTx.q = e.target.value; re(); const n = $('#q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 300); });
    $('#unc', el).addEventListener('click', () => { txState.cat = txState.cat === 'none' ? '' : 'none'; re(); });
    $('#add', el).addEventListener('click', () => txnForm(ctx));
    $('#more', el)?.addEventListener('click', () => { mTx.limit += 60; re(); });
    bindCommon(el, ctx);
  },
};

// ---------- Budget (read-only on phone) ----------
const budget = {
  render(ctx) {
    const { data, calc } = ctx;
    const m = thisMonth();
    const by = calc.byCategory(m);
    const cats = data.categories.filter((c) => c.kind === 'expense' && (c.budget || by.get(c.id)))
      .sort((a, b) => (b.budget ? (by.get(b.id) || 0) / b.budget : 0) - (a.budget ? (by.get(a.id) || 0) / a.budget : 0));
    const dayFrac = Number(today().slice(8, 10)) / daysIn(m);
    return html`
    <div class="m-greet"><h1>Budget</h1><span class="meta">${monthName(m, { month: 'long' })} · ${Math.round(dayFrac * 100)}% through</span></div>
    <section class="card m-card">
      ${cats.length ? html`<div class="catbars">${cats.map((c) => {
        const v = by.get(c.id) || 0;
        return html`<div class="catbar"><span class="cname">${c.icon} ${c.name}</span>
          <span class="cval">${c.budget ? html`${money(Math.abs(c.budget - v), { whole: true })} <small>${v > c.budget ? 'over' : 'left'}</small>` : money(v, { whole: true })}</span>
          <div class="track"><div class="fill ${c.budget && v > c.budget ? 'over' : c.budget && v / c.budget > Math.max(0.85, dayFrac + 0.1) ? 'warn' : ''}" style="width:${c.budget ? pct(v, c.budget) : 100}%;${c.budget ? '' : 'opacity:.35'}"></div></div></div>`;
      })}</div>` : html`<div class="empty">No spending or budgets yet this month.</div>`}
    </section>
    ${desktopNote('Set and change budget amounts')}`;
  },
  bind() {},
};

// ---------- Accounts (read-only on phone) ----------
const accounts = {
  render(ctx) {
    const { data, calc } = ctx;
    const shown = data.accounts.filter((a) => !a.hidden);
    return html`
    <div class="m-greet"><h1>Accounts</h1>${data.settings.bank_connected ? html`<button class="icon-btn" id="syncNow" aria-label="Sync bank">${icon('sync', 20)}</button>` : ''}</div>
    <div class="m-tiles">
      <div class="m-tile"><span class="lbl">Net worth</span><b>${money(calc.netWorth, { whole: true })}</b></div>
      <div class="m-tile"><span class="lbl">Owed</span><b>${money(calc.debt, { whole: true })}</b></div>
    </div>
    <section class="card m-card">${shown.length ? shown.map((a) => html`<div class="acct" style="grid-template-columns:40px 1fr auto">
      <span class="aico">${TYPE_ICON[a.type]}</span><span class="aname">${a.name}<small>${a.org || a.type}</small></span>
      <span class="abal">${money(a.type === 'credit' || a.type === 'loan' ? -Math.abs(a.balance) : a.balance)}${a.updated_at ? html`<small>${ago(a.updated_at)}</small>` : ''}</span></div>`)
      : html`<div class="empty">No accounts yet.</div>`}</section>
    ${desktopNote('Add, rename and hide accounts')}`;
  },
  bind(el, ctx) { $('#syncNow', el)?.addEventListener('click', (e) => syncNow(e.currentTarget, ctx)); },
};

// ---------- More ----------
const more = {
  render(ctx) {
    const { data } = ctx;
    const s = data.settings;
    return html`
    <div class="m-greet"><h1>More</h1></div>
    <section class="card m-card m-tight"><ul class="m-links">
      <li><a href="#/transfers">🔁 Payday transfers<span>›</span></a></li>
      <li><a href="#/business">🐾 ${bizName(data)}<span>›</span></a></li>
      <li><a href="#/goals">🎯 Savings goals<span>›</span></a></li>
      <li><a href="#/budget">🥧 Budget<span>›</span></a></li>
      <li><a href="#/accounts">🏦 Accounts<span>›</span></a></li>
    </ul></section>
    <section class="card m-card">
      <div class="card-head"><h2>Bank</h2></div>
      ${s.bank_connected ? html`<div class="status-line"><span class="dot ${s.last_sync_error ? 'bad' : 'good'}"></span>Synced ${s.last_sync_at ? ago(Number(s.last_sync_at)) : 'never'}</div>
        <button class="btn block" id="syncNow">${icon('sync', 15)} Sync now</button>` : html`<p class="hint" style="margin:0">Not connected yet. Connect on the laptop version (Settings).</p>`}
    </section>
    <section class="card m-card">
      <div class="card-head"><h2>People</h2></div>
      <ul class="people">${data.users.map((u) => html`<li><span class="avatar" style="background:${u.color}">${u.name.slice(0, 1).toUpperCase()}</span><span>${u.name}<small>${u.email}</small></span></li>`)}</ul>
      <button class="btn block" id="invite">Share an invite link</button>
    </section>
    <section class="card m-card">
      <div class="card-head"><h2>You</h2></div>
      <button class="btn block" id="pw">Change password</button>
      <div style="height:8px"></div>
      <button class="btn block danger" id="logout">Sign out</button>
    </section>
    <section class="m-install card m-card">
      <b>📲 Put this on your home screen</b>
      <p>iPhone: open in Safari, tap <b>Share</b> → <b>Add to Home Screen</b>.<br>Android: Chrome menu <b>⋮</b> → <b>Add to Home screen</b>.</p>
    </section>
    ${desktopNote('Categories, auto-rules, paychecks, CSV import, charts and backups are')}`;
  },
  bind(el, ctx) {
    $('#syncNow', el)?.addEventListener('click', (e) => syncNow(e.currentTarget, ctx));
    $('#logout', el).addEventListener('click', async () => { await api('/api/auth/logout', { method: 'POST' }); location.hash = ''; location.reload(); });
    $('#invite', el).addEventListener('click', async () => {
      try {
        const r = await api('/api/invites', { method: 'POST' });
        if (navigator.share) await navigator.share({ title: 'Join our household ledger', url: r.url }).catch(() => {});
        else { await navigator.clipboard.writeText(r.url); toast('Invite link copied'); }
      } catch (e) { toast(e.message, true); }
    });
    $('#pw', el).addEventListener('click', () => {
      import('./lib.js').then(({ openForm }) => openForm({
        title: 'Change password',
        fields: [{ name: 'current', label: 'Current password', type: 'password', required: true }, { name: 'next', label: 'New password (10+ characters)', type: 'password', required: true }],
        onSubmit: async (v) => { await api('/api/me/password', { method: 'POST', body: v }); toast('Password changed'); },
      }));
    });
  },
};


// ---------- Business (Golden Doodle of the Ozarks) ----------
const business = {
  render(ctx) {
    const { data, calc } = ctx;
    const y = today().slice(0, 4), m = thisMonth();
    const yr = calc.business(y), mo = calc.business(m);
    return html`
    <section class="biz-hero m-biz"><div class="biz-mark">${icon('paw', 28)}</div><div><div class="eyebrow">Family business</div><h1>${bizName(data)}</h1></div></section>
    <div class="m-tiles">
      <div class="m-tile"><span class="lbl">Profit · ${y}</span><b style="color:${yr.profit < 0 ? '#b42d2e' : 'var(--navy)'}">${money(yr.profit, { whole: true })}</b><span class="lbl">${money(yr.income, { whole: true })} in · ${money(yr.expenses, { whole: true })} out</span></div>
      <div class="m-tile"><span class="lbl">${monthName(m, { month: 'long' })}</span><b>${money(mo.profit, { whole: true })}</b><span class="lbl">${money(mo.income, { whole: true })} in · ${money(mo.expenses, { whole: true })} out</span></div>
    </div>
    <button class="btn gold block" id="bizAdd">${icon('plus', 16)} Add business transaction</button>
    <section class="card m-card"><div class="card-head"><h2>Recent business</h2></div>
      ${yr.txns.length ? html`<ul class="tx-mini">${yr.txns.slice(0, 15).map((t) => txMini(ctx, t))}</ul>` : html`<div class="empty">Nothing yet. Open any transaction and check <b>🐾 business</b> to move it here.</div>`}
    </section>
    ${desktopNote('Category breakdowns and the tax CSV export are')}`;
  },
  bind(el, ctx) {
    $('#bizAdd', el).addEventListener('click', () => txnForm(ctx, null, true));
    bindCommon(el, ctx);
  },
};

export const MOBILE = { dashboard: home, bills, transactions: activity, budget, accounts, business, more, settings: more };
export const MOBILE_NAV = [['dashboard', 'Home', 'home'], ['bills', 'Bills', 'cal'], ['transactions', 'Activity', 'list'], ['goals', 'Goals', 'goal'], ['more', 'More', 'gear']];
