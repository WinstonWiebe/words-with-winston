// Planning pages for the laptop: debt payoff and the money calendar.
import { html, raw, icon, $, $$, api, toast, money, dollars, openForm, today, thisMonth, addMonths, daysIn, monthName, shortDate, parseDate, ymd } from './lib.js';
import { lineChart } from './charts.js';
import { reportData, defaultReportMonth } from './report-data.js';

const pct = (a, b) => (b ? Math.max(0, Math.min(100, (a / b) * 100)) : 0);
const rerender = (page, ctx) => () => { const el = $('#page'); el.innerHTML = page.render(ctx).s; page.bind(el, ctx); };

// ---------- debt payoff ----------
function readPlan(data) {
  try { return { strategy: 'avalanche', extra: 0, accounts: {}, others: [], ...JSON.parse(data.settings.debt_plan || '{}') }; } catch { return { strategy: 'avalanche', extra: 0, accounts: {}, others: [] }; }
}

// Every debt with its balance, APR and minimum. Connected cards fill in APR from the last interest charge
// and the minimum from the last payment, until you set your own.
export function debtList(data) {
  const plan = readPlan(data);
  const since = ymd(new Date(Date.now() - 45 * 864e5));
  const debts = data.accounts.filter((a) => !a.hidden && !a.business && (a.type === 'credit' || a.type === 'loan') && a.balance < 0).map((a) => {
    const txns = data.transactions.filter((t) => t.account_id === a.id);
    const interest = txns.find((t) => t.date >= since && t.amount < 0 && /interest/i.test(t.description) && Math.abs(t.amount) > 100);
    const payment = txns.find((t) => t.amount > 0 && /payment|thank you|autopay/i.test(t.description));
    const bal = Math.abs(a.balance);
    const estApr = interest ? Math.round((Math.abs(interest.amount) / bal) * 12 * 1000) / 10 : null;
    const saved = plan.accounts[a.id] || {};
    return {
      key: 'a' + a.id, accountId: a.id, name: a.name.replace(/\s*\(\d+\)\s*$/, ''), balance: bal, connected: true,
      apr: saved.apr ?? estApr ?? 24, aprGuess: saved.apr == null ? (estApr != null ? 'est.' : 'guess') : null, interest: interest ? Math.abs(interest.amount) : null,
      min: saved.min ?? (payment ? payment.amount : Math.max(2500, Math.round(bal * 0.02))), minGuess: saved.min == null,
    };
  });
  for (const o of plan.others) {
    if (o.balance > 0) debts.push({ key: 'o' + o.id, otherId: o.id, name: o.name, balance: o.balance, apr: o.apr ?? 0, min: o.min ?? 0, connected: false });
  }
  return { plan, debts };
}

// Month-by-month payoff. With rollover, a paid-off debt's minimum keeps going to the next one.
export function simulate(debts, { extra = 0, strategy = 'avalanche', rollover = true, startAt = 0 } = {}) {
  const ds = debts.map((d) => ({ ...d, bal: d.balance, paidOff: null, interestPaid: 0 }));
  const minSum = ds.reduce((s, d) => s + d.min, 0), budget = minSum + extra;
  const order = (a, b) => (strategy === 'snowball' ? a.bal - b.bal || b.apr - a.apr : b.apr - a.apr || a.bal - b.bal);
  const series = [[0, ds.reduce((s, d) => s + d.bal, 0)]];
  let month = 0, totalInterest = 0, stuck = false;
  while (ds.some((d) => d.bal > 0.5) && month < 600) {
    month++;
    for (const d of ds) if (d.bal > 0) { const i = d.bal * (d.apr / 100 / 12); d.bal += i; d.interestPaid += i; totalInterest += i; }
    let pot = rollover ? (month > startAt ? budget : minSum) : Infinity;
    // Minimums first.
    for (const d of ds) {
      if (d.bal <= 0) continue;
      const pay = Math.min(d.bal, d.min, pot);
      d.bal -= pay; if (rollover) pot -= pay;
    }
    // Then everything left goes to the target debt(s).
    if (rollover) {
      for (const d of ds.filter((x) => x.bal > 0).sort(order)) {
        if (pot <= 0) break;
        const pay = Math.min(d.bal, pot);
        d.bal -= pay; pot -= pay;
      }
    }
    for (const d of ds) if (d.bal <= 0.5 && d.paidOff == null) { d.bal = 0; d.paidOff = month; }
    series.push([month, Math.round(ds.reduce((s, d) => s + d.bal, 0))]);
    if (month === 24 && series[24][1] >= series[0][1]) { stuck = true; break; }
  }
  return { months: stuck ? null : month, totalInterest: Math.round(totalInterest), debts: ds, series, budget, stuck };
}

const monthLabel = (n, long) => {
  const m = addMonths(thisMonth(), n);
  return monthName(m, long ? { month: 'long', year: 'numeric' } : { month: 'short', year: '2-digit' });
};
const span = (n) => (n == null ? 'never' : n < 12 ? `${n} month${n === 1 ? '' : 's'}` : `${Math.floor(n / 12)} yr${Math.floor(n / 12) === 1 ? '' : 's'}${n % 12 ? ` ${n % 12} mo` : ''}`);

