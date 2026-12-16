// Payday transfers: where each paycheck's money should go, as a checklist.
// Pay lands in Bills (Winston) and General Savings (Caroline). From there:
//   bills for this half stay in (or go to) the Bills account, the mortgage share goes to the Mortgage fund,
//   goal money goes to each goal's savings account, and Safe to spend (+ groceries & gas) goes to Spending.
// A line checks itself off when the bank shows the money arriving in its account.
import { html, raw, $, $$, api, toast, money, today, thisMonth } from './lib.js';

const last4 = (a) => (a?.name.match(/\((\d{4})\)/) || [])[1] || '';
const short = (a) => (a ? a.name.replace(/\s*\(\d{4}\)\s*$/, '') : '—');

export function readTransferPlan(data) {
  let p = {};
  try { p = JSON.parse(data.settings.transfer_plan || '{}'); } catch { /* ignore */ }
  const accts = data.accounts.filter((a) => !a.hidden && a.type !== 'credit' && !a.business);
  const guess = (re) => accts.find((a) => re.test(a.name))?.id ?? null;
  const has = (id) => accts.some((a) => a.id === id);
  return {
    bills: has(p.bills) ? p.bills : guess(/bill/i),
    spending: has(p.spending) ? p.spending : guess(/spend/i),
    savings: has(p.savings) ? p.savings : guess(/saving/i),
    mortgage: has(p.mortgage) ? p.mortgage : guess(/mortgage/i),
    essentials: p.essentials !== false,
    goals: p.goals || {},
    setUp: !!data.settings.transfer_plan,
  };
}
const readDone = (data) => { try { return JSON.parse(data.settings.transfer_done || '{}'); } catch { return {}; } };

