// Every page of the app. Each has render(ctx) -> html and bind(el, ctx) for events.
import {
  html, raw, icon, $, $$, api, toast, money, dollars, openForm, confirmBox, download,
  today, thisMonth, addMonths, daysIn, monthName, shortDate, longDate, ordinal, ago, parseDate,
} from './lib.js';
import { lineChart, barChart } from './charts.js';
import { debtCard } from './plan.js';

const BLUE = '#257de0', ORANGE = '#f47230', GRAY = '#9aa1ab';

// ---------- shared bits ----------
export const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
export const catLabel = (c) => (c ? `${c.icon} ${c.name}` : 'Uncategorized');
export const bizName = (data) => data.settings.business_name || 'Golden Doodle of the Ozarks';
const isBizCat = (c) => c.scope === 'business';
export const catOptions = (data, selected, { blank = 'Uncategorized' } = {}) => {
  const groups = [['expense', 'Spending'], ['income', 'Income'], ['transfer', 'Not spending']];
  const opt = (c) => html`<option value="${c.id}" ${c.id === selected ? raw('selected') : ''}>${c.icon} ${c.name}</option>`;
  return html`<option value="">${blank}</option>${groups.map(([k, label]) => html`<optgroup label="${label}">${data.categories.filter((c) => c.kind === k && !isBizCat(c)).map(opt)}</optgroup>`)}
    <optgroup label="🐾 ${bizName(data)}">${data.categories.filter(isBizCat).map(opt)}</optgroup>`;
};
const catSelectOptions = (data) => [['', 'Uncategorized'], ...data.categories.filter((c) => !isBizCat(c)).map((c) => [c.id, `${c.icon} ${c.name}`]),
  ...data.categories.filter(isBizCat).map((c) => [c.id, `🐾 ${c.icon} ${c.name}`])];