const debtState = { extra: null, strategy: null };
export const debt = {
  render(ctx) {
    const { plan, debts } = debtList(ctx.data);
    const extra = debtState.extra ?? plan.extra ?? 0;
    const strategy = debtState.strategy ?? plan.strategy ?? 'avalanche';
    const total = debts.reduce((s, d) => s + d.balance, 0);
    const base = simulate(debts, { rollover: false });
    const mine = simulate(debts, { extra, strategy });
    const savedInt = base.stuck ? null : base.totalInterest - mine.totalInterest;
    const savedMo = base.months && mine.months ? base.months - mine.months : null;
    const monthlyInt = debts.reduce((s, d) => s + d.balance * d.apr / 1200, 0);
    const mins = debts.reduce((s, d) => s + d.min, 0);
    const chase = [...debts].sort((a, b) => b.balance * b.apr - a.balance * a.apr)[0];
    return html`
    <div class="page-head">
      <div><h1>Debt payoff plan</h1><div class="sub">${debts.length ? `${money(total, { whole: true })} owed across ${debts.length} debt${debts.length === 1 ? '' : 's'} · about ${money(monthlyInt, { whole: true })}/month in interest` : 'No debts. Nice.'}</div></div>
      <div class="actions"><button class="btn" id="addDebt">${icon('plus', 16)} Add a debt</button></div>
    </div>

    ${debts.length ? html`
    <section class="debt-hero">
      <div>
        <div class="eyebrow">Debt-free</div>
        <div class="dh-big">${mine.months == null ? 'Not on this plan' : monthLabel(mine.months, true)}</div>
        <div class="dh-sub">${mine.months == null ? 'The payments don’t cover the interest. Add a bit more each month.' : html`${span(mine.months)} from now · ${money(mine.totalInterest, { whole: true })} in interest`}</div>
      </div>
      <div class="dh-compare">
        <div><span>Paying only the minimums</span><b>${base.months == null ? 'never' : monthLabel(base.months, true)}</b><small>${base.stuck ? 'balance never goes down' : `${money(base.totalInterest, { whole: true })} interest`}</small></div>
        <div class="win"><span>With ${money(extra, { whole: true })} extra a month</span><b>${!extra ? 'Slide below to see' : savedMo != null ? (savedMo > 0 ? `${span(savedMo)} sooner` : 'Same date') : base.months == null && mine.months != null ? 'Actually paid off' : '—'}</b><small>${savedInt != null && savedInt > 0 ? `saves ${money(savedInt, { whole: true })} in interest` : ' '}</small></div>
      </div>
    </section>

    <div class="grid g-main mt">
      <section class="card">
        <div class="card-head"><h2>Pay a little more, see the difference</h2><span class="meta">${money(mins, { whole: true })} minimums + extra = ${money(mins + extra, { whole: true })}/month</span></div>
        <div class="slider-row">
          <input type="range" id="extra" min="0" max="200000" step="2500" value="${extra}" aria-label="Extra per month">
          <div class="slider-val"><b id="extraVal">${money(extra, { whole: true })}</b> extra / month</div>
        </div>
        <div class="seg" style="margin:4px 0 14px">
          <button data-strat="avalanche" class="${strategy === 'avalanche' ? 'on' : ''}">Highest interest first</button>
          <button data-strat="snowball" class="${strategy === 'snowball' ? 'on' : ''}">Smallest balance first</button>
        </div>
        <div id="debtChart"></div>
        <div class="legend"><span><i style="background:#257de0"></i>Your plan</span><span><i class="dash"></i>Minimums only</span></div>
        <div style="margin-top:12px"><button class="btn primary small" id="savePlan">Save this plan</button> <span class="hint">Saves the extra amount and order so the plan is here next time.</span></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Where your payment goes</h2></div>
        ${chase ? html`<p class="insight">Of each <b>${money(chase.min, { whole: true })}</b> payment on <b>${chase.name}</b>, about <b>${money(chase.balance * chase.apr / 1200, { whole: true })}</b> is interest and only <b>${money(Math.max(0, chase.min - chase.balance * chase.apr / 1200), { whole: true })}</b> pays down the balance.</p>
          <div class="split-bar"><span class="int" style="width:${pct(chase.balance * chase.apr / 1200, chase.min)}%"></span><span class="prin"></span></div>
          <div class="legend"><span><i style="background:#f47230"></i>Interest</span><span><i style="background:#257de0"></i>Balance</span></div>` : html`<p class="hint">Add an APR to see how much of each payment is interest.</p>`}
        <p class="hint" style="margin-top:14px">Highest interest first saves the most money. Smallest balance first gets a card gone sooner, which can feel good. Either way, a paid-off debt’s payment rolls into the next one.</p>
      </section>
    </div>

    <section class="card mt">
      <div class="card-head"><h2>Your debts</h2><span class="meta">Click a number to change it. APR and minimum are best guesses until you set them.</span></div>
      <table class="tx debts">
        <thead><tr><th>Debt</th><th class="num">Balance</th><th class="num">APR</th><th class="num">Monthly payment</th><th class="num">Interest / month</th><th>Paid off</th><th></th></tr></thead>
        <tbody>${mine.debts.map((d) => html`<tr>
          <td><b>${d.name}</b>${d.connected ? html` <span class="pill">from bank</span>` : ''}</td>
          <td class="num">${d.connected ? money(d.balance) : html`<input class="cell-in" data-other="${d.otherId}" data-f="balance" value="${dollars(d.balance)}">`}</td>
          <td class="num"><input class="cell-in" data-debt="${d.key}" data-f="apr" value="${d.apr}" size="5">%${d.aprGuess ? html`<span class="guess" title="${d.aprGuess === 'est.' ? 'Estimated from last month’s interest charge' : 'A typical card rate. Put in yours.'}">${d.aprGuess}</span>` : ''}</td>
          <td class="num"><input class="cell-in" data-debt="${d.key}" data-f="min" value="${dollars(d.min)}">${d.minGuess ? html`<span class="guess" title="Your last payment">last</span>` : ''}</td>
          <td class="num">${money(d.balance * d.apr / 1200)}</td>
          <td>${d.paidOff ? monthLabel(d.paidOff) : html`<span class="neg">not on this plan</span>`}</td>
          <td>${d.connected ? '' : html`<button class="icon-btn" data-del-other="${d.otherId}" aria-label="Remove">${icon('x', 15)}</button>`}</td>
        </tr>`)}</tbody>
      </table>
      ${(() => { const have = debts.map((d) => d.name.toLowerCase()); const sugg = ctx.data.bills.filter((b) => b.active && /card|affirm|afterpay|loan|klarna|lowe/i.test(b.name) && !have.some((h) => h.includes(b.name.toLowerCase().split(' ')[0]))).map((b) => b.name.replace(/\s*\(.*\)$/, '')); return sugg.length ? html`<p class="hint" style="margin-top:12px">Your bills also include <b>${[...new Set(sugg)].join(', ')}</b>. Use <b>Add a debt</b> with their balances to include them in the plan.</p>` : ''; })()}
    </section>` : html`<section class="card"><p>No card or loan balances found. Use <b>Add a debt</b> for anything that isn’t connected.</p></section>`}`;
  },
  bind(el, ctx) {
    const { plan, debts } = debtList(ctx.data);
    const extra = debtState.extra ?? plan.extra ?? 0;
    const strategy = debtState.strategy ?? plan.strategy ?? 'avalanche';
    const re = rerender(debt, ctx);
    const chart = $('#debtChart', el);
    const draw = (x) => {
      if (!chart) return;
      const base = simulate(debts, { rollover: false });
      const mine = simulate(debts, { extra: x, strategy });
      const n = Math.min(Math.max(mine.months || 60, Math.min(base.months || 120, 120)), 120);
      const cut = (s) => s.filter((p) => p[0] <= n).map(([m, v]) => [m + 1, v]);
      lineChart(chart, {
        series: [{ name: 'Minimums only', color: '#9aa3ad', dashed: true, points: cut(base.series) }, { name: 'Your plan', color: '#257de0', fill: true, points: cut(mine.series) }],
        xMax: n + 1, xLabel: (i, long) => (i === 1 ? 'Now' : monthLabel(i - 1, long)), height: 240,
        xTicks: [...new Set([1, ...[1, 2, 3, 4].map((k) => Math.round(1 + (k * n) / 4))])],
      });
    };
    draw(extra);
    const slider = $('#extra', el);
    slider?.addEventListener('input', () => { $('#extraVal', el).textContent = money(Number(slider.value), { whole: true }); draw(Number(slider.value)); });
    slider?.addEventListener('change', () => { debtState.extra = Number(slider.value); re(); });
    $$('[data-strat]', el).forEach((b) => b.addEventListener('click', () => { debtState.strategy = b.dataset.strat; re(); }));
    const save = async (p, msg = 'Saved') => { await api('/api/settings', { method: 'PATCH', body: { debt_plan: p } }); toast(msg); await ctx.refresh(); };
    const toBody = (p) => ({
      strategy: p.strategy, extra: (p.extra || 0) / 100, start: p.start || null, months: p.months || null,
      accounts: Object.fromEntries(Object.entries(p.accounts).map(([k, v]) => [k, { apr: v.apr, min: v.min == null ? null : v.min / 100 }])),
      others: p.others.map((o) => ({ ...o, balance: o.balance / 100, min: o.min == null ? null : o.min / 100 })),
    });
    $('#savePlan', el)?.addEventListener('click', () => save(toBody({ ...plan, extra, strategy }), 'Plan saved').catch((e) => toast(e.message, true)));
    $$('input[data-debt]', el).forEach((inp) => inp.addEventListener('change', () => {
      const d = debts.find((x) => x.key === inp.dataset.debt);
      const v = parseFloat(inp.value.replace(/[$,%\s]/g, ''));
      if (!(v >= 0)) return toast('Enter a number', true);
      const p = readPlan(ctx.data);
      const f = inp.dataset.f;
      if (d.connected) {
        const cur = p.accounts[d.accountId] || {};
        p.accounts[d.accountId] = { apr: f === 'apr' ? v : cur.apr ?? d.apr, min: f === 'min' ? Math.round(v * 100) : cur.min ?? d.min };
      } else {
        const o = p.others.find((x) => x.id === d.otherId);
        if (f === 'apr') o.apr = v; else o.min = Math.round(v * 100);
      }
      save(toBody({ ...p, extra, strategy })).catch((e) => toast(e.message, true));
    }));
    $$('input[data-other]', el).forEach((inp) => inp.addEventListener('change', () => {
      const v = parseFloat(inp.value.replace(/[$,\s]/g, ''));
      if (!(v >= 0)) return toast('Enter a number', true);
      const p = readPlan(ctx.data);
      p.others.find((x) => x.id === inp.dataset.other).balance = Math.round(v * 100);
      save(toBody({ ...p, extra, strategy })).catch((e) => toast(e.message, true));
    }));
    $$('[data-del-other]', el).forEach((b) => b.addEventListener('click', () => {
      const p = readPlan(ctx.data);
      p.others = p.others.filter((x) => x.id !== b.dataset.delOther);
      save(toBody({ ...p, extra, strategy }), 'Removed').catch((e) => toast(e.message, true));
    }));
    $('#addDebt', el).addEventListener('click', () => openForm({
      title: 'Add a debt',
      intro: 'For cards and loans that aren’t connected to the bank (Lowe’s, Capital One, Affirm…).',
      fields: [
        { name: 'name', label: 'Name', required: true, placeholder: 'Lowe’s card' },
        { name: 'balance', label: 'Balance owed', type: 'money', required: true },
        { name: 'apr', label: 'APR (%)', placeholder: '26.99' },
        { name: 'min', label: 'Monthly payment', type: 'money', required: true },
      ],
      submitLabel: 'Add',
      onSubmit: async (v) => {
        const p = readPlan(ctx.data);
        const n = (s) => parseFloat(String(s || '').replace(/[$,%\s]/g, ''));
        p.others.push({ id: Math.random().toString(36).slice(2, 8), name: v.name, balance: Math.round(n(v.balance) * 100), apr: n(v.apr) || 0, min: Math.round(n(v.min) * 100) });
        await save(toBody({ ...p, extra, strategy }), 'Debt added');
      },
    }));
  },
};