export function transferPlan(data, calc) {
  const plan = readTransferPlan(data);
  const month = thisMonth(), which = calc.currentHalf();
  const [a, z] = calc.halfRange(month, which);
  const key = `${month}-${which}`;
  const byId = new Map(data.accounts.map((x) => [x.id, x]));
  const l = calc.leftToSpend(month, which);
  const isMortgage = (b) => /mortgage/i.test(b.name) || calc.catById.get(b.category_id)?.name === 'Housing';
  const halfBills = data.bills.filter((b) => b.active && calc.half(b) === which);
  const amt = (b) => calc.payment(b, month)?.amount ?? b.amount;
  const mortgage = plan.mortgage ? halfBills.filter(isMortgage).reduce((x, b) => x + amt(b), 0) : 0;
  const otherBills = l.bills - mortgage;
  const allow = l.essentials.reduce((x, e) => x + e.allow, 0);
  const fun = l.income - l.bills - l.save - l.reserved; // Safe to spend before anything was spent
  // Everyday spending already paid this half from other accounts (the Bills debit card, say) has used up
  // part of that money, so only the rest still needs to go to the Spending account.
  const essentialIds = new Set(l.essentials.map((e) => e.cat.id));
  const savingsIds = new Set(data.accounts.filter((x) => x.type === 'savings').map((x) => x.id));
  const elsewhere = -calc.counted.filter((t) => t.date >= a && t.date <= z && t.amount < 0 && calc.isSpend(t) && !calc.isBillTxn(t)
    && t.account_id !== plan.spending && !savingsIds.has(t.account_id) && (plan.essentials || !essentialIds.has(t.category_id)))
    .reduce((x, t) => x + t.amount, 0);
  const spending = Math.max(0, fun + (plan.essentials ? allow : 0) - elsewhere);

  // Where the money needs to end up.
  const dests = [];
  if (otherBills > 0) dests.push({ key: 'bills', kind: 'bills', to: plan.bills, amount: otherBills, label: 'Bills for this paycheck' });
  if (mortgage > 0) dests.push({ key: 'mortgage', kind: 'mortgage', to: plan.mortgage, amount: mortgage, label: 'Mortgage share' });
  for (const g of l.goals) {
    const to = plan.goals[g.goal.id] || plan.savings;
    if (g.reserve > 0) dests.push({ key: `goal${g.goal.id}`, kind: 'goal', goal: g, to, amount: g.reserve, label: `${g.goal.icon} ${g.goal.name}` });
    else if (g.perCheck > 0) dests.push({ key: `goal${g.goal.id}`, kind: 'goal', goal: g, to, amount: g.perCheck, optional: true, label: `${g.goal.icon} ${g.goal.name}` });
  }
  if (spending > 0) dests.push({ key: 'spending', kind: 'spending', to: plan.spending, amount: spending,
    label: plan.essentials && allow ? 'Safe to spend + groceries & gas' : 'Safe to spend' });

  // Where the money is coming from: this half's pay, by account.
  const srcs = [...calc.incomeByAccount(month, which)].map(([id, r]) => ({ id, ready: r.received + r.bonus, later: r.expected, firstDate: r.firstDate }));
  const draw = (src, want) => {
    const fromReady = Math.min(src.ready, want); src.ready -= fromReady;
    const fromLater = Math.min(src.later, want - fromReady); src.later -= fromLater;
    return { fromReady, fromLater, total: fromReady + fromLater };
  };
  const lines = [];
  const add = (d, from, got) => {
    if (got.total <= 0) return;
    const ex = lines.find((x) => x.key === d.key && x.from === from);
    if (ex) { ex.amount += got.total; ex.later += got.fromLater; return; }
    lines.push({ ...d, from, amount: got.total, later: got.fromLater, stays: !!d.to && from === d.to });
  };
  // Money that's already in the right account stays put; the rest is moved from the biggest pile first.
  // Optional goal suggestions are only shown, never taken out of the plan.
  for (const d of dests) {
    d.need = d.optional ? 0 : d.amount;
    const same = srcs.find((s) => s.id === d.to);
    if (same && d.need) { const got = draw(same, d.need); d.need -= got.total; add(d, d.to, got); }
  }
  for (const d of dests) {
    while (d.need > 0) {
      const s = srcs.filter((x) => x.ready + x.later > 0).sort((x, y) => (y.ready - x.ready) || (y.later - x.later))[0];
      if (!s) break;
      const got = draw(s, d.need); d.need -= got.total; add(d, s.id, got);
    }
    if (d.optional) lines.push({ ...d, from: null, later: 0, stays: false });
    else if (d.need > 0) lines.push({ ...d, from: null, amount: d.need, later: 0, short: true });
  }

  // What the bank shows arriving in each account since payday (transfers only).
  const payday = srcs.map((s) => s.firstDate).filter(Boolean).sort()[0] || a;
  const start = payday < a ? payday : a;
  const isTransfer = (t) => calc.catById.get(t.category_id)?.kind === 'transfer';
  const arrived = new Map();
  for (const t of data.transactions) if (t.amount > 0 && t.date >= start && t.date <= z && isTransfer(t)) arrived.set(t.account_id, (arrived.get(t.account_id) || 0) + t.amount);
  const done = readDone(data)[key] || {};
  const moves = lines.filter((x) => !x.stays && x.from && !x.optional);
  const plannedInto = new Map();
  for (const x of moves) plannedInto.set(x.to, (plannedInto.get(x.to) || 0) + x.amount);
  for (const x of lines) {
    x.id = `${x.key}:${x.from ?? 'none'}`;
    x.fromAcct = byId.get(x.from); x.toAcct = byId.get(x.to);
    x.arrivedTo = arrived.get(x.to) || 0;
    x.bank = !x.stays && !!x.from && !!x.to && x.arrivedTo >= (plannedInto.get(x.to) || 0) - 100;
    x.goalLogged = x.kind === 'goal' && x.goal.contributed >= x.amount - 100;
    x.waiting = x.stays && x.later > 0;
    x.ticked = !!x.toAcct && (!!done[x.id] || (x.stays && !x.waiting) || x.bank || (x.kind === 'goal' && !x.optional && x.goalLogged));
  }
  const todo = lines.filter((x) => !x.stays && !x.optional && !x.short && x.toAcct);
  return {
    key, month, which, range: [a, z], lines, plan, todo, doneCount: todo.filter((x) => x.ticked).length,
    pending: l.pending, fun, allow, spending, elsewhere,
  };
}