export const bizBadge = (t) => (t.business ? html`<span class="pill biz">🐾 Business</span>` : '');
export const accountName = (data, id) => data.accounts.find((a) => a.id === id)?.name || '';
export const normalize = (s) => String(s).toLowerCase().replace(/[#*]?\d[\d\-/.]{2,}/g, '').replace(/\s+/g, ' ').trim();
export const pct = (a, b) => (b > 0 ? Math.min(100, Math.max(0, (a / b) * 100)) : 0);

function monthSwitch(month, id = 'month') {
  return html`<div class="month-switch" data-month-switch="${id}">
    <button class="icon-btn" data-step="-1" aria-label="Previous month">${icon('left')}</button>
    <span>${monthName(month)}</span>
    <button class="icon-btn" data-step="1" aria-label="Next month">${icon('right')}</button>
  </div>`;
}
function bindMonthSwitch(el, get, set, rerender) {
  $$('[data-month-switch] [data-step]', el).forEach((b) => b.addEventListener('click', () => { set(addMonths(get(), Number(b.dataset.step))); rerender(); }));
}
const rerenderPage = (name, ctx) => () => { const el = $('#page'); el.innerHTML = PAGES[name].render(ctx).s; PAGES[name].bind(el, ctx); };

// ---------- goal spotlight & left to spend (Dashboard and phone Home) ----------
export function goalSpotlight(ctx) {
  return html`${ctx.calc.goalPlans().map((p) => oneSpotlight(p))}`;
}
// Laptop: all goals side by side in one row.
function goalRow(ctx) {
  const plans = ctx.calc.goalPlans();
  if (!plans.length) return '';
  return html`<section class="goal-row">${plans.map(({ goal: g, left, checks, perCheck, contributed, required }) => html`
    <div class="gr-card ${required ? 'main' : ''}">
      <div class="gr-top"><span class="gr-name">${g.icon} ${g.name}</span><span class="gr-due">by ${shortDate(g.target_date)}</span></div>
      <div class="progress sp-bar"><span style="width:${pct(g.saved, g.target)}%"></span></div>
      <div class="gr-mid"><span><b>${money(g.saved, { whole: true })}</b> of ${money(g.target, { whole: true })}</span><span>${money(left, { whole: true })} to go</span></div>
      <div class="gr-bot">
        <span><b class="gr-per">${money(perCheck, { whole: true })}</b> ${required ? 'each paycheck' : 'per paycheck to stay on track'}${contributed ? html` · ${money(contributed, { whole: true })} added` : ''}<br><small>${checks} paycheck${checks === 1 ? '' : 's'} left</small></span>
        <button class="btn small gold" data-add-goal="${g.id}">${icon('plus', 14)} Add</button>
      </div>
    </div>`)}</section>`;
}
function oneSpotlight(fg) {
  const { goal: g, left, checks, perCheck, contributed, required } = fg;
  return html`<section class="spotlight${required ? '' : ' secondary'}">
    <div class="sp-main">
      <div class="eyebrow">Goal · due ${longDate(g.target_date).replace(/^\w+, /, '')}</div>
      <div class="sp-title">${g.icon} ${g.name}</div>
      <div class="progress sp-bar"><span style="width:${pct(g.saved, g.target)}%"></span></div>
      <div class="sp-sub"><b>${money(g.saved, { whole: true })}</b> saved of ${money(g.target, { whole: true })} · ${money(left, { whole: true })} to go</div>
    </div>
    <div class="sp-side">
      <div class="sp-per">${money(perCheck, { whole: true })}</div>
      <div class="sp-sub">${required ? 'to set aside each paycheck' : 'per paycheck to stay on track'}<br>${contributed ? html`${money(contributed, { whole: true })} added this paycheck · ` : ''}${checks} paycheck${checks === 1 ? '' : 's'} left</div>
      <button class="btn small gold" data-add-goal="${g.id}">${icon('plus', 14)} Add money</button>
    </div>
  </section>`;
}
export function bindSpotlight(el, ctx) {
  $$('.spotlight [data-add-goal], .goal-row [data-add-goal]', el).forEach((b) => b.addEventListener('click', () => {
    const g = ctx.data.goals.find((x) => x.id === Number(b.dataset.addGoal));
    openForm({
      title: `Add to ${g.name}`,
      intro: 'Record money you moved to savings for this goal.',
      fields: [{ name: 'amount', label: 'Amount', type: 'money', required: true, value: dollars(ctx.calc.goalPlans().find((p) => p.goal.id === g.id)?.perCheck) }],
      submitLabel: 'Add',
      onSubmit: async (v) => {
        const n = parseFloat(v.amount.replace(/[$,]/g, ''));
        if (!(n > 0)) throw new Error('Enter an amount.');
        await api(`/api/goals/${g.id}`, { method: 'PATCH', body: { add: n, date: today() } });
        toast(`Added ${money(n * 100)} to ${g.name} 🎉`);
        ctx.refresh();
      },
    });
  }));
}
// Laptop landing panel: the big "Safe to spend" number with the full math beside it.
function spendHero(ctx, l) {
  const end = l.range[1];
  const daysLeft = Math.max(1, Math.round((parseDate(end) - parseDate(today())) / 864e5) + 1);
  const row = (label, amt, cls = '') => html`<div class="sh-row ${cls}"><span>${label}</span><b>${amt < 0 ? '−' : ''}${money(Math.abs(amt), { whole: true })}</b></div>`;
  return html`<section class="spend-hero">
    <div class="sh-main">
      <div class="eyebrow">Safe to spend · ${shortDate(l.range[0])}–${Number(end.slice(8))}</div>
      <div class="sh-big ${l.left < 0 ? 'neg' : ''}">${money(l.left, { whole: true })}</div>
      <div class="sh-sub">${l.left > 0 ? html`About <b>${money(Math.floor(l.left / daysLeft), { whole: true })}/day</b> for the next ${daysLeft} day${daysLeft === 1 ? '' : 's'}` : 'Over for this paycheck. Ease up until the next one.'}</div>
      ${essentialBars(l)}
    </div>
    <div class="sh-math">
      ${row(l.expected ? 'Pay (incl. expected)' : 'Pay', l.income - l.extra)}
      ${l.expected ? html`<div class="sh-note">${l.pending.map((p) => `${p.account?.name || 'Account'} not in yet, using usual ${money(p.amount, { whole: true })}`).join(' · ')}</div>` : ''}
      ${l.extra ? row('Bonus', l.extra) : ''}
      ${row('Bills this half', -l.bills)}
      ${l.save ? row(l.goals.length > 1 ? 'Goals' : 'Goal', -l.save) : ''}
      ${l.essentials.map((e) => row(e.cat.name, -e.reserve))}
      ${row('Other spending so far', -l.spent)}
      ${row('Safe to spend', l.left, 'total')}
    </div>
  </section>`;
}
export function leftLine(l) {
  return html`Pay ${money(l.income - l.extra, { whole: true })}${l.expected ? html` <span title="Not in the bank yet; using the usual amount">(${money(l.expected, { whole: true })} expected)</span>` : ''}${l.extra ? html` + bonus ${money(l.extra, { whole: true })}` : ''} − bills ${money(l.bills, { whole: true })}${l.save ? html` − ${l.goals.length > 1 ? 'goals' : 'goal'} ${money(l.save, { whole: true })}` : ''}${l.essentials.map((e) => html` − ${e.cat.name.toLowerCase()} ${money(e.reserve, { whole: true })}`)} − other spending ${money(l.spent, { whole: true })}`;
}
// Mini bars: how much of each essential's per-paycheck allowance is used.
export function essentialBars(l) {
  if (!l.essentials.length) return '';
  return html`<div class="ess">${l.essentials.map((e) => html`<div class="ess-row"><span>${e.cat.icon} ${e.cat.name}</span>
    <span class="ess-num">${money(e.used, { whole: true })} <small>of ${money(e.allow, { whole: true })}</small></span>
    <div class="progress ${e.used > e.allow ? 'over' : e.used > e.allow * 0.85 ? 'warn' : 'good'}"><span style="width:${pct(e.used, e.allow)}%"></span></div></div>`)}</div>`;
}

// ---------- bills (used on Dashboard and Bills) ----------
export function halfCard(ctx, month, which, { compact = false } = {}) {
  const { calc } = ctx;
  const s = calc.halfSummary(month, which);
  const isNow = month === thisMonth() && calc.currentHalf() === which;
  const end = daysIn(month);
  const short = monthName(month, { month: 'short' });
  const range = `${short} ${calc.halfLabel(month, which).replace('–', ' – ')}`;
  // Set aside the spotlight goal's per-paycheck amount for this half and every half until its deadline.
  const fg = calc.featuredGoal();
  const plans = calc.goalPlans();
  const start = calc.halfRange(month, which)[0];
  const isCur = start === calc.halfRange(thisMonth(), calc.currentHalf())[0];
  const save = !fg || start < calc.halfRange(thisMonth(), calc.currentHalf())[0] || start >= fg.goal.target_date ? 0
    : isCur ? plans.reduce((x, p) => x + p.reserve, 0) : fg.perCheck;
  const leftover = s.income - s.total - save;
  // Only unpaid bills are listed; paid ones fold into one line you can open (to uncheck a mistake).
  const list = s.bills.filter((b) => !calc.payment(b, month));
  const done = s.bills.filter((b) => calc.payment(b, month));
  return html`
  <section class="card half ${isNow ? 'now' : ''}">
    ${isNow ? html`<span class="ribbon">NOW</span>` : ''}
    <div class="eyebrow">${which === 1 ? 'First half' : 'Second half'}</div>
    <div class="range">${range}</div>
    <div class="left-label">Left to pay</div>
    <div class="left ${s.left === 0 && s.total > 0 ? 'zero' : ''}">${s.total > 0 && s.left === 0 ? 'All paid ✓' : money(s.left)}</div>
    <div class="sums"><span>Bills <b>${money(s.total)}</b></span><span>Paid <b>${money(s.paid)}</b></span><span>${s.bills.length} bill${s.bills.length === 1 ? '' : 's'}</span></div>
    <div class="progress ${s.total && s.paid >= s.total ? 'good' : ''}" title="${Math.round(pct(s.paid, s.total))}% paid"><span style="width:${pct(s.paid, s.total)}%"></span></div>
    <div style="height:12px"></div>
    ${s.income ? html`<div class="plan"><span>Pay <b>${money(s.income - s.extra)}</b>${s.expected ? html` <small>(${money(s.expected, { whole: true })} expected)</small>` : ''}${s.extra ? html` + bonus <b>${money(s.extra)}</b>` : ''} − bills <b>${money(s.total)}</b>${save ? html` − ${plans.length > 1 ? 'goals' : 'goal'} <b>${money(save)}</b>` : ''}</span><span>= <b class="${leftover >= 0 ? 'pos' : 'neg'}">${money(leftover)}</b> ${leftover >= 0 ? (save ? 'to spend' : 'to spend & save') : 'short'}</span></div>` : ''}
    ${list.length ? html`<ul class="bills">${list.map((b) => billRow(ctx, b, month))}</ul>`
      : done.length ? html`<div class="empty">Everything's paid for this half. 🎉</div>`
      : html`<div class="empty">No bills due ${calc.halfLabel(month, which)} yet.<br><button class="btn small" data-add-bill="${which}">${icon('plus', 14)} Add a bill</button></div>`}
    ${done.length ? html`<details class="paid-bills"><summary>✓ ${done.length} paid · ${money(s.paid)}</summary><ul class="bills">${done.map((b) => billRow(ctx, b, month))}</ul></details>` : ''}
  </section>`;
}
export function billRow(ctx, b, month) {
  const { calc, data } = ctx;
  const st = calc.billStatus(b, month);
  const due = parseDate(calc.dueDate(b, month));
  const cat = calc.catById.get(b.category_id);
  const sub = st.key === 'paid'
    ? `Paid ${shortDate(st.p.paid_on)}${st.p.paid_by_name ? ' by ' + st.p.paid_by_name : st.p.txn_id ? ' · matched from bank' : ''}`
    : [cat?.name, b.notes].filter(Boolean).join(' · ');
  return html`<li class="bill ${st.key === 'paid' ? 'paid' : ''}">
    <button class="tick ${st.key === 'paid' ? 'on' : ''}" data-pay="${b.id}" data-month="${month}" aria-label="${st.key === 'paid' ? 'Mark unpaid' : 'Mark paid'}: ${b.name}" title="${st.key === 'paid' ? 'Mark unpaid' : 'Mark paid'}"></button>
    <div class="due"><b>${due.getDate()}</b><small>${due.toLocaleDateString('en-US', { weekday: 'short' })}</small></div>
    <div class="bname"><a href="#" data-edit-bill="${b.id}" style="color:inherit;text-decoration:none">${b.name}</a>
      ${b.autopay ? html`<span class="pill auto">Autopay</span>` : ''}
      ${st.key === 'late' ? html`<span class="pill late">⚠ Past due</span>` : st.key === 'soon' ? html`<span class="pill soon">⏰ ${st.label}</span>` : ''}
      ${sub ? html`<small>${sub}</small>` : ''}</div>
    <div class="bamt">${money(st.p ? st.p.amount : b.amount)}</div>
  </li>`;
}
export function billForm(ctx, bill, presetHalf) {
  const { data, refresh } = ctx;
  openForm({
    title: bill ? 'Edit bill' : 'New bill',
    fields: [
      { name: 'name', label: 'Bill name', value: bill?.name, required: true, placeholder: 'Mortgage, Electric, Car insurance…' },
      { name: 'amount', label: 'Amount', type: 'money', value: dollars(bill?.amount), required: true, placeholder: '0.00', half: true },
      { name: 'due_day', label: 'Due day of month', type: 'number', value: bill?.due_day ?? (presetHalf === 2 ? ctx.calc.split + 5 : 1), required: true, half: true },
      { name: 'category_id', label: 'Category', type: 'select', value: bill?.category_id ?? '', options: catSelectOptions(data) },
      { name: 'match_text', label: 'Auto-mark paid when the bank shows… (optional)', value: bill?.match_text, placeholder: 'e.g. GEICO or CITY UTILITIES', hint: 'When a bank charge containing this text posts in the same month, the bill is checked off for you.' },
      { name: 'notes', label: 'Notes', value: bill?.notes, placeholder: 'Account #, website, who pays it…' },
      { name: 'autopay', label: 'This bill is on autopay', type: 'checkbox', value: bill?.autopay },
      ...(bill ? [{ name: 'active', label: 'Active (uncheck to pause without deleting)', type: 'checkbox', value: bill.active }] : []),
    ],
    hint: 'A due day of 31 means the last day of the month.',
    onSubmit: async (v) => {
      v.category_id = v.category_id || null;
      if (!bill) v.active = true;
      await api(bill ? `/api/bills/${bill.id}` : '/api/bills', { method: bill ? 'PATCH' : 'POST', body: v });
      toast(bill ? 'Bill updated' : 'Bill added');
      refresh();
    },
    onDelete: bill ? async () => { await api(`/api/bills/${bill.id}`, { method: 'DELETE' }); toast('Bill deleted'); refresh(); } : null,
  });
}
export function bindBills(el, ctx) {
  $$('[data-pay]', el).forEach((b) => b.addEventListener('click', async () => {
    const id = Number(b.dataset.pay), month = b.dataset.month;
    const bill = ctx.data.bills.find((x) => x.id === id);
    const paid = ctx.calc.payment(bill, month);
    b.classList.toggle('on');
    try {
      if (paid) await api(`/api/bills/${id}/pay/${month}`, { method: 'DELETE' });
      else {
        const due = ctx.calc.dueDate(bill, month);
        await api(`/api/bills/${id}/pay`, { method: 'POST', body: { month, paid_on: today() < due ? today() : month === thisMonth() ? today() : due } });
        toast(`${bill.name} marked paid ✓`);
      }
      ctx.refresh();
    } catch (e) { toast(e.message, true); b.classList.toggle('on'); }
  }));
  $$('[data-edit-bill]', el).forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); billForm(ctx, ctx.data.bills.find((x) => x.id === Number(a.dataset.editBill))); }));
  $$('[data-add-bill]', el).forEach((b) => b.addEventListener('click', () => billForm(ctx, null, Number(b.dataset.addBill))));
}

// ---------- transaction editing ----------
// Split one charge across categories (a Target run: groceries + household + dog food).
export function splitForm(ctx, t) {
  const { data, calc } = ctx;
  const total = Math.abs(t.amount);
  const existing = calc.splitParts(t);
  const start = existing ? existing.map((p) => ({ cat: p.category_id, amt: Math.abs(p.amount) })) : [{ cat: t.category_id, amt: total }, { cat: null, amt: 0 }];
  const rowHtml = (p) => html`<div class="split-row"><select data-sp-cat aria-label="Category"><option value="">Pick a category…</option>${catOptions(data, p.cat)}</select><input data-sp-amt inputmode="decimal" value="${p.amt ? dollars(p.amt) : ''}" placeholder="0.00" aria-label="Amount"><button type="button" class="icon-btn" data-sp-del aria-label="Remove">${icon('x', 15)}</button></div>`;
  openForm({
    title: 'Split this charge',
    intro: `${t.description} · ${money(total)} on ${shortDate(t.date)}. Each part counts toward its own category and budget.`,
    fields: [],
    extra: html`<div id="spRows">${start.map(rowHtml)}</div>
      <button type="button" class="btn small" id="spAdd">${icon('plus', 14)} Add a part</button>
      <div class="split-left" id="spLeft"></div>`,
    submitLabel: 'Save split',
    deleteLabel: 'Undo split',
    onDelete: existing ? async () => { await api(`/api/transactions/${t.id}/splits`, { method: 'PUT', body: { splits: null } }); toast('Split removed'); ctx.refresh(); } : null,
    onSubmit: async () => {
      const parts = $$('#spRows .split-row').map((r) => ({ category_id: $('[data-sp-cat]', r).value || null, amount: parseFloat(($('[data-sp-amt]', r).value || '0').replace(/[$,]/g, '')) || 0 })).filter((p) => p.amount);
      if (parts.some((p) => !p.category_id)) throw new Error('Pick a category for each part.');
      await api(`/api/transactions/${t.id}/splits`, { method: 'PUT', body: { splits: parts } });
      toast(`Split into ${parts.length} parts`);
      ctx.refresh();
    },
  });
  const rows = $('#spRows');
  const left = () => {
    const used = $$('[data-sp-amt]', rows).reduce((s, i) => s + Math.round((parseFloat(i.value.replace(/[$,]/g, '')) || 0) * 100), 0);
    const diff = total - used;
    $('#spLeft').innerHTML = diff === 0 ? '<span class="ok">✓ Adds up to the full charge</span>' : `<span class="bad">${money(Math.abs(diff))} ${diff > 0 ? 'left to assign' : 'too much'}</span>`;
  };
  const wire = (r) => {
    $('[data-sp-amt]', r).addEventListener('input', left);
    $('[data-sp-del]', r).addEventListener('click', () => { if ($$('.split-row', rows).length > 2) { r.remove(); left(); } });
  };
  $$('.split-row', rows).forEach(wire);
  $('#spAdd').addEventListener('click', () => {
    const used = $$('[data-sp-amt]', rows).reduce((s, i) => s + Math.round((parseFloat(i.value.replace(/[$,]/g, '')) || 0) * 100), 0);
    rows.insertAdjacentHTML('beforeend', rowHtml({ cat: null, amt: Math.max(0, total - used) }).s);
    wire(rows.lastElementChild); left();
  });
  left();
}

export function txnForm(ctx, t, presetBusiness = false) {
  const { data, refresh } = ctx;
  const isBank = t && t.source === 'simplefin';
  const similar = t ? data.transactions.filter((x) => x.id !== t.id && normalize(x.description) === normalize(t.description)).length : 0;
  const accts = [['', '— No account —'], ...data.accounts.map((a) => [a.id, a.name])];
  openForm({
    title: t ? 'Transaction' : presetBusiness ? 'Add business transaction' : 'Add transaction',
    intro: isBank ? `From ${accountName(data, t.account_id) || 'your bank'}${t.pending ? ' · pending' : ''}. Amount and date come from the bank.` : null,
    fields: [
      { name: 'description', label: 'Description', value: t?.description, required: true },
      ...(isBank ? [] : [
        { name: 'amount', label: 'Amount (negative = money out)', type: 'money', value: t ? dollars(t.amount) : '-', required: true, half: true },
        { name: 'date', label: 'Date', type: 'date', value: t?.date || today(), required: true, half: true },
        ...(t ? [] : [{ name: 'account_id', label: 'Account', type: 'select', value: data.accounts.find((a) => a.type === 'checking')?.id ?? '', options: accts }]),
      ]),
      { name: 'category_id', label: 'Category', type: 'select', value: t?.category_id ?? '', options: catSelectOptions(data) },
      { name: 'business', label: `🐾 This is a ${bizName(data)} business transaction`, type: 'checkbox', value: t ? t.business : presetBusiness, hint: 'Business transactions are left out of household spending and budgets, and show on the Business page.' },
      { name: 'notes', label: 'Notes', type: 'textarea', value: t?.notes, placeholder: 'What was this for?' },
      ...(t && similar ? [{ name: 'applyToSimilar', label: `Also use this category for ${similar} other “${t.description.slice(0, 40)}” transaction${similar === 1 ? '' : 's'}, and future ones`, type: 'checkbox', value: false }] : []),
    ],
    onSubmit: async (v) => {
      v.category_id = v.category_id || null;
      if (t) {
        const r = await api(`/api/transactions/${t.id}`, { method: 'PATCH', body: v });
        toast(r.updated ? `Saved, and updated ${r.updated} similar` : 'Saved');
      } else {
        v.account_id = v.account_id || null;
        await api('/api/transactions', { method: 'POST', body: v });
        toast('Transaction added');
      }
      refresh();
    },
    onDelete: t && !isBank ? async () => { await api(`/api/transactions/${t.id}`, { method: 'DELETE' }); toast('Deleted'); refresh(); } : null,
  });
}

// ---------- DASHBOARD ----------
const dashboard = {
  render(ctx) {
    const { data, calc } = ctx;
    const m = thisMonth();
    const day = Number(today().slice(8, 10));
    const hasAnything = data.accounts.length || data.transactions.length || data.bills.length;
    const spent = calc.spendOf(calc.inMonth(m));
    const lastM = addMonths(m, -1);
    const lastSameDay = calc.cumulative(lastM, Math.min(day, daysIn(lastM))).at(-1)?.[1] || 0;
    const diff = spent - lastSameDay;
    const safe = calc.safeToSpend();
    const lts = calc.leftToSpend();
    const cats = [...calc.byCategory(m).entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const recent = calc.counted.slice(0, 8);
    const s = data.settings;
    const upcoming = [];
    for (const mm of [m, addMonths(m, 1)]) for (const b of data.bills) {
      if (!b.active || calc.payment(b, mm)) continue;
      const due = calc.dueDate(b, mm);
      const days = Math.round((parseDate(due) - parseDate(today())) / 864e5);
      if (days <= 10 && (days >= 0 || mm === m)) upcoming.push({ b, due, days });
    }
    upcoming.sort((a, b) => a.due.localeCompare(b.due));

    return html`
    <div class="page-head">
      <div><h1>${greeting()}, ${data.me.name}</h1><div class="sub">${longDate(today())}</div></div>
      <div class="actions">
        ${s.bank_connected ? html`<span class="sync" title="${s.last_sync_error || ''}">${s.last_sync_error ? html`<span class="dot bad"></span>` : html`<span class="dot good"></span>`} Synced ${s.last_sync_at ? ago(Number(s.last_sync_at)) : 'never'}</span>
          <button class="btn small" id="syncNow">${icon('sync', 15)} Sync</button>` : ''}
        <button class="btn primary" id="addTxn">${icon('plus', 16)} Transaction</button>
      </div>
    </div>

    ${!hasAnything ? html`
      <section class="card" style="margin-bottom:18px;border-color:var(--brass)">
        <div class="card-head"><h2>Let’s get the Wiebe ledger set up</h2></div>
        <ol class="steps">
          <li><b>Connect your bank</b> in <a href="#/settings">Settings → Bank connection</a> (or import a CSV on Transactions).</li>
          <li><b>Add your monthly bills</b> with their due days. They’ll sort into the two halves of the month (split on payday) automatically.</li>
          <li><b>Enter your paychecks</b> for each half of the month in Settings to see what’s left over.</li>
          <li><b>Invite your spouse</b> from Settings → People.</li>
        </ol>
        <button class="btn gold" data-go="settings">Open Settings</button> <button class="btn" data-add-bill="1">Add a bill</button>
      </section>` : ''}

    ${calc.uncategorized.length ? html`<div class="nudge">🏷️ <span><b>${calc.uncategorized.length} transaction${calc.uncategorized.length === 1 ? '' : 's'}</b> need a category so the budget stays accurate.</span><button class="btn small" data-go="transactions?unc">Sort them</button></div>` : ''}

    ${spendHero(ctx, lts)}

    ${goalRow(ctx)}
    ${debtCard(ctx.data)}

    <div class="halves">${halfCard(ctx, m, 1)}${halfCard(ctx, m, 2)}</div>

    <div class="grid g-4 mt">
      <section class="card stat">
        <div class="label">Left in bills · this half</div>
        <div class="value">${money(calc.halfSummary(m, calc.currentHalf()).left, { whole: true })}</div>
        <div class="foot">${calc.halfSummary(m, calc.currentHalf()).bills.filter((b) => !calc.payment(b, m)).length} bills still to pay</div>
      </section>
      <section class="card stat">
        <div class="label">Spent in ${monthName(m, { month: 'long' })}</div>
        <div class="value">${money(spent, { whole: true })}</div>
        <div class="foot">${lastSameDay || spent ? html`<span class="delta ${diff > 0 ? 'bad' : 'good'}">${diff > 0 ? '▲' : '▼'} ${money(Math.abs(diff), { whole: true })}</span> vs. this point last month` : 'No spending yet'}</div>
      </section>
      <section class="card stat">
        <div class="label">Checking after bills <span class="info" title="Checking ${money(safe.checking)} − unpaid bills this half ${money(safe.unpaid)}${safe.cushion ? ' − cushion ' + money(safe.cushion) : ''}">i</span></div>
        <div class="value" style="color:${safe.value < 0 ? '#b42d2e' : 'inherit'}">${money(safe.value, { whole: true })}</div>
        <div class="foot">${money(calc.cash, { whole: true })} total in checking + savings</div>
      </section>
      <section class="card stat">
        <div class="label">Net worth</div>
        <div class="value">${money(calc.netWorth, { whole: true })}</div>
        <div class="foot">${calc.debt ? html`${money(calc.debt, { whole: true })} owed on cards & loans` : 'assets minus debts'}</div>
      </section>
    </div>

    <div class="grid g-main mt">
      <section class="card">
        <div class="card-head"><h2>Spending this month vs. last</h2>
          <div class="legend"><span><i style="background:${BLUE}"></i>${monthName(m, { month: 'short' })}</span><span><i style="background:${GRAY}"></i>${monthName(lastM, { month: 'short' })}</span></div></div>
        <div id="cumChart"></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Where it’s going</h2><a class="meta" href="#/budget">Budget →</a></div>
        ${cats.length ? html`<div class="catbars">${cats.slice(0, 7).map(([id, v]) => catBar(calc.catById.get(id), v))}</div>
          ${cats.length > 7 ? html`<p class="hint" style="margin-top:12px">+ ${cats.length - 7} more categories · ${money(cats.slice(7).reduce((s, c) => s + c[1], 0), { whole: true })}</p>` : ''}`
          : html`<div class="empty">No spending recorded this month yet.</div>`}
      </section>
    </div>

    <div class="grid g-main mt">
      <section class="card">
        <div class="card-head"><h2>Income vs. spending</h2>
          <div class="legend"><span><i class="sq" style="background:${BLUE}"></i>Income</span><span><i class="sq" style="background:${ORANGE}"></i>Spending</span></div></div>
        <div id="trendChart"></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Recent activity</h2><a class="meta" href="#/transactions">All →</a></div>
        ${recent.length ? html`<ul class="tx-mini">${recent.map((t) => txMini(ctx, t))}</ul>` : html`<div class="empty">No transactions yet.</div>`}
      </section>
    </div>

    <div class="grid g-2 mt">
      <section class="card">
        <div class="card-head"><h2>Coming up (next 10 days)</h2><a class="meta" href="#/bills">Bills →</a></div>
        ${upcoming.length ? html`<ul class="tx-mini">${upcoming.map(({ b, due, days }) => html`
          <li data-edit-bill="${b.id}"><span class="ico">${calc.catById.get(b.category_id)?.icon || '🧾'}</span>
            <span class="t"><b>${b.name}${b.autopay ? html` <span class="pill auto">Autopay</span>` : ''}</b><small>${days < 0 ? html`<span style="color:#b42d2e">⚠ ${-days} day${days === -1 ? '' : 's'} past due</span>` : days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `Due ${shortDate(due)} · in ${days} days`}</small></span>
            <span class="a">${money(b.amount)}</span></li>`)}</ul>`
          : html`<div class="empty">Nothing due in the next 10 days. 🎉</div>`}
      </section>
      <section class="card">
        <div class="card-head"><h2>Savings goals</h2><a class="meta" href="#/goals">Goals →</a></div>
        ${data.goals.length ? html`<div class="catbars">${data.goals.slice(0, 4).map((g) => html`
          <div class="catbar"><span class="cname">${g.icon} ${g.name}</span><span class="cval">${money(g.saved, { whole: true })} <small>of ${money(g.target, { whole: true })}</small></span>
          <div class="track"><div class="fill" style="width:${pct(g.saved, g.target)}%;background:var(--good)"></div></div></div>`)}</div>`
          : html`<div class="empty">Save toward something together: an emergency fund, a trip, a car.<br><button class="btn small" data-go="goals">${icon('plus', 14)} Add a goal</button></div>`}
      </section>
    </div>`;
  },
  bind(el, ctx) {
    const { calc } = ctx;
    const m = thisMonth(), lastM = addMonths(m, -1), day = Number(today().slice(8, 10));
    const xMax = Math.max(daysIn(m), daysIn(lastM));
    lineChart($('#cumChart', el), {
      xMax, mark: day,
      xLabel: (d, long) => (long ? `Day ${d}` : String(d)),
      series: [
        { name: monthName(lastM, { month: 'short' }), color: GRAY, points: calc.cumulative(lastM), dashed: true },
        { name: monthName(m, { month: 'short' }), color: BLUE, points: calc.cumulative(m, day), fill: true },
      ],
    });
    const trend = calc.monthlyTrend(6);
    barChart($('#trendChart', el), {
      series: [{ name: 'Income', color: BLUE }, { name: 'Spending', color: ORANGE }],
      groups: trend.map((t) => ({
        label: monthName(t.month, { month: 'short' }), title: monthName(t.month),
        values: [t.income, t.spend], note: `${t.income - t.spend >= 0 ? 'Saved' : 'Overspent'} ${money(Math.abs(t.income - t.spend), { whole: true })}`,
      })),
    });
    bindCommon(el, ctx);
    bindSpotlight(el, ctx);
    $('#addTxn', el).addEventListener('click', () => txnForm(ctx));
    $('#syncNow', el)?.addEventListener('click', (e) => syncNow(e.currentTarget, ctx));
  },
};
export function catBar(cat, spent) {
  const budget = cat?.budget || 0;
  const scaleMax = Math.max(spent, budget);
  const cls = budget ? (spent > budget ? 'over' : spent > budget * 0.85 ? 'warn' : '') : '';
  return html`<div class="catbar" title="${catLabel(cat)}: ${money(spent)}${budget ? ` of ${money(budget)} budget` : ''}">
    <span class="cname">${catLabel(cat)}</span>
    <span class="cval">${money(spent, { whole: true })}${budget ? html` <small>/ ${money(budget, { whole: true })}</small>` : ''}</span>
    <div class="track"><div class="fill ${cls}" style="width:${budget ? pct(spent, scaleMax) : 100}%;${budget ? '' : 'opacity:.8'}"></div>${budget && spent > budget ? html`<div class="mark" style="left:calc(${pct(budget, scaleMax)}% - 1px)"></div>` : ''}</div>
  </div>`;
}
export function txMini(ctx, t) {
  const c = ctx.calc.catById.get(t.category_id);
  return html`<li data-txn="${t.id}"><span class="ico">${c?.icon || '❔'}</span>
    <span class="t"><b>${t.description}</b><small>${t.business ? '🐾 ' : ''}${shortDate(t.date)} · ${c ? c.name : html`<span style="color:var(--brass)">Needs category</span>`}${t.pending ? ' · pending' : ''}</small></span>
    <span class="a ${t.amount > 0 ? 'in' : ''}">${money(t.amount, { sign: true })}</span></li>`;
}
export function bindCommon(el, ctx) {
  bindBills(el, ctx);
  $$('[data-go]', el).forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault();
    const [page, flag] = b.dataset.go.split('?');
    if (flag === 'unc') txState.cat = 'none';
    ctx.go(page);
  }));
  $$('[data-txn]', el).forEach((r) => r.addEventListener('click', (e) => {
    if (e.target.closest('select')) return;
    txnForm(ctx, ctx.data.transactions.find((t) => t.id === Number(r.dataset.txn)));
  }));
  $$('li[data-edit-bill]', el).forEach((li) => li.addEventListener('click', () => billForm(ctx, ctx.data.bills.find((x) => x.id === Number(li.dataset.editBill)))));
}
// Pull the latest from the bank (if connected), then reload every number on screen.
export async function refreshAll(ctx) {
  const before = ctx.data.transactions.filter((t) => !t.pending).length;
  let note = 'Refreshed';
  if (ctx.data.settings.bank_connected) {
    const r = await api('/api/bank/sync', { method: 'POST' });
    if (!r.ok) throw new Error(r.error);
  }
  await ctx.refresh();
  const data = window.__ledgerData?.() || ctx.data;
  const after = data.transactions.filter((t) => !t.pending).length;
  const pend = data.transactions.filter((t) => t.pending).length;
  if (data.settings.bank_connected) {
    const n = after - before;
    note = n > 0 ? `${n} new from the bank` : 'Up to date: nothing new from the bank yet';
    if (pend) note += ` · ${pend} pending`;
  }
  toast(note);
}
export async function syncNow(btn, ctx) {
  btn.disabled = true;
  btn.querySelector('svg')?.classList.add('spin');
  try { await refreshAll(ctx); } catch (e) { toast(e.message, true); }
  btn.disabled = false; btn.querySelector('svg')?.classList.remove('spin');
}

// ---------- TRANSACTIONS ----------
export const txState = { q: '', month: '', cat: '', acct: '', scope: '', limit: 200, sel: new Set() };
const transactions = {
  render(ctx) {
    const { data, calc } = ctx;
    if (!txState.month && txState.cat !== 'none') txState.month = thisMonth();
    const months = [...new Set(data.transactions.map((t) => t.date.slice(0, 7)))].sort().reverse();
    if (!months.includes(thisMonth())) months.unshift(thisMonth());
    const q = txState.q.toLowerCase();
    const list = data.transactions.filter((t) =>
      (!txState.month || t.date.startsWith(txState.month)) &&
      (!txState.cat || (txState.cat === 'none' ? t.category_id === null : String(t.category_id) === txState.cat || (calc.splitParts(t) || []).some((p) => String(p.category_id) === txState.cat))) &&
      (!txState.acct || String(t.account_id) === txState.acct) &&
      (!txState.scope || (txState.scope === 'business' ? t.business : !t.business)) &&
      (!q || t.description.toLowerCase().includes(q) || (t.notes || '').toLowerCase().includes(q) || String(Math.abs(t.amount) / 100).includes(q)));
    const out = -list.filter((t) => calc.isSpend(t)).reduce((s, t) => s + t.amount, 0);
    const inc = list.filter((t) => calc.isIncome(t)).reduce((s, t) => s + t.amount, 0);
    const shown = list.slice(0, txState.limit);
    let lastDate = null;
    return html`
    <div class="page-head">
      <div><h1>Transactions</h1><div class="sub">${list.length} shown · spent ${money(out)} · income ${money(inc)}</div></div>
      <div class="actions">
        <button class="btn" id="importCsv">Import CSV</button>
        <button class="btn primary" id="addTxn">${icon('plus', 16)} Add</button>
      </div>
    </div>
    <section class="card">
      <div class="toolbar">
        <input type="search" id="q" placeholder="Search description, notes, amount…" value="${txState.q}">
        <select id="fMonth"><option value="">All months</option>${months.map((m) => html`<option value="${m}" ${m === txState.month ? raw('selected') : ''}>${monthName(m)}</option>`)}</select>
        <select id="fCat"><option value="">All categories</option><option value="none" ${txState.cat === 'none' ? raw('selected') : ''}>❔ Needs a category</option>${data.categories.map((c) => html`<option value="${c.id}" ${String(c.id) === txState.cat ? raw('selected') : ''}>${c.icon} ${c.name}</option>`)}</select>
        <select id="fScope"><option value="">Household + business</option><option value="household" ${txState.scope === 'household' ? raw('selected') : ''}>🏡 Household only</option><option value="business" ${txState.scope === 'business' ? raw('selected') : ''}>🐾 Business only</option></select>
        ${data.accounts.length > 1 ? html`<select id="fAcct"><option value="">All accounts</option>${data.accounts.map((a) => html`<option value="${a.id}" ${String(a.id) === txState.acct ? raw('selected') : ''}>${a.name}</option>`)}</select>` : ''}
      </div>
      <div class="bulkbar ${txState.sel.size ? 'show' : ''}" id="bulkbar">
        <b id="selCount">${txState.sel.size} selected</b>
        <select id="bulkCat" aria-label="Category for selected"><option value="">Set category…</option>${catOptions(data, null)}</select>
        <button class="btn small" id="bulkBiz">🐾 Mark business</button>
        <button class="btn small" id="bulkHome">🏡 Mark household</button>
        <button class="btn small ghost" id="bulkClear">Clear</button>
      </div>
      ${shown.length ? html`<div class="table-wrap"><table class="tx">
        <thead><tr><th class="ck"><input type="checkbox" id="selAll" aria-label="Select all shown" ${shown.length && shown.every((t) => txState.sel.has(t.id)) ? raw('checked') : ''}></th><th>Date</th><th>Description</th><th>Category</th><th class="amt">Amount</th></tr></thead>
        <tbody>${shown.map((t) => {
          const head = t.date !== lastDate ? html`<tr class="daygroup"><td colspan="5">${longDate(t.date)}</td></tr>` : '';
          lastDate = t.date;
          const ps = calc.splitParts(t);
          return html`${head}<tr class="row ${txState.sel.has(t.id) ? 'sel' : ''}" data-txn="${t.id}">
            <td class="ck"><input type="checkbox" data-sel="${t.id}" aria-label="Select" ${txState.sel.has(t.id) ? raw('checked') : ''}></td>
            <td class="date">${shortDate(t.date)}</td>
            <td class="desc">${t.description}${bizBadge(t)}<small>${[accountName(data, t.account_id), t.pending ? 'Pending' : '', t.notes, t.created_by_name && t.source === 'manual' ? 'added by ' + t.created_by_name : ''].filter(Boolean).join(' · ')}</small></td>
            <td>${ps ? html`<div class="split-list" title="Split charge, click to edit">${ps.map((p) => html`<span>${calc.catById.get(p.category_id)?.icon || '❔'} ${calc.catById.get(p.category_id)?.name || 'Uncategorized'} <b>${money(Math.abs(p.amount))}</b></span>`)}</div>`
              : html`<select class="cat ${t.category_id ? '' : 'none'}" data-cat="${t.id}" aria-label="Category">${catOptions(data, t.category_id)}</select>`}</td>
            <td class="amt ${t.amount > 0 ? 'in' : ''}">${money(t.amount, { sign: true })}<button class="split-btn" data-split="${t.id}" title="Split across categories">Split</button></td></tr>`;
        })}</tbody></table></div>
        ${list.length > shown.length ? html`<div style="text-align:center;margin-top:14px"><button class="btn" id="more">Show more (${list.length - shown.length} left)</button></div>` : ''}`
        : html`<div class="empty">${data.transactions.length ? 'Nothing matches these filters.' : 'No transactions yet. Connect your bank in Settings, import a CSV, or add one by hand.'}</div>`}
    </section>`;
  },
  bind(el, ctx) {
    const re = rerenderPage('transactions', ctx);
    const q = $('#q', el);
    let t;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { txState.q = q.value; re(); const n = $('#q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); });
    $('#fMonth', el).addEventListener('change', (e) => { txState.month = e.target.value; txState.sel.clear(); re(); });
    $('#fCat', el).addEventListener('change', (e) => { txState.cat = e.target.value; re(); });
    $('#fAcct', el)?.addEventListener('change', (e) => { txState.acct = e.target.value; re(); });
    $('#fScope', el).addEventListener('change', (e) => { txState.scope = e.target.value; re(); });
    $('#more', el)?.addEventListener('click', () => { txState.limit += 200; re(); });
    $('#addTxn', el).addEventListener('click', () => txnForm(ctx));
    $('#importCsv', el).addEventListener('click', () => csvImport(ctx));
    // Select rows, then change them all at once.
    const syncBar = () => {
      $('#bulkbar', el).classList.toggle('show', txState.sel.size > 0);
      $('#selCount', el).textContent = `${txState.sel.size} selected`;
    };
    $$('input[data-sel]', el).forEach((c) => {
      c.addEventListener('click', (e) => e.stopPropagation());
      c.addEventListener('change', () => {
        const id = Number(c.dataset.sel);
        if (c.checked) txState.sel.add(id); else txState.sel.delete(id);
        c.closest('tr').classList.toggle('sel', c.checked);
        syncBar();
      });
    });
    $('#selAll', el)?.addEventListener('change', (e) => {
      $$('input[data-sel]', el).forEach((c) => { c.checked = e.target.checked; c.dispatchEvent(new Event('change')); });
    });
    const bulk = async (body, msg) => {
      try {
        const r = await api('/api/transactions/bulk', { method: 'POST', body: { ids: [...txState.sel], ...body } });
        toast(`${msg} ${r.updated} transaction${r.updated === 1 ? '' : 's'}`);
        txState.sel.clear();
        ctx.refresh();
      } catch (err) { toast(err.message, true); }
    };
    $('#bulkCat', el).addEventListener('change', (e) => { if (e.target.value) bulk({ category_id: Number(e.target.value) }, 'Categorized'); });
    $('#bulkBiz', el).addEventListener('click', () => bulk({ business: true }, 'Marked business:'));
    $('#bulkHome', el).addEventListener('click', () => bulk({ business: false }, 'Marked household:'));
    $('#bulkClear', el).addEventListener('click', () => { txState.sel.clear(); re(); });
    $$('[data-split]', el).forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      splitForm(ctx, ctx.data.transactions.find((x) => x.id === Number(b.dataset.split)));
    }));
    $$('select[data-cat]', el).forEach((s) => s.addEventListener('change', async () => {
      const id = Number(s.dataset.cat);
      const txn = ctx.data.transactions.find((x) => x.id === id);
      const catId = s.value ? Number(s.value) : null;
      const similar = ctx.data.transactions.filter((x) => x.id !== id && x.category_id !== catId && normalize(x.description) === normalize(txn.description)).length;
      try {
        let applyToSimilar = false;
        if (catId && similar) {
          applyToSimilar = await confirmBox('Apply to similar?', `There ${similar === 1 ? 'is 1 other' : `are ${similar} other`} “${txn.description}” transaction${similar === 1 ? '' : 's'}. Use ${catLabel(ctx.calc.catById.get(catId))} for all of them, and for future ones automatically?`, 'Yes, all of them');
        }
        const r = await api(`/api/transactions/${id}`, { method: 'PATCH', body: { category_id: catId, applyToSimilar } });
        toast(r.updated ? `Updated ${r.updated + 1} transactions` : 'Category saved');
        ctx.refresh();
      } catch (e) { toast(e.message, true); }
    }));
    bindCommon(el, ctx);
  },
};

// CSV import: works with the "Download transactions" file from almost any bank.
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') inQ = false; else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((f) => f.trim()));
}
function toIsoDate(s) {
  s = s.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return null;
}
const num = (s) => { if (!s) return 0; const neg = /^\(.*\)$/.test(s.trim()) || s.includes('-'); const v = parseFloat(s.replace(/[^0-9.]/g, '')); return Number.isFinite(v) ? (neg ? -v : v) : 0; };
function csvImport(ctx) {
  const { data, refresh } = ctx;
  if (!data.accounts.length) {
    toast('Add an account first (Accounts → Add account) so we know where this file came from.', true);
    return ctx.go('accounts');
  }
  openForm({
    title: 'Import a bank CSV',
    intro: 'In your bank’s website, download transactions as CSV, then choose the file here. Duplicates are skipped, so importing an overlapping file is safe.',
    fields: [
      { name: 'account_id', label: 'Which account is this from?', type: 'select', value: data.accounts[0].id, options: data.accounts.map((a) => [a.id, a.name]) },
      { name: 'flip', label: 'My bank lists purchases as positive numbers (flip signs)', type: 'checkbox', value: false },
    ],
    extra: html`<label class="field">CSV file<input type="file" id="csvFile" accept=".csv,text/csv"></label><p class="hint" id="csvInfo"></p>`,
    submitLabel: 'Import',
    onSubmit: async (v, form) => {
      const file = $('#csvFile', form).files[0];
      if (!file) throw new Error('Choose a CSV file.');
      const rows = parseCsv(await file.text());
      const headerIdx = rows.findIndex((r) => r.some((f) => /date/i.test(f)));
      if (headerIdx < 0) throw new Error('Couldn’t find a header row with a “Date” column.');
      const head = rows[headerIdx].map((h) => h.trim().toLowerCase());
      const find = (...names) => head.findIndex((h) => names.some((n) => h === n || h.includes(n)));
      const iDate = find('transaction date', 'posted date', 'posting date', 'date');
      const iDesc = find('description', 'payee', 'merchant', 'name', 'memo', 'details');
      const iAmt = head.findIndex((h) => h === 'amount' || h.startsWith('amount'));
      const iDebit = find('debit', 'withdrawal'), iCredit = find('credit', 'deposit');
      if (iDate < 0 || iDesc < 0 || (iAmt < 0 && iDebit < 0)) throw new Error('This file needs Date, Description and Amount (or Debit/Credit) columns.');
      const out = [];
      for (const r of rows.slice(headerIdx + 1)) {
        const date = toIsoDate(r[iDate] || '');
        if (!date) continue;
        let amount = iAmt >= 0 ? num(r[iAmt]) : num(r[iCredit]) - Math.abs(num(r[iDebit]));
        if (v.flip) amount = -amount;
        const description = (r[iDesc] || '').trim();
        if (amount && description) out.push({ date, amount, description });
      }
      if (!out.length) throw new Error('No transactions found in that file.');
      const res = await api('/api/transactions/import', { method: 'POST', body: { account_id: Number(v.account_id), rows: out } });
      toast(`Imported ${res.added} transaction${res.added === 1 ? '' : 's'}${res.skipped ? ` · ${res.skipped} already there` : ''}`);
      txState.month = '';
      refresh();
    },
  });
}

// ---------- BILLS ----------
const billState = { month: '' };
const bills = {
  render(ctx) {
    const { data, calc } = ctx;
    const m = billState.month || thisMonth();
    const a = calc.halfSummary(m, 1), b = calc.halfSummary(m, 2);
    const total = a.total + b.total, paid = a.paid + b.paid;
    const auto = data.bills.filter((x) => x.active && x.autopay);
    const paused = data.bills.filter((x) => !x.active);
    return html`
    <div class="page-head">
      <div><h1>Bills</h1><div class="sub">Split by paycheck: ${calc.halfLabel(m, 1)} and ${calc.halfLabel(m, 2)}</div></div>
      <div class="actions">${monthSwitch(m)}<button class="btn primary" data-add-bill="1">${icon('plus', 16)} Add bill</button></div>
    </div>
    <div class="grid g-4" style="margin-bottom:18px">
      <section class="card stat"><div class="label">Bills this month</div><div class="value">${money(total, { whole: true })}</div><div class="foot">${a.bills.length + b.bills.length} active bills</div></section>
      <section class="card stat"><div class="label">Paid</div><div class="value" style="color:var(--good-text)">${money(paid, { whole: true })}</div><div class="foot">${Math.round(pct(paid, total))}% done</div></section>
      <section class="card stat"><div class="label">Still to pay</div><div class="value">${money(total - paid, { whole: true })}</div><div class="foot">for ${monthName(m, { month: 'long' })}</div></section>
      <section class="card stat"><div class="label">On autopay</div><div class="value">${auto.length}</div><div class="foot">${money(auto.reduce((s, x) => s + x.amount, 0), { whole: true })} / month runs itself</div></section>
    </div>
    <div class="halves">${halfCard(ctx, m, 1)}${halfCard(ctx, m, 2)}</div>
    ${paused.length ? html`<section class="card mt"><div class="card-head"><h2>Paused bills</h2></div><ul class="tx-mini">${paused.map((x) => html`<li data-edit-bill="${x.id}"><span class="ico">⏸</span><span class="t"><b>${x.name}</b><small>Due the ${ordinal(x.due_day)}</small></span><span class="a">${money(x.amount)}</span></li>`)}</ul></section>` : ''}
    <p class="hint mt">Tip: check a bill off when you pay it. Give a bill “auto-mark” text (like <b>GEICO</b>) and it checks itself off when the payment shows up from the bank.</p>`;
  },
  bind(el, ctx) {
    bindMonthSwitch(el, () => billState.month || thisMonth(), (v) => { billState.month = v; }, rerenderPage('bills', ctx));
    bindCommon(el, ctx);
  },
};

// ---------- BUDGET ----------
const budgetState = { month: '' };

// What a month looks like: usual take-home pay (average of the last 4 paychecks, bonuses left out),
// what the goals need, and what bills already cover in each category.
function monthlyPicture(ctx) {
  const { data, calc } = ctx;
  let [m, w] = calc.prevHalf(thisMonth(), calc.currentHalf());
  let pay = 0;
  for (let i = 0; i < 4; i++) { pay += calc.incomeFor(m, w).received; [m, w] = calc.prevHalf(m, w); }
  const income = Math.round(pay / 2);
  // Goal money per month from here: what's still left, spread over the paychecks after this one if this
  // paycheck's share is already in.
  const goals = calc.goalPlans().filter((p) => p.required).reduce((s, p) => {
    const checks = Math.max(1, p.checks - (p.contributed >= p.perCheck ? 1 : 0));
    return s + Math.ceil(p.left / checks) * 2;
  }, 0);
  const billsBy = new Map();
  for (const b of data.bills.filter((x) => x.active && x.category_id)) billsBy.set(b.category_id, (billsBy.get(b.category_id) || 0) + b.amount);
  return { income, goals, billsBy };
}

// Budgets that fit the income: bill categories get their bills (plus any steady extra, like card
// interest), groceries and gas get their per-paycheck amounts, and everything else shares what's left,
// in proportion to what you've been spending.
function fitBudgets(ctx) {
  const { data, calc } = ctx;
  const { income, goals, billsBy } = monthlyPicture(ctx);
  const plan = calc.paycheckPlan();
  const months = [1, 2, 3].map((i) => addMonths(thisMonth(), -i));
  const avgNonBill = new Map();
  for (const t of calc.counted) {
    if (!months.some((m) => t.date.startsWith(m)) || !calc.isSpend(t) || calc.isBillTxn(t) || !t.category_id) continue;
    avgNonBill.set(t.category_id, (avgNonBill.get(t.category_id) || 0) - t.amount / 3);
  }
  const cats = data.categories.filter((c) => c.kind === 'expense' && c.scope !== 'business');
  const fixed = new Map(), flex = new Map();
  for (const c of cats) {
    if (billsBy.has(c.id)) fixed.set(c.id, billsBy.get(c.id) + Math.max(0, avgNonBill.get(c.id) || 0));
    else if (plan[c.id]) fixed.set(c.id, plan[c.id] * 2);
    else if ((avgNonBill.get(c.id) || 0) > 0) flex.set(c.id, avgNonBill.get(c.id));
  }
  const fixedTotal = [...fixed.values()].reduce((s, v) => s + v, 0);
  const room = Math.max(0, income - goals - fixedTotal);
  const flexTotal = [...flex.values()].reduce((s, v) => s + v, 0);
  const scale = flexTotal > room ? room / flexTotal : 1;
  const out = new Map();
  const r10 = (v) => Math.round(v / 1000) * 1000;
  for (const [id, v] of fixed) out.set(id, Math.ceil(v / 1000) * 1000);
  for (const [id, v] of flex) out.set(id, r10(v * scale));
  for (const c of cats) if (!out.has(c.id)) out.set(c.id, 0);
  return { out, income, goals, fixedTotal, room, flexTotal, scale };
}
const budget = {
  render(ctx) {
    const { data, calc } = ctx;
    const m = budgetState.month || thisMonth();
    const spentBy = calc.byCategory(m);
    const cats = data.categories.filter((c) => c.kind === 'expense' && !isBizCat(c));
    const totalBudget = cats.reduce((s, c) => s + c.budget, 0);
    const totalSpent = [...spentBy.values()].reduce((s, v) => s + v, 0);
    const isCur = m === thisMonth();
    const dayFrac = isCur ? Number(today().slice(8, 10)) / daysIn(m) : 1;
    const unc = spentBy.get(0) || 0;
    const pic = monthlyPicture(ctx);
    const unassigned = pic.income - pic.goals - totalBudget;
    return html`
    <div class="page-head">
      <div><h1>Budget</h1><div class="sub">Monthly spending limits by category</div></div>
      <div class="actions">${monthSwitch(m)}<button class="btn" id="suggest" title="Set every budget so the total fits your usual income">✨ Fit budgets to our income</button></div>
    </div>
    ${pic.income ? html`<section class="fitline ${unassigned < 0 ? 'over' : ''}">
      <span>Usual income <b>${money(pic.income, { whole: true })}</b>/mo</span><span>−</span>
      <span>goals <b>${money(pic.goals, { whole: true })}</b></span><span>−</span>
      <span>budgets <b>${money(totalBudget, { whole: true })}</b></span><span>=</span>
      <span class="res">${unassigned >= 0 ? html`<b>${money(unassigned, { whole: true })}</b> not yet assigned` : html`<b>${money(-unassigned, { whole: true })}</b> more than you make`}</span>
    </section>` : ''}
    <div class="grid g-3" style="margin-bottom:18px">
      <section class="card stat"><div class="label">Budgeted</div><div class="value">${money(totalBudget, { whole: true })}</div><div class="foot">per month</div></section>
      <section class="card stat"><div class="label">Spent in ${monthName(m, { month: 'long' })}</div><div class="value">${money(totalSpent, { whole: true })}</div>
        <div class="foot">${totalBudget ? html`${Math.round((totalSpent / totalBudget) * 100)}% of budget${isCur ? ` · ${Math.round(dayFrac * 100)}% of the month gone` : ''}` : 'Set budgets below'}</div></section>
      <section class="card stat"><div class="label">${totalBudget - totalSpent >= 0 ? 'Left to spend' : 'Over budget'}</div><div class="value" style="color:${totalBudget - totalSpent >= 0 ? 'var(--good-text)' : '#b42d2e'}">${money(Math.abs(totalBudget - totalSpent), { whole: true })}</div>
        <div class="foot">${isCur && totalBudget > totalSpent ? `about ${money((totalBudget - totalSpent) / Math.max(1, daysIn(m) - Number(today().slice(8, 10)) + 1), { whole: true })} a day for the rest of the month` : ''}</div></section>
    </div>
    <section class="card">
      ${cats.map((c) => {
        const spent = spentBy.get(c.id) || 0;
        const left = c.budget - spent;
        const ratio = c.budget ? spent / c.budget : 0;
        const cls = !c.budget ? '' : ratio > 1 ? 'over' : ratio > Math.max(0.85, dayFrac + 0.1) ? 'warn' : 'good';
        return html`<div class="budget-row">
          <div class="bn">${c.icon} ${c.name}</div>
          <input type="text" inputmode="decimal" data-budget="${c.id}" value="${c.budget ? dollars(c.budget) : ''}" placeholder="No limit" aria-label="Budget for ${c.name}">
          <div class="bar-cell"><div class="progress ${cls}"><span style="width:${c.budget ? pct(spent, c.budget) : 0}%"></span></div><div class="spent">${money(spent)} spent</div></div>
          <div class="rem ${left < 0 ? 'over' : ''}">${c.budget ? html`<b>${money(Math.abs(left))}</b>${left < 0 ? 'over' : 'left'}` : html`<span class="hint">—</span>`}</div>
        </div>`;
      })}
      ${unc ? html`<div class="budget-row"><div class="bn">❔ Uncategorized</div><div></div><div class="bar-cell"><div class="spent">${money(unc)} spent · <a href="#" data-go="transactions?unc">categorize these</a></div></div><div></div></div>` : ''}
    </section>`;
  },
  bind(el, ctx) {
    bindMonthSwitch(el, () => budgetState.month || thisMonth(), (v) => { budgetState.month = v; }, rerenderPage('budget', ctx));
    $$('[data-budget]', el).forEach((inp) => {
      const save = async () => {
        const c = ctx.data.categories.find((x) => x.id === Number(inp.dataset.budget));
        const v = inp.value.trim();
        const newCents = v ? Math.round(parseFloat(v.replace(/[$,]/g, '')) * 100) : 0;
        if (!Number.isFinite(newCents) || newCents === c.budget) return;
        try { await api(`/api/categories/${c.id}`, { method: 'PATCH', body: { budget: v || 0 } }); toast(`${c.name} budget saved`); ctx.refresh(); } catch (e) { toast(e.message, true); }
      };
      inp.addEventListener('change', save);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    });
    $('#suggest', el).addEventListener('click', async () => {
      const f = fitBudgets(ctx);
      if (!f.income) return toast('Need a few paychecks from the bank first.');
      const changes = ctx.data.categories.filter((c) => f.out.has(c.id) && f.out.get(c.id) !== c.budget);
      if (!changes.length) return toast('Budgets already fit.');
      const msg = `Usual income ${money(f.income, { whole: true })}/mo − goals ${money(f.goals, { whole: true })} − bills, groceries and gas ${money(f.fixedTotal, { whole: true })} leaves ${money(f.room, { whole: true })} for everything else`
        + (f.scale < 1 ? `, which is ${Math.round(f.scale * 100)}% of what you've averaged there lately. Those budgets get scaled down to fit.` : '.')
        + ` This changes ${changes.length} budget${changes.length === 1 ? '' : 's'}.`;
      if (!(await confirmBox('Fit budgets to our income', msg, 'Set budgets'))) return;
      for (const c of changes) await api(`/api/categories/${c.id}`, { method: 'PATCH', body: { budget: f.out.get(c.id) / 100 } });
      toast('Budgets set to fit your income');
      ctx.refresh();
    });
    bindCommon(el, ctx);
  },
};