// ---------- money calendar ----------
const calState = { month: null, day: null };

// Everything that happens on each day of a month: pay (actual or expected), bills, goal deposits, spending,
// plus a projected checking balance from today on.
export function calendarData(ctx, month) {
  const { data, calc } = ctx;
  const t = today();
  const days = new Map();
  const day = (d) => { if (!days.has(d)) days.set(d, { pay: [], bills: [], goals: [], spent: 0 }); return days.get(d); };
  // Pay that landed.
  for (const tx of calc.payTxns) if (tx.date.startsWith(month)) day(tx.date).pay.push({ amount: tx.amount, label: calc.isBonus(tx) ? 'Bonus' : (data.accounts.find((a) => a.id === tx.account_id)?.name || 'Pay').replace(/\s*\(\d+\)$/, ''), expected: false });
  // Pay still to come, from today through a few months out.
  const expected = [];
  let [m, w] = [thisMonth(), calc.currentHalf()];
  for (let i = 0; i < 12; i++) {
    for (const p of calc.incomeFor(m, w).pending) expected.push({ ...p, label: (p.account?.name || 'Pay').replace(/\s*\(\d+\)$/, '') });
    [m, w] = calc.nextHalf(m, w);
  }
  for (const p of expected) if (p.date.startsWith(month)) day(p.date).pay.push({ amount: p.amount, label: p.label, expected: true });
  // Bills.
  for (const b of data.bills.filter((x) => x.active)) {
    const d = calc.dueDate(b, month);
    const paid = calc.payment(b, month);
    day(d).bills.push({ bill: b, amount: paid ? paid.amount : b.amount, paid: !!paid, late: !paid && d < t });
  }
  // Goal deposits.
  for (const c of data.contributions || []) if (c.date.startsWith(month)) day(c.date).goals.push({ amount: c.amount, goal: data.goals.find((g) => g.id === c.goal_id) });
  // Everyday spending (not bills, not transfers).
  for (const tx of calc.counted) if (tx.date.startsWith(month) && tx.date <= t && tx.amount < 0 && calc.kindOf(tx) === 'expense' && !calc.isBillTxn(tx)) day(tx.date).spent -= tx.amount;

  // Projection: checking today, plus expected pay, minus unpaid bills, day by day to the end of this month.
  const proj = new Map();
  const end = `${month}-${String(daysIn(month)).padStart(2, '0')}`;
  if (end >= t) {
    let bal = calc.checking;
    let cur = t;
    // Bills already late count today.
    for (const mm of [addMonths(thisMonth(), -1), thisMonth()]) for (const b of data.bills.filter((x) => x.active)) {
      const d = calc.dueDate(b, mm);
      if (d < t && !calc.payment(b, mm)) bal -= b.amount;
    }
    while (cur <= end) {
      const mm = cur.slice(0, 7);
      for (const p of expected) if (p.date === cur) bal += p.amount;
      for (const b of data.bills.filter((x) => x.active)) if (calc.dueDate(b, mm) === cur && !calc.payment(b, mm)) bal -= b.amount;
      if (mm === month) proj.set(cur, bal);
      const n = parseDate(cur); n.setDate(n.getDate() + 1); cur = ymd(n);
    }
  }
  return { days, proj, expected };
}