// ---------- page ----------
export const transfers = {
  render(ctx) {
    const { data, calc } = ctx;
    const t = transferPlan(data, calc);
    const { plan } = t;
    const accts = data.accounts.filter((a) => !a.hidden && a.type !== 'credit' && !a.business);
    const missing = !plan.spending || !plan.savings || !plan.bills;
    const row = (x) => html`
      <li class="tr-line ${x.ticked ? 'done' : ''} ${x.stays ? 'stays' : ''} ${x.optional ? 'optional' : ''}">
        ${x.stays || x.optional || x.short || !x.toAcct ? html`<span class="tr-box static">${x.waiting ? '…' : x.stays ? '✓' : x.optional ? '+' : '!'}</span>`
          : html`<button class="tr-box" data-tick="${x.id}" aria-label="${x.ticked ? 'Mark not done' : 'Mark done'}">${x.ticked ? '✓' : ''}</button>`}
        <div class="tr-main">
          <div class="tr-what">${x.label}</div>
          <div class="tr-route">${x.stays ? html`Stays in <b>${short(x.toAcct)}</b>`
            : x.optional ? html`Suggested · <b>${short(x.toAcct)}</b> · adding it lowers Safe to spend`
            : x.short ? html`Not enough pay this half to cover this`
            : html`<b>${short(x.fromAcct)}</b> <span class="arrow">→</span> <b>${short(x.toAcct)}</b>`}</div>
          ${x.waiting ? html`<div class="tr-note">Lands here with the paycheck that hasn't arrived yet. Nothing to move.</div>`
            : x.later > 0 && !x.ticked ? html`<div class="tr-note">${money(x.later)} of this is waiting on a paycheck that hasn't landed yet.</div>` : ''}
          ${x.kind === 'spending' && t.elsewhere > 0 ? html`<div class="tr-note">Already lowered by ${money(t.elsewhere)} spent from other accounts this paycheck.</div>` : ''}
          ${!x.toAcct && !x.optional && !x.short ? html`<div class="tr-note">Pick an account for this below.</div>` : ''}
          ${!x.ticked && !x.stays && x.from && x.arrivedTo > 0 ? html`<div class="tr-note">${money(x.arrivedTo)} has arrived in ${short(x.toAcct)} so far.</div>` : ''}
          ${x.bank && !x.stays ? html`<div class="tr-note good">Seen at the bank ✓</div>` : ''}
          ${x.kind === 'goal' && !x.optional && x.bank && !x.goalLogged ? html`<button class="btn small" data-log="${x.goal.goal.id}" data-amt="${x.amount - x.goal.contributed}">Log ${money(x.amount - x.goal.contributed)} to the goal</button>` : ''}
          ${x.optional ? html`<button class="btn small" data-log="${x.goal.goal.id}" data-amt="${x.amount}">I moved it · log ${money(x.amount)}</button>` : ''}
        </div>
        <div class="tr-amt">${money(x.amount)}</div>
      </li>`;
    const sel = (name, val, label, hint) => html`<label class="field">${label}
      <select name="${name}"><option value="">—</option>${accts.map((a) => html`<option value="${a.id}" ${a.id === val ? raw('selected') : ''}>${a.name}</option>`)}</select>${hint ? html`<small class="hint">${hint}</small>` : ''}</label>`;
    return html`
    <div class="page-head">
      <div><h1>Payday transfers</h1><div class="sub">${calc.halfLabel ? calc.halfLabel(t.month, t.which) : ''} · where this paycheck's money goes</div></div>
      <div class="actions"><span class="tr-count"><b>${t.doneCount}</b> of ${t.todo.length} done</span></div>
    </div>
    ${missing ? html`<div class="card warn-card">Pick which account is which so the checklist knows where money goes<span class="no-mobile"> (bottom of this page)</span><span class="only-mobile"> (on the laptop, Payday transfers page)</span>.</div>` : ''}
    <section class="card">
      <ul class="tr-list">${t.lines.map(row)}</ul>
      <p class="hint" style="margin-top:12px">Lines check themselves off when the bank shows the money arriving (usually the next morning). Tap the box to check one off yourself. Copy the list into your bank app or Muse to make the moves.</p>
      <div class="actions"><button class="btn" id="trCopy">Copy as a list</button></div>
    </section>
    <section class="card no-mobile">
      <div class="card-head"><h2>Accounts</h2></div>
      <form id="trForm" class="form-grid">
        <div class="form-row">
          ${sel('bills', plan.bills, 'Bills are paid from')}
          ${sel('spending', plan.spending, 'Safe to spend goes to')}
        </div>
        <div class="form-row">
          ${sel('savings', plan.savings, 'Goal savings go to', 'Unless a goal has its own account below.')}
          ${sel('mortgage', plan.mortgage, 'Mortgage share goes to', 'Bills named “mortgage” or in Housing.')}
        </div>
        ${data.goals.length ? html`<div class="form-row">${data.goals.map((g) => sel(`goal_${g.id}`, plan.goals[g.id] || null, `${g.icon} ${g.name}`, 'Its own savings account, if it has one.'))}</div>` : ''}
        <label class="check"><input type="checkbox" name="essentials" ${plan.essentials ? raw('checked') : ''}> Send the groceries & gas money (${money(t.allow, { whole: true })}) to the Safe to spend account too</label>
        <div class="actions"><button class="btn primary">Save</button></div>
      </form>
    </section>`;
  },
  bind(el, ctx) {
    const { data, calc } = ctx;
    const t = transferPlan(data, calc);
    $$('[data-tick]', el).forEach((b) => b.addEventListener('click', async () => {
      const all = readDone(data);
      const cur = { ...(all[t.key] || {}) };
      const line = t.lines.find((x) => x.id === b.dataset.tick);
      if (line.ticked && !cur[line.id]) return toast(line.bank ? 'The bank already shows this one.' : 'Already logged to the goal.');
      if (cur[line.id]) delete cur[line.id]; else cur[line.id] = 1;
      // Keep only this half and the one before.
      const keep = Object.fromEntries(Object.entries(all).sort().slice(-1).filter(([k]) => k !== t.key));
      await api('/api/settings', { method: 'PATCH', body: { transfer_done: { ...keep, [t.key]: cur } } });
      if (!line.ticked && line.kind === 'goal' && line.amount - line.goal.contributed > 0) {
        await api(`/api/goals/${line.goal.goal.id}`, { method: 'PATCH', body: { add: (line.amount - line.goal.contributed) / 100, date: today() } });
      }
      await ctx.refresh();
    }));
    $$('[data-log]', el).forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      await api(`/api/goals/${b.dataset.log}`, { method: 'PATCH', body: { add: Number(b.dataset.amt) / 100, date: today() } });
      toast('Logged to the goal.');
      await ctx.refresh();
    }));
    $('#trCopy', el)?.addEventListener('click', async () => {
      const text = t.lines.filter((x) => !x.stays && !x.optional && !x.short && !x.ticked)
        .map((x) => `Move ${money(x.amount)} from ${x.fromAcct?.name} to ${x.toAcct?.name} (${x.label.replace(/^[^\p{L}\d$]+/u, '')})`).join('\n');
      try { await navigator.clipboard.writeText(text || 'Nothing left to move.'); toast('Copied.'); } catch { toast('Copy didn’t work in this browser.', 'error'); }
    });
    $('#trForm', el)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const n = (k) => (f.get(k) ? Number(f.get(k)) : null);
      const goals = {};
      for (const g of data.goals) if (n(`goal_${g.id}`)) goals[g.id] = n(`goal_${g.id}`);
      await api('/api/settings', { method: 'PATCH', body: { transfer_plan: { bills: n('bills'), spending: n('spending'), savings: n('savings'), mortgage: n('mortgage'), essentials: f.get('essentials') === 'on', goals } } });
      toast('Saved');
      await ctx.refresh();
    });
  },
};