// ---------- GOALS ----------
export function goalForm(ctx, g) {
  openForm({
    title: g ? 'Edit goal' : 'New savings goal',
    fields: [
      { name: 'name', label: 'Goal', value: g?.name, required: true, placeholder: 'Emergency fund, Family trip, New car…' },
      { name: 'icon', label: 'Emoji', value: g?.icon || '🎯', half: true },
      { name: 'target_date', label: 'Target date (optional)', type: 'date', value: g?.target_date, half: true },
      { name: 'target', label: 'Target amount', type: 'money', value: dollars(g?.target), required: true, half: true },
      { name: 'saved', label: 'Saved so far', type: 'money', value: dollars(g?.saved ?? 0), half: true },
    ],
    onSubmit: async (v) => { await api(g ? `/api/goals/${g.id}` : '/api/goals', { method: g ? 'PATCH' : 'POST', body: v }); toast('Goal saved'); ctx.refresh(); },
    onDelete: g ? async () => { await api(`/api/goals/${g.id}`, { method: 'DELETE' }); toast('Goal removed'); ctx.refresh(); } : null,
  });
}
const goals = {
  render(ctx) {
    const { data } = ctx;
    const total = data.goals.reduce((s, g) => s + g.saved, 0);
    return html`
    <div class="page-head">
      <div><h1>Savings goals</h1><div class="sub">${data.goals.length ? `${money(total, { whole: true })} saved across ${data.goals.length} goal${data.goals.length === 1 ? '' : 's'}` : 'Save toward what matters, together'}</div></div>
      <div class="actions"><button class="btn primary" id="addGoal">${icon('plus', 16)} New goal</button></div>
    </div>
    <div class="grid g-3">
      ${data.goals.map((g) => {
        const left = Math.max(0, g.target - g.saved);
        let pace = '';
        if (g.target_date && left > 0) {
          const months = Math.max(1, (parseDate(g.target_date).getFullYear() - new Date().getFullYear()) * 12 + parseDate(g.target_date).getMonth() - new Date().getMonth());
          pace = `${money(left / months, { whole: true })}/month to hit it by ${shortDate(g.target_date)}`;
        }
        return html`<section class="card goal">
          <div class="gtop"><span class="gico">${g.icon}</span><div><div class="gname">${g.name}</div><div class="gsub">${left ? (pace || `${money(left, { whole: true })} to go`) : '🎉 Goal reached!'}</div></div></div>
          <div class="progress good"><span style="width:${pct(g.saved, g.target)}%"></span></div>
          <div class="gamt"><span><b>${money(g.saved, { whole: true })}</b> saved</span><span>${Math.round(pct(g.saved, g.target))}% of ${money(g.target, { whole: true })}</span></div>
          <div class="gactions"><button class="btn small gold" data-add-goal="${g.id}">${icon('plus', 14)} Add money</button><button class="btn small" data-take-goal="${g.id}">Withdraw</button><button class="btn small ghost" data-edit-goal="${g.id}">Edit</button></div>
        </section>`;
      })}
      <button class="card" id="addGoal2" style="border-style:dashed;cursor:pointer;display:grid;place-items:center;min-height:180px;color:var(--ink-3);font-weight:500">${icon('plus', 22)}<span>New goal</span></button>
    </div>`;
  },
  bind(el, ctx) {
    $('#addGoal', el).addEventListener('click', () => goalForm(ctx));
    $('#addGoal2', el).addEventListener('click', () => goalForm(ctx));
    $$('[data-edit-goal]', el).forEach((b) => b.addEventListener('click', () => goalForm(ctx, ctx.data.goals.find((g) => g.id === Number(b.dataset.editGoal)))));
    const move = (id, sign) => {
      const g = ctx.data.goals.find((x) => x.id === id);
      openForm({
        title: sign > 0 ? `Add to ${g.name}` : `Withdraw from ${g.name}`,
        fields: [{ name: 'amount', label: 'Amount', type: 'money', required: true, placeholder: '0.00' }],
        submitLabel: sign > 0 ? 'Add' : 'Withdraw',
        onSubmit: async (v) => {
          const n = parseFloat(v.amount.replace(/[$,]/g, ''));
          if (!(n > 0)) throw new Error('Enter an amount.');
          await api(`/api/goals/${id}`, { method: 'PATCH', body: { add: sign * n, date: today() } });
          toast(sign > 0 ? `Added ${money(n * 100)} to ${g.name}` : `Withdrew ${money(n * 100)}`);
          ctx.refresh();
        },
      });
    };
    $$('[data-add-goal]', el).forEach((b) => b.addEventListener('click', () => move(Number(b.dataset.addGoal), 1)));
    $$('[data-take-goal]', el).forEach((b) => b.addEventListener('click', () => move(Number(b.dataset.takeGoal), -1)));
  },
};

