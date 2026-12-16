// The numbers behind the monthly report. Pure: used by the Report page and by the server's monthly email.
import { today, thisMonth, addMonths, monthName } from './lib.js';

export const defaultReportMonth = () => (Number(today().slice(8, 10)) <= 7 ? addMonths(thisMonth(), -1) : thisMonth());

export function reportData(data, calc, month) {
  const prev = addMonths(month, -1);
  const fmt = (c) => '$' + Math.round(Math.abs(c) / 100).toLocaleString('en-US');
  const tx = calc.counted.filter((t) => t.date.startsWith(month));
  const income = tx.filter((t) => calc.isIncome(t)).reduce((s, t) => s + t.amount, 0);
  const spent = -tx.filter((t) => calc.isSpend(t)).reduce((s, t) => s + t.amount, 0);
  const prevSpent = -calc.counted.filter((t) => t.date.startsWith(prev) && calc.isSpend(t)).reduce((s, t) => s + t.amount, 0);
  const toGoals = (data.contributions || []).filter((c) => c.date.startsWith(month)).reduce((s, c) => s + c.amount, 0);
  const by = calc.byCategory(month), byPrev = calc.byCategory(prev);
  const cats = [...by.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([id, v]) => {
    const c = calc.catById.get(id);
    return { c, label: c ? `${c.icon} ${c.name}` : '❔ Uncategorized', v, budget: c?.budget || 0, last: byPrev.get(id) || 0 };
  });
  const bills = data.bills.filter((b) => b.active);
  const paid = bills.filter((b) => calc.payment(b, month));
  const paidTotal = paid.reduce((s, b) => s + calc.payment(b, month).amount, 0);
  const late = bills.filter((b) => !calc.payment(b, month) && calc.dueDate(b, month) < today());
  const interest = -tx.filter((t) => /interest/i.test(t.description) && t.amount < 0).reduce((s, t) => s + t.amount, 0);
  const big = tx.filter((t) => calc.isSpend(t) && t.amount < 0 && !calc.isBillTxn(t)).sort((a, b) => a.amount - b.amount).slice(0, 5)
    .map((t) => ({ ...t, catName: calc.catById.get(t.category_id)?.name || '' }));
  const biz = calc.business(month);
  const pm = monthName(prev, { month: 'long' });
  const notes = [];
  for (const x of cats) if (x.budget && x.v > x.budget * 1.1 && x.v - x.budget > 2500) notes.push(`${x.label} went ${fmt(x.v - x.budget)} over its ${fmt(x.budget)} budget.`);
  for (const x of cats) if (x.c && x.last > 5000 && x.v > x.last * 1.3 && x.v - x.last > 7500 && !(x.budget && x.v > x.budget * 1.1)) notes.push(`${x.label} was up ${fmt(x.v - x.last)} from ${pm}.`);
  if (interest) notes.push(`💳 ${fmt(interest)} went to credit card interest. See the Debt payoff page for how to shrink it.`);
  if (toGoals) notes.push(`🎯 ${fmt(toGoals)} went into savings goals. Nice.`);
  if (late.length) notes.push(`⏰ ${late.length} bill${late.length === 1 ? '' : 's'} not marked paid: ${late.map((b) => b.name).join(', ')}.`);
  if (spent < prevSpent && prevSpent) notes.push(`📉 Spending was ${fmt(prevSpent - spent)} lower than ${pm}.`);
  return {
    month, prev, isPast: month < thisMonth(), income, spent, prevSpent, toGoals, cats, bills, paid, paidTotal, late,
    interest, big, biz, notes: notes.slice(0, 6), debt: calc.debt, goals: data.goals,
    house: data.settings.household_name || 'The Wiebes',
    business: data.settings.business_name || 'Golden Doodle of the Ozarks',
    names: data.users.map((u) => u.name).join(' & '),
  };
}
