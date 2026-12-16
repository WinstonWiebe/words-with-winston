// Planning pages for the laptop: debt payoff and the money calendar.
import { html, raw, icon, $, $$, api, toast, money, dollars, openForm, today, thisMonth, addMonths, daysIn, monthName, shortDate, parseDate, ymd } from './lib.js';
import { lineChart } from './charts.js';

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
export function simulate(debts, { extra = 0, strategy = 'avalanche', rollover = true } = {}) {
  const ds = debts.map((d) => ({ ...d, bal: d.balance, paidOff: null, interestPaid: 0 }));
  const budget = ds.reduce((s, d) => s + d.min, 0) + extra;
  const order = (a, b) => (strategy === 'snowball' ? a.bal - b.bal || b.apr - a.apr : b.apr - a.apr || a.bal - b.bal);
  const series = [[0, ds.reduce((s, d) => s + d.bal, 0)]];
  let month = 0, totalInterest = 0, stuck = false;
  while (ds.some((d) => d.bal > 0.5) && month < 600) {
    month++;
    for (const d of ds) if (d.bal > 0) { const i = d.bal * (d.apr / 100 / 12); d.bal += i; d.interestPaid += i; totalInterest += i; }
    let pot = rollover ? budget : Infinity;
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
      strategy: p.strategy, extra: (p.extra || 0) / 100,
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