export const calendar = {
  render(ctx) {
    const { data, calc } = ctx;
    const month = calState.month || thisMonth();
    const { days, proj } = calendarData(ctx, month);
    const t = today();
    const first = parseDate(month + '-01');
    const lead = first.getDay();
    const n = daysIn(month);
    const cushion = Number(data.settings.cushion || 0);
    const low = [...proj.entries()].filter(([, v]) => v < cushion);
    const totals = { pay: 0, bills: 0, spent: 0 };
    for (const d of days.values()) { totals.pay += d.pay.reduce((s, p) => s + p.amount, 0); totals.bills += d.bills.reduce((s, b) => s + b.amount, 0); totals.spent += d.spent; }
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(html`<div class="cal-cell empty"></div>`);
    for (let i = 1; i <= n; i++) {
      const d = `${month}-${String(i).padStart(2, '0')}`;
      const e = days.get(d) || { pay: [], bills: [], goals: [], spent: 0 };
      const p = proj.get(d);
      const half2 = i === calc.split;
      cells.push(html`<div class="cal-cell ${d === t ? 'today' : ''} ${d < t ? 'past' : ''} ${p != null && p < cushion ? 'low' : ''} ${half2 ? 'split' : ''}" data-day="${d}">
        <div class="cal-top"><span class="cal-num">${i}</span>${p != null ? html`<span class="cal-bal" title="Projected checking">${money(p, { whole: true })}</span>` : ''}</div>
        ${e.pay.map((x) => html`<div class="chip pay ${x.expected ? 'exp' : ''}" title="${x.expected ? 'Expected (usual amount)' : 'Arrived'}">+${money(x.amount, { whole: true })} ${x.label}</div>`)}
        ${e.bills.slice(0, 4).map((b) => html`<div class="chip bill ${b.paid ? 'paid' : ''} ${b.late ? 'late' : ''}" data-bill-chip="${b.bill.id}">${b.paid ? '✓ ' : ''}${b.bill.name} ${money(b.amount, { whole: true })}</div>`)}
        ${e.bills.length > 4 ? html`<div class="chip more">+${e.bills.length - 4} more</div>` : ''}
        ${e.goals.map((g) => html`<div class="chip goal">${g.goal?.icon || '🎯'} ${money(g.amount, { whole: true })}</div>`)}
        ${e.spent ? html`<div class="cal-spent">spent ${money(e.spent, { whole: true })}</div>` : ''}
      </div>`);
    }
    // Coming up: next 21 days.
    const upcoming = [];
    for (const mm of [addMonths(thisMonth(), -1), thisMonth()]) for (const b of data.bills.filter((x) => x.active)) {
      const d = calc.dueDate(b, mm);
      if (d < t && !calc.payment(b, mm)) upcoming.push({ d, kind: 'bill late', text: `${b.name} (late)`, amount: -b.amount });
    }
    const cache = { [month]: { days, proj } };
    for (let k = 0; k < 21; k++) {
      const dd = parseDate(t); dd.setDate(dd.getDate() + k); const ds = ymd(dd);
      const cd = cache[ds.slice(0, 7)] ||= calendarData(ctx, ds.slice(0, 7));
      const e = cd.days.get(ds);
      if (e) {
        for (const p of e.pay) if (p.expected || ds === t) upcoming.push({ d: ds, kind: 'pay', text: p.label + (p.expected ? ' (expected)' : ''), amount: p.amount });
        for (const b of e.bills) if (!b.paid) upcoming.push({ d: ds, kind: 'bill', text: b.bill.name, amount: -b.amount });
      }
    }
    return html`
    <div class="page-head">
      <div><h1>Money calendar</h1><div class="sub">Paydays, bills and goal deposits by day, with your checking balance projected ahead.</div></div>
      <div class="actions month-switch">
        <button class="icon-btn" id="calPrev" aria-label="Previous month">${icon('left')}</button>
        <b>${monthName(month)}</b>
        <button class="icon-btn" id="calNext" aria-label="Next month">${icon('right')}</button>
        ${month !== thisMonth() ? html`<button class="btn small" id="calToday">Today</button>` : ''}
      </div>
    </div>
    <div class="grid g-4">
      <section class="card stat"><div class="label">Pay ${month >= thisMonth() ? '(incl. expected)' : ''}</div><div class="value" style="color:var(--good-text)">${money(totals.pay, { whole: true })}</div></section>
      <section class="card stat"><div class="label">Bills</div><div class="value">${money(totals.bills, { whole: true })}</div></section>
      <section class="card stat"><div class="label">Everyday spending so far</div><div class="value">${money(totals.spent, { whole: true })}</div></section>
      <section class="card stat"><div class="label">Lowest projected checking</div><div class="value" style="color:${low.length ? '#b42d2e' : 'inherit'}">${proj.size ? money(Math.min(...proj.values()), { whole: true }) : '—'}</div><div class="foot">${proj.size ? (low.length ? `Tight on ${shortDate(low[0][0])}` : 'Never dips below your cushion') : 'Only for this month and later'}</div></section>
    </div>
    <div class="cal-wrap mt">
      <section class="card cal">
        <div class="cal-head">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => html`<div>${d}</div>`)}</div>
        <div class="cal-grid">${cells}</div>
        <div class="legend" style="margin-top:12px"><span><i class="sq" style="background:#e3f4e5"></i>Pay</span><span><i class="sq" style="background:#e3f4e5;outline:1px dashed #2f7a3d"></i>Expected pay</span><span><i class="sq" style="background:#f0ede5"></i>Bill</span><span><i class="sq" style="background:#fbe5e5"></i>Late</span><span><i class="sq" style="background:#fdf1d6"></i>Goal deposit</span><span>Top right: projected checking (bills and paychecks only, not everyday spending)</span></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Next 3 weeks</h2></div>
        ${upcoming.length ? html`<ul class="upc">${upcoming.map((u) => html`<li class="${u.kind}"><span class="upc-d">${shortDate(u.d)}</span><span class="upc-t">${u.text}</span><b>${u.amount > 0 ? '+' : '−'}${money(Math.abs(u.amount), { whole: true })}</b></li>`)}</ul>` : html`<p class="hint">Nothing due.</p>`}
      </section>
    </div>`;
  },
  bind(el, ctx) {
    const re = rerender(calendar, ctx);
    const cur = calState.month || thisMonth();
    $('#calPrev', el).addEventListener('click', () => { calState.month = addMonths(cur, -1); re(); });
    $('#calNext', el).addEventListener('click', () => { calState.month = addMonths(cur, 1); re(); });
    $('#calToday', el)?.addEventListener('click', () => { calState.month = null; re(); });
    $$('[data-bill-chip]', el).forEach((c) => c.addEventListener('click', () => ctx.go('bills')));
  },
};

