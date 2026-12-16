// Monthly report email, sent through Cloudflare Email Routing (the EMAIL binding in wrangler.jsonc).
// Cloudflare only delivers to addresses verified under Email Routing → Destination addresses.
import { EmailMessage } from 'cloudflare:email';
import { html, money, monthName, shortDate } from '../public/lib.js';
import { makeCalc } from '../public/calc.js';
import { reportData } from '../public/report-data.js';

export const SITE = 'https://wordswithwinston.com';
const FROM_ADDR = 'ledger@wordswithwinston.com';
const NAVY = '#14213a', BRASS = '#b8913f', INK = '#1f2733', MUTED = '#7a8190', LINE = '#ece7dc', GOOD = '#1f7a43', BAD = '#b42d2e';
const m0 = (c) => money(c, { whole: true });

export function buildReportEmail(data, month) {
  const calc = makeCalc(data);
  const r = reportData(data, calc, month);
  const mName = monthName(month, { month: 'long' }), pShort = monthName(r.prev, { month: 'short' });
  const left = r.income - r.spent;
  const kpi = (label, value, color, sub = '') => html`<td width="25%" style="padding:14px 16px;border-left:1px solid #2a3753;vertical-align:top">
    <div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#d9b866;font-weight:bold">${label}</div>
    <div style="font-size:24px;font-weight:bold;color:${color};padding-top:4px">${value}</div>${sub ? html`<div style="font-size:11px;color:#9aa6b8">${sub}</div>` : ''}</td>`;
  const h3 = (t) => html`<div style="font-family:Georgia,serif;font-size:17px;color:${NAVY};border-bottom:1px solid ${LINE};padding:22px 0 6px;margin-bottom:8px">${t}</div>`;
  const vs = (x) => !x.last ? 'new' : Math.abs(x.v - x.last) < 100 ? 'same' : `${x.v > x.last ? '+' : '−'}${m0(Math.abs(x.v - x.last))}`;
  const td = 'padding:6px 4px;border-bottom:1px solid #f2efe8;font-size:13px';
  const body = html`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${r.house} · ${mName} report</title></head>
<body style="margin:0;padding:0;background:#f4f0e6;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:${INK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f0e6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;border-top:6px solid ${NAVY}">
<tr><td style="padding:28px 32px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-bottom:2px solid ${BRASS}"><tr>
    <td width="56" style="padding-bottom:16px"><div style="width:46px;height:46px;border-radius:23px;background:${NAVY};border:2px solid ${BRASS};color:#d9b866;font-family:Georgia,serif;font-size:24px;font-weight:bold;line-height:46px;text-align:center">W</div></td>
    <td style="padding-bottom:16px"><div style="font-family:Georgia,serif;font-size:26px;font-weight:bold;color:${NAVY}">${r.house}</div>
      <div style="font-size:10px;letter-spacing:2.5px;text-transform:uppercase;color:${BRASS};font-weight:bold">Household ledger · Monthly report</div></td>
    <td align="right" style="padding-bottom:16px;font-family:Georgia,serif;font-size:22px;color:${NAVY}">${mName}<div style="font-family:Arial,sans-serif;font-size:11px;color:${MUTED}">${month.slice(0, 4)}${r.isPast ? '' : ' · so far'}</div></td>
  </tr></table>
</td></tr>
<tr><td style="padding:20px 32px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${NAVY};border-radius:10px"><tr>
    ${kpi('Income', m0(r.income), '#8fe0a0')}
    ${kpi('Spent', m0(r.spent), '#ffffff', r.prevSpent ? `${r.spent > r.prevSpent ? '▲' : '▼'} ${m0(Math.abs(r.spent - r.prevSpent))} vs ${pShort}` : '')}
    ${kpi('To goals', m0(r.toGoals), '#ffffff')}
    ${kpi('Left over', m0(left), left >= 0 ? '#8fe0a0' : '#ff9b9b')}
  </tr></table>
</td></tr>
<tr><td style="padding:0 32px">
  ${r.notes.length ? html`${h3('Worth talking about')}${r.notes.map((n) => html`<div style="background:#faf6ec;border-left:3px solid ${BRASS};padding:8px 10px;margin-bottom:6px;font-size:13px">${n}</div>`)}` : ''}
  ${h3('Where it went')}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td style="font-size:10px;letter-spacing:1.5px;color:${MUTED};padding:2px 4px">CATEGORY</td><td align="right" style="font-size:10px;letter-spacing:1.5px;color:${MUTED}">SPENT</td><td align="right" style="font-size:10px;letter-spacing:1.5px;color:${MUTED}">BUDGET</td><td align="right" style="font-size:10px;letter-spacing:1.5px;color:${MUTED};padding-right:4px">VS ${pShort.toUpperCase()}</td></tr>
    ${r.cats.slice(0, 12).map((x) => html`<tr><td style="${td}">${x.label}</td><td align="right" style="${td}"><b>${m0(x.v)}</b></td>
      <td align="right" style="${td};color:${x.budget && x.v > x.budget ? BAD : INK}">${x.budget ? m0(x.budget) : '—'}</td>
      <td align="right" style="${td};color:${x.last && x.v > x.last + 99 ? BAD : GOOD}">${vs(x)}</td></tr>`)}
  </table>
  ${h3('Bills, goals & debt')}
  <div style="font-size:13px;padding-bottom:8px"><b>${r.paid.length}</b> of ${r.bills.length} bills paid · ${m0(r.paidTotal)}</div>
  ${r.goals.map((g) => { const pct = g.target ? Math.min(100, Math.round((g.saved / g.target) * 100)) : 0; return html`
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;margin-bottom:8px"><tr><td>${g.icon} ${g.name}</td><td align="right">${m0(g.saved)} / ${m0(g.target)}</td></tr>
    <tr><td colspan="2" style="padding-top:3px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efebe1;border-radius:4px"><tr>
      ${pct > 0 ? html`<td width="${pct}%" style="background:${BRASS};height:6px;border-radius:4px;font-size:0;line-height:0">&nbsp;</td>` : ''}${pct < 100 ? html`<td style="height:6px;font-size:0;line-height:0">&nbsp;</td>` : ''}</tr></table></td></tr></table>`; })}
  <div style="font-size:13px;padding-top:4px">${m0(r.debt)} owed on cards and loans today${r.interest ? html` · <span style="color:${BAD}">${m0(r.interest)} interest this month</span>` : ''}</div>
  ${r.biz.txns.length ? html`${h3(`🐾 ${r.business}`)}<div style="font-size:13px">Income ${m0(r.biz.income)} · expenses ${m0(r.biz.expenses)} · <b style="color:${r.biz.profit >= 0 ? GOOD : BAD}">profit ${m0(r.biz.profit)}</b></div>` : ''}
  ${r.big.length ? html`${h3('Biggest purchases')}<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    ${r.big.map((t) => html`<tr><td style="${td};color:${MUTED};width:56px">${shortDate(t.date)}</td><td style="${td}">${t.description}</td><td style="${td};color:${MUTED}">${t.catName}</td><td align="right" style="${td}"><b>${money(-t.amount)}</b></td></tr>`)}</table>` : ''}
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px auto 8px"><tr><td style="background:${NAVY};border-radius:8px"><a href="${SITE}/#/report" style="display:inline-block;padding:12px 22px;color:#ffffff;font-weight:bold;font-size:14px;text-decoration:none">Open the full report →</a></td></tr></table>
</td></tr>
<tr><td style="padding:16px 32px 24px"><div style="border-top:2px solid ${BRASS};padding-top:10px;font-size:10px;letter-spacing:1.5px;text-transform:uppercase;color:${MUTED}">Prepared for ${r.names} · ${r.house} · Household ledger</div>
  <div style="font-size:11px;color:${MUTED};padding-top:6px">You get this on the 1st of every month. Turn it off in Settings → Monthly email.</div></td></tr>
</table></td></tr></table></body></html>`.s;
  const text = [
    `${r.house} · ${mName} ${month.slice(0, 4)} report`, '',
    `Income ${m0(r.income)} · Spent ${m0(r.spent)} · To goals ${m0(r.toGoals)} · Left over ${m0(left)}`, '',
    ...r.notes.map((n) => '• ' + n), '',
    'Where it went:', ...r.cats.slice(0, 12).map((x) => `  ${x.label}: ${m0(x.v)}${x.budget ? ` (budget ${m0(x.budget)})` : ''}`), '',
    `Bills: ${r.paid.length} of ${r.bills.length} paid`,
    ...r.goals.map((g) => `${g.name}: ${m0(g.saved)} of ${m0(g.target)}`), '',
    `Full report: ${SITE}/#/report`,
  ].join('\n');
  return { subject: `${r.house} · ${mName} money report`, html: body, text };
}

