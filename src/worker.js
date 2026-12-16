// Household budget API. Static pages in /public are served by Cloudflare;
// every /api/* request comes here first.

import { SCHEMA, SEED, SCHEMA_VERSION, MIGRATIONS } from './schema.js';
import {
  hashPassword, safeEqual, passwordProblem, createSession, sessionCookie, currentUser,
  readCookie, sha256, randomToken, isLocked, recordFailure, clearFailures,
} from './auth.js';
import { sendReport } from './email.js';
import { addMonths, thisMonth } from '../public/lib.js';
import { claimSetupToken, syncBank, getSetting, setSetting, makeCategorizer, matchBills, normalize } from './bank.js';

const MAX_USERS = 4;
const PUBLIC_SETTINGS = ['split_day', 'paycheck_plan', 'debt_plan', 'sub_review', 'business_name', 'household_name', 'cushion', 'timezone', 'last_sync_at', 'last_sync_error', 'start_day', 'report_email', 'last_report_sent', 'transfer_plan', 'transfer_done'];
const MONTHLY_CRON = '0 14 1 * *'; // 8 AM Central on the 1st

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const bad = (msg) => { throw new HttpError(400, msg); };

// ---------- input helpers ----------
const str = (v, max = 200) => (v === undefined || v === null ? null : String(v).trim().slice(0, max));
const cents = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[$,\s]/g, ''));
  if (!Number.isFinite(n)) bad('Enter a valid dollar amount.');
  return Math.round(n * 100);
};
const int = (v) => (v === undefined || v === null || v === '' ? null : parseInt(v, 10));
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isMonth = (s) => typeof s === 'string' && /^\d{4}-\d{2}$/.test(s);