// ---------- ACCOUNTS ----------
const TYPE_LABEL = { checking: 'Checking', savings: 'Savings', cash: 'Cash', credit: 'Credit cards', loan: 'Loans', investment: 'Investments' };
export const TYPE_ICON = { checking: '🏦', savings: '🐖', cash: '💵', credit: '💳', loan: '📄', investment: '📈' };
export function accountForm(ctx, a) {
  const { data } = ctx;
  const owners = [['joint', 'Joint'], ...data.users.map((u) => [String(u.id), u.name])];
  const manual = !a || a.source === 'manual';
  openForm({
    title: a ? 'Edit account' : 'Add an account',
    intro: !a ? 'For accounts your bank connection doesn’t cover, or to import CSVs into. Update its balance whenever you like.' : a.source === 'simplefin' ? `Synced from ${a.org || 'your bank'}. Balance updates automatically.` : null,
    fields: [
      { name: 'name', label: 'Name', value: a?.name, required: true, placeholder: 'Joint checking' },
      { name: 'type', label: 'Type', type: 'select', value: a?.type || 'checking', options: Object.entries(TYPE_LABEL).map(([k, v]) => [k, v.replace(/s$/, '')]), half: true },
      { name: 'owner', label: 'Whose', type: 'select', value: a?.owner || 'joint', options: owners, half: true },
      ...(manual ? [{ name: 'balance', label: 'Current balance', type: 'money', value: dollars(a?.balance ?? 0), hint: 'For cards and loans, enter what you owe.' }] : []),
      { name: 'business', label: `🐾 This is the ${bizName(data)} business account`, type: 'checkbox', value: a?.business, hint: 'Everything in a business account counts as business, not household.' },
      ...(a ? [{ name: 'hidden', label: 'Hide this account (leave it out of totals and spending)', type: 'checkbox', value: a.hidden }] : []),
    ],
    onSubmit: async (v) => {
      if (manual && (v.type === 'credit' || v.type === 'loan')) v.balance = -Math.abs(parseFloat(String(v.balance).replace(/[$,]/g, '')) || 0);
      await api(a ? `/api/accounts/${a.id}` : '/api/accounts', { method: a ? 'PATCH' : 'POST', body: v });
      toast('Account saved');
      ctx.refresh();
    },
    onDelete: a ? async () => { await api(`/api/accounts/${a.id}`, { method: 'DELETE' }); toast('Account removed'); ctx.refresh(); } : null,
    deleteLabel: 'Delete account & its transactions',
  });
}
const accounts = {
  render(ctx) {
    const { data, calc } = ctx;
    const owner = (a) => (a.owner === 'joint' ? 'Joint' : data.users.find((u) => String(u.id) === a.owner)?.name || '');
    return html`
    <div class="page-head">
      <div><h1>Accounts</h1><div class="sub">${data.settings.bank_connected ? html`Bank sync on · last ${data.settings.last_sync_at ? ago(Number(data.settings.last_sync_at)) : 'never'}` : html`No bank connected · <a href="#/settings">connect one</a>`}</div></div>
      <div class="actions">${data.settings.bank_connected ? html`<button class="btn" id="syncNow">${icon('sync', 15)} Sync now</button>` : ''}<button class="btn primary" id="addAcct">${icon('plus', 16)} Add account</button></div>
    </div>
    <div class="grid g-4" style="margin-bottom:18px">
      <section class="card stat"><div class="label">Net worth</div><div class="value">${money(calc.netWorth, { whole: true })}</div></section>
      <section class="card stat"><div class="label">Cash</div><div class="value">${money(calc.cash, { whole: true })}</div></section>
      <section class="card stat"><div class="label">Investments</div><div class="value">${money(calc.invest, { whole: true })}</div></section>
      <section class="card stat"><div class="label">Owed</div><div class="value">${money(calc.debt, { whole: true })}</div></section>
    </div>
    ${data.accounts.length ? Object.keys(TYPE_LABEL).filter((t) => data.accounts.some((a) => a.type === t)).map((type) => {
      const list = data.accounts.filter((a) => a.type === type);
      const sum = list.filter((a) => !a.hidden).reduce((s, a) => s + a.balance, 0);
      return html`<section class="card mt"><div class="card-head"><h2>${TYPE_ICON[type]} ${TYPE_LABEL[type]}</h2><span class="meta">${money(type === 'credit' || type === 'loan' ? -Math.abs(sum) : sum)}</span></div>
        ${list.map((a) => html`<div class="acct ${a.hidden ? 'hidden-acct' : ''}">
          <span class="aico">${TYPE_ICON[a.type]}</span>
          <span class="aname">${a.name}${a.business ? html` <span class="pill biz">🐾 Business</span>` : ''}<small>${[a.org, owner(a), a.source === 'simplefin' ? 'synced' : 'manual', a.hidden ? 'hidden' : ''].filter(Boolean).join(' · ')}</small></span>
          <span class="abal">${money(a.type === 'credit' || a.type === 'loan' ? -Math.abs(a.balance) : a.balance)}${a.available !== null && a.available !== a.balance && a.type === 'checking' ? html`<small>${money(a.available)} available</small>` : a.updated_at ? html`<small>updated ${ago(a.updated_at)}</small>` : ''}</span>
          <button class="btn small ghost" data-edit-acct="${a.id}">Edit</button>
        </div>`)}</section>`;
    }) : html`<section class="card"><div class="empty">No accounts yet. Connect your bank in <a href="#/settings">Settings</a>, or add one by hand.</div></section>`}`;
  },
  bind(el, ctx) {
    $('#addAcct', el).addEventListener('click', () => accountForm(ctx));
    $('#syncNow', el)?.addEventListener('click', (e) => syncNow(e.currentTarget, ctx));
    $$('[data-edit-acct]', el).forEach((b) => b.addEventListener('click', () => accountForm(ctx, ctx.data.accounts.find((a) => a.id === Number(b.dataset.editAcct)))));
  },
};