const b64 = (str) => {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/.{76}/g, '$&\r\n');
};
const word = (s) => `=?UTF-8?B?${b64(s).replace(/\r\n/g, '')}?=`;

export function mime({ fromName, from, to, subject, text, html: htmlBody }) {
  const boundary = 'wiebe-' + crypto.randomUUID();
  return [
    `From: ${word(fromName)} <${from}>`, `To: <${to}>`, `Subject: ${word(subject)}`,
    `Date: ${new Date().toUTCString()}`, `Message-ID: <${crypto.randomUUID()}@wordswithwinston.com>`,
    'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${boundary}"`, '',
    `--${boundary}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(text),
    `--${boundary}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(htmlBody),
    `--${boundary}--`, '',
  ].join('\r\n');
}

// Send the report for `month` to every household member. Returns { sent: [emails], failed: [{ email, error }] }.
export async function sendReport(env, data, month) {
  if (!env.EMAIL) return { sent: [], failed: data.users.map((u) => ({ email: u.email, error: 'Email sending is not set up on the server.' })) };
  const msg = buildReportEmail(data, month);
  const sent = [], failed = [];
  for (const u of data.users) {
    try {
      const raw = mime({ fromName: `${data.settings.household_name || 'The Wiebes'} · Ledger`, from: FROM_ADDR, to: u.email, ...msg });
      await env.EMAIL.send(new EmailMessage(FROM_ADDR, u.email, raw));
      sent.push(u.email);
    } catch (e) {
      failed.push({ email: u.email, error: String(e.message || e) });
    }
  }
  return { sent, failed };
}
