// Bank connection through SimpleFIN Bridge (https://beta-bridge.simplefin.org).
// SimpleFIN is read-only: it can see balances and transactions, never move money.
// Flow: you create a "setup token" on the SimpleFIN site, paste it into Settings,
// and this worker trades it once for a private access URL that it keeps in the database.

const toCents = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

export function localDate(unixSeconds, tz) {
  const d = new Date(unixSeconds * 1000);
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export async function getSetting(db, key, fallback = null) {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  return row ? row.value : fallback;
}
export async function setSetting(db, key, value) {
  if (value === null || value === undefined) return db.prepare('DELETE FROM settings WHERE key = ?').bind(key).run();
  return db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(key, String(value)).run();
}

// Trade a one-time setup token for the long-lived access URL.
export async function claimSetupToken(token) {
  let claimUrl;
  try {
    claimUrl = atob(token.trim());
    const u = new URL(claimUrl);
    if (u.protocol !== 'https:') throw new Error();
  } catch {
    throw new Error('That does not look like a SimpleFIN setup token. Copy the whole token from the SimpleFIN site.');
  }
  const res = await fetch(claimUrl, { method: 'POST', headers: { 'Content-Length': '0' } });
  if (!res.ok) {
    throw new Error(res.status === 403
      ? 'SimpleFIN says this token was already used or has expired. Make a new setup token and try again.'
      : `SimpleFIN could not claim the token (HTTP ${res.status}).`);
  }
  const accessUrl = (await res.text()).trim();
  new URL(accessUrl); // throws if malformed
  return accessUrl;
}

async function fetchAccounts(accessUrl, startUnix) {
  const u = new URL(accessUrl);
  const auth = 'Basic ' + btoa(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`);
  u.username = '';
  u.password = '';
  const base = u.toString().replace(/\/$/, '');
  const res = await fetch(`${base}/accounts?start-date=${startUnix}&pending=1`, { headers: { Authorization: auth } });
  if (res.status === 403) throw new Error('SimpleFIN refused access. The connection may have been revoked; reconnect in Settings.');
  if (!res.ok) throw new Error(`SimpleFIN returned HTTP ${res.status}.`);
  return res.json();
}

const guessType = (name) => {
  const n = name.toLowerCase();
  if (/credit|card|visa|mastercard|amex|discover/.test(n)) return 'credit';
  if (/sav|money market|cd\b/.test(n)) return 'savings';
  if (/loan|mortgage|auto|heloc/.test(n)) return 'loan';
  if (/401|ira|brokerage|invest|hsa|roth/.test(n)) return 'investment';
  return 'checking';
};

// Pick a category for a new transaction: your rules first, then whatever you
// chose last time for the same description, then a few safe built-in guesses.
export async function makeCategorizer(db) {
  const rules = (await db.prepare(
    'SELECT match_text, category_id, business FROM rules ORDER BY LENGTH(match_text) DESC'
  ).all()).results;
  const learned = new Map();
  const past = (await db.prepare(
    `SELECT description, category_id FROM transactions WHERE category_id IS NOT NULL ORDER BY date ASC`
  ).all()).results;
  for (const p of past) learned.set(normalize(p.description), p.category_id);
  const cats = (await db.prepare('SELECT id, name, scope FROM categories').all()).results;
  const businessCats = new Set(cats.filter((c) => c.scope === 'business').map((c) => c.id));
  const byName = (n) => cats.find((c) => c.name.toLowerCase() === n.toLowerCase())?.id ?? null;
  const builtins = [
    [/payroll|direct dep|salary|paycheck/i, byName('Paycheck'), (a) => a > 0],
    [/transfer|xfer|payment thank you|autopay payment|online payment.*thank/i, byName('Transfer')],
    [/kroger|walmart|aldi|heb\b|h-e-b|costco|safeway|publix|trader joe|whole foods|grocery|sprouts|target/i, byName('Groceries'), (a) => a < 0],
    [/shell|exxon|chevron|bp\b|valero|qt\b|quiktrip|circle k|speedway|marathon|fuel|gas station/i, byName('Gas & auto'), (a) => a < 0],
    [/mcdonald|chick-fil|starbucks|chipotle|taco|pizza|restaurant|doordash|uber eats|grubhub|cafe|coffee|burger|sonic/i, byName('Dining out'), (a) => a < 0],
    [/netflix|spotify|hulu|disney|youtube|apple\.com\/bill|amazon prime|max\.com|paramount/i, byName('Subscriptions'), (a) => a < 0],
    [/amazon|amzn/i, byName('Shopping'), (a) => a < 0],
    [/verizon|at&t|t-mobile|comcast|xfinity|spectrum|internet/i, byName('Phone & internet'), (a) => a < 0],
    [/electric|energy|water|utility|gas co|atmos/i, byName('Utilities'), (a) => a < 0],
    [/geico|state farm|progressive|allstate|insurance/i, byName('Insurance'), (a) => a < 0],
    [/pharmacy|cvs|walgreens|medical|dental|clinic|hospital|doctor/i, byName('Health'), (a) => a < 0],
    [/church|tithe|donation|charity/i, byName('Giving'), (a) => a < 0],
  ];
  const categorize = (description, amount) => {
    const d = description.toLowerCase();
    for (const r of rules) if (d.includes(r.match_text.toLowerCase())) return r.category_id;
    const hit = learned.get(normalize(description));
    if (hit) return hit;
    for (const [re, id, when] of builtins) if (id && re.test(description) && (!when || when(amount))) return id;
    return null;
  };
  // Small charges at a gas station are drinks and snacks, not fuel.
  const gasId = byName('Gas & auto'), snackId = byName('Snacks & drinks');
  const station = /maverik|casey|quiktrip|\bqt\b|shell|phillips 66|conoco|love's|pilot|cenex|rapid roberts|circle k|hollister food m|qstore|exxon|valero|kum & go|murphy/i;
  const SNACK_UNDER = 2500;
  const withSnacks = (description, amount) => {
    const id = categorize(description, amount);
    if (snackId && (id === gasId || id === snackId) && station.test(description)) return amount < 0 && -amount < SNACK_UNDER ? snackId : gasId;
    return id;
  };
  // A business rule, or a business category, marks the transaction as Golden Doodle business.
  withSnacks.isBusiness = (description, categoryId) => {
    const d = description.toLowerCase();
    return businessCats.has(categoryId) || rules.some((r) => r.business && d.includes(r.match_text.toLowerCase()));
  };
  return withSnacks;
}

// Strip card numbers, dates and reference codes so repeat merchants match.
export const normalize = (s) => String(s).toLowerCase().replace(/[#*]?\d[\d\-/.]{2,}/g, '').replace(/\s+/g, ' ').trim();

export async function syncBank(env) {
  const db = env.DB;
  const accessUrl = await getSetting(db, 'simplefin_access');
  if (!accessUrl) return { ok: false, error: 'No bank connection yet.' };
  const tz = await getSetting(db, 'timezone', 'America/Chicago');
  const last = Number(await getSetting(db, 'last_sync_ok_at', 0));
  // First sync reaches back 89 days (SimpleFIN's limit is 90); later syncs overlap a week to catch late postings.
  const startMs = Math.max(last ? last - 7 * 864e5 : 0, Date.now() - 89 * 864e5);
  const now = Date.now();
  let data;
  try {
    data = await fetchAccounts(accessUrl, Math.floor(startMs / 1000));
  } catch (e) {
    await setSetting(db, 'last_sync_at', now);
    await setSetting(db, 'last_sync_error', e.message);
    return { ok: false, error: e.message };
  }

  const categorize = await makeCategorizer(db);
  let added = 0;
  for (const a of data.accounts || []) {
    const balance = toCents(a.balance);
    const available = a['available-balance'] != null ? toCents(a['available-balance']) : null;
    const org = a.org?.name || a.org?.domain || null;
    await db.prepare(
      `INSERT INTO accounts (source, ext_id, name, org, type, balance, available, updated_at)
       VALUES ('simplefin', ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(source, ext_id) DO UPDATE SET org = excluded.org, balance = excluded.balance,
         available = excluded.available, updated_at = excluded.updated_at`
    ).bind(a.id, a.name, org, guessType(a.name), balance, available, now).run();
    const acct = await db.prepare(`SELECT id, business FROM accounts WHERE source = 'simplefin' AND ext_id = ?`).bind(a.id).first();

    // Pending charges get new ids when they post, so replace them on every sync. Keep any category you
    // gave a pending one (e.g. marking a deposit as a bonus) by carrying it to the matching new charge.
    const oldPending = (await db.prepare(
      `SELECT amount, date, category_id, business, splits FROM transactions WHERE account_id = ? AND pending = 1 AND source = 'simplefin'`
    ).bind(acct.id).all()).results;
    const carryOver = (amount, date) => {
      const day = Date.parse(date);
      const i = oldPending.findIndex((p) => p.amount === amount && p.category_id != null && Math.abs(Date.parse(p.date) - day) <= 6 * 864e5);
      return i < 0 ? null : oldPending.splice(i, 1)[0];
    };
    const stmts = [db.prepare(`DELETE FROM transactions WHERE account_id = ? AND pending = 1 AND source = 'simplefin'`).bind(acct.id)];
    const existing = new Set((await db.prepare(
      `SELECT ext_id FROM transactions WHERE account_id = ? AND pending = 0`
    ).bind(acct.id).all()).results.map((r) => r.ext_id));

    for (const t of a.transactions || []) {
      const amount = toCents(t.amount);
      const description = (t.payee || t.description || t.memo || 'Transaction').trim().slice(0, 200);
      const date = localDate(t.transacted_at || t.posted, tz);
      const pending = t.pending ? 1 : 0;
      if (!pending && existing.has(t.id)) {
        stmts.push(db.prepare(`UPDATE transactions SET amount = ?, date = ? WHERE account_id = ? AND ext_id = ?`)
          .bind(amount, date, acct.id, t.id));
        continue;
      }
      added++;
      const prior = carryOver(amount, date);
      const cat = prior ? prior.category_id : categorize(description, amount);
      stmts.push(db.prepare(
        `INSERT INTO transactions (account_id, ext_id, date, amount, description, category_id, pending, source, created_at, business, splits)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'simplefin', ?, ?, ?)
         ON CONFLICT(account_id, ext_id) DO UPDATE SET amount = excluded.amount, date = excluded.date, pending = excluded.pending`
      ).bind(acct.id, t.id, date, amount, description, cat, pending, now, acct.business || (prior ? prior.business : categorize.isBusiness(description, cat)) ? 1 : 0, prior?.splits ?? null));
    }
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  }

  await mergeManual(db);
  await matchBills(db);
  const errors = (data.errors || []).join(' ').trim();
  await setSetting(db, 'last_sync_at', now);
  await setSetting(db, 'last_sync_ok_at', now);
  await setSetting(db, 'last_sync_error', errors || null);
  return { ok: true, accounts: (data.accounts || []).length, added, warning: errors || undefined };
}

// Mark bills paid when a matching bank charge shows up in the same month.
export async function matchBills(db) {
  const bills = (await db.prepare(
    `SELECT id, amount, due_day, match_text, category_id FROM bills WHERE active = 1 AND match_text IS NOT NULL AND TRIM(match_text) <> ''`
  ).all()).results;
  if (!bills.length) return 0;
  const today = new Date();
  const months = [0, 1].map((back) => {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1));
    return d.toISOString().slice(0, 7);
  });
  let marked = 0;
  for (const bill of bills) {
    for (const month of months) {
      // A bill you checked off by hand still gets linked to the bank charge when it posts,
      // so the paid amount becomes the real one.
      const paid = await db.prepare('SELECT txn_id FROM bill_payments WHERE bill_id = ? AND month = ?').bind(bill.id, month).first();
      if (paid && paid.txn_id) continue;
      const txn = await db.prepare(
        `SELECT id, amount, date FROM transactions
         WHERE amount < 0 AND business = 0 AND date LIKE ? AND LOWER(description) LIKE ?
           AND id NOT IN (SELECT txn_id FROM bill_payments WHERE txn_id IS NOT NULL)
         ORDER BY ABS(ABS(amount) - ?) ASC, ABS(CAST(substr(date, 9, 2) AS INTEGER) - ?) ASC LIMIT 1`
      ).bind(`${month}-%`, `%${bill.match_text.toLowerCase().trim()}%`, bill.amount, bill.due_day).first();
      if (!txn) continue;
      if (paid) {
        await db.prepare('UPDATE bill_payments SET amount = ?, paid_on = ?, txn_id = ? WHERE bill_id = ? AND month = ?')
          .bind(Math.abs(txn.amount), txn.date, txn.id, bill.id, month).run();
      } else {
        await db.prepare(
          `INSERT OR IGNORE INTO bill_payments (bill_id, month, amount, paid_on, txn_id) VALUES (?, ?, ?, ?, ?)`
        ).bind(bill.id, month, Math.abs(txn.amount), txn.date, txn.id).run();
      }
      // Give the bank charge the bill's category if it doesn't have one yet.
      if (bill.category_id) {
        await db.prepare('UPDATE transactions SET category_id = ? WHERE id = ? AND category_id IS NULL').bind(bill.category_id, txn.id).run();
      }
      marked++;
    }
  }
  return marked;
}

// Something you added by hand (to see it right away) is replaced by the bank's copy once it arrives:
// same amount, within a few days, in the same account (or no account), and synced after you added it.
// Your category, business flag and note move to the bank's copy.
export async function mergeManual(db) {
  const since = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);
  const manual = (await db.prepare(
    `SELECT id, account_id, date, amount, category_id, business, notes, splits, created_at FROM transactions
     WHERE source = 'manual' AND date >= ? ORDER BY date`).bind(since).all()).results;
  const claimed = new Set();
  for (const m of manual) {
    const cands = (await db.prepare(
      `SELECT id, date FROM transactions WHERE source = 'simplefin' AND amount = ?
         AND date BETWEEN date(?, '-3 days') AND date(?, '+7 days')
         AND (? IS NULL OR account_id = ?) AND created_at >= ?
       ORDER BY ABS(julianday(date) - julianday(?)), id`
    ).bind(m.amount, m.date, m.date, m.account_id, m.account_id, m.created_at, m.date).all()).results;
    const hit = cands.find((c) => !claimed.has(c.id));
    if (!hit) continue;
    claimed.add(hit.id);
    await db.batch([
      db.prepare(`UPDATE transactions SET category_id = COALESCE(?, category_id), business = MAX(business, ?),
                  notes = COALESCE(notes, ?), splits = COALESCE(splits, ?) WHERE id = ?`).bind(m.category_id, m.business, m.notes, m.splits, hit.id),
      db.prepare('DELETE FROM transactions WHERE id = ?').bind(m.id),
    ]);
  }
}