// ---------- SETTINGS ----------
const settings = {
  render(ctx) {
    const { data } = ctx;
    const s = data.settings;
    return html`
    <div class="page-head"><div><h1>Settings</h1><div class="sub">Household, bank connection and people</div></div></div>
    <div class="settings-grid">
      <div class="grid">
        <section class="card">
          <div class="card-head"><h2>🏦 Bank connection</h2></div>
          ${s.bank_connected ? html`
            <div class="status-line"><span class="dot ${s.last_sync_error ? 'bad' : 'good'}"></span>Connected through SimpleFIN · last sync ${s.last_sync_at ? ago(Number(s.last_sync_at)) : 'never'}</div>
            ${s.last_sync_error ? html`<p class="hint" style="color:#a42a2b;margin:0 0 12px">${s.last_sync_error}</p>` : ''}
            <p class="hint" style="margin:0 0 12px">New transactions sync automatically twice a day. Add or remove banks on the SimpleFIN site; they show up here on the next sync.</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" id="syncNow">${icon('sync', 15)} Sync now</button><button class="btn danger" id="disconnect">Disconnect</button></div>`
          : html`
            <p style="margin:0 0 10px;font-size:14px;color:var(--ink-2)">Banks connect through <b>SimpleFIN Bridge</b>, a read-only service built for personal budgeting apps like this one (about $1.50/month). It can see balances and transactions but can never move money.</p>
            <ol class="steps">
              <li>Go to <b>beta-bridge.simplefin.org</b> and create an account.</li>
              <li>Click <b>Connect an institution</b> and log in to each bank or card you use (checking, savings, credit cards, both of yours).</li>
              <li>Under <b>Apps</b>, click <b>New connection</b>, name it “Wiebe ledger”, and copy the <b>setup token</b>.</li>
              <li>Paste it below. We’ll pull the last 90 days right away.</li>
            </ol>
            <form id="bankForm" class="code-box"><input type="text" id="sfToken" placeholder="Paste SimpleFIN setup token" autocomplete="off"><button class="btn gold" type="submit">Connect</button></form>
            <p class="hint" style="margin-top:10px">No bank connection? You can also import CSV files on the Transactions page.</p>`}
        </section>

        <section class="card">
          <div class="card-head"><h2>✉️ Monthly email</h2></div>
          <p class="hint">On the 1st of every month, last month's report is emailed to ${data.users.map((u) => u.email).join(' and ')}.</p>
          <label class="check"><input type="checkbox" id="reportEmail" ${s.report_email === 'off' ? '' : raw('checked')}> Email us the monthly report</label>
          <div class="actions" style="margin-top:12px"><button class="btn" id="reportSend" type="button">Send this month's report now</button></div>
          <p class="hint" id="reportResult">${s.last_report_sent ? `Last sent automatically for ${monthName(s.last_report_sent)}.` : ''}</p>
        </section>

        <section class="card">
          <div class="card-head"><h2>💵 Paychecks & household</h2></div>
          <form id="hhForm" class="form-grid">
            <div class="form-row">
              <label class="field">Household name<input type="text" name="household_name" value="${s.household_name || ''}" placeholder="The Wiebes"></label>
              <label class="field">Business name<input type="text" name="business_name" value="${s.business_name || ''}" placeholder="Golden Doodle of the Ozarks"></label>
            </div>
            <label class="field">Second half starts on (payday)<input type="number" min="2" max="28" name="split_day" value="${ctx.calc.split}"></label>
            <p class="hint">Pay is read from the bank: anything in an income category (Paycheck, Bonus…) except “Other income”. A paycheck that lands up to 5 days early counts toward the next half. Until someone’s pay arrives, their usual amount is used. Put one-time money in “Bonus & extra income”.</p>
            <label class="field">Cushion to keep in checking<input type="text" inputmode="decimal" name="cushion" value="${dollars(s.cushion ? Number(s.cushion) : null)}" placeholder="0.00"></label>
            <p class="hint">Subtracted from “Checking after bills” so you never plan down to $0.</p>
            <div><button class="btn primary" type="submit">Save</button></div>
          </form>
        </section>

        <section class="card">
          <div class="card-head"><h2>🛒 Everyday essentials</h2></div>
          <p class="hint" style="margin:0 0 12px">Money set aside every paycheck for things you buy anyway. It’s taken out before “Safe to spend”, so Safe to spend is truly free money.</p>
          <form id="planForm" class="form-grid">
            ${Object.entries(ctx.calc.paycheckPlan()).map(([id, v]) => { const c = ctx.calc.catById.get(Number(id)); return c ? html`<div class="plan-row"><span>${c.icon} ${c.name}</span><input type="text" inputmode="decimal" name="${id}" value="${dollars(v)}" aria-label="${c.name} per paycheck"><button type="button" class="icon-btn" data-del-plan="${id}" aria-label="Remove">${icon('x', 15)}</button></div>` : ''; })}
            <div class="plan-row"><select name="_new"><option value="">+ Add a category…</option>${data.categories.filter((c) => c.kind === 'expense' && c.scope !== 'business' && !(String(c.id) in ctx.calc.paycheckPlan())).map((c) => html`<option value="${c.id}">${c.icon} ${c.name}</option>`)}</select><input type="text" inputmode="decimal" name="_newAmt" placeholder="per paycheck"><span></span></div>
            <div><button class="btn primary" type="submit">Save essentials</button></div>
          </form>
        </section>

        <section class="card">
          <div class="card-head"><h2>🏷️ Categories</h2><button class="btn small" id="addCat">${icon('plus', 14)} Add</button></div>
          <ul class="mini-list">${data.categories.map((c) => html`<li><span>${c.icon}</span><span class="grow">${c.name} <small class="hint">${isBizCat(c) ? '· 🐾 business ' : ''}${c.kind === 'expense' ? '' : c.kind === 'income' ? '· income' : '· not counted as spending'}</small></span><button class="btn small ghost" data-edit-cat="${c.id}">Edit</button></li>`)}</ul>
        </section>
      </div>

      <div class="grid">
        <section class="card">
          <div class="card-head"><h2>👫 People</h2></div>
          <ul class="people">${data.users.map((u) => html`<li><span class="avatar" style="background:${u.color}">${u.name.slice(0, 1).toUpperCase()}</span><span>${u.name}${u.id === data.me.id ? ' (you)' : ''}<small>${u.email}</small></span></li>`)}</ul>
          ${data.users.length < 2 ? html`<p class="hint" style="margin:0 0 10px">Invite your wife so she has her own login. The link works once and expires in 7 days.</p>` : ''}
          <button class="btn gold" id="invite">Create invite link</button>
          <div id="inviteOut" class="mt" hidden><div class="code-box"><input type="text" id="inviteUrl" readonly><button class="btn" id="copyInvite">Copy</button></div><p class="hint" style="margin-top:8px">Text or email this link to her. She’ll pick her own password.</p></div>
        </section>

        <section class="card">
          <div class="card-head"><h2>🙂 Your profile</h2></div>
          <form id="meForm" class="form-grid">
            <div class="form-row">
              <label class="field">Name<input type="text" name="name" value="${data.me.name}"></label>
              <label class="field">Color<input type="color" name="color" value="${data.me.color}" style="height:42px;padding:4px;border:1px solid var(--line-2);border-radius:10px;width:100%"></label>
            </div>
            <div><button class="btn" type="submit">Save profile</button></div>
          </form>
          <hr style="border:0;border-top:1px solid var(--line);margin:18px 0">
          <form id="pwForm" class="form-grid">
            <label class="field">Current password<input type="password" name="current" autocomplete="current-password"></label>
            <label class="field">New password (10+ characters)<input type="password" name="next" autocomplete="new-password"></label>
            <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" type="submit">Change password</button><button class="btn ghost" type="button" id="logoutAll">Sign out on all devices</button></div>
          </form>
        </section>

        <section class="card">
          <div class="card-head"><h2>⚡ Auto-categorize rules</h2><button class="btn small" id="addRule">${icon('plus', 14)} Add</button></div>
          ${data.rules.length ? html`<ul class="mini-list">${data.rules.map((r) => html`<li><span class="grow">“${r.match_text}” → ${catLabel(ctx.calc.catById.get(r.category_id))}${r.business ? ' 🐾' : ''}</span><button class="icon-btn" data-del-rule="${r.id}" aria-label="Delete rule">${icon('x', 15)}</button></li>`)}</ul>`
            : html`<p class="hint" style="margin:0">When a transaction’s description contains some text, give it a category automatically. Rules are also created when you choose “apply to similar”.</p>`}
        </section>

        <section class="card">
          <div class="card-head"><h2>📦 Your data</h2></div>
          <p class="hint" style="margin:0 0 12px">Download everything (accounts, transactions, bills, goals) as a JSON backup.</p>
          <button class="btn" id="export">Download backup</button>
        </section>
      </div>
    </div>`;
  },
  bind(el, ctx) {
    const { data, refresh } = ctx;
    $('#bankForm', el)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button', e.target);
      btn.disabled = true; btn.textContent = 'Connecting…';
      try {
        const r = await api('/api/bank/connect', { method: 'POST', body: { token: $('#sfToken', el).value } });
        if (!r.ok) throw new Error(r.error);
        toast(`Connected! ${r.accounts} accounts · ${r.added} transactions imported`);
        refresh();
      } catch (err) { toast(err.message, true); btn.disabled = false; btn.textContent = 'Connect'; }
    });
    $('#syncNow', el)?.addEventListener('click', (e) => syncNow(e.currentTarget, ctx));
    $('#disconnect', el)?.addEventListener('click', async () => {
      if (!(await confirmBox('Disconnect bank?', 'Stops syncing. Accounts and transactions already imported stay. To fully revoke access, also delete the connection on the SimpleFIN site.', 'Disconnect'))) return;
      await api('/api/bank', { method: 'DELETE' }); toast('Disconnected'); refresh();
    });
    $('#reportEmail', el).addEventListener('change', async (e) => {
      await api('/api/settings', { method: 'PATCH', body: { report_email: e.target.checked } });
      data.settings.report_email = e.target.checked ? 'on' : 'off';
      toast(e.target.checked ? 'Monthly email is on.' : 'Monthly email is off.');
    });
    $('#reportSend', el).addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        const r = await api('/api/report/email', { method: 'POST', body: { month: thisMonth() } });
        $('#reportResult', el).textContent = [r.sent.length ? `Sent to ${r.sent.join(' and ')}.` : '', ...r.failed.map((f) => `Couldn't send to ${f.email}: ${f.error}`)].join(' ');
      } catch (err) { toast(err.message, 'error'); } finally { e.target.disabled = false; }
    });
    $('#hhForm', el).addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api('/api/settings', { method: 'PATCH', body: Object.fromEntries(new FormData(e.target)) }); toast('Saved'); refresh(); } catch (err) { toast(err.message, true); }
    });
    const savePlan = async (plan) => { await api('/api/settings', { method: 'PATCH', body: { paycheck_plan: plan } }); toast('Essentials saved'); refresh(); };
    $('#planForm', el).addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const plan = {};
      for (const [k, v] of Object.entries(f)) if (!k.startsWith('_') && v) plan[k] = v;
      if (f._new && f._newAmt) plan[f._new] = f._newAmt;
      try { await savePlan(plan); } catch (err) { toast(err.message, true); }
    });
    $$('[data-del-plan]', el).forEach((b) => b.addEventListener('click', async () => {
      const plan = { ...ctx.calc.paycheckPlan() };
      delete plan[b.dataset.delPlan];
      for (const k in plan) plan[k] = plan[k] / 100;
      try { await savePlan(plan); } catch (err) { toast(err.message, true); }
    }));
    $('#meForm', el).addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api('/api/me', { method: 'PATCH', body: Object.fromEntries(new FormData(e.target)) }); toast('Profile saved'); refresh(); } catch (err) { toast(err.message, true); }
    });
    $('#pwForm', el).addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api('/api/me/password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); e.target.reset(); toast('Password changed. Other devices were signed out.'); } catch (err) { toast(err.message, true); }
    });
    $('#logoutAll', el).addEventListener('click', async () => { await api('/api/auth/logout-everywhere', { method: 'POST' }); location.hash = ''; location.reload(); });
    $('#invite', el).addEventListener('click', async () => {
      try {
        const r = await api('/api/invites', { method: 'POST' });
        $('#inviteUrl', el).value = r.url; $('#inviteOut', el).hidden = false; $('#inviteUrl', el).select();
      } catch (err) { toast(err.message, true); }
    });
    $('#copyInvite', el).addEventListener('click', async () => { await navigator.clipboard.writeText($('#inviteUrl', el).value); toast('Invite link copied'); });
    const catForm = (c) => openForm({
      title: c ? 'Edit category' : 'New category',
      fields: [
        { name: 'icon', label: 'Emoji', value: c?.icon || '📌', half: true },
        { name: 'kind', label: 'Type', type: 'select', value: c?.kind || 'expense', options: [['expense', 'Spending'], ['income', 'Income'], ['transfer', 'Not spending (transfers, card payments)']], half: true },
        { name: 'scope', label: 'For', type: 'select', value: c?.scope || 'household', options: [['household', '🏡 Household'], ['business', `🐾 ${bizName(data)}`]] },
        { name: 'name', label: 'Name', value: c?.name, required: true },
        { name: 'budget', label: 'Monthly budget (optional)', type: 'money', value: c?.budget ? dollars(c.budget) : '' },
      ],
      onSubmit: async (v) => { await api(c ? `/api/categories/${c.id}` : '/api/categories', { method: c ? 'PATCH' : 'POST', body: v }); toast('Category saved'); refresh(); },
      onDelete: c ? async () => { await api(`/api/categories/${c.id}`, { method: 'DELETE' }); toast('Category deleted'); refresh(); } : null,
    });
    $('#addCat', el).addEventListener('click', () => catForm());
    $$('[data-edit-cat]', el).forEach((b) => b.addEventListener('click', () => catForm(data.categories.find((c) => c.id === Number(b.dataset.editCat)))));
    $('#addRule', el).addEventListener('click', () => openForm({
      title: 'New rule',
      fields: [
        { name: 'match_text', label: 'When the description contains', required: true, placeholder: 'e.g. KROGER' },
        { name: 'category_id', label: 'Set the category to', type: 'select', options: catSelectOptions(data).slice(1) },
        { name: 'business', label: `🐾 Also mark these as ${bizName(data)} business`, type: 'checkbox', value: false },
      ],
      onSubmit: async (v) => { const r = await api('/api/rules', { method: 'POST', body: v }); toast(r.updated ? `Rule added · categorized ${r.updated} existing` : 'Rule added'); refresh(); },
    }));
    $$('[data-del-rule]', el).forEach((b) => b.addEventListener('click', async () => { await api(`/api/rules/${b.dataset.delRule}`, { method: 'DELETE' }); toast('Rule removed'); refresh(); }));
    $('#export', el).addEventListener('click', async () => {
      const d = await api('/api/export');
      download(`wiebe-budget-backup-${today()}.json`, JSON.stringify(d, null, 2));
    });
  },
};


