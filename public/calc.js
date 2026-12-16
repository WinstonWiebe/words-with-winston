// The household's numbers, worked out from the raw data once per render.
import { daysIn, today, thisMonth, addMonths, ordinal, parseDate, ymd } from './lib.js';

export function makeCalc(data) {
  const catById = new Map(data.categories.map((c) => [c.id, c]));
  const kindOf = (t) => catById.get(t.category_id)?.kind ?? (t.amount > 0 ? 'income' : 'expense');
  // Spending = money out (minus refunds) in expense categories or uncategorized. Transfers never count.
  const isSpend = (t) => kindOf(t) === 'expense';
  const isIncome = (t) => kindOf(t) === 'income';
  const visibleAccounts = new Set(data.accounts.filter((a) => !a.hidden).map((a) => a.id));
  // A split charge counts as its parts (each with its own category, and business or not).
  const splitParts = (t) => { try { return JSON.parse(t.splits); } catch { return null; } };
  const parts = data.transactions.flatMap((t) => {
    const ps = t.splits && splitParts(t);
    return ps && ps.length ? ps.map((p, i) => ({ ...t, amount: p.amount, category_id: p.category_id, business: p.business || t.business, splitOf: t.id, splitIndex: i })) : [t];
  });
  // Household numbers leave out Golden Doodle business transactions; those live on the Business page.
  const counted = parts.filter((t) => !t.business && (t.account_id === null || visibleAccounts.has(t.account_id)));

  const inMonth = (month) => counted.filter((t) => t.date.startsWith(month));
  const spendOf = (txns) => -txns.filter(isSpend).reduce((s, t) => s + t.amount, 0);
  const incomeOf = (txns) => txns.filter(isIncome).reduce((s, t) => s + t.amount, 0);

  function byCategory(month) {
    const map = new Map();
    for (const t of inMonth(month)) {
      if (!isSpend(t)) continue;
      const key = t.category_id ?? 0;
      map.set(key, (map.get(key) || 0) - t.amount);
    }
    return map; // category id (0 = uncategorized) -> cents spent
  }

  // Running total of spending by day of month, for the "this month vs last" chart.
  function cumulative(month, untilDay) {
    const days = daysIn(month);
    const perDay = new Array(days + 1).fill(0);
    for (const t of inMonth(month)) if (isSpend(t)) perDay[Number(t.date.slice(8, 10))] -= t.amount;
    const out = [];
    let run = 0;
    for (let d = 1; d <= Math.min(days, untilDay ?? days); d++) { run += perDay[d]; out.push([d, run]); }
    return out;
  }

  // ----- bills -----
  const dueDate = (bill, month) => `${month}-${String(Math.min(bill.due_day, daysIn(month))).padStart(2, '0')}`;
  // The second half of the month starts on payday (Settings: default the 15th).
  const split = Math.min(28, Math.max(2, Number(data.settings.split_day) || 15));
  const half = (bill) => (bill.due_day < split ? 1 : 2);
  const payment = (bill, month) => data.payments.find((p) => p.bill_id === bill.id && p.month === month);
  function billStatus(bill, month) {
    const p = payment(bill, month);
    if (p) return { key: 'paid', label: 'Paid', p };
    const due = dueDate(bill, month);
    const t = today();
    if (due < t) return { key: 'late', label: 'Past due' };
    const days = Math.round((new Date(due) - new Date(t)) / 864e5);
    if (days <= 3) return { key: 'soon', label: days === 0 ? 'Due today' : `Due in ${days}d` };
    return { key: 'upcoming', label: '' };
  }
  const isBonus = (t) => { const c = catById.get(t.category_id); return !!c && c.kind === 'income' && /bonus/i.test(c.name); };

  // ----- income, read from the bank -----
  // Paychecks count toward the half they pay for: one that lands a few days early (the 29th, or the 12th
  // when the 15th is a weekend) funds the next half. "Other income" (cash, refunds…) isn't counted.
  const EARLY = 5;
  const shiftDay = (d, n) => { const x = parseDate(d); x.setDate(x.getDate() + n); return ymd(x); };
  const isPay = (t) => { const c = catById.get(t.category_id); return t.amount > 0 && !!c && c.kind === 'income' && c.scope !== 'business' && c.name !== 'Other income'; };
  const payTxns = counted.filter(isPay);
  const payWindow = (month, which) => halfRange(month, which).map((d) => shiftDay(d, -EARLY));
  const prevHalf = (month, which) => (which === 2 ? [month, 1] : [addMonths(month, -1), 2]);
  const nextHalf = (month, which) => (which === 1 ? [month, 2] : [addMonths(month, 1), 1]);
  // Regular pay received in a half, by account (each person's pay lands in its own account).
  function regularByAccount(month, which) {
    const [a, z] = payWindow(month, which);
    const by = new Map();
    for (const t of payTxns) if (t.date >= a && t.date <= z && !isBonus(t)) by.set(t.account_id, (by.get(t.account_id) || 0) + t.amount);
    return by;
  }
  // What each account usually gets per paycheck: the average over the last 4 halves it was paid in.
  const expectedCache = new Map();
  function expectedByAccount(month, which) {
    const key = month + which;
    if (expectedCache.has(key)) return expectedCache.get(key);
    const totals = new Map(), hits = new Map();
    let [m, w] = prevHalf(month, which);
    for (let i = 0; i < 4; i++) {
      for (const [acct, amt] of regularByAccount(m, w)) { totals.set(acct, (totals.get(acct) || 0) + amt); hits.set(acct, (hits.get(acct) || 0) + 1); }
      [m, w] = prevHalf(m, w);
    }
    const exp = new Map();
    for (const [acct, n] of hits) if (n >= 2) exp.set(acct, Math.round(totals.get(acct) / n));
    // Typical pay day for each account: days from the half's start (negative = a few days early).
    const offs = new Map();
    [m, w] = prevHalf(month, which);
    for (let i = 0; i < 4; i++) {
      const [a, z] = payWindow(m, w), start = halfRange(m, w)[0];
      for (const t of payTxns) if (t.date >= a && t.date <= z && !isBonus(t) && exp.has(t.account_id)) {
        const d = Math.round((parseDate(t.date) - parseDate(start)) / 864e5);
        if (!offs.has(t.account_id)) offs.set(t.account_id, []);
        offs.get(t.account_id).push(d);
      }
      [m, w] = prevHalf(m, w);
    }
    exp.offsets = new Map([...offs].map(([k, v]) => [k, v.sort((x, y) => x - y)[Math.floor(v.length / 2)]]));
    expectedCache.set(key, exp);
    return exp;
  }
  // Income for a half = pay that has arrived + (for a half not over yet) the usual pay of anyone not paid yet + bonuses.
  function incomeFor(month, which) {
    const [a, z] = payWindow(month, which);
    const got = regularByAccount(month, which);
    const received = [...got.values()].reduce((x, n) => x + n, 0);
    const extra = payTxns.filter((t) => t.date >= a && t.date <= z && isBonus(t)).reduce((x, t) => x + t.amount, 0);
    const pending = [];
    if (z >= today()) {
      for (const [acct, amt] of expectedByAccount(month, which)) {
        if (!got.has(acct)) {
          const off = expectedByAccount(month, which).offsets?.get(acct) ?? 0;
          let date = shiftDay(halfRange(month, which)[0], off);
          if (date < today()) date = today();
          pending.push({ account: data.accounts.find((x) => x.id === acct), amount: amt, date });
        }
      }
    }
    const expected = pending.reduce((x, p) => x + p.amount, 0);
    return { income: received + expected + extra, received, expected, pending, extra };
  }
  function halfSummary(month, which) {
    const bills = data.bills.filter((b) => b.active && half(b) === which).sort((a, b) => a.due_day - b.due_day || a.name.localeCompare(b.name));
    let total = 0, paid = 0;
    for (const b of bills) {
      const p = payment(b, month);
      total += p ? p.amount : b.amount;
      if (p) paid += p.amount;
    }
    return { bills, total, paid, left: total - paid, ...incomeFor(month, which) };
  }
  const currentHalf = () => (Number(today().slice(8, 10)) < split ? 1 : 2);

  // ----- balances -----
  const acct = data.accounts.filter((a) => !a.hidden && !a.business);
  const sumType = (types) => acct.filter((a) => types.includes(a.type)).reduce((s, a) => s + a.balance, 0);
  const cash = sumType(['checking', 'savings', 'cash']);
  const checking = acct.filter((a) => a.type === 'checking' || a.type === 'cash').reduce((s, a) => s + (a.available ?? a.balance), 0);
  // Credit and loan balances come in negative from most banks; treat them as owed either way.
  const debt = acct.filter((a) => a.type === 'credit' || a.type === 'loan').reduce((s, a) => s + Math.abs(a.balance), 0);
  const invest = sumType(['investment']);
  const netWorth = cash + invest - debt;

  // Safe to spend: checking money minus unpaid bills still due this half, minus your cushion.
  function safeToSpend() {
    const m = thisMonth();
    const t = today();
    const which = currentHalf();
    const unpaid = data.bills.filter((b) => b.active && half(b) === which && !payment(b, m) && dueDate(b, m) >= t.slice(0, 8) + '01')
      .reduce((s, b) => s + b.amount, 0);
    const cushion = Number(data.settings.cushion || 0);
    return { value: checking - unpaid - cushion, checking, unpaid, cushion };
  }

  // ----- per-paycheck plan -----
  // "Left to spend" for a half = that half's paycheck − its bills − goal savings − everyday spending so far.
  // Charges that are bill payments are left out of "spending" so they aren't counted twice.
  const billTxnIds = new Set(data.payments.map((p) => p.txn_id).filter(Boolean));
  const billMatchers = data.bills.filter((b) => b.active && b.match_text).map((b) => b.match_text.toLowerCase());
  const isBillTxn = (t) => billTxnIds.has(t.id) || billMatchers.some((m) => t.description.toLowerCase().includes(m));
  const acctType = new Map(data.accounts.map((a) => [a.id, a.type]));
  const dd = (n) => String(n).padStart(2, '0');
  const halfRange = (month, which) => (which === 1 ? [`${month}-01`, `${month}-${dd(split - 1)}`] : [`${month}-${dd(split)}`, `${month}-${dd(daysIn(month))}`]);
  // "1st–14th" / "15th–31st" (long) or "1–14" / "15–31" (short).
  const halfLabel = (month, which, long = true) => {
    const o = (n) => (long ? ordinal(n) : String(n));
    return which === 1 ? `${o(1)}–${o(split - 1)}` : `${o(split)}–${o(daysIn(month))}`;
  };
  const halfStart = (month, which) => halfRange(month, which)[0];

  // Goals with a deadline, nearest first. The first one is the "spotlight" goal: its per-paycheck share is
  // set aside every paycheck. For the others, only money you actually add is taken out of Safe to spend.
  function goalPlans() {
    const start = halfRange(thisMonth(), currentHalf())[0];
    const open = data.goals.filter((g) => g.target_date && g.target_date > today() && (g.saved < g.target || (data.contributions || []).some((c) => c.goal_id === g.id && c.date >= start))).sort((a, b) => a.target_date.localeCompare(b.target_date));
    return open.map((g, i) => {
      const p = planFor(g);
      p.required = i === 0;
      // What this paycheck sets aside for the goal.
      p.reserve = p.required ? Math.max(Math.min(p.perCheck, p.leftAtStart), p.contributed) : Math.max(0, p.contributed);
      return p;
    });
  }
  const featuredGoal = () => goalPlans()[0] || null;
  function planFor(g) {
    // Count paychecks (half-months) from the current half up to the deadline.
    let m = thisMonth(), which = currentHalf(), checks = 0;
    while (halfStart(m, which) < g.target_date && checks < 240) {
      checks++;
      if (which === 1) which = 2; else { which = 1; m = addMonths(m, 1); }
    }
    // Money added this paycheck counts toward this paycheck's share; the share itself is worked out
    // from what was left when the paycheck started, so it doesn't shrink as you add money.
    const [a, z] = halfRange(thisMonth(), currentHalf());
    const contributed = (data.contributions || []).filter((c) => c.goal_id === g.id && c.date >= a && c.date <= z).reduce((x, c) => x + c.amount, 0);
    const left = g.target - g.saved;
    const leftAtStart = left + contributed;
    const perCheck = checks ? Math.ceil(leftAtStart / checks) : leftAtStart;
    return { goal: g, left, leftAtStart, contributed, checks, perCheck };
  }

  function paycheckPlan() {
    try { return JSON.parse(data.settings.paycheck_plan || '{}'); } catch { return {}; }
  }

  // Where this half's pay lands, by account: { received, expected, bonus } in cents.
  function incomeByAccount(month, which) {
    const [a, z] = payWindow(month, which);
    const by = new Map();
    const get = (id) => { if (!by.has(id)) by.set(id, { received: 0, expected: 0, bonus: 0, firstDate: null }); return by.get(id); };
    for (const t of payTxns) if (t.date >= a && t.date <= z) {
      const r = get(t.account_id);
      if (isBonus(t)) r.bonus += t.amount; else r.received += t.amount;
      if (!r.firstDate || t.date < r.firstDate) r.firstDate = t.date;
    }
    for (const p of incomeFor(month, which).pending) if (p.account) get(p.account.id).expected += p.amount;
    return by;
  }
  function leftToSpend(month = thisMonth(), which = currentHalf()) {
    const s = halfSummary(month, which);
    const [a, b] = halfRange(month, which);
    // Money paid straight out of savings (like the mortgage from the Mortgage fund) was already set aside
    // as a bill, so only checking and credit card spending counts here.
    const fromSavings = (t) => acctType.get(t.account_id) === 'savings';
    const everyday = counted.filter((t) => t.date >= a && t.date <= b && isSpend(t) && !isBillTxn(t) && !fromSavings(t));
    // Essentials (groceries, gas…) have money set aside each paycheck. Spending on them comes out of that
    // allowance first; only going over the allowance eats into Safe to spend.
    const plan = paycheckPlan();
    const essentials = Object.entries(plan).map(([id, allow]) => {
      const used = -everyday.filter((t) => t.category_id === Number(id)).reduce((x, t) => x + t.amount, 0);
      return { cat: catById.get(Number(id)), allow, used, reserve: Math.max(allow, used) };
    }).filter((e) => e.cat).sort((x, y) => y.allow - x.allow);
    const reserved = essentials.reduce((x, e) => x + e.reserve, 0);
    const spent = -everyday.filter((t) => !(t.category_id in plan)).reduce((x, t) => x + t.amount, 0);
    // This paycheck's goal money: the spotlight goal's share (or more if you've moved more), plus anything added to other goals.
    const goals = goalPlans();
    const fg = goals[0] || null;
    const save = goals.reduce((x, p) => x + p.reserve, 0);
    return { income: s.income, extra: s.extra, expected: s.expected, pending: s.pending, bills: s.total, save, essentials, reserved, spent,
      left: s.income - s.total - save - reserved - spent, range: [a, b], goal: fg, goals };
  }

  // ----- Golden Doodle of the Ozarks -----
  // period: 'YYYY' or 'YYYY-MM'. Transfers (e.g. moving money to savings) are not income or expenses.
  function business(period) {
    const txns = parts.filter((t) => t.business && t.date.startsWith(period));
    const real = txns.filter((t) => catById.get(t.category_id)?.kind !== 'transfer');
    const income = real.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
    const expenses = -real.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
    const byCat = new Map();
    for (const t of real) if (t.amount < 0) byCat.set(t.category_id ?? 0, (byCat.get(t.category_id ?? 0) || 0) - t.amount);
    return { txns, income, expenses, profit: income - expenses, byCat };
  }

  function monthlyTrend(n = 6) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const m = addMonths(thisMonth(), -i);
      const tx = inMonth(m);
      out.push({ month: m, spend: spendOf(tx), income: incomeOf(tx) });
    }
    return out;
  }

  const uncategorized = counted.filter((t) => t.category_id === null && t.date >= addMonths(thisMonth(), -1) + '-01');

  return {
    catById, kindOf, isSpend, isIncome, inMonth, spendOf, incomeOf, byCategory, cumulative,
    dueDate, half, payment, billStatus, halfSummary, currentHalf, halfRange, halfLabel, split, leftToSpend, featuredGoal, goalPlans, paycheckPlan, incomeFor, incomeByAccount, payTxns, isBonus, prevHalf, nextHalf, isBillTxn,
    business, cash, checking, debt, invest, netWorth, safeToSpend, monthlyTrend, uncategorized, counted, splitParts,
  };
}