// ---------- subscription check-up ----------
const NOT_SUBS = /debt|housing|mortgage|transfer|dining|gas|grocer|snack|insurance|paycheck|income|giving|gift/i;
const subKey = (desc) => desc.toLowerCase().replace(/[0-9#*]+/g, ' ').replace(/\s+(c|ca|mo|wa|on|ny|tx)$/i, '').replace(/\s+/g, ' ').trim().slice(0, 60);

// Recurring charges that look like subscriptions: anything in Subscriptions, plus same-price charges
// in at least two months (under $100) outside everyday and bill categories.
export function findSubscriptions(ctx) {
  const { data, calc } = ctx;
  const since = ymd(new Date(Date.now() - 130 * 864e5));
  const groups = new Map();
  for (const t of calc.counted) {
    if (t.amount >= 0 || t.date < since || calc.kindOf(t) !== 'expense') continue;
    const k = subKey(t.description);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const review = (() => { try { return JSON.parse(data.settings.sub_review || '{}'); } catch { return {}; } })();
  const subs = [];
  for (const [key, txns] of groups) {
    txns.sort((a, b) => b.date.localeCompare(a.date));
    const cat = calc.catById.get(txns[0].category_id);
    const amts = txns.map((t) => -t.amount);
    const months = new Set(txns.map((t) => t.date.slice(0, 7))).size;
    const avg = amts.reduce((s, a) => s + a, 0) / amts.length;
    const steady = Math.max(...amts) - Math.min(...amts) <= avg * 0.1;
    const isSubCat = cat && /subscription/i.test(cat.name);
    if (!(isSubCat || (months >= 2 && steady && avg <= 10000 && !(cat && NOT_SUBS.test(cat.name))))) continue;
    const latest = amts[0], prev = amts.find((a, i) => i > 0 && Math.abs(a - latest) > 1);
    const last = txns[0].date;
    const daysSince = Math.round((parseDate(today()) - parseDate(last)) / 864e5);
    const bill = data.bills.find((b) => b.match_text && txns[0].description.toLowerCase().includes(b.match_text.toLowerCase()));
    subs.push({
      key, name: txns[0].description.replace(/\s+[A-Z][a-z]+ [A-Z]{2} C$/, '').replace(/\s+(Stockholm Ab C|San Francisco Ca C|Bellingham Wa C|Oakville on C)$/i, ''),
      latest, prev: prev && txns.findIndex((t) => -t.amount === prev) > 0 ? prev : null, count: txns.length, months, last, daysSince,
      stopped: daysSince > 45, cat, bill, decision: review[key] || null,
      next: ymd(new Date(parseDate(last).getTime() + 30 * 864e5)),
    });
  }
  return { subs: subs.sort((a, b) => a.stopped - b.stopped || b.latest - a.latest), review };
}

export const subscriptions = {
  render(ctx) {
    const { subs } = findSubscriptions(ctx);
    const active = subs.filter((s) => !s.stopped && s.decision !== 'cancelled');
    const monthly = active.reduce((s, x) => s + x.latest, 0);
    const marked = active.filter((s) => s.decision === 'cancel');
    const ups = active.filter((s) => s.prev && s.latest > s.prev);
    const row = (s) => html`<tr class="${s.decision === 'cancel' ? 'marked' : ''} ${s.stopped || s.decision === 'cancelled' ? 'muted' : ''}">
      <td><b>${s.name}</b>${s.cat ? html`<div class="sub-cat">${s.cat.icon} ${s.cat.name}${s.bill ? ' · tracked as a bill' : ''}</div>` : ''}</td>
      <td class="num">${money(s.latest)}${s.prev ? html`<div class="${s.latest > s.prev ? 'up' : 'down'}">${s.latest > s.prev ? '▲' : '▼'} was ${money(s.prev)}</div>` : ''}</td>
      <td class="num">${money(s.latest * 12, { whole: true })}</td>
      <td>${shortDate(s.last)}<div class="sub-cat">${s.stopped ? 'No charge in ' + s.daysSince + ' days' : s.decision === 'cancelled' ? 'Cancelled' : 'Next about ' + shortDate(s.next)}</div></td>
      <td class="sub-act">${s.stopped || s.decision === 'cancelled' ? (s.decision === 'cancelled' ? html`<button class="btn small ghost" data-sub="${s.key}" data-dec="">Undo</button>` : html`<span class="hint">Looks stopped</span>`) : html`
        <button class="btn small ${s.decision === 'keep' ? 'on' : ''}" data-sub="${s.key}" data-dec="${s.decision === 'keep' ? '' : 'keep'}">Keep</button>
        <button class="btn small ${s.decision === 'cancel' ? 'danger' : ''}" data-sub="${s.key}" data-dec="${s.decision === 'cancel' ? '' : 'cancel'}">${s.decision === 'cancel' ? 'Marked to cancel' : 'Cancel it'}</button>
        ${s.decision === 'cancel' ? html`<button class="btn small gold" data-sub="${s.key}" data-dec="cancelled" ${s.bill ? html`data-bill-off="${s.bill.id}"` : ''}>Done, I cancelled</button>` : ''}`}</td>
    </tr>`;
    return html`
    <div class="page-head">
      <div><h1>Subscription check-up</h1><div class="sub">Every recurring charge we can find in the last four months. Decide what stays.</div></div>
    </div>
    <div class="grid g-4">
      <section class="card stat"><div class="label">Subscriptions</div><div class="value">${active.length}</div><div class="foot">still charging</div></section>
      <section class="card stat"><div class="label">Per month</div><div class="value">${money(monthly, { whole: true })}</div></section>
      <section class="card stat"><div class="label">Per year</div><div class="value">${money(monthly * 12, { whole: true })}</div></section>
      <section class="card stat ${marked.length ? 'stat-hero' : ''}"><div class="label">Marked to cancel</div><div class="value" style="color:var(--good-text)">${money(marked.reduce((s, x) => s + x.latest, 0) * 12, { whole: true })}/yr</div><div class="foot">${marked.length ? marked.map((m) => m.name).join(', ') : 'Nothing marked yet'}</div></section>
    </div>
    ${ups.length ? html`<div class="nudge mt">📈 <span><b>Price went up:</b> ${ups.map((u) => `${u.name} (${money(u.prev)} → ${money(u.latest)})`).join(', ')}</span></div>` : ''}
    <section class="card mt">
      <table class="tx subs">
        <thead><tr><th>Subscription</th><th class="num">Price</th><th class="num">Per year</th><th>Last charged</th><th></th></tr></thead>
        <tbody>${subs.map(row)}</tbody>
      </table>
      <p class="hint" style="margin-top:12px">“Done, I cancelled” moves it to the bottom${''} and pauses its bill if it has one, so it stops counting against Safe to spend.</p>
    </section>`;
  },
  bind(el, ctx) {
    $$('[data-sub]', el).forEach((b) => b.addEventListener('click', async () => {
      const { review } = findSubscriptions(ctx);
      const next = { ...review };
      if (b.dataset.dec) next[b.dataset.sub] = b.dataset.dec; else delete next[b.dataset.sub];
      try {
        await api('/api/settings', { method: 'PATCH', body: { sub_review: next } });
        if (b.dataset.billOff) await api(`/api/bills/${b.dataset.billOff}`, { method: 'PATCH', body: { active: false } });
        toast(b.dataset.dec === 'cancelled' ? (b.dataset.billOff ? 'Nice. Bill paused too.' : 'Nice, one less charge.') : 'Saved');
        await ctx.refresh();
      } catch (e) { toast(e.message, true); }
    }));
  },
};

// ---------- monthly report (printable) ----------
const reportState = { month: null };
export const report = {
  render(ctx) {
    const { data, calc } = ctx;
    const month = reportState.month || defaultReportMonth();
    const r = reportData(data, calc, month);
    const { prev, isPast, income, spent, prevSpent, toGoals, cats, bills, paid, interest, big, biz, notes, names } = r;
    const maxCat = cats[0]?.v || 1;
    return html`
    <div class="page-head no-print">
      <div><h1>Monthly report</h1><div class="sub">A one-page summary for your money check-in. Print it or save it as a PDF.</div></div>
      <div class="actions month-switch">
        <button class="icon-btn" id="rPrev" aria-label="Previous month">${icon('left')}</button>
        <b>${monthName(month)}</b>
        <button class="icon-btn" id="rNext" aria-label="Next month" ${month >= thisMonth() ? raw('disabled') : ''}>${icon('right')}</button>
        <button class="btn primary" id="rPrint">Print / Save PDF</button>
      </div>
    </div>
    <article class="report">
      <header class="r-head">
        <svg class="crest" width="58" height="67" viewBox="0 0 100 116" aria-hidden="true"><use href="#crest"/></svg>
        <div><div class="r-house">${r.house}</div><div class="r-kicker">Household ledger · Monthly report</div></div>
        <div class="r-month"><div>${monthName(month, { month: 'long' })}</div><small>${month.slice(0, 4)}${!isPast ? ' · so far' : ''}</small></div>
      </header>

      <section class="r-kpis">
        <div><span>Income</span><b class="pos">${money(income, { whole: true })}</b></div>
        <div><span>Spent</span><b>${money(spent, { whole: true })}</b><small>${prevSpent ? `${spent > prevSpent ? '▲' : '▼'} ${money(Math.abs(spent - prevSpent), { whole: true })} vs ${monthName(prev, { month: 'short' })}` : ''}</small></div>
        <div><span>To goals</span><b>${money(toGoals, { whole: true })}</b></div>
        <div><span>Left over</span><b class="${income - spent >= 0 ? 'pos' : 'neg'}">${money(income - spent, { whole: true })}</b></div>
      </section>

      <div class="r-cols">
        <section>
          <h3>Where it went</h3>
          <table class="r-table">
            <thead><tr><th>Category</th><th class="num">Spent</th><th class="num">Budget</th><th class="num">vs ${monthName(prev, { month: 'short' })}</th></tr></thead>
            <tbody>${cats.slice(0, 12).map((x) => html`<tr>
              <td><div class="r-bar" style="--w:${(x.v / maxCat) * 100}%"></div>${x.label}</td>
              <td class="num"><b>${money(x.v, { whole: true })}</b></td>
              <td class="num ${x.budget && x.v > x.budget ? 'neg' : ''}">${x.budget ? money(x.budget, { whole: true }) : '—'}</td>
              <td class="num ${x.v > x.last ? 'up' : 'down'}">${!x.last ? 'new' : Math.abs(x.v - x.last) < 100 ? 'same' : `${x.v > x.last ? '+' : '−'}${money(Math.abs(x.v - x.last), { whole: true })}`}</td>
            </tr>`)}</tbody>
          </table>
        </section>
        <section>
          <h3>Worth talking about</h3>
          ${notes.length ? html`<ul class="r-notes">${notes.map((n) => html`<li>${n}</li>`)}</ul>` : html`<p class="hint">A quiet month.</p>`}
          <h3>Bills</h3>
          <p class="r-line"><b>${paid.length}</b> of ${bills.length} paid · ${money(r.paidTotal, { whole: true })}</p>
          <h3>Goals</h3>
          ${data.goals.map((g) => html`<div class="r-goal"><span>${g.icon} ${g.name}</span><span>${money(g.saved, { whole: true })} / ${money(g.target, { whole: true })}</span><div class="r-prog"><i style="width:${Math.min(100, (g.saved / g.target) * 100)}%"></i></div></div>`)}
          <h3>Debt</h3>
          <p class="r-line">${money(r.debt, { whole: true })} owed today${interest ? html` · <span class="neg">${money(interest, { whole: true })} interest this month</span>` : ''}</p>
          ${biz.txns.length ? html`<h3>🐾 ${r.business}</h3>
            <p class="r-line">Income ${money(biz.income, { whole: true })} · expenses ${money(biz.expenses, { whole: true })} · <b class="${biz.profit >= 0 ? 'pos' : 'neg'}">profit ${money(biz.profit, { whole: true })}</b></p>` : ''}
        </section>
      </div>

      <section>
        <h3>Biggest purchases</h3>
        <table class="r-table">${big.map((t) => html`<tr><td class="r-date">${shortDate(t.date)}</td><td>${t.description}</td><td>${t.catName}</td><td class="num"><b>${money(-t.amount)}</b></td></tr>`)}</table>
      </section>

      <footer class="r-foot"><span>Prepared for ${names}</span><span>The Wiebes · Household Ledger</span><span>${shortDate(today())}</span></footer>
    </article>`;
  },
  bind(el, ctx) {
    const re = rerender(report, ctx);
    const cur = reportState.month || defaultReportMonth();
    $('#rPrev', el).addEventListener('click', () => { reportState.month = addMonths(cur, -1); re(); });
    $('#rNext', el).addEventListener('click', () => { reportState.month = addMonths(cur, 1); re(); });
    $('#rPrint', el).addEventListener('click', () => window.print());
  },
};

// ---------- debt-free target (dashboard card) ----------
// The monthly payment (all debts together) that clears everything in `months`, using the saved strategy.
export function debtTarget(data) {
  const { plan, debts } = debtList(data);
  const months = plan.months || 18;
  // Payments before plan.start (e.g. '2027-03') stay at the minimums; the extra starts that month.
  const [y0, m0] = thisMonth().split('-').map(Number);
  const [y1, m1] = (plan.start || thisMonth()).split('-').map(Number);
  const startAt = Math.max(0, (y1 - y0) * 12 + (m1 - m0) - 1);
  if (!debts.length) return null;
  const total = debts.reduce((s, d) => s + d.balance, 0);
  const minSum = debts.reduce((s, d) => s + d.min, 0);
  const strategy = plan.strategy || 'avalanche';
  const fits = (extra) => { const r = simulate(debts, { extra, strategy, startAt }); return r.months != null && r.months <= months; };
  let lo = 0, hi = total + 10000;
  if (fits(0)) hi = 0;
  while (hi - lo > 100) { const mid = Math.floor((lo + hi) / 2); if (fits(mid)) hi = mid; else lo = mid; }
  const extra = Math.ceil(hi / 500) * 500; // round up to $5
  const target = simulate(debts, { extra, strategy, startAt });
  const now = simulate(debts, { extra: plan.extra || 0, strategy });
  // Paid toward the cards so far this month (payments showing on the card accounts).
  const ids = new Set(debts.map((d) => d.accountId).filter(Boolean));
  const m = thisMonth();
  const paid = data.transactions.filter((t) => ids.has(t.account_id) && t.amount > 0 && t.date.startsWith(m) && /payment|thank you|autopay/i.test(t.description)).reduce((s, t) => s + t.amount, 0);
  return {
    debts, total, minSum, extra, monthly: minSum + extra, months, target, now, startAt,
    startName: startAt ? monthName(plan.start, { month: 'long' }) : null,
    thisMonthTarget: startAt ? minSum : minSum + extra,
    by: monthName(addMonths(thisMonth(), months), { month: 'long', year: 'numeric' }),
    saved: now.months == null ? null : now.totalInterest - target.totalInterest, paid,
    nowBy: now.months == null ? null : monthName(addMonths(thisMonth(), now.months), { month: 'short', year: 'numeric' }),
  };
}

export function debtCard(data, { compact = false } = {}) {
  const d = debtTarget(data);
  if (!d) return '';
  const pct = Math.min(100, Math.round((d.paid / d.thisMonthTarget) * 100));
  return html`<a class="card debt-card ${compact ? 'm-card' : ''}" href="#/debt">
    <div class="dc-top">
      <div>
        <div class="dc-kicker">💳 Debt-free by ${d.by}</div>
        <div class="dc-big">${money(d.monthly, { whole: true })}<span>/month${d.startName ? ` from ${d.startName}` : ''}</span></div>
        ${d.startName ? html`<div class="dc-sub">Until then, just the ${money(d.minSum, { whole: true })} minimum</div>` : ''}
        <div class="dc-sub">toward ${money(d.total, { whole: true })} owed${d.debts.length > 1 ? ` on ${d.debts.length} debts` : ` on ${d.debts[0].name}`}</div>
      </div>
      <div class="dc-side">
        <div><span>Interest over ${d.months} mo</span><b>${money(d.target.totalInterest, { whole: true })}</b></div>
        <div><span>At the minimum</span><b>${d.nowBy ? `done ${d.nowBy}` : 'never paid off'}</b></div>
        ${d.saved > 0 ? html`<div><span>Saves you</span><b class="pos">${money(d.saved, { whole: true })}</b></div>` : ''}
      </div>
    </div>
    <div class="dc-prog"><div class="progress ${pct >= 100 ? 'good' : ''}"><span style="width:${pct}%"></span></div>
      <span>${money(d.paid, { whole: true })} paid this month${pct >= 100 ? ' ✓' : ` · ${money(Math.max(0, d.thisMonthTarget - d.paid), { whole: true })} to go`}</span></div>
  </a>`;
}