// ---------- BUSINESS: Golden Doodle of the Ozarks ----------
const bizState = { period: '' };
export function bizPeriods(data) {
  const years = [...new Set(data.transactions.filter((t) => t.business).map((t) => t.date.slice(0, 4)))];
  const months = [...new Set(data.transactions.filter((t) => t.business).map((t) => t.date.slice(0, 7)))].sort().reverse();
  const y = today().slice(0, 4);
  if (!years.includes(y)) years.push(y);
  return { years: years.sort().reverse(), months };
}
export function bizCsv(ctx, period) {
  const { data, calc } = ctx;
  const rows = calc.business(period).txns.slice().sort((a, b) => a.date.localeCompare(b.date));
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Date', 'Description', 'Category', 'Amount', 'Account', 'Notes'].join(',')];
  for (const t of rows) lines.push([t.date, t.description, calc.catById.get(t.category_id)?.name || 'Uncategorized', (t.amount / 100).toFixed(2), accountName(data, t.account_id), t.notes].map(cell).join(','));
  download(`golden-doodle-${period || 'all'}.csv`, lines.join('\n'), 'text/csv');
}
const business = {
  render(ctx) {
    const { data, calc } = ctx;
    const { years, months } = bizPeriods(data);
    const period = bizState.period || today().slice(0, 4);
    const b = calc.business(period);
    const label = period.length === 4 ? (period === today().slice(0, 4) ? `${period} so far` : period) : monthName(period);
    const expCats = [...b.byCat.entries()].sort((x, y) => y[1] - x[1]);
    const maxCat = Math.max(1, ...expCats.map((e) => e[1]));
    const bizAcct = data.accounts.find((a) => a.business);
    const unc = b.txns.filter((t) => !t.category_id).length;
    return html`
    <section class="biz-hero">
      <div class="biz-mark">${icon('paw', 28)}</div>
      <div><div class="eyebrow">Family business</div><h1>${bizName(data)}</h1><div class="sub">Business books, kept separate from the household budget</div></div>
      <div class="actions">
        <select id="bizPeriod">${years.map((y) => html`<option value="${y}" ${y === period ? raw('selected') : ''}>${y}</option>`)}${months.length ? html`<optgroup label="Month">${months.map((m) => html`<option value="${m}" ${m === period ? raw('selected') : ''}>${monthName(m)}</option>`)}</optgroup>` : ''}</select>
        <button class="btn" id="bizCsv">Export CSV</button>
        <button class="btn gold" id="bizAdd">${icon('plus', 16)} Business transaction</button>
      </div>
    </section>
    <div class="grid g-4">
      <section class="card stat"><div class="label">Income · ${label}</div><div class="value" style="color:var(--good-text)">${money(b.income, { whole: true })}</div><div class="foot">puppy sales, deposits</div></section>
      <section class="card stat"><div class="label">Expenses · ${label}</div><div class="value">${money(b.expenses, { whole: true })}</div><div class="foot">${expCats.length} categor${expCats.length === 1 ? 'y' : 'ies'}</div></section>
      <section class="card stat stat-hero"><div class="label">${b.profit >= 0 ? 'Profit' : 'Loss'} · ${label}</div><div class="value" style="color:${b.profit >= 0 ? 'var(--navy)' : '#b42d2e'}">${money(b.profit, { whole: true })}</div><div class="foot">income − expenses</div></section>
      <section class="card stat"><div class="label">Transactions</div><div class="value">${b.txns.length}</div><div class="foot">${unc ? html`<span style="color:var(--brass)">${unc} need a category</span>` : 'all categorized'}</div></section>
    </div>
    <div class="grid g-main mt">
      <section class="card">
        <div class="card-head"><h2>Business transactions</h2><span class="meta">${label}</span></div>
        ${b.txns.length ? html`<div class="table-wrap"><table class="tx"><thead><tr><th>Date</th><th>Description</th><th>Category</th><th class="amt">Amount</th></tr></thead><tbody>
          ${b.txns.map((t) => html`<tr class="row" data-txn="${t.id}"><td class="date">${shortDate(t.date)}</td>
            <td class="desc">${t.description}<small>${[accountName(data, t.account_id), t.notes].filter(Boolean).join(' · ')}</small></td>
            <td>${t.splitOf ? html`<span class="pill">split</span> ${catLabel(ctx.calc.catById.get(t.category_id))}` : html`<select class="cat ${t.category_id ? '' : 'none'}" data-bizcat="${t.id}" aria-label="Category">${catOptions(data, t.category_id)}</select>`}</td>
            <td class="amt ${t.amount > 0 ? 'in' : ''}">${money(t.amount, { sign: true })}</td></tr>`)}
        </tbody></table></div>`
          : html`<div class="empty">No business transactions ${period.length === 4 ? 'this year' : 'this month'} yet.</div>`}
      </section>
      <div class="grid">
        <section class="card">
          <div class="card-head"><h2>Where the money goes</h2></div>
          ${expCats.length ? html`<div class="catbars">${expCats.map(([id, v]) => html`<div class="catbar"><span class="cname">${catLabel(calc.catById.get(id))}</span><span class="cval">${money(v, { whole: true })}</span><div class="track"><div class="fill" style="width:${pct(v, maxCat)}%;background:var(--brass)"></div></div></div>`)}</div>`
            : html`<div class="empty">Business expenses will show here.</div>`}
        </section>
        <section class="card">
          <div class="card-head"><h2>How to mark business</h2></div>
          <ul class="checklist">
            <li>Open any transaction and check <b>🐾 business</b>, or pick a 🐾 category. It drops out of the household budget.</li>
            <li>${bizAcct ? html`✅ <b>${bizAcct.name}</b> is your business account. Everything in it counts automatically.` : html`Open a separate bank account for the business, connect it in SimpleFIN, then mark it <b>business</b> on the <a href="#/accounts">Accounts</a> page. Everything in it counts automatically.`}</li>
            <li>Make a <a href="#/settings">rule</a> (like “Chewy” → Dog food &amp; supplies) to mark repeat purchases for you.</li>
            <li>Use <b>Export CSV</b> at tax time for Schedule C.</li>
          </ul>
        </section>
      </div>
    </div>`;
  },
  bind(el, ctx) {
    const re = rerenderPage('business', ctx);
    $('#bizPeriod', el).addEventListener('change', (e) => { bizState.period = e.target.value; re(); });
    $('#bizCsv', el).addEventListener('click', () => bizCsv(ctx, bizState.period || today().slice(0, 4)));
    $('#bizAdd', el).addEventListener('click', () => txnForm(ctx, null, true));
    $$('select[data-bizcat]', el).forEach((sel) => sel.addEventListener('change', async () => {
      try { await api(`/api/transactions/${sel.dataset.bizcat}`, { method: 'PATCH', body: { category_id: sel.value ? Number(sel.value) : null } }); toast('Category saved'); ctx.refresh(); } catch (e) { toast(e.message, true); }
    }));
    bindCommon(el, ctx);
  },
};

export const PAGES = { dashboard, transactions, bills, budget, goals, business, accounts, settings };