// ---------- schema ----------
let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  let version = 0;
  try {
    const row = await db.prepare(`SELECT value FROM settings WHERE key = 'schema_version'`).first();
    version = row ? Number(row.value) : 0;
  } catch { version = 0; }
  if (version < 1) {
    const stmts = SCHEMA.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean).map((s) => db.prepare(s));
    await db.batch(stmts);
    const cats = await db.prepare('SELECT COUNT(*) AS n FROM categories').first();
    if (!cats.n) await db.prepare(SEED.trim().replace(/;$/, '')).run();
    version = 1;
    await setSetting(db, 'schema_version', 1);
  }
  for (let v = version + 1; v <= SCHEMA_VERSION; v++) {
    // A batch is atomic, so a failed upgrade leaves the database as it was.
    await db.batch([...MIGRATIONS[v].map((sql) => db.prepare(sql)),
      db.prepare(`INSERT INTO settings (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(String(v))]);
  }
  schemaReady = true;
}

// ---------- router ----------
const routes = [];
const route = (method, pattern, handler, opts = {}) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, auth: opts.auth !== false });
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      if (!env.DB) throw new HttpError(500, 'The database is not connected. See README: add a D1 binding named DB.');
      await ensureSchema(env.DB);
      // Simple CSRF guard: browsers can't send this header cross-site without CORS permission.
      if (request.method !== 'GET' && request.headers.get('X-Requested-With') !== 'fetch') {
        throw new HttpError(403, 'Missing request header.');
      }
      for (const r of routes) {
        if (r.method !== request.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        const user = await currentUser(env.DB, request);
        if (r.auth && !user) throw new HttpError(401, 'Please sign in.');
        let body = {};
        if (request.method !== 'GET' && request.method !== 'DELETE') {
          const text = await request.text();
          if (text.length > 2_000_000) bad('That upload is too large.');
          try { body = text ? JSON.parse(text) : {}; } catch { bad('Invalid request body.'); }
        }
        return await r.handler({ request, env, db: env.DB, url, params, body, user });
      }
      throw new HttpError(404, 'Not found.');
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong on the server.' }, 500);
    }
  },

  // Cron trigger (see wrangler.jsonc): pull new bank transactions twice a day.
  async scheduled(event, env, ctx) {
    if (!env.DB) return;
    await ensureSchema(env.DB);
    if (event.cron === MONTHLY_CRON) { ctx.waitUntil(monthlyReport(env)); return; }
    ctx.waitUntil(syncBank(env).then((r) => console.log('scheduled sync', JSON.stringify(r))));
  },
};

// On the 1st: refresh from the bank, then email last month's report (once per month, unless turned off).
async function monthlyReport(env) {
  const db = env.DB;
  if ((await getSetting(db, 'report_email')) === 'off') return;
  const month = addMonths(thisMonth(), -1);
  if ((await getSetting(db, 'last_report_sent')) === month) return;
  try { await syncBank(env); } catch (e) { console.error('sync before report', e); }
  const r = await sendReport(env, await loadData(db, 3), month);
  console.log('monthly report', month, JSON.stringify(r));
  if (r.sent.length) await setSetting(db, 'last_report_sent', month);
}

// ---------- auth ----------
const isSecure = (request) => new URL(request.url).protocol === 'https:';
const clientIp = (request) => request.headers.get('CF-Connecting-IP') || 'local';

route('GET', '/api/auth/status', async ({ db, user }) => {
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM users').first();
  return json({ needsSetup: n === 0, user: user ? { id: user.id, name: user.name, email: user.email } : null });
}, { auth: false });

route('POST', '/api/auth/register', async ({ db, env, body, request }) => {
  const name = str(body.name, 60);
  const email = str(body.email, 200)?.toLowerCase();
  if (!name) bad('Enter your name.');
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) bad('Enter a valid email address.');
  const problem = passwordProblem(body.password);
  if (problem) bad(problem);

  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM users').first();
  let inviteHash = null;
  if (n === 0) {
    // First account. If a SETUP_CODE secret is configured, require it.
    if (env.SETUP_CODE && !safeEqual(String(body.setupCode || ''), env.SETUP_CODE)) bad('That setup code is not right.');
  } else {
    if (n >= MAX_USERS) bad('This household already has the maximum number of people.');
    inviteHash = await sha256(String(body.invite || ''));
    const inv = await db.prepare('SELECT * FROM invites WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?')
      .bind(inviteHash, Date.now()).first();
    if (!inv) throw new HttpError(403, 'This invite link is invalid or has expired. Ask for a new one.');
  }
  if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) bad('An account with that email already exists.');

  const { hash, salt } = await hashPassword(body.password);
  const colors = ['#257de0', '#f47230', '#00b894', '#6a4ce2'];
  const res = await db.prepare('INSERT INTO users (email, name, pw_hash, pw_salt, color, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(email, name, hash, salt, colors[n % colors.length], Date.now()).run();
  if (inviteHash) await db.prepare('UPDATE invites SET used_at = ? WHERE code_hash = ?').bind(Date.now(), inviteHash).run();
  const userId = res.meta.last_row_id;
  if (n === 0 && body.timezone) await setSetting(db, 'timezone', str(body.timezone, 64));
  const token = await createSession(db, userId);
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(token, isSecure(request)) });
}, { auth: false });

route('POST', '/api/auth/login', async ({ db, body, request }) => {
  const email = str(body.email, 200)?.toLowerCase() || '';
  const keys = [`email:${email}`, `ip:${clientIp(request)}`];
  if (await isLocked(db, keys)) throw new HttpError(429, 'Too many tries. Wait 15 minutes and try again.');
  const u = await db.prepare('SELECT id, pw_hash, pw_salt FROM users WHERE email = ?').bind(email).first();
  // Hash even when the user doesn't exist so timing doesn't reveal which emails have accounts.
  const { hash } = await hashPassword(String(body.password || ''), u ? u.pw_salt : '00'.repeat(16));
  if (!u || !safeEqual(hash, u.pw_hash)) {
    await recordFailure(db, keys);
    throw new HttpError(401, 'That email and password don’t match.');
  }
  await clearFailures(db, keys);
  const token = await createSession(db, u.id);
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(token, isSecure(request)) });
}, { auth: false });

route('POST', '/api/auth/logout', async ({ db, request }) => {
  const token = readCookie(request, 'sid');
  if (token) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(null, isSecure(request)) });
}, { auth: false });

route('POST', '/api/auth/logout-everywhere', async ({ db, user, request }) => {
  await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(null, isSecure(request)) });
});

route('PATCH', '/api/me', async ({ db, user, body }) => {
  const name = str(body.name, 60);
  const color = /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : null;
  await db.prepare('UPDATE users SET name = COALESCE(?, name), color = COALESCE(?, color) WHERE id = ?').bind(name || null, color, user.id).run();
  return json({ ok: true });
});

route('POST', '/api/me/password', async ({ db, user, body, request }) => {
  const u = await db.prepare('SELECT pw_hash, pw_salt FROM users WHERE id = ?').bind(user.id).first();
  const { hash } = await hashPassword(String(body.current || ''), u.pw_salt);
  if (!safeEqual(hash, u.pw_hash)) bad('Your current password is not right.');
  const problem = passwordProblem(body.next);
  if (problem) bad(problem);
  const next = await hashPassword(body.next);
  await db.prepare('UPDATE users SET pw_hash = ?, pw_salt = ? WHERE id = ?').bind(next.hash, next.salt, user.id).run();
  await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
  const token = await createSession(db, user.id);
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(token, isSecure(request)) });
});

route('POST', '/api/invites', async ({ db, user, url }) => {
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM users').first();
  if (n >= MAX_USERS) bad('This household already has the maximum number of people.');
  const code = randomToken(18);
  await db.prepare('INSERT INTO invites (code_hash, created_by, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(code), user.id, Date.now() + 7 * 864e5).run();
  return json({ code, url: `${url.origin}/#invite=${code}` });
});

// ---------- everything the app needs, in one request ----------
async function loadData(db, months = 13) {
  const since = new Date();
  since.setUTCDate(1);
  since.setUTCMonth(since.getUTCMonth() - (months - 1));
  const sinceDate = since.toISOString().slice(0, 10);
  const [users, accounts, categories, txns, rules, bills, payments, goals, settings, contributions] = await db.batch([
    db.prepare('SELECT id, name, email, color FROM users ORDER BY id'),
    db.prepare('SELECT * FROM accounts ORDER BY hidden, type, name'),
    db.prepare('SELECT * FROM categories ORDER BY sort, name'),
    db.prepare(`SELECT t.*, u.name AS created_by_name FROM transactions t LEFT JOIN users u ON u.id = t.created_by
                WHERE t.date >= ? ORDER BY t.date DESC, t.id DESC`).bind(sinceDate),
    db.prepare('SELECT * FROM rules ORDER BY match_text'),
    db.prepare('SELECT * FROM bills ORDER BY due_day, name'),
    db.prepare(`SELECT p.*, u.name AS paid_by_name FROM bill_payments p LEFT JOIN users u ON u.id = p.paid_by WHERE p.month >= ?`).bind(sinceDate.slice(0, 7)),
    db.prepare('SELECT * FROM goals ORDER BY id'),
    db.prepare('SELECT key, value FROM settings'),
    db.prepare('SELECT * FROM goal_contributions WHERE date >= ? ORDER BY date').bind(sinceDate),
  ]);
  const s = Object.fromEntries(settings.results.filter((r) => PUBLIC_SETTINGS.includes(r.key)).map((r) => [r.key, r.value]));
  s.bank_connected = settings.results.some((r) => r.key === 'simplefin_access');
  return {
    users: users.results, accounts: accounts.results, categories: categories.results,
    transactions: txns.results, rules: rules.results, bills: bills.results,
    payments: payments.results, goals: goals.results, contributions: contributions.results, settings: s, since: sinceDate,
  };
}

route('GET', '/api/data', async ({ db, user, url }) => {
  const months = Math.min(Math.max(int(url.searchParams.get('months')) || 13, 1), 60);
  const data = await loadData(db, months);
  return json({ me: { id: user.id, name: user.name, email: user.email, color: user.color }, ...data });
});

// Email the monthly report to everyone now (the Settings "Send it now" button).
route('POST', '/api/report/email', async ({ db, env, body }) => {
  const month = /^\d{4}-\d{2}$/.test(body.month || '') ? body.month : thisMonth();
  const last = Number(await getSetting(db, 'last_report_manual')) || 0;
  if (Date.now() - last < 60_000) bad('Give it a minute before sending another.');
  await setSetting(db, 'last_report_manual', Date.now());
  return json(await sendReport(env, await loadData(db, 3), month));
});

route('PATCH', '/api/settings', async ({ db, body }) => {
  if ('transfer_plan' in body) {
    const p = body.transfer_plan || {};
    const id = (v) => (Number.isInteger(v) && v > 0 ? v : null);
    const goals = {};
    for (const [k, v] of Object.entries(p.goals || {}).slice(0, 50)) if (id(Number(k)) && id(v)) goals[Number(k)] = v;
    await setSetting(db, 'transfer_plan', JSON.stringify({ bills: id(p.bills), spending: id(p.spending), savings: id(p.savings), mortgage: id(p.mortgage), essentials: p.essentials !== false, goals }));
  }
  if ('transfer_done' in body) {
    const out = {};
    for (const [k, v] of Object.entries(body.transfer_done || {}).slice(-3)) {
      if (!/^\d{4}-\d{2}-[12]$/.test(k) || typeof v !== 'object' || !v) continue;
      out[k] = Object.fromEntries(Object.keys(v).slice(0, 50).map((x) => [String(x).slice(0, 60), 1]));
    }
    await setSetting(db, 'transfer_done', JSON.stringify(out));
  }
  if ('report_email' in body) await setSetting(db, 'report_email', body.report_email ? 'on' : 'off');
  for (const key of ['household_name', 'business_name', 'timezone']) if (key in body) await setSetting(db, key, str(body[key], 80) || null);
  if ('split_day' in body) {
    const d = int(body.split_day);
    if (!(d >= 2 && d <= 28)) bad('Payday must be between the 2nd and the 28th.');
    await setSetting(db, 'split_day', d);
  }
  // Subscription check-up decisions: { merchantKey: 'cancel' | 'keep' }.
  if ('sub_review' in body) {
    const r = {};
    for (const [k, v] of Object.entries(body.sub_review || {}).slice(0, 300)) if (['cancel', 'keep', 'cancelled'].includes(v)) r[String(k).slice(0, 80)] = v;
    await setSetting(db, 'sub_review', JSON.stringify(r));
  }
  // Debt payoff plan: APR and minimum per card/loan, debts that aren't connected, extra per month, strategy.
  if ('debt_plan' in body) {
    const b = body.debt_plan || {};
    const num = (v, max) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : null; };
    const plan = { strategy: b.strategy === 'snowball' ? 'snowball' : 'avalanche', extra: cents(b.extra) ?? 0, accounts: {}, others: [],
      start: /^\d{4}-\d{2}$/.test(b.start || '') ? b.start : null, months: int(b.months) >= 3 && int(b.months) <= 120 ? int(b.months) : null };
    for (const [k, v] of Object.entries(b.accounts || {})) {
      if (int(k) > 0) plan.accounts[int(k)] = { apr: num(v?.apr, 100), min: cents(v?.min) };
    }
    for (const o of (Array.isArray(b.others) ? b.others : []).slice(0, 20)) {
      const name = str(o?.name, 60);
      if (name) plan.others.push({ id: str(o.id, 20) || Math.random().toString(36).slice(2, 8), name, balance: cents(o.balance) ?? 0, apr: num(o.apr, 100), min: cents(o.min) });
    }
    await setSetting(db, 'debt_plan', JSON.stringify(plan));
  }
  // Money set aside every paycheck for a category (e.g. groceries, gas): { categoryId: cents }.
  if ('paycheck_plan' in body) {
    const plan = {};
    for (const [k, v] of Object.entries(body.paycheck_plan || {})) {
      const c = cents(v);
      if (int(k) > 0 && c > 0) plan[int(k)] = c;
    }
    await setSetting(db, 'paycheck_plan', JSON.stringify(plan));
  }
  for (const key of ['cushion']) if (key in body) await setSetting(db, key, cents(body[key]) ?? null);
  return json({ ok: true });
});

// ---------- accounts ----------
const ACCOUNT_TYPES = ['checking', 'savings', 'credit', 'loan', 'investment', 'cash'];
route('POST', '/api/accounts', async ({ db, body }) => {
  const name = str(body.name, 80) || bad('Name the account.');
  const type = ACCOUNT_TYPES.includes(body.type) ? body.type : 'checking';
  const res = await db.prepare(`INSERT INTO accounts (source, name, org, type, balance, owner, updated_at, business) VALUES ('manual', ?, ?, ?, ?, ?, ?, ?)`)
    .bind(name, str(body.org, 80), type, cents(body.balance) ?? 0, str(body.owner, 20) || 'joint', Date.now(), body.business ? 1 : 0).run();
  return json({ id: res.meta.last_row_id });
});
route('PATCH', '/api/accounts/:id', async ({ db, params, body }) => {
  const a = await db.prepare('SELECT * FROM accounts WHERE id = ?').bind(params.id).first();
  if (!a) throw new HttpError(404, 'Account not found.');
  const type = ACCOUNT_TYPES.includes(body.type) ? body.type : a.type;
  const balance = a.source === 'manual' && 'balance' in body ? cents(body.balance) : a.balance;
  const business = 'business' in body ? (body.business ? 1 : 0) : a.business;
  await db.prepare('UPDATE accounts SET name = ?, type = ?, owner = ?, hidden = ?, balance = ?, updated_at = ?, business = ? WHERE id = ?')
    .bind(str(body.name, 80) || a.name, type, str(body.owner, 20) || a.owner, body.hidden ? 1 : 0, balance,
      a.source === 'manual' && 'balance' in body ? Date.now() : a.updated_at, business, a.id).run();
  // Marking an account as the business account moves its transactions over too.
  if (business !== a.business) await db.prepare('UPDATE transactions SET business = ? WHERE account_id = ?').bind(business, a.id).run();
  return json({ ok: true });
});
route('DELETE', '/api/accounts/:id', async ({ db, params }) => {
  await db.batch([
    db.prepare('DELETE FROM transactions WHERE account_id = ?').bind(params.id),
    db.prepare('DELETE FROM accounts WHERE id = ?').bind(params.id),
  ]);
  return json({ ok: true });
});

// ---------- categories & rules ----------
route('POST', '/api/categories', async ({ db, body }) => {
  const name = str(body.name, 40) || bad('Name the category.');
  const kind = ['expense', 'income', 'transfer'].includes(body.kind) ? body.kind : 'expense';
  const scope = body.scope === 'business' ? 'business' : 'household';
  const res = await db.prepare('INSERT INTO categories (name, icon, kind, budget, sort, scope) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(name, str(body.icon, 8) || '•', kind, cents(body.budget) ?? 0, scope === 'business' ? 350 : 50, scope).run();
  return json({ id: res.meta.last_row_id });
});
route('PATCH', '/api/categories/:id', async ({ db, params, body }) => {
  const c = await db.prepare('SELECT * FROM categories WHERE id = ?').bind(params.id).first();
  if (!c) throw new HttpError(404, 'Category not found.');
  const kind = ['expense', 'income', 'transfer'].includes(body.kind) ? body.kind : c.kind;
  const scope = body.scope === 'business' || body.scope === 'household' ? body.scope : c.scope;
  await db.prepare('UPDATE categories SET name = ?, icon = ?, kind = ?, budget = ?, scope = ? WHERE id = ?')
    .bind(str(body.name, 40) || c.name, str(body.icon, 8) || c.icon, kind, 'budget' in body ? cents(body.budget) ?? 0 : c.budget, scope, c.id).run();
  return json({ ok: true });
});
route('DELETE', '/api/categories/:id', async ({ db, params }) => {
  await db.prepare('DELETE FROM categories WHERE id = ?').bind(params.id).run();
  return json({ ok: true });
});
route('POST', '/api/rules', async ({ db, body }) => {
  const match = str(body.match_text, 80) || bad('Enter the text to match.');
  const cat = int(body.category_id) || bad('Pick a category.');
  const business = body.business || (await db.prepare(`SELECT scope FROM categories WHERE id = ?`).bind(cat).first())?.scope === 'business' ? 1 : 0;
  await db.prepare('INSERT INTO rules (match_text, category_id, business) VALUES (?, ?, ?)').bind(match, cat, business).run();
  // Apply to existing transactions that are uncategorized.
  const r = await db.prepare(`UPDATE transactions SET category_id = ?, business = MAX(business, ?) WHERE category_id IS NULL AND LOWER(description) LIKE ?`)
    .bind(cat, business, `%${match.toLowerCase()}%`).run();
  return json({ ok: true, updated: r.meta.changes });
});
route('DELETE', '/api/rules/:id', async ({ db, params }) => {
  await db.prepare('DELETE FROM rules WHERE id = ?').bind(params.id).run();
  return json({ ok: true });
});

// ---------- transactions ----------
const catScope = async (db, id) => (id ? (await db.prepare('SELECT scope FROM categories WHERE id = ?').bind(id).first())?.scope : null);

route('POST', '/api/transactions', async ({ db, user, body }) => {
  if (!isDate(body.date)) bad('Pick a date.');
  const amount = cents(body.amount);
  if (amount === null || amount === 0) bad('Enter an amount.');
  const description = str(body.description, 200) || bad('Add a description.');
  const business = body.business || (await catScope(db, int(body.category_id))) === 'business' ? 1 : 0;
  const res = await db.prepare(
    `INSERT INTO transactions (account_id, date, amount, description, category_id, notes, source, created_by, created_at, business)
     VALUES (?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?)`
  ).bind(int(body.account_id), body.date, amount, description, int(body.category_id), str(body.notes, 500), user.id, Date.now(), business).run();
  return json({ id: res.meta.last_row_id });
});

// Change many at once: { ids: [...], category_id?, business? }.
route('POST', '/api/transactions/bulk', async ({ db, body }) => {
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(int).filter((n) => n > 0).slice(0, 1000);
  if (!ids.length) bad('Pick some transactions.');
  const sets = [], args = [];
  if ('category_id' in body) {
    const cat = int(body.category_id);
    sets.push('category_id = ?', 'splits = NULL'); args.push(cat);
    if ((await catScope(db, cat)) === 'business') { sets.push('business = 1'); }
  }
  if ('business' in body) { sets.push('business = ?'); args.push(body.business ? 1 : 0); }
  if (!sets.length) bad('Nothing to change.');
  const stmts = [];
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    stmts.push(db.prepare(`UPDATE transactions SET ${sets.join(', ')} WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...args, ...chunk));
  }
  await db.batch(stmts);
  return json({ updated: ids.length });
});

// Split one charge across categories, or pass splits: null to undo.
route('PUT', '/api/transactions/:id/splits', async ({ db, params, body }) => {
  const t = await db.prepare('SELECT * FROM transactions WHERE id = ?').bind(params.id).first();
  if (!t) throw new HttpError(404, 'Transaction not found.');
  if (!body.splits) {
    await db.prepare('UPDATE transactions SET splits = NULL WHERE id = ?').bind(t.id).run();
    return json({ ok: true });
  }
  const parts = (Array.isArray(body.splits) ? body.splits : []).slice(0, 12).map((p) => ({ category_id: int(p.category_id), amount: Math.abs(cents(p.amount) ?? 0) * Math.sign(t.amount) })).filter((p) => p.amount);
  if (parts.length < 2) bad('A split needs at least two parts.');
  const sum = parts.reduce((s, p) => s + p.amount, 0);
  if (sum !== t.amount) bad(`The parts add up to ${(Math.abs(sum) / 100).toFixed(2)}, but the charge is ${(Math.abs(t.amount) / 100).toFixed(2)}.`);
  for (const p of parts) p.business = (await catScope(db, p.category_id)) === 'business' ? 1 : 0;
  // The biggest part's category becomes the charge's main category.
  const main = [...parts].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0];
  await db.prepare('UPDATE transactions SET splits = ?, category_id = ? WHERE id = ?').bind(JSON.stringify(parts), main.category_id, t.id).run();
  return json({ ok: true });
});

route('PATCH', '/api/transactions/:id', async ({ db, params, body }) => {
  const t = await db.prepare('SELECT * FROM transactions WHERE id = ?').bind(params.id).first();
  if (!t) throw new HttpError(404, 'Transaction not found.');
  const editable = t.source !== 'simplefin';
  const category = 'category_id' in body ? int(body.category_id) : t.category_id;
  // Business if you say so, or if you picked a business category.
  let business = 'business' in body ? (body.business ? 1 : 0) : t.business;
  if (category !== t.category_id && (await catScope(db, category)) === 'business') business = 1;
  await db.prepare('UPDATE transactions SET category_id = ?, business = ?, notes = ?, description = ?, amount = ?, date = ? WHERE id = ?').bind(
    category, business,
    'notes' in body ? str(body.notes, 500) : t.notes,
    'description' in body ? str(body.description, 200) || t.description : t.description,
    editable && 'amount' in body ? cents(body.amount) ?? t.amount : t.amount,
    editable && isDate(body.date) ? body.date : t.date,
    t.id,
  ).run();
  let updated = 0;
  // "Do this for all of them": recategorize matching transactions and remember it as a rule.
  if (body.applyToSimilar && category) {
    const key = normalize(t.description);
    const all = (await db.prepare('SELECT id, description FROM transactions WHERE id <> ?').bind(t.id).all()).results;
    const ids = all.filter((x) => normalize(x.description) === key).map((x) => x.id);
    for (let i = 0; i < ids.length; i += 90) {
      const chunk = ids.slice(i, i + 90);
      const r = await db.prepare(`UPDATE transactions SET category_id = ?, business = ? WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(category, business, ...chunk).run();
      updated += r.meta.changes;
    }
    if (key.length >= 3 && !(await db.prepare('SELECT 1 FROM rules WHERE LOWER(match_text) = ?').bind(key).first())) {
      await db.prepare('INSERT INTO rules (match_text, category_id, business) VALUES (?, ?, ?)').bind(key, category, business).run();
    }
  }
  return json({ ok: true, updated });
});

route('DELETE', '/api/transactions/:id', async ({ db, params }) => {
  const t = await db.prepare('SELECT source FROM transactions WHERE id = ?').bind(params.id).first();
  if (!t) throw new HttpError(404, 'Transaction not found.');
  if (t.source === 'simplefin') bad('Bank transactions can’t be deleted; they would come back on the next sync. Categorize it as Transfer to leave it out of spending.');
  await db.prepare('DELETE FROM transactions WHERE id = ?').bind(params.id).run();
  return json({ ok: true });
});

// CSV import: the browser parses the file and sends clean rows.
route('POST', '/api/transactions/import', async ({ db, user, body }) => {
  const rows = Array.isArray(body.rows) ? body.rows.slice(0, 5000) : bad('No rows to import.');
  const accountId = int(body.account_id) || bad('Pick which account this file is from.');
  const acct = await db.prepare('SELECT business FROM accounts WHERE id = ?').bind(accountId).first();
  if (!acct) bad('Account not found.');
  const categorize = await makeCategorizer(db);
  const seen = new Map();
  const stmts = [];
  for (const r of rows) {
    if (!isDate(r.date)) continue;
    const amount = cents(r.amount);
    const description = str(r.description, 200);
    if (!amount || !description) continue;
    const base = `${r.date}|${amount}|${description.toLowerCase()}`;
    const n = (seen.get(base) || 0) + 1; // two identical coffees on one day are both real
    seen.set(base, n);
    const extId = 'csv:' + (await sha256(`${base}|${n}`)).slice(0, 24);
    stmts.push(db.prepare(
      `INSERT OR IGNORE INTO transactions (account_id, ext_id, date, amount, description, category_id, source, created_by, created_at, business)
       VALUES (?, ?, ?, ?, ?, ?, 'csv', ?, ?, ?)`
    ).bind(accountId, extId, r.date, amount, description, categorize(description, amount), user.id, Date.now(),
      acct.business || categorize.isBusiness(description, categorize(description, amount)) ? 1 : 0));
  }
  let added = 0;
  for (let i = 0; i < stmts.length; i += 50) {
    const res = await db.batch(stmts.slice(i, i + 50));
    added += res.reduce((s, x) => s + (x.meta.changes || 0), 0);
  }
  await matchBills(db);
  return json({ ok: true, added, skipped: stmts.length - added });
});

// ---------- bills ----------
const billFields = (body, old = {}) => {
  const due = 'due_day' in body ? int(body.due_day) : old.due_day;
  if (!(due >= 1 && due <= 31)) bad('Due day must be 1–31.');
  const amount = 'amount' in body ? cents(body.amount) : old.amount;
  if (amount === null || amount === undefined || amount < 0) bad('Enter the bill amount.');
  return [
    str(body.name, 80) || old.name || bad('Name the bill.'), amount, due,
    'category_id' in body ? int(body.category_id) : old.category_id ?? null,
    'autopay' in body ? (body.autopay ? 1 : 0) : old.autopay ?? 0,
    'match_text' in body ? str(body.match_text, 80) || null : old.match_text ?? null,
    'notes' in body ? str(body.notes, 300) || null : old.notes ?? null,
    'active' in body ? (body.active ? 1 : 0) : old.active ?? 1,
  ];
};
route('POST', '/api/bills', async ({ db, body }) => {
  const res = await db.prepare('INSERT INTO bills (name, amount, due_day, category_id, autopay, match_text, notes, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(...billFields(body)).run();
  await matchBills(db);
  return json({ id: res.meta.last_row_id });
});
route('PATCH', '/api/bills/:id', async ({ db, params, body }) => {
  const b = await db.prepare('SELECT * FROM bills WHERE id = ?').bind(params.id).first();
  if (!b) throw new HttpError(404, 'Bill not found.');
  await db.prepare('UPDATE bills SET name = ?, amount = ?, due_day = ?, category_id = ?, autopay = ?, match_text = ?, notes = ?, active = ? WHERE id = ?')
    .bind(...billFields(body, b), b.id).run();
  await matchBills(db);
  return json({ ok: true });
});
route('DELETE', '/api/bills/:id', async ({ db, params }) => {
  await db.prepare('DELETE FROM bills WHERE id = ?').bind(params.id).run();
  return json({ ok: true });
});
route('POST', '/api/bills/:id/pay', async ({ db, user, params, body }) => {
  const b = await db.prepare('SELECT * FROM bills WHERE id = ?').bind(params.id).first();
  if (!b) throw new HttpError(404, 'Bill not found.');
  if (!isMonth(body.month)) bad('Missing month.');
  const paidOn = isDate(body.paid_on) ? body.paid_on : new Date().toISOString().slice(0, 10);
  await db.prepare(`INSERT INTO bill_payments (bill_id, month, amount, paid_on, paid_by) VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(bill_id, month) DO UPDATE SET amount = excluded.amount, paid_on = excluded.paid_on, paid_by = excluded.paid_by`)
    .bind(b.id, body.month, cents(body.amount) ?? b.amount, paidOn, user.id).run();
  return json({ ok: true });
});
route('DELETE', '/api/bills/:id/pay/:month', async ({ db, params }) => {
  await db.prepare('DELETE FROM bill_payments WHERE bill_id = ? AND month = ?').bind(params.id, params.month).run();
  return json({ ok: true });
});

// ---------- goals ----------
route('POST', '/api/goals', async ({ db, body }) => {
  const name = str(body.name, 60) || bad('Name the goal.');
  const target = cents(body.target) || bad('Enter a target amount.');
  const res = await db.prepare('INSERT INTO goals (name, icon, target, saved, target_date) VALUES (?, ?, ?, ?, ?)')
    .bind(name, str(body.icon, 8) || '🎯', target, cents(body.saved) ?? 0, isDate(body.target_date) ? body.target_date : null).run();
  return json({ id: res.meta.last_row_id });
});
route('PATCH', '/api/goals/:id', async ({ db, params, body, user }) => {
  const g = await db.prepare('SELECT * FROM goals WHERE id = ?').bind(params.id).first();
  if (!g) throw new HttpError(404, 'Goal not found.');
  const saved = 'add' in body ? Math.max(0, g.saved + (cents(body.add) || 0)) : 'saved' in body ? cents(body.saved) ?? g.saved : g.saved;
  await db.prepare('UPDATE goals SET name = ?, icon = ?, target = ?, saved = ?, target_date = ? WHERE id = ?').bind(
    str(body.name, 60) || g.name, str(body.icon, 8) || g.icon, 'target' in body ? cents(body.target) || g.target : g.target, saved,
    'target_date' in body ? (isDate(body.target_date) ? body.target_date : null) : g.target_date, g.id).run();
  // Remember when money was added, so it counts against that paycheck.
  if ('add' in body && saved !== g.saved) {
    await db.prepare('INSERT INTO goal_contributions (goal_id, amount, date, user_id) VALUES (?, ?, ?, ?)')
      .bind(g.id, saved - g.saved, isDate(body.date) ? body.date : new Date().toISOString().slice(0, 10), user.id).run();
  }
  return json({ ok: true });
});
route('DELETE', '/api/goals/:id', async ({ db, params }) => {
  await db.prepare('DELETE FROM goals WHERE id = ?').bind(params.id).run();
  return json({ ok: true });
});

// ---------- bank connection ----------
route('POST', '/api/bank/connect', async ({ db, env, body }) => {
  const token = str(body.token, 2000) || bad('Paste your SimpleFIN setup token.');
  let accessUrl;
  try { accessUrl = await claimSetupToken(token); } catch (e) { bad(e.message); }
  await setSetting(db, 'simplefin_access', accessUrl);
  await setSetting(db, 'last_sync_ok_at', null);
  const result = await syncBank(env);
  return json(result);
});
route('POST', '/api/bank/sync', async ({ env }) => json(await syncBank(env)));
route('DELETE', '/api/bank', async ({ db }) => {
  await setSetting(db, 'simplefin_access', null);
  await setSetting(db, 'last_sync_ok_at', null);
  return json({ ok: true });
});

// ---------- export ----------
route('GET', '/api/export', async ({ db }) => {
  const tables = ['accounts', 'categories', 'transactions', 'rules', 'bills', 'bill_payments', 'goals'];
  const out = { exported_at: new Date().toISOString() };
  for (const t of tables) out[t] = (await db.prepare(`SELECT * FROM ${t}`).all()).results;
  return json(out, 200, { 'Content-Disposition': `attachment; filename="budget-export-${out.exported_at.slice(0, 10)}.json"` });
});
