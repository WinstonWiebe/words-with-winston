var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/schema.js
var SCHEMA_VERSION = 4;
var SCHEMA = `CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  email       TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  pw_hash     TEXT NOT NULL,
  pw_salt     TEXT NOT NULL,
  color       TEXT NOT NULL DEFAULT '#257de0',
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invites (
  code_hash   TEXT PRIMARY KEY,
  created_by  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER
);

CREATE TABLE IF NOT EXISTS login_attempts (
  key         TEXT PRIMARY KEY,
  failures    INTEGER NOT NULL DEFAULT 0,
  last_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  source      TEXT NOT NULL DEFAULT 'manual',      -- manual | simplefin
  ext_id      TEXT,
  name        TEXT NOT NULL,
  org         TEXT,
  type        TEXT NOT NULL DEFAULT 'checking',    -- checking | savings | credit | loan | investment | cash
  balance     INTEGER NOT NULL DEFAULT 0,
  available   INTEGER,
  owner       TEXT NOT NULL DEFAULT 'joint',       -- joint | user id
  hidden      INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER,
  UNIQUE (source, ext_id)
);

CREATE TABLE IF NOT EXISTS categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  icon        TEXT NOT NULL DEFAULT '\u2022',
  kind        TEXT NOT NULL DEFAULT 'expense',     -- expense | income | transfer
  budget      INTEGER NOT NULL DEFAULT 0,          -- monthly budget, cents
  sort        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS transactions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id  INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  ext_id      TEXT,
  date        TEXT NOT NULL,                       -- YYYY-MM-DD
  amount      INTEGER NOT NULL,
  description TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  notes       TEXT,
  pending     INTEGER NOT NULL DEFAULT 0,
  source      TEXT NOT NULL DEFAULT 'manual',      -- manual | csv | simplefin
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL,
  UNIQUE (account_id, ext_id)
);
CREATE INDEX IF NOT EXISTS idx_txn_date ON transactions(date);

CREATE TABLE IF NOT EXISTS rules (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  match_text  TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS bills (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  amount      INTEGER NOT NULL,
  due_day     INTEGER NOT NULL,                    -- 1..31 (31 means last day of month)
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  autopay     INTEGER NOT NULL DEFAULT 0,
  match_text  TEXT,                                -- text to find in bank transactions to auto-mark paid
  notes       TEXT,
  active      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS bill_payments (
  bill_id     INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  month       TEXT NOT NULL,                       -- YYYY-MM
  amount      INTEGER NOT NULL,
  paid_on     TEXT NOT NULL,                       -- YYYY-MM-DD
  txn_id      INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  paid_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (bill_id, month)
);

CREATE TABLE IF NOT EXISTS goals (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  icon        TEXT NOT NULL DEFAULT '\u{1F3AF}',
  target      INTEGER NOT NULL,
  saved       INTEGER NOT NULL DEFAULT 0,
  target_date TEXT
);
`;
var SEED = `INSERT INTO categories (name, icon, kind, budget, sort) VALUES
  ('Groceries',      '\u{1F6D2}', 'expense', 0, 1),
  ('Dining out',     '\u{1F354}', 'expense', 0, 2),
  ('Gas & auto',     '\u26FD', 'expense', 0, 3),
  ('Housing',        '\u{1F3E0}', 'expense', 0, 4),
  ('Utilities',      '\u{1F4A1}', 'expense', 0, 5),
  ('Insurance',      '\u{1F6E1}\uFE0F', 'expense', 0, 6),
  ('Phone & internet','\u{1F4F1}', 'expense', 0, 7),
  ('Subscriptions',  '\u{1F501}', 'expense', 0, 8),
  ('Shopping',       '\u{1F6CD}\uFE0F', 'expense', 0, 9),
  ('Health',         '\u{1FA7A}', 'expense', 0, 10),
  ('Kids',           '\u{1F9F8}', 'expense', 0, 11),
  ('Giving',         '\u{1F932}', 'expense', 0, 12),
  ('Entertainment',  '\u{1F3AC}', 'expense', 0, 13),
  ('Travel',         '\u2708\uFE0F', 'expense', 0, 14),
  ('Debt payments',  '\u{1F4B3}', 'expense', 0, 15),
  ('Snacks & drinks','\u{1F964}', 'expense', 0, 3),
  ('Other',          '\u{1F4E6}', 'expense', 0, 99),
  ('Paycheck',       '\u{1F4B5}', 'income',  0, 100),
  ('Other income',   '\u2795', 'income',  0, 101),
  ('Transfer',       '\u{1F504}', 'transfer',0, 200);
`;
var MIGRATIONS = {
  2: [
    // Golden Doodle of the Ozarks: business transactions, categories, rules and accounts.
    `ALTER TABLE transactions ADD COLUMN business INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE categories ADD COLUMN scope TEXT NOT NULL DEFAULT 'household'`,
    `ALTER TABLE rules ADD COLUMN business INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE accounts ADD COLUMN business INTEGER NOT NULL DEFAULT 0`,
    `INSERT INTO categories (name, icon, kind, budget, sort, scope) VALUES
      ('Puppy sales', '\u{1F436}', 'income', 0, 300, 'business'),
      ('Deposits received', '\u{1F91D}', 'income', 0, 301, 'business'),
      ('Dog food & supplies', '\u{1F9B4}', 'expense', 0, 310, 'business'),
      ('Vet & health testing', '\u{1FA7A}', 'expense', 0, 311, 'business'),
      ('Breeding & stud fees', '\u{1F43E}', 'expense', 0, 312, 'business'),
      ('Marketing & website', '\u{1F4E3}', 'expense', 0, 313, 'business'),
      ('Licenses & fees', '\u{1F4DC}', 'expense', 0, 314, 'business'),
      ('Equipment & kennels', '\u{1F3E0}', 'expense', 0, 315, 'business'),
      ('Mileage & travel', '\u{1F697}', 'expense', 0, 316, 'business'),
      ('Other business', '\u{1F4E6}', 'expense', 0, 317, 'business')`,
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('business_name', 'Golden Doodle of the Ozarks')`
  ],
  3: [
    // Dated goal deposits, so money added to a goal counts against that paycheck's Safe to spend.
    `CREATE TABLE IF NOT EXISTS goal_contributions (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
      amount  INTEGER NOT NULL,
      date    TEXT NOT NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL
    )`,
    `CREATE INDEX IF NOT EXISTS goal_contributions_date ON goal_contributions (date)`
  ],
  4: [
    // One charge split across categories: JSON [{ category_id, amount }] with amounts summing to the charge.
    `ALTER TABLE transactions ADD COLUMN splits TEXT`
  ]
};

// src/auth.js
var enc = new TextEncoder();
var ITERATIONS = 1e5;
var SESSION_DAYS = 30;
var MAX_FAILURES = 8;
var LOCK_MS = 15 * 60 * 1e3;
var hex = /* @__PURE__ */ __name((buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""), "hex");
var randomToken = /* @__PURE__ */ __name((bytes = 32) => {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}, "randomToken");
var sha256 = /* @__PURE__ */ __name(async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s))), "sha256");
async function hashPassword(password, saltHex) {
  const salt = saltHex ? Uint8Array.from(saltHex.match(/../g).map((h) => parseInt(h, 16))) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, key, 256);
  return { hash: hex(bits), salt: hex(salt) };
}
__name(hashPassword, "hashPassword");
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
__name(safeEqual, "safeEqual");
function passwordProblem(pw) {
  if (typeof pw !== "string" || pw.length < 10) return "Use at least 10 characters.";
  if (pw.length > 200) return "That password is too long.";
  return null;
}
__name(passwordProblem, "passwordProblem");
async function createSession(db, userId) {
  const token = randomToken();
  const now = Date.now();
  await db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").bind(await sha256(token), userId, now + SESSION_DAYS * 864e5, now).run();
  await db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now).run();
  return token;
}
__name(createSession, "createSession");
function sessionCookie(token, secure) {
  const maxAge = token ? SESSION_DAYS * 86400 : 0;
  return `sid=${token || ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}
__name(sessionCookie, "sessionCookie");
function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part2 of header.split(";")) {
    const [k, ...v] = part2.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}
__name(readCookie, "readCookie");
async function currentUser(db, request) {
  const token = readCookie(request, "sid");
  if (!token) return null;
  const row = await db.prepare(
    `SELECT u.id, u.email, u.name, u.color, s.token_hash FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`
  ).bind(await sha256(token), Date.now()).first();
  return row || null;
}
__name(currentUser, "currentUser");
async function isLocked(db, keys) {
  for (const key of keys) {
    const row = await db.prepare("SELECT failures, last_at FROM login_attempts WHERE key = ?").bind(key).first();
    if (row && row.failures >= MAX_FAILURES && Date.now() - row.last_at < LOCK_MS) return true;
  }
  return false;
}
__name(isLocked, "isLocked");
async function recordFailure(db, keys) {
  const now = Date.now();
  for (const key of keys) {
    await db.prepare(
      `INSERT INTO login_attempts (key, failures, last_at) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET failures = CASE WHEN ? - last_at > ? THEN 1 ELSE failures + 1 END, last_at = ?`
    ).bind(key, now, now, LOCK_MS, now).run();
  }
}
__name(recordFailure, "recordFailure");
async function clearFailures(db, keys) {
  for (const key of keys) await db.prepare("DELETE FROM login_attempts WHERE key = ?").bind(key).run();
}
__name(clearFailures, "clearFailures");

// src/email.js
import { EmailMessage } from "cloudflare:email";

// public/lib.js
var Raw = class {
  static {
    __name(this, "Raw");
  }
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
};
var ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
var esc = /* @__PURE__ */ __name((s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]), "esc");
var part = /* @__PURE__ */ __name((v) => v === null || v === void 0 || v === false ? "" : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join("") : esc(String(v)), "part");
function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => {
    out += part(v) + strings[i + 1];
  });
  return new Raw(out);
}
__name(html, "html");
var usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
var usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
var money = /* @__PURE__ */ __name((cents2, { whole = false, sign = false } = {}) => {
  const v = (cents2 || 0) / 100;
  const s = (whole ? usd0 : usd).format(Math.abs(v));
  if (v < 0) return "\u2212" + s;
  return sign && v > 0 ? "+" + s : s;
}, "money");
var pad = /* @__PURE__ */ __name((n) => String(n).padStart(2, "0"), "pad");
var ymd = /* @__PURE__ */ __name((d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, "ymd");
var today = /* @__PURE__ */ __name(() => ymd(/* @__PURE__ */ new Date()), "today");
var thisMonth = /* @__PURE__ */ __name(() => today().slice(0, 7), "thisMonth");
var parseDate = /* @__PURE__ */ __name((s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d || 1);
}, "parseDate");
var addMonths = /* @__PURE__ */ __name((month, n) => {
  const d = parseDate(month + "-01");
  d.setMonth(d.getMonth() + n);
  return ymd(d).slice(0, 7);
}, "addMonths");
var daysIn = /* @__PURE__ */ __name((month) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}, "daysIn");
var monthName = /* @__PURE__ */ __name((month, opts = { month: "long", year: "numeric" }) => parseDate(month + "-01").toLocaleDateString("en-US", opts), "monthName");
var shortDate = /* @__PURE__ */ __name((s) => parseDate(s).toLocaleDateString("en-US", { month: "short", day: "numeric" }), "shortDate");
var ordinal = /* @__PURE__ */ __name((n) => {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}, "ordinal");

// public/calc.js
function makeCalc(data) {
  const catById = new Map(data.categories.map((c) => [c.id, c]));
  const kindOf = /* @__PURE__ */ __name((t) => catById.get(t.category_id)?.kind ?? (t.amount > 0 ? "income" : "expense"), "kindOf");
  const isSpend = /* @__PURE__ */ __name((t) => kindOf(t) === "expense", "isSpend");
  const isIncome = /* @__PURE__ */ __name((t) => kindOf(t) === "income", "isIncome");
  const visibleAccounts = new Set(data.accounts.filter((a) => !a.hidden).map((a) => a.id));
  const splitParts = /* @__PURE__ */ __name((t) => {
    try {
      return JSON.parse(t.splits);
    } catch {
      return null;
    }
  }, "splitParts");
  const parts = data.transactions.flatMap((t) => {
    const ps = t.splits && splitParts(t);
    return ps && ps.length ? ps.map((p, i) => ({ ...t, amount: p.amount, category_id: p.category_id, business: p.business || t.business, splitOf: t.id, splitIndex: i })) : [t];
  });
  const counted = parts.filter((t) => !t.business && (t.account_id === null || visibleAccounts.has(t.account_id)));
  const inMonth = /* @__PURE__ */ __name((month) => counted.filter((t) => t.date.startsWith(month)), "inMonth");
  const spendOf = /* @__PURE__ */ __name((txns) => -txns.filter(isSpend).reduce((s, t) => s + t.amount, 0), "spendOf");
  const incomeOf = /* @__PURE__ */ __name((txns) => txns.filter(isIncome).reduce((s, t) => s + t.amount, 0), "incomeOf");
  function byCategory(month) {
    const map = /* @__PURE__ */ new Map();
    for (const t of inMonth(month)) {
      if (!isSpend(t)) continue;
      const key = t.category_id ?? 0;
      map.set(key, (map.get(key) || 0) - t.amount);
    }
    return map;
  }
  __name(byCategory, "byCategory");
  function cumulative(month, untilDay) {
    const days = daysIn(month);
    const perDay = new Array(days + 1).fill(0);
    for (const t of inMonth(month)) if (isSpend(t)) perDay[Number(t.date.slice(8, 10))] -= t.amount;
    const out = [];
    let run = 0;
    for (let d = 1; d <= Math.min(days, untilDay ?? days); d++) {
      run += perDay[d];
      out.push([d, run]);
    }
    return out;
  }
  __name(cumulative, "cumulative");
  const dueDate = /* @__PURE__ */ __name((bill, month) => `${month}-${String(Math.min(bill.due_day, daysIn(month))).padStart(2, "0")}`, "dueDate");
  const split = Math.min(28, Math.max(2, Number(data.settings.split_day) || 15));
  const half = /* @__PURE__ */ __name((bill) => bill.due_day < split ? 1 : 2, "half");
  const payment = /* @__PURE__ */ __name((bill, month) => data.payments.find((p) => p.bill_id === bill.id && p.month === month), "payment");
  function billStatus(bill, month) {
    const p = payment(bill, month);
    if (p) return { key: "paid", label: "Paid", p };
    const due = dueDate(bill, month);
    const t = today();
    if (due < t) return { key: "late", label: "Past due" };
    const days = Math.round((new Date(due) - new Date(t)) / 864e5);
    if (days <= 3) return { key: "soon", label: days === 0 ? "Due today" : `Due in ${days}d` };
    return { key: "upcoming", label: "" };
  }
  __name(billStatus, "billStatus");
  const isBonus = /* @__PURE__ */ __name((t) => {
    const c = catById.get(t.category_id);
    return !!c && c.kind === "income" && /bonus/i.test(c.name);
  }, "isBonus");
  const EARLY = 5;
  const shiftDay = /* @__PURE__ */ __name((d, n) => {
    const x = parseDate(d);
    x.setDate(x.getDate() + n);
    return ymd(x);
  }, "shiftDay");
  const isPay = /* @__PURE__ */ __name((t) => {
    const c = catById.get(t.category_id);
    return t.amount > 0 && !!c && c.kind === "income" && c.scope !== "business" && c.name !== "Other income";
  }, "isPay");
  const payTxns = counted.filter(isPay);
  const payWindow = /* @__PURE__ */ __name((month, which) => halfRange(month, which).map((d) => shiftDay(d, -EARLY)), "payWindow");
  const prevHalf = /* @__PURE__ */ __name((month, which) => which === 2 ? [month, 1] : [addMonths(month, -1), 2], "prevHalf");
  const nextHalf = /* @__PURE__ */ __name((month, which) => which === 1 ? [month, 2] : [addMonths(month, 1), 1], "nextHalf");
  function regularByAccount(month, which) {
    const [a, z] = payWindow(month, which);
    const by = /* @__PURE__ */ new Map();
    for (const t of payTxns) if (t.date >= a && t.date <= z && !isBonus(t)) by.set(t.account_id, (by.get(t.account_id) || 0) + t.amount);
    return by;
  }
  __name(regularByAccount, "regularByAccount");
  const expectedCache = /* @__PURE__ */ new Map();
  function expectedByAccount(month, which) {
    const key = month + which;
    if (expectedCache.has(key)) return expectedCache.get(key);
    const totals = /* @__PURE__ */ new Map(), hits = /* @__PURE__ */ new Map();
    let [m, w] = prevHalf(month, which);
    for (let i = 0; i < 4; i++) {
      for (const [acct2, amt] of regularByAccount(m, w)) {
        totals.set(acct2, (totals.get(acct2) || 0) + amt);
        hits.set(acct2, (hits.get(acct2) || 0) + 1);
      }
      [m, w] = prevHalf(m, w);
    }
    const exp = /* @__PURE__ */ new Map();
    for (const [acct2, n] of hits) if (n >= 2) exp.set(acct2, Math.round(totals.get(acct2) / n));
    const offs = /* @__PURE__ */ new Map();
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
  __name(expectedByAccount, "expectedByAccount");
  function incomeFor(month, which) {
    const [a, z] = payWindow(month, which);
    const got = regularByAccount(month, which);
    const received = [...got.values()].reduce((x, n) => x + n, 0);
    const extra = payTxns.filter((t) => t.date >= a && t.date <= z && isBonus(t)).reduce((x, t) => x + t.amount, 0);
    const pending = [];
    if (z >= today()) {
      for (const [acct2, amt] of expectedByAccount(month, which)) {
        if (!got.has(acct2)) {
          const off = expectedByAccount(month, which).offsets?.get(acct2) ?? 0;
          let date = shiftDay(halfRange(month, which)[0], off);
          if (date < today()) date = today();
          pending.push({ account: data.accounts.find((x) => x.id === acct2), amount: amt, date });
        }
      }
    }
    const expected = pending.reduce((x, p) => x + p.amount, 0);
    return { income: received + expected + extra, received, expected, pending, extra };
  }
  __name(incomeFor, "incomeFor");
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
  __name(halfSummary, "halfSummary");
  const currentHalf = /* @__PURE__ */ __name(() => Number(today().slice(8, 10)) < split ? 1 : 2, "currentHalf");
  const acct = data.accounts.filter((a) => !a.hidden && !a.business);
  const sumType = /* @__PURE__ */ __name((types) => acct.filter((a) => types.includes(a.type)).reduce((s, a) => s + a.balance, 0), "sumType");
  const cash = sumType(["checking", "savings", "cash"]);
  const checking = acct.filter((a) => a.type === "checking" || a.type === "cash").reduce((s, a) => s + (a.available ?? a.balance), 0);
  const debt = acct.filter((a) => a.type === "credit" || a.type === "loan").reduce((s, a) => s + Math.abs(a.balance), 0);
  const invest = sumType(["investment"]);
  const netWorth = cash + invest - debt;
  function safeToSpend() {
    const m = thisMonth();
    const t = today();
    const which = currentHalf();
    const unpaid = data.bills.filter((b) => b.active && half(b) === which && !payment(b, m) && dueDate(b, m) >= t.slice(0, 8) + "01").reduce((s, b) => s + b.amount, 0);
    const cushion = Number(data.settings.cushion || 0);
    return { value: checking - unpaid - cushion, checking, unpaid, cushion };
  }
  __name(safeToSpend, "safeToSpend");
  const billTxnIds = new Set(data.payments.map((p) => p.txn_id).filter(Boolean));
  const billMatchers = data.bills.filter((b) => b.active && b.match_text).map((b) => b.match_text.toLowerCase());
  const isBillTxn = /* @__PURE__ */ __name((t) => billTxnIds.has(t.id) || billMatchers.some((m) => t.description.toLowerCase().includes(m)), "isBillTxn");
  const acctType = new Map(data.accounts.map((a) => [a.id, a.type]));
  const dd = /* @__PURE__ */ __name((n) => String(n).padStart(2, "0"), "dd");
  const halfRange = /* @__PURE__ */ __name((month, which) => which === 1 ? [`${month}-01`, `${month}-${dd(split - 1)}`] : [`${month}-${dd(split)}`, `${month}-${dd(daysIn(month))}`], "halfRange");
  const halfLabel = /* @__PURE__ */ __name((month, which, long = true) => {
    const o = /* @__PURE__ */ __name((n) => long ? ordinal(n) : String(n), "o");
    return which === 1 ? `${o(1)}\u2013${o(split - 1)}` : `${o(split)}\u2013${o(daysIn(month))}`;
  }, "halfLabel");
  const halfStart = /* @__PURE__ */ __name((month, which) => halfRange(month, which)[0], "halfStart");
  function goalPlans() {
    const start = halfRange(thisMonth(), currentHalf())[0];
    const open = data.goals.filter((g) => g.target_date && g.target_date > today() && (g.saved < g.target || (data.contributions || []).some((c) => c.goal_id === g.id && c.date >= start))).sort((a, b) => a.target_date.localeCompare(b.target_date));
    return open.map((g, i) => {
      const p = planFor(g);
      p.required = i === 0;
      p.reserve = p.required ? Math.max(Math.min(p.perCheck, p.leftAtStart), p.contributed) : Math.max(0, p.contributed);
      return p;
    });
  }
  __name(goalPlans, "goalPlans");
  const featuredGoal = /* @__PURE__ */ __name(() => goalPlans()[0] || null, "featuredGoal");
  function planFor(g) {
    let m = thisMonth(), which = currentHalf(), checks = 0;
    while (halfStart(m, which) < g.target_date && checks < 240) {
      checks++;
      if (which === 1) which = 2;
      else {
        which = 1;
        m = addMonths(m, 1);
      }
    }
    const [a, z] = halfRange(thisMonth(), currentHalf());
    const contributed = (data.contributions || []).filter((c) => c.goal_id === g.id && c.date >= a && c.date <= z).reduce((x, c) => x + c.amount, 0);
    const left = g.target - g.saved;
    const leftAtStart = left + contributed;
    const perCheck = checks ? Math.ceil(leftAtStart / checks) : leftAtStart;
    return { goal: g, left, leftAtStart, contributed, checks, perCheck };
  }
  __name(planFor, "planFor");
  function paycheckPlan() {
    try {
      return JSON.parse(data.settings.paycheck_plan || "{}");
    } catch {
      return {};
    }
  }
  __name(paycheckPlan, "paycheckPlan");
  function leftToSpend(month = thisMonth(), which = currentHalf()) {
    const s = halfSummary(month, which);
    const [a, b] = halfRange(month, which);
    const fromSavings = /* @__PURE__ */ __name((t) => acctType.get(t.account_id) === "savings", "fromSavings");
    const everyday = counted.filter((t) => t.date >= a && t.date <= b && isSpend(t) && !isBillTxn(t) && !fromSavings(t));
    const plan = paycheckPlan();
    const essentials = Object.entries(plan).map(([id, allow]) => {
      const used = -everyday.filter((t) => t.category_id === Number(id)).reduce((x, t) => x + t.amount, 0);
      return { cat: catById.get(Number(id)), allow, used, reserve: Math.max(allow, used) };
    }).filter((e) => e.cat).sort((x, y) => y.allow - x.allow);
    const reserved = essentials.reduce((x, e) => x + e.reserve, 0);
    const spent = -everyday.filter((t) => !(t.category_id in plan)).reduce((x, t) => x + t.amount, 0);
    const goals = goalPlans();
    const fg = goals[0] || null;
    const save = goals.reduce((x, p) => x + p.reserve, 0);
    return {
      income: s.income,
      extra: s.extra,
      expected: s.expected,
      pending: s.pending,
      bills: s.total,
      save,
      essentials,
      reserved,
      spent,
      left: s.income - s.total - save - reserved - spent,
      range: [a, b],
      goal: fg,
      goals
    };
  }
  __name(leftToSpend, "leftToSpend");
  function business(period) {
    const txns = parts.filter((t) => t.business && t.date.startsWith(period));
    const real = txns.filter((t) => catById.get(t.category_id)?.kind !== "transfer");
    const income = real.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
    const expenses = -real.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
    const byCat = /* @__PURE__ */ new Map();
    for (const t of real) if (t.amount < 0) byCat.set(t.category_id ?? 0, (byCat.get(t.category_id ?? 0) || 0) - t.amount);
    return { txns, income, expenses, profit: income - expenses, byCat };
  }
  __name(business, "business");
  function monthlyTrend(n = 6) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const m = addMonths(thisMonth(), -i);
      const tx = inMonth(m);
      out.push({ month: m, spend: spendOf(tx), income: incomeOf(tx) });
    }
    return out;
  }
  __name(monthlyTrend, "monthlyTrend");
  const uncategorized = counted.filter((t) => t.category_id === null && t.date >= addMonths(thisMonth(), -1) + "-01");
  return {
    catById,
    kindOf,
    isSpend,
    isIncome,
    inMonth,
    spendOf,
    incomeOf,
    byCategory,
    cumulative,
    dueDate,
    half,
    payment,
    billStatus,
    halfSummary,
    currentHalf,
    halfRange,
    halfLabel,
    split,
    leftToSpend,
    featuredGoal,
    goalPlans,
    paycheckPlan,
    incomeFor,
    payTxns,
    isBonus,
    prevHalf,
    nextHalf,
    isBillTxn,
    business,
    cash,
    checking,
    debt,
    invest,
    netWorth,
    safeToSpend,
    monthlyTrend,
    uncategorized,
    counted,
    splitParts
  };
}
__name(makeCalc, "makeCalc");

// public/report-data.js
function reportData(data, calc, month) {
  const prev = addMonths(month, -1);
  const fmt = /* @__PURE__ */ __name((c) => "$" + Math.round(Math.abs(c) / 100).toLocaleString("en-US"), "fmt");
  const tx = calc.counted.filter((t) => t.date.startsWith(month));
  const income = tx.filter((t) => calc.isIncome(t)).reduce((s, t) => s + t.amount, 0);
  const spent = -tx.filter((t) => calc.isSpend(t)).reduce((s, t) => s + t.amount, 0);
  const prevSpent = -calc.counted.filter((t) => t.date.startsWith(prev) && calc.isSpend(t)).reduce((s, t) => s + t.amount, 0);
  const toGoals = (data.contributions || []).filter((c) => c.date.startsWith(month)).reduce((s, c) => s + c.amount, 0);
  const by = calc.byCategory(month), byPrev = calc.byCategory(prev);
  const cats = [...by.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([id, v]) => {
    const c = calc.catById.get(id);
    return { c, label: c ? `${c.icon} ${c.name}` : "\u2754 Uncategorized", v, budget: c?.budget || 0, last: byPrev.get(id) || 0 };
  });
  const bills = data.bills.filter((b) => b.active);
  const paid = bills.filter((b) => calc.payment(b, month));
  const paidTotal = paid.reduce((s, b) => s + calc.payment(b, month).amount, 0);
  const late = bills.filter((b) => !calc.payment(b, month) && calc.dueDate(b, month) < today());
  const interest = -tx.filter((t) => /interest/i.test(t.description) && t.amount < 0).reduce((s, t) => s + t.amount, 0);
  const big = tx.filter((t) => calc.isSpend(t) && t.amount < 0 && !calc.isBillTxn(t)).sort((a, b) => a.amount - b.amount).slice(0, 5).map((t) => ({ ...t, catName: calc.catById.get(t.category_id)?.name || "" }));
  const biz = calc.business(month);
  const pm = monthName(prev, { month: "long" });
  const notes = [];
  for (const x of cats) if (x.budget && x.v > x.budget * 1.1 && x.v - x.budget > 2500) notes.push(`${x.label} went ${fmt(x.v - x.budget)} over its ${fmt(x.budget)} budget.`);
  for (const x of cats) if (x.c && x.last > 5e3 && x.v > x.last * 1.3 && x.v - x.last > 7500 && !(x.budget && x.v > x.budget * 1.1)) notes.push(`${x.label} was up ${fmt(x.v - x.last)} from ${pm}.`);
  if (interest) notes.push(`\u{1F4B3} ${fmt(interest)} went to credit card interest. See the Debt payoff page for how to shrink it.`);
  if (toGoals) notes.push(`\u{1F3AF} ${fmt(toGoals)} went into savings goals. Nice.`);
  if (late.length) notes.push(`\u23F0 ${late.length} bill${late.length === 1 ? "" : "s"} not marked paid: ${late.map((b) => b.name).join(", ")}.`);
  if (spent < prevSpent && prevSpent) notes.push(`\u{1F4C9} Spending was ${fmt(prevSpent - spent)} lower than ${pm}.`);
  return {
    month,
    prev,
    isPast: month < thisMonth(),
    income,
    spent,
    prevSpent,
    toGoals,
    cats,
    bills,
    paid,
    paidTotal,
    late,
    interest,
    big,
    biz,
    notes: notes.slice(0, 6),
    debt: calc.debt,
    goals: data.goals,
    house: data.settings.household_name || "The Wiebes",
    business: data.settings.business_name || "Golden Doodle of the Ozarks",
    names: data.users.map((u) => u.name).join(" & ")
  };
}
__name(reportData, "reportData");

// src/email.js
var SITE = "https://wordswithwinston.com";
var FROM_ADDR = "ledger@wordswithwinston.com";
var NAVY = "#14213a";
var BRASS = "#b8913f";
var INK = "#1f2733";
var MUTED = "#7a8190";
var LINE = "#ece7dc";
var GOOD = "#1f7a43";
var BAD = "#b42d2e";
var m0 = /* @__PURE__ */ __name((c) => money(c, { whole: true }), "m0");
function buildReportEmail(data, month) {
  const calc = makeCalc(data);
  const r = reportData(data, calc, month);
  const mName = monthName(month, { month: "long" }), pShort = monthName(r.prev, { month: "short" });
  const left = r.income - r.spent;
  const kpi = /* @__PURE__ */ __name((label, value, color, sub = "") => html`<td width="25%" style="padding:14px 16px;border-left:1px solid #2a3753;vertical-align:top">
    <div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#d9b866;font-weight:bold">${label}</div>
    <div style="font-size:24px;font-weight:bold;color:${color};padding-top:4px">${value}</div>${sub ? html`<div style="font-size:11px;color:#9aa6b8">${sub}</div>` : ""}</td>`, "kpi");
  const h3 = /* @__PURE__ */ __name((t) => html`<div style="font-family:Georgia,serif;font-size:17px;color:${NAVY};border-bottom:1px solid ${LINE};padding:22px 0 6px;margin-bottom:8px">${t}</div>`, "h3");
  const vs = /* @__PURE__ */ __name((x) => !x.last ? "new" : Math.abs(x.v - x.last) < 100 ? "same" : `${x.v > x.last ? "+" : "\u2212"}${m0(Math.abs(x.v - x.last))}`, "vs");
  const td = "padding:6px 4px;border-bottom:1px solid #f2efe8;font-size:13px";
  const body = html`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${r.house} · ${mName} report</title></head>
<body style="margin:0;padding:0;background:#f4f0e6;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:${INK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f0e6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;border-top:6px solid ${NAVY}">
<tr><td style="padding:28px 32px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-bottom:2px solid ${BRASS}"><tr>
    <td width="56" style="padding-bottom:16px"><div style="width:46px;height:46px;border-radius:23px;background:${NAVY};border:2px solid ${BRASS};color:#d9b866;font-family:Georgia,serif;font-size:24px;font-weight:bold;line-height:46px;text-align:center">W</div></td>
    <td style="padding-bottom:16px"><div style="font-family:Georgia,serif;font-size:26px;font-weight:bold;color:${NAVY}">${r.house}</div>
      <div style="font-size:10px;letter-spacing:2.5px;text-transform:uppercase;color:${BRASS};font-weight:bold">Household ledger · Monthly report</div></td>
    <td align="right" style="padding-bottom:16px;font-family:Georgia,serif;font-size:22px;color:${NAVY}">${mName}<div style="font-family:Arial,sans-serif;font-size:11px;color:${MUTED}">${month.slice(0, 4)}${r.isPast ? "" : " \xB7 so far"}</div></td>
  </tr></table>
</td></tr>
<tr><td style="padding:20px 32px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${NAVY};border-radius:10px"><tr>
    ${kpi("Income", m0(r.income), "#8fe0a0")}
    ${kpi("Spent", m0(r.spent), "#ffffff", r.prevSpent ? `${r.spent > r.prevSpent ? "\u25B2" : "\u25BC"} ${m0(Math.abs(r.spent - r.prevSpent))} vs ${pShort}` : "")}
    ${kpi("To goals", m0(r.toGoals), "#ffffff")}
    ${kpi("Left over", m0(left), left >= 0 ? "#8fe0a0" : "#ff9b9b")}
  </tr></table>
</td></tr>
<tr><td style="padding:0 32px">
  ${r.notes.length ? html`${h3("Worth talking about")}${r.notes.map((n) => html`<div style="background:#faf6ec;border-left:3px solid ${BRASS};padding:8px 10px;margin-bottom:6px;font-size:13px">${n}</div>`)}` : ""}
  ${h3("Where it went")}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td style="font-size:10px;letter-spacing:1.5px;color:${MUTED};padding:2px 4px">CATEGORY</td><td align="right" style="font-size:10px;letter-spacing:1.5px;color:${MUTED}">SPENT</td><td align="right" style="font-size:10px;letter-spacing:1.5px;color:${MUTED}">BUDGET</td><td align="right" style="font-size:10px;letter-spacing:1.5px;color:${MUTED};padding-right:4px">VS ${pShort.toUpperCase()}</td></tr>
    ${r.cats.slice(0, 12).map((x) => html`<tr><td style="${td}">${x.label}</td><td align="right" style="${td}"><b>${m0(x.v)}</b></td>
      <td align="right" style="${td};color:${x.budget && x.v > x.budget ? BAD : INK}">${x.budget ? m0(x.budget) : "\u2014"}</td>
      <td align="right" style="${td};color:${x.last && x.v > x.last + 99 ? BAD : GOOD}">${vs(x)}</td></tr>`)}
  </table>
  ${h3("Bills, goals & debt")}
  <div style="font-size:13px;padding-bottom:8px"><b>${r.paid.length}</b> of ${r.bills.length} bills paid · ${m0(r.paidTotal)}</div>
  ${r.goals.map((g) => {
    const pct = g.target ? Math.min(100, Math.round(g.saved / g.target * 100)) : 0;
    return html`
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;margin-bottom:8px"><tr><td>${g.icon} ${g.name}</td><td align="right">${m0(g.saved)} / ${m0(g.target)}</td></tr>
    <tr><td colspan="2" style="padding-top:3px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efebe1;border-radius:4px"><tr>
      ${pct > 0 ? html`<td width="${pct}%" style="background:${BRASS};height:6px;border-radius:4px;font-size:0;line-height:0">&nbsp;</td>` : ""}${pct < 100 ? html`<td style="height:6px;font-size:0;line-height:0">&nbsp;</td>` : ""}</tr></table></td></tr></table>`;
  })}
  <div style="font-size:13px;padding-top:4px">${m0(r.debt)} owed on cards and loans today${r.interest ? html` · <span style="color:${BAD}">${m0(r.interest)} interest this month</span>` : ""}</div>
  ${r.biz.txns.length ? html`${h3(`\u{1F43E} ${r.business}`)}<div style="font-size:13px">Income ${m0(r.biz.income)} · expenses ${m0(r.biz.expenses)} · <b style="color:${r.biz.profit >= 0 ? GOOD : BAD}">profit ${m0(r.biz.profit)}</b></div>` : ""}
  ${r.big.length ? html`${h3("Biggest purchases")}<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    ${r.big.map((t) => html`<tr><td style="${td};color:${MUTED};width:56px">${shortDate(t.date)}</td><td style="${td}">${t.description}</td><td style="${td};color:${MUTED}">${t.catName}</td><td align="right" style="${td}"><b>${money(-t.amount)}</b></td></tr>`)}</table>` : ""}
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px auto 8px"><tr><td style="background:${NAVY};border-radius:8px"><a href="${SITE}/#/report" style="display:inline-block;padding:12px 22px;color:#ffffff;font-weight:bold;font-size:14px;text-decoration:none">Open the full report →</a></td></tr></table>
</td></tr>
<tr><td style="padding:16px 32px 24px"><div style="border-top:2px solid ${BRASS};padding-top:10px;font-size:10px;letter-spacing:1.5px;text-transform:uppercase;color:${MUTED}">Prepared for ${r.names} · ${r.house} · Household ledger</div>
  <div style="font-size:11px;color:${MUTED};padding-top:6px">You get this on the 1st of every month. Turn it off in Settings → Monthly email.</div></td></tr>
</table></td></tr></table></body></html>`.s;
  const text = [
    `${r.house} \xB7 ${mName} ${month.slice(0, 4)} report`,
    "",
    `Income ${m0(r.income)} \xB7 Spent ${m0(r.spent)} \xB7 To goals ${m0(r.toGoals)} \xB7 Left over ${m0(left)}`,
    "",
    ...r.notes.map((n) => "\u2022 " + n),
    "",
    "Where it went:",
    ...r.cats.slice(0, 12).map((x) => `  ${x.label}: ${m0(x.v)}${x.budget ? ` (budget ${m0(x.budget)})` : ""}`),
    "",
    `Bills: ${r.paid.length} of ${r.bills.length} paid`,
    ...r.goals.map((g) => `${g.name}: ${m0(g.saved)} of ${m0(g.target)}`),
    "",
    `Full report: ${SITE}/#/report`
  ].join("\n");
  return { subject: `${r.house} \xB7 ${mName} money report`, html: body, text };
}
__name(buildReportEmail, "buildReportEmail");
var b64 = /* @__PURE__ */ __name((str2) => {
  const bytes = new TextEncoder().encode(str2);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(bin).replace(/.{76}/g, "$&\r\n");
}, "b64");
var word = /* @__PURE__ */ __name((s) => `=?UTF-8?B?${b64(s).replace(/\r\n/g, "")}?=`, "word");
function mime({ fromName, from, to, subject, text, html: htmlBody }) {
  const boundary = "wiebe-" + crypto.randomUUID();
  return [
    `From: ${word(fromName)} <${from}>`,
    `To: <${to}>`,
    `Subject: ${word(subject)}`,
    `Date: ${(/* @__PURE__ */ new Date()).toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@wordswithwinston.com>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(text),
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(htmlBody),
    `--${boundary}--`,
    ""
  ].join("\r\n");
}
__name(mime, "mime");
async function sendReport(env, data, month) {
  if (!env.EMAIL) return { sent: [], failed: data.users.map((u) => ({ email: u.email, error: "Email sending is not set up on the server." })) };
  const msg = buildReportEmail(data, month);
  const sent = [], failed = [];
  for (const u of data.users) {
    try {
      const raw = mime({ fromName: `${data.settings.household_name || "The Wiebes"} \xB7 Ledger`, from: FROM_ADDR, to: u.email, ...msg });
      await env.EMAIL.send(new EmailMessage(FROM_ADDR, u.email, raw));
      sent.push(u.email);
    } catch (e) {
      failed.push({ email: u.email, error: String(e.message || e) });
    }
  }
  return { sent, failed };
}
__name(sendReport, "sendReport");

// src/bank.js
var toCents = /* @__PURE__ */ __name((v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}, "toCents");
function localDate(unixSeconds, tz) {
  const d = new Date(unixSeconds * 1e3);
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz || "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}
__name(localDate, "localDate");
async function getSetting(db, key, fallback = null) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  return row ? row.value : fallback;
}
__name(getSetting, "getSetting");
async function setSetting(db, key, value) {
  if (value === null || value === void 0) return db.prepare("DELETE FROM settings WHERE key = ?").bind(key).run();
  return db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(key, String(value)).run();
}
__name(setSetting, "setSetting");
async function claimSetupToken(token) {
  let claimUrl;
  try {
    claimUrl = atob(token.trim());
    const u = new URL(claimUrl);
    if (u.protocol !== "https:") throw new Error();
  } catch {
    throw new Error("That does not look like a SimpleFIN setup token. Copy the whole token from the SimpleFIN site.");
  }
  const res = await fetch(claimUrl, { method: "POST", headers: { "Content-Length": "0" } });
  if (!res.ok) {
    throw new Error(res.status === 403 ? "SimpleFIN says this token was already used or has expired. Make a new setup token and try again." : `SimpleFIN could not claim the token (HTTP ${res.status}).`);
  }
  const accessUrl = (await res.text()).trim();
  new URL(accessUrl);
  return accessUrl;
}
__name(claimSetupToken, "claimSetupToken");
async function fetchAccounts(accessUrl, startUnix) {
  const u = new URL(accessUrl);
  const auth = "Basic " + btoa(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`);
  u.username = "";
  u.password = "";
  const base = u.toString().replace(/\/$/, "");
  const res = await fetch(`${base}/accounts?start-date=${startUnix}&pending=1`, { headers: { Authorization: auth } });
  if (res.status === 403) throw new Error("SimpleFIN refused access. The connection may have been revoked; reconnect in Settings.");
  if (!res.ok) throw new Error(`SimpleFIN returned HTTP ${res.status}.`);
  return res.json();
}
__name(fetchAccounts, "fetchAccounts");
var guessType = /* @__PURE__ */ __name((name) => {
  const n = name.toLowerCase();
  if (/credit|card|visa|mastercard|amex|discover/.test(n)) return "credit";
  if (/sav|money market|cd\b/.test(n)) return "savings";
  if (/loan|mortgage|auto|heloc/.test(n)) return "loan";
  if (/401|ira|brokerage|invest|hsa|roth/.test(n)) return "investment";
  return "checking";
}, "guessType");
async function makeCategorizer(db) {
  const rules = (await db.prepare(
    "SELECT match_text, category_id, business FROM rules ORDER BY LENGTH(match_text) DESC"
  ).all()).results;
  const learned = /* @__PURE__ */ new Map();
  const past = (await db.prepare(
    `SELECT description, category_id FROM transactions WHERE category_id IS NOT NULL ORDER BY date ASC`
  ).all()).results;
  for (const p of past) learned.set(normalize(p.description), p.category_id);
  const cats = (await db.prepare("SELECT id, name, scope FROM categories").all()).results;
  const businessCats = new Set(cats.filter((c) => c.scope === "business").map((c) => c.id));
  const byName = /* @__PURE__ */ __name((n) => cats.find((c) => c.name.toLowerCase() === n.toLowerCase())?.id ?? null, "byName");
  const builtins = [
    [/payroll|direct dep|salary|paycheck/i, byName("Paycheck"), (a) => a > 0],
    [/transfer|xfer|payment thank you|autopay payment|online payment.*thank/i, byName("Transfer")],
    [/kroger|walmart|aldi|heb\b|h-e-b|costco|safeway|publix|trader joe|whole foods|grocery|sprouts|target/i, byName("Groceries"), (a) => a < 0],
    [/shell|exxon|chevron|bp\b|valero|qt\b|quiktrip|circle k|speedway|marathon|fuel|gas station/i, byName("Gas & auto"), (a) => a < 0],
    [/mcdonald|chick-fil|starbucks|chipotle|taco|pizza|restaurant|doordash|uber eats|grubhub|cafe|coffee|burger|sonic/i, byName("Dining out"), (a) => a < 0],
    [/netflix|spotify|hulu|disney|youtube|apple\.com\/bill|amazon prime|max\.com|paramount/i, byName("Subscriptions"), (a) => a < 0],
    [/amazon|amzn/i, byName("Shopping"), (a) => a < 0],
    [/verizon|at&t|t-mobile|comcast|xfinity|spectrum|internet/i, byName("Phone & internet"), (a) => a < 0],
    [/electric|energy|water|utility|gas co|atmos/i, byName("Utilities"), (a) => a < 0],
    [/geico|state farm|progressive|allstate|insurance/i, byName("Insurance"), (a) => a < 0],
    [/pharmacy|cvs|walgreens|medical|dental|clinic|hospital|doctor/i, byName("Health"), (a) => a < 0],
    [/church|tithe|donation|charity/i, byName("Giving"), (a) => a < 0]
  ];
  const categorize = /* @__PURE__ */ __name((description, amount) => {
    const d = description.toLowerCase();
    for (const r of rules) if (d.includes(r.match_text.toLowerCase())) return r.category_id;
    const hit = learned.get(normalize(description));
    if (hit) return hit;
    for (const [re, id, when] of builtins) if (id && re.test(description) && (!when || when(amount))) return id;
    return null;
  }, "categorize");
  const gasId = byName("Gas & auto"), snackId = byName("Snacks & drinks");
  const station = /maverik|casey|quiktrip|\bqt\b|shell|phillips 66|conoco|love's|pilot|cenex|rapid roberts|circle k|hollister food m|qstore|exxon|valero|kum & go|murphy/i;
  const SNACK_UNDER = 2500;
  const withSnacks = /* @__PURE__ */ __name((description, amount) => {
    const id = categorize(description, amount);
    if (snackId && (id === gasId || id === snackId) && station.test(description)) return amount < 0 && -amount < SNACK_UNDER ? snackId : gasId;
    return id;
  }, "withSnacks");
  withSnacks.isBusiness = (description, categoryId) => {
    const d = description.toLowerCase();
    return businessCats.has(categoryId) || rules.some((r) => r.business && d.includes(r.match_text.toLowerCase()));
  };
  return withSnacks;
}
__name(makeCategorizer, "makeCategorizer");
var normalize = /* @__PURE__ */ __name((s) => String(s).toLowerCase().replace(/[#*]?\d[\d\-/.]{2,}/g, "").replace(/\s+/g, " ").trim(), "normalize");
async function syncBank(env) {
  const db = env.DB;
  const accessUrl = await getSetting(db, "simplefin_access");
  if (!accessUrl) return { ok: false, error: "No bank connection yet." };
  const tz = await getSetting(db, "timezone", "America/Chicago");
  const last = Number(await getSetting(db, "last_sync_ok_at", 0));
  const startMs = Math.max(last ? last - 7 * 864e5 : 0, Date.now() - 89 * 864e5);
  const now = Date.now();
  let data;
  try {
    data = await fetchAccounts(accessUrl, Math.floor(startMs / 1e3));
  } catch (e) {
    await setSetting(db, "last_sync_at", now);
    await setSetting(db, "last_sync_error", e.message);
    return { ok: false, error: e.message };
  }
  const categorize = await makeCategorizer(db);
  let added = 0;
  for (const a of data.accounts || []) {
    const balance = toCents(a.balance);
    const available = a["available-balance"] != null ? toCents(a["available-balance"]) : null;
    const org = a.org?.name || a.org?.domain || null;
    await db.prepare(
      `INSERT INTO accounts (source, ext_id, name, org, type, balance, available, updated_at)
       VALUES ('simplefin', ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(source, ext_id) DO UPDATE SET org = excluded.org, balance = excluded.balance,
         available = excluded.available, updated_at = excluded.updated_at`
    ).bind(a.id, a.name, org, guessType(a.name), balance, available, now).run();
    const acct = await db.prepare(`SELECT id, business FROM accounts WHERE source = 'simplefin' AND ext_id = ?`).bind(a.id).first();
    const oldPending = (await db.prepare(
      `SELECT amount, date, category_id, business, splits FROM transactions WHERE account_id = ? AND pending = 1 AND source = 'simplefin'`
    ).bind(acct.id).all()).results;
    const carryOver = /* @__PURE__ */ __name((amount, date) => {
      const day = Date.parse(date);
      const i = oldPending.findIndex((p) => p.amount === amount && p.category_id != null && Math.abs(Date.parse(p.date) - day) <= 6 * 864e5);
      return i < 0 ? null : oldPending.splice(i, 1)[0];
    }, "carryOver");
    const stmts = [db.prepare(`DELETE FROM transactions WHERE account_id = ? AND pending = 1 AND source = 'simplefin'`).bind(acct.id)];
    const existing = new Set((await db.prepare(
      `SELECT ext_id FROM transactions WHERE account_id = ? AND pending = 0`
    ).bind(acct.id).all()).results.map((r) => r.ext_id));
    for (const t of a.transactions || []) {
      const amount = toCents(t.amount);
      const description = (t.payee || t.description || t.memo || "Transaction").trim().slice(0, 200);
      const date = localDate(t.transacted_at || t.posted, tz);
      const pending = t.pending ? 1 : 0;
      if (!pending && existing.has(t.id)) {
        stmts.push(db.prepare(`UPDATE transactions SET amount = ?, date = ? WHERE account_id = ? AND ext_id = ?`).bind(amount, date, acct.id, t.id));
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
  const errors = (data.errors || []).join(" ").trim();
  await setSetting(db, "last_sync_at", now);
  await setSetting(db, "last_sync_ok_at", now);
  await setSetting(db, "last_sync_error", errors || null);
  return { ok: true, accounts: (data.accounts || []).length, added, warning: errors || void 0 };
}
__name(syncBank, "syncBank");
async function matchBills(db) {
  const bills = (await db.prepare(
    `SELECT id, amount, due_day, match_text, category_id FROM bills WHERE active = 1 AND match_text IS NOT NULL AND TRIM(match_text) <> ''`
  ).all()).results;
  if (!bills.length) return 0;
  const today2 = /* @__PURE__ */ new Date();
  const months = [0, 1].map((back) => {
    const d = new Date(Date.UTC(today2.getUTCFullYear(), today2.getUTCMonth() - back, 1));
    return d.toISOString().slice(0, 7);
  });
  let marked = 0;
  for (const bill of bills) {
    for (const month of months) {
      const paid = await db.prepare("SELECT txn_id FROM bill_payments WHERE bill_id = ? AND month = ?").bind(bill.id, month).first();
      if (paid && paid.txn_id) continue;
      const txn = await db.prepare(
        `SELECT id, amount, date FROM transactions
         WHERE amount < 0 AND business = 0 AND date LIKE ? AND LOWER(description) LIKE ?
           AND id NOT IN (SELECT txn_id FROM bill_payments WHERE txn_id IS NOT NULL)
         ORDER BY ABS(ABS(amount) - ?) ASC, ABS(CAST(substr(date, 9, 2) AS INTEGER) - ?) ASC LIMIT 1`
      ).bind(`${month}-%`, `%${bill.match_text.toLowerCase().trim()}%`, bill.amount, bill.due_day).first();
      if (!txn) continue;
      if (paid) {
        await db.prepare("UPDATE bill_payments SET amount = ?, paid_on = ?, txn_id = ? WHERE bill_id = ? AND month = ?").bind(Math.abs(txn.amount), txn.date, txn.id, bill.id, month).run();
      } else {
        await db.prepare(
          `INSERT OR IGNORE INTO bill_payments (bill_id, month, amount, paid_on, txn_id) VALUES (?, ?, ?, ?, ?)`
        ).bind(bill.id, month, Math.abs(txn.amount), txn.date, txn.id).run();
      }
      if (bill.category_id) {
        await db.prepare("UPDATE transactions SET category_id = ? WHERE id = ? AND category_id IS NULL").bind(bill.category_id, txn.id).run();
      }
      marked++;
    }
  }
  return marked;
}
__name(matchBills, "matchBills");
async function mergeManual(db) {
  const since = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);
  const manual = (await db.prepare(
    `SELECT id, account_id, date, amount, category_id, business, notes, splits, created_at FROM transactions
     WHERE source = 'manual' AND date >= ? ORDER BY date`
  ).bind(since).all()).results;
  const claimed = /* @__PURE__ */ new Set();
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
      db.prepare("DELETE FROM transactions WHERE id = ?").bind(m.id)
    ]);
  }
}
__name(mergeManual, "mergeManual");

// src/worker.js
var MAX_USERS = 4;
var PUBLIC_SETTINGS = ["split_day", "paycheck_plan", "debt_plan", "sub_review", "business_name", "household_name", "cushion", "timezone", "last_sync_at", "last_sync_error", "start_day", "report_email", "last_report_sent"];
var MONTHLY_CRON = "0 14 1 * *";
var HttpError = class extends Error {
  static {
    __name(this, "HttpError");
  }
  constructor(status, message) {
    super(message);
    this.status = status;
  }
};
var json = /* @__PURE__ */ __name((data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } }), "json");
var bad = /* @__PURE__ */ __name((msg) => {
  throw new HttpError(400, msg);
}, "bad");
var str = /* @__PURE__ */ __name((v, max = 200) => v === void 0 || v === null ? null : String(v).trim().slice(0, max), "str");
var cents = /* @__PURE__ */ __name((v) => {
  if (v === void 0 || v === null || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[$,\s]/g, ""));
  if (!Number.isFinite(n)) bad("Enter a valid dollar amount.");
  return Math.round(n * 100);
}, "cents");
var int = /* @__PURE__ */ __name((v) => v === void 0 || v === null || v === "" ? null : parseInt(v, 10), "int");
var isDate = /* @__PURE__ */ __name((s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s), "isDate");
var isMonth = /* @__PURE__ */ __name((s) => typeof s === "string" && /^\d{4}-\d{2}$/.test(s), "isMonth");
var schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  let version = 0;
  try {
    const row = await db.prepare(`SELECT value FROM settings WHERE key = 'schema_version'`).first();
    version = row ? Number(row.value) : 0;
  } catch {
    version = 0;
  }
  if (version < 1) {
    const stmts = SCHEMA.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean).map((s) => db.prepare(s));
    await db.batch(stmts);
    const cats = await db.prepare("SELECT COUNT(*) AS n FROM categories").first();
    if (!cats.n) await db.prepare(SEED.trim().replace(/;$/, "")).run();
    version = 1;
    await setSetting(db, "schema_version", 1);
  }
  for (let v = version + 1; v <= SCHEMA_VERSION; v++) {
    await db.batch([
      ...MIGRATIONS[v].map((sql) => db.prepare(sql)),
      db.prepare(`INSERT INTO settings (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(String(v))
    ]);
  }
  schemaReady = true;
}
__name(ensureSchema, "ensureSchema");
var routes = [];
var route = /* @__PURE__ */ __name((method, pattern, handler, opts = {}) => {
  const keys = [];
  const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, k) => {
    keys.push(k);
    return "([^/]+)";
  }) + "$");
  routes.push({ method, re, keys, handler, auth: opts.auth !== false });
}, "route");
var worker_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      if (!env.DB) throw new HttpError(500, "The database is not connected. See README: add a D1 binding named DB.");
      await ensureSchema(env.DB);
      if (request.method !== "GET" && request.headers.get("X-Requested-With") !== "fetch") {
        throw new HttpError(403, "Missing request header.");
      }
      for (const r of routes) {
        if (r.method !== request.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        const user = await currentUser(env.DB, request);
        if (r.auth && !user) throw new HttpError(401, "Please sign in.");
        let body = {};
        if (request.method !== "GET" && request.method !== "DELETE") {
          const text = await request.text();
          if (text.length > 2e6) bad("That upload is too large.");
          try {
            body = text ? JSON.parse(text) : {};
          } catch {
            bad("Invalid request body.");
          }
        }
        return await r.handler({ request, env, db: env.DB, url, params, body, user });
      }
      throw new HttpError(404, "Not found.");
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "Something went wrong on the server." }, 500);
    }
  },
  // Cron trigger (see wrangler.jsonc): pull new bank transactions twice a day.
  async scheduled(event, env, ctx) {
    if (!env.DB) return;
    await ensureSchema(env.DB);
    if (event.cron === MONTHLY_CRON) {
      ctx.waitUntil(monthlyReport(env));
      return;
    }
    ctx.waitUntil(syncBank(env).then((r) => console.log("scheduled sync", JSON.stringify(r))));
  }
};
async function monthlyReport(env) {
  const db = env.DB;
  if (await getSetting(db, "report_email") === "off") return;
  const month = addMonths(thisMonth(), -1);
  if (await getSetting(db, "last_report_sent") === month) return;
  try {
    await syncBank(env);
  } catch (e) {
    console.error("sync before report", e);
  }
  const r = await sendReport(env, await loadData(db, 3), month);
  console.log("monthly report", month, JSON.stringify(r));
  if (r.sent.length) await setSetting(db, "last_report_sent", month);
}
__name(monthlyReport, "monthlyReport");
var isSecure = /* @__PURE__ */ __name((request) => new URL(request.url).protocol === "https:", "isSecure");
var clientIp = /* @__PURE__ */ __name((request) => request.headers.get("CF-Connecting-IP") || "local", "clientIp");
route("GET", "/api/auth/status", async ({ db, user }) => {
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM users").first();
  return json({ needsSetup: n === 0, user: user ? { id: user.id, name: user.name, email: user.email } : null });
}, { auth: false });
route("POST", "/api/auth/register", async ({ db, env, body, request }) => {
  const name = str(body.name, 60);
  const email = str(body.email, 200)?.toLowerCase();
  if (!name) bad("Enter your name.");
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) bad("Enter a valid email address.");
  const problem = passwordProblem(body.password);
  if (problem) bad(problem);
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM users").first();
  let inviteHash = null;
  if (n === 0) {
    if (env.SETUP_CODE && !safeEqual(String(body.setupCode || ""), env.SETUP_CODE)) bad("That setup code is not right.");
  } else {
    if (n >= MAX_USERS) bad("This household already has the maximum number of people.");
    inviteHash = await sha256(String(body.invite || ""));
    const inv = await db.prepare("SELECT * FROM invites WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?").bind(inviteHash, Date.now()).first();
    if (!inv) throw new HttpError(403, "This invite link is invalid or has expired. Ask for a new one.");
  }
  if (await db.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first()) bad("An account with that email already exists.");
  const { hash, salt } = await hashPassword(body.password);
  const colors = ["#257de0", "#f47230", "#00b894", "#6a4ce2"];
  const res = await db.prepare("INSERT INTO users (email, name, pw_hash, pw_salt, color, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(email, name, hash, salt, colors[n % colors.length], Date.now()).run();
  if (inviteHash) await db.prepare("UPDATE invites SET used_at = ? WHERE code_hash = ?").bind(Date.now(), inviteHash).run();
  const userId = res.meta.last_row_id;
  if (n === 0 && body.timezone) await setSetting(db, "timezone", str(body.timezone, 64));
  const token = await createSession(db, userId);
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(token, isSecure(request)) });
}, { auth: false });
route("POST", "/api/auth/login", async ({ db, body, request }) => {
  const email = str(body.email, 200)?.toLowerCase() || "";
  const keys = [`email:${email}`, `ip:${clientIp(request)}`];
  if (await isLocked(db, keys)) throw new HttpError(429, "Too many tries. Wait 15 minutes and try again.");
  const u = await db.prepare("SELECT id, pw_hash, pw_salt FROM users WHERE email = ?").bind(email).first();
  const { hash } = await hashPassword(String(body.password || ""), u ? u.pw_salt : "00".repeat(16));
  if (!u || !safeEqual(hash, u.pw_hash)) {
    await recordFailure(db, keys);
    throw new HttpError(401, "That email and password don\u2019t match.");
  }
  await clearFailures(db, keys);
  const token = await createSession(db, u.id);
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(token, isSecure(request)) });
}, { auth: false });
route("POST", "/api/auth/logout", async ({ db, request }) => {
  const token = readCookie(request, "sid");
  if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(null, isSecure(request)) });
}, { auth: false });
route("POST", "/api/auth/logout-everywhere", async ({ db, user, request }) => {
  await db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id).run();
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(null, isSecure(request)) });
});
route("PATCH", "/api/me", async ({ db, user, body }) => {
  const name = str(body.name, 60);
  const color = /^#[0-9a-f]{6}$/i.test(body.color || "") ? body.color : null;
  await db.prepare("UPDATE users SET name = COALESCE(?, name), color = COALESCE(?, color) WHERE id = ?").bind(name || null, color, user.id).run();
  return json({ ok: true });
});
route("POST", "/api/me/password", async ({ db, user, body, request }) => {
  const u = await db.prepare("SELECT pw_hash, pw_salt FROM users WHERE id = ?").bind(user.id).first();
  const { hash } = await hashPassword(String(body.current || ""), u.pw_salt);
  if (!safeEqual(hash, u.pw_hash)) bad("Your current password is not right.");
  const problem = passwordProblem(body.next);
  if (problem) bad(problem);
  const next = await hashPassword(body.next);
  await db.prepare("UPDATE users SET pw_hash = ?, pw_salt = ? WHERE id = ?").bind(next.hash, next.salt, user.id).run();
  await db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id).run();
  const token = await createSession(db, user.id);
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(token, isSecure(request)) });
});
route("POST", "/api/invites", async ({ db, user, url }) => {
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM users").first();
  if (n >= MAX_USERS) bad("This household already has the maximum number of people.");
  const code = randomToken(18);
  await db.prepare("INSERT INTO invites (code_hash, created_by, expires_at) VALUES (?, ?, ?)").bind(await sha256(code), user.id, Date.now() + 7 * 864e5).run();
  return json({ code, url: `${url.origin}/#invite=${code}` });
});
async function loadData(db, months = 13) {
  const since = /* @__PURE__ */ new Date();
  since.setUTCDate(1);
  since.setUTCMonth(since.getUTCMonth() - (months - 1));
  const sinceDate = since.toISOString().slice(0, 10);
  const [users, accounts, categories, txns, rules, bills, payments, goals, settings, contributions] = await db.batch([
    db.prepare("SELECT id, name, email, color FROM users ORDER BY id"),
    db.prepare("SELECT * FROM accounts ORDER BY hidden, type, name"),
    db.prepare("SELECT * FROM categories ORDER BY sort, name"),
    db.prepare(`SELECT t.*, u.name AS created_by_name FROM transactions t LEFT JOIN users u ON u.id = t.created_by
                WHERE t.date >= ? ORDER BY t.date DESC, t.id DESC`).bind(sinceDate),
    db.prepare("SELECT * FROM rules ORDER BY match_text"),
    db.prepare("SELECT * FROM bills ORDER BY due_day, name"),
    db.prepare(`SELECT p.*, u.name AS paid_by_name FROM bill_payments p LEFT JOIN users u ON u.id = p.paid_by WHERE p.month >= ?`).bind(sinceDate.slice(0, 7)),
    db.prepare("SELECT * FROM goals ORDER BY id"),
    db.prepare("SELECT key, value FROM settings"),
    db.prepare("SELECT * FROM goal_contributions WHERE date >= ? ORDER BY date").bind(sinceDate)
  ]);
  const s = Object.fromEntries(settings.results.filter((r) => PUBLIC_SETTINGS.includes(r.key)).map((r) => [r.key, r.value]));
  s.bank_connected = settings.results.some((r) => r.key === "simplefin_access");
  return {
    users: users.results,
    accounts: accounts.results,
    categories: categories.results,
    transactions: txns.results,
    rules: rules.results,
    bills: bills.results,
    payments: payments.results,
    goals: goals.results,
    contributions: contributions.results,
    settings: s,
    since: sinceDate
  };
}
__name(loadData, "loadData");
route("GET", "/api/data", async ({ db, user, url }) => {
  const months = Math.min(Math.max(int(url.searchParams.get("months")) || 13, 1), 60);
  const data = await loadData(db, months);
  return json({ me: { id: user.id, name: user.name, email: user.email, color: user.color }, ...data });
});
route("POST", "/api/report/email", async ({ db, env, body }) => {
  const month = /^\d{4}-\d{2}$/.test(body.month || "") ? body.month : thisMonth();
  const last = Number(await getSetting(db, "last_report_manual")) || 0;
  if (Date.now() - last < 6e4) bad("Give it a minute before sending another.");
  await setSetting(db, "last_report_manual", Date.now());
  return json(await sendReport(env, await loadData(db, 3), month));
});
route("PATCH", "/api/settings", async ({ db, body }) => {
  if ("report_email" in body) await setSetting(db, "report_email", body.report_email ? "on" : "off");
  for (const key of ["household_name", "business_name", "timezone"]) if (key in body) await setSetting(db, key, str(body[key], 80) || null);
  if ("split_day" in body) {
    const d = int(body.split_day);
    if (!(d >= 2 && d <= 28)) bad("Payday must be between the 2nd and the 28th.");
    await setSetting(db, "split_day", d);
  }
  if ("sub_review" in body) {
    const r = {};
    for (const [k, v] of Object.entries(body.sub_review || {}).slice(0, 300)) if (["cancel", "keep", "cancelled"].includes(v)) r[String(k).slice(0, 80)] = v;
    await setSetting(db, "sub_review", JSON.stringify(r));
  }
  if ("debt_plan" in body) {
    const b = body.debt_plan || {};
    const num = /* @__PURE__ */ __name((v, max) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : null;
    }, "num");
    const plan = { strategy: b.strategy === "snowball" ? "snowball" : "avalanche", extra: cents(b.extra) ?? 0, accounts: {}, others: [] };
    for (const [k, v] of Object.entries(b.accounts || {})) {
      if (int(k) > 0) plan.accounts[int(k)] = { apr: num(v?.apr, 100), min: cents(v?.min) };
    }
    for (const o of (Array.isArray(b.others) ? b.others : []).slice(0, 20)) {
      const name = str(o?.name, 60);
      if (name) plan.others.push({ id: str(o.id, 20) || Math.random().toString(36).slice(2, 8), name, balance: cents(o.balance) ?? 0, apr: num(o.apr, 100), min: cents(o.min) });
    }
    await setSetting(db, "debt_plan", JSON.stringify(plan));
  }
  if ("paycheck_plan" in body) {
    const plan = {};
    for (const [k, v] of Object.entries(body.paycheck_plan || {})) {
      const c = cents(v);
      if (int(k) > 0 && c > 0) plan[int(k)] = c;
    }
    await setSetting(db, "paycheck_plan", JSON.stringify(plan));
  }
  for (const key of ["cushion"]) if (key in body) await setSetting(db, key, cents(body[key]) ?? null);
  return json({ ok: true });
});
var ACCOUNT_TYPES = ["checking", "savings", "credit", "loan", "investment", "cash"];
route("POST", "/api/accounts", async ({ db, body }) => {
  const name = str(body.name, 80) || bad("Name the account.");
  const type = ACCOUNT_TYPES.includes(body.type) ? body.type : "checking";
  const res = await db.prepare(`INSERT INTO accounts (source, name, org, type, balance, owner, updated_at, business) VALUES ('manual', ?, ?, ?, ?, ?, ?, ?)`).bind(name, str(body.org, 80), type, cents(body.balance) ?? 0, str(body.owner, 20) || "joint", Date.now(), body.business ? 1 : 0).run();
  return json({ id: res.meta.last_row_id });
});
route("PATCH", "/api/accounts/:id", async ({ db, params, body }) => {
  const a = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(params.id).first();
  if (!a) throw new HttpError(404, "Account not found.");
  const type = ACCOUNT_TYPES.includes(body.type) ? body.type : a.type;
  const balance = a.source === "manual" && "balance" in body ? cents(body.balance) : a.balance;
  const business = "business" in body ? body.business ? 1 : 0 : a.business;
  await db.prepare("UPDATE accounts SET name = ?, type = ?, owner = ?, hidden = ?, balance = ?, updated_at = ?, business = ? WHERE id = ?").bind(
    str(body.name, 80) || a.name,
    type,
    str(body.owner, 20) || a.owner,
    body.hidden ? 1 : 0,
    balance,
    a.source === "manual" && "balance" in body ? Date.now() : a.updated_at,
    business,
    a.id
  ).run();
  if (business !== a.business) await db.prepare("UPDATE transactions SET business = ? WHERE account_id = ?").bind(business, a.id).run();
  return json({ ok: true });
});
route("DELETE", "/api/accounts/:id", async ({ db, params }) => {
  await db.batch([
    db.prepare("DELETE FROM transactions WHERE account_id = ?").bind(params.id),
    db.prepare("DELETE FROM accounts WHERE id = ?").bind(params.id)
  ]);
  return json({ ok: true });
});
route("POST", "/api/categories", async ({ db, body }) => {
  const name = str(body.name, 40) || bad("Name the category.");
  const kind = ["expense", "income", "transfer"].includes(body.kind) ? body.kind : "expense";
  const scope = body.scope === "business" ? "business" : "household";
  const res = await db.prepare("INSERT INTO categories (name, icon, kind, budget, sort, scope) VALUES (?, ?, ?, ?, ?, ?)").bind(name, str(body.icon, 8) || "\u2022", kind, cents(body.budget) ?? 0, scope === "business" ? 350 : 50, scope).run();
  return json({ id: res.meta.last_row_id });
});
route("PATCH", "/api/categories/:id", async ({ db, params, body }) => {
  const c = await db.prepare("SELECT * FROM categories WHERE id = ?").bind(params.id).first();
  if (!c) throw new HttpError(404, "Category not found.");
  const kind = ["expense", "income", "transfer"].includes(body.kind) ? body.kind : c.kind;
  const scope = body.scope === "business" || body.scope === "household" ? body.scope : c.scope;
  await db.prepare("UPDATE categories SET name = ?, icon = ?, kind = ?, budget = ?, scope = ? WHERE id = ?").bind(str(body.name, 40) || c.name, str(body.icon, 8) || c.icon, kind, "budget" in body ? cents(body.budget) ?? 0 : c.budget, scope, c.id).run();
  return json({ ok: true });
});
route("DELETE", "/api/categories/:id", async ({ db, params }) => {
  await db.prepare("DELETE FROM categories WHERE id = ?").bind(params.id).run();
  return json({ ok: true });
});
route("POST", "/api/rules", async ({ db, body }) => {
  const match = str(body.match_text, 80) || bad("Enter the text to match.");
  const cat = int(body.category_id) || bad("Pick a category.");
  const business = body.business || (await db.prepare(`SELECT scope FROM categories WHERE id = ?`).bind(cat).first())?.scope === "business" ? 1 : 0;
  await db.prepare("INSERT INTO rules (match_text, category_id, business) VALUES (?, ?, ?)").bind(match, cat, business).run();
  const r = await db.prepare(`UPDATE transactions SET category_id = ?, business = MAX(business, ?) WHERE category_id IS NULL AND LOWER(description) LIKE ?`).bind(cat, business, `%${match.toLowerCase()}%`).run();
  return json({ ok: true, updated: r.meta.changes });
});
route("DELETE", "/api/rules/:id", async ({ db, params }) => {
  await db.prepare("DELETE FROM rules WHERE id = ?").bind(params.id).run();
  return json({ ok: true });
});
var catScope = /* @__PURE__ */ __name(async (db, id) => id ? (await db.prepare("SELECT scope FROM categories WHERE id = ?").bind(id).first())?.scope : null, "catScope");
route("POST", "/api/transactions", async ({ db, user, body }) => {
  if (!isDate(body.date)) bad("Pick a date.");
  const amount = cents(body.amount);
  if (amount === null || amount === 0) bad("Enter an amount.");
  const description = str(body.description, 200) || bad("Add a description.");
  const business = body.business || await catScope(db, int(body.category_id)) === "business" ? 1 : 0;
  const res = await db.prepare(
    `INSERT INTO transactions (account_id, date, amount, description, category_id, notes, source, created_by, created_at, business)
     VALUES (?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?)`
  ).bind(int(body.account_id), body.date, amount, description, int(body.category_id), str(body.notes, 500), user.id, Date.now(), business).run();
  return json({ id: res.meta.last_row_id });
});
route("POST", "/api/transactions/bulk", async ({ db, body }) => {
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(int).filter((n) => n > 0).slice(0, 1e3);
  if (!ids.length) bad("Pick some transactions.");
  const sets = [], args = [];
  if ("category_id" in body) {
    const cat = int(body.category_id);
    sets.push("category_id = ?", "splits = NULL");
    args.push(cat);
    if (await catScope(db, cat) === "business") {
      sets.push("business = 1");
    }
  }
  if ("business" in body) {
    sets.push("business = ?");
    args.push(body.business ? 1 : 0);
  }
  if (!sets.length) bad("Nothing to change.");
  const stmts = [];
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    stmts.push(db.prepare(`UPDATE transactions SET ${sets.join(", ")} WHERE id IN (${chunk.map(() => "?").join(",")})`).bind(...args, ...chunk));
  }
  await db.batch(stmts);
  return json({ updated: ids.length });
});
route("PUT", "/api/transactions/:id/splits", async ({ db, params, body }) => {
  const t = await db.prepare("SELECT * FROM transactions WHERE id = ?").bind(params.id).first();
  if (!t) throw new HttpError(404, "Transaction not found.");
  if (!body.splits) {
    await db.prepare("UPDATE transactions SET splits = NULL WHERE id = ?").bind(t.id).run();
    return json({ ok: true });
  }
  const parts = (Array.isArray(body.splits) ? body.splits : []).slice(0, 12).map((p) => ({ category_id: int(p.category_id), amount: Math.abs(cents(p.amount) ?? 0) * Math.sign(t.amount) })).filter((p) => p.amount);
  if (parts.length < 2) bad("A split needs at least two parts.");
  const sum = parts.reduce((s, p) => s + p.amount, 0);
  if (sum !== t.amount) bad(`The parts add up to ${(Math.abs(sum) / 100).toFixed(2)}, but the charge is ${(Math.abs(t.amount) / 100).toFixed(2)}.`);
  for (const p of parts) p.business = await catScope(db, p.category_id) === "business" ? 1 : 0;
  const main = [...parts].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0];
  await db.prepare("UPDATE transactions SET splits = ?, category_id = ? WHERE id = ?").bind(JSON.stringify(parts), main.category_id, t.id).run();
  return json({ ok: true });
});
route("PATCH", "/api/transactions/:id", async ({ db, params, body }) => {
  const t = await db.prepare("SELECT * FROM transactions WHERE id = ?").bind(params.id).first();
  if (!t) throw new HttpError(404, "Transaction not found.");
  const editable = t.source !== "simplefin";
  const category = "category_id" in body ? int(body.category_id) : t.category_id;
  let business = "business" in body ? body.business ? 1 : 0 : t.business;
  if (category !== t.category_id && await catScope(db, category) === "business") business = 1;
  await db.prepare("UPDATE transactions SET category_id = ?, business = ?, notes = ?, description = ?, amount = ?, date = ? WHERE id = ?").bind(
    category,
    business,
    "notes" in body ? str(body.notes, 500) : t.notes,
    "description" in body ? str(body.description, 200) || t.description : t.description,
    editable && "amount" in body ? cents(body.amount) ?? t.amount : t.amount,
    editable && isDate(body.date) ? body.date : t.date,
    t.id
  ).run();
  let updated = 0;
  if (body.applyToSimilar && category) {
    const key = normalize(t.description);
    const all = (await db.prepare("SELECT id, description FROM transactions WHERE id <> ?").bind(t.id).all()).results;
    const ids = all.filter((x) => normalize(x.description) === key).map((x) => x.id);
    for (let i = 0; i < ids.length; i += 90) {
      const chunk = ids.slice(i, i + 90);
      const r = await db.prepare(`UPDATE transactions SET category_id = ?, business = ? WHERE id IN (${chunk.map(() => "?").join(",")})`).bind(category, business, ...chunk).run();
      updated += r.meta.changes;
    }
    if (key.length >= 3 && !await db.prepare("SELECT 1 FROM rules WHERE LOWER(match_text) = ?").bind(key).first()) {
      await db.prepare("INSERT INTO rules (match_text, category_id, business) VALUES (?, ?, ?)").bind(key, category, business).run();
    }
  }
  return json({ ok: true, updated });
});
route("DELETE", "/api/transactions/:id", async ({ db, params }) => {
  const t = await db.prepare("SELECT source FROM transactions WHERE id = ?").bind(params.id).first();
  if (!t) throw new HttpError(404, "Transaction not found.");
  if (t.source === "simplefin") bad("Bank transactions can\u2019t be deleted; they would come back on the next sync. Categorize it as Transfer to leave it out of spending.");
  await db.prepare("DELETE FROM transactions WHERE id = ?").bind(params.id).run();
  return json({ ok: true });
});
route("POST", "/api/transactions/import", async ({ db, user, body }) => {
  const rows = Array.isArray(body.rows) ? body.rows.slice(0, 5e3) : bad("No rows to import.");
  const accountId = int(body.account_id) || bad("Pick which account this file is from.");
  const acct = await db.prepare("SELECT business FROM accounts WHERE id = ?").bind(accountId).first();
  if (!acct) bad("Account not found.");
  const categorize = await makeCategorizer(db);
  const seen = /* @__PURE__ */ new Map();
  const stmts = [];
  for (const r of rows) {
    if (!isDate(r.date)) continue;
    const amount = cents(r.amount);
    const description = str(r.description, 200);
    if (!amount || !description) continue;
    const base = `${r.date}|${amount}|${description.toLowerCase()}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    const extId = "csv:" + (await sha256(`${base}|${n}`)).slice(0, 24);
    stmts.push(db.prepare(
      `INSERT OR IGNORE INTO transactions (account_id, ext_id, date, amount, description, category_id, source, created_by, created_at, business)
       VALUES (?, ?, ?, ?, ?, ?, 'csv', ?, ?, ?)`
    ).bind(
      accountId,
      extId,
      r.date,
      amount,
      description,
      categorize(description, amount),
      user.id,
      Date.now(),
      acct.business || categorize.isBusiness(description, categorize(description, amount)) ? 1 : 0
    ));
  }
  let added = 0;
  for (let i = 0; i < stmts.length; i += 50) {
    const res = await db.batch(stmts.slice(i, i + 50));
    added += res.reduce((s, x) => s + (x.meta.changes || 0), 0);
  }
  await matchBills(db);
  return json({ ok: true, added, skipped: stmts.length - added });
});
var billFields = /* @__PURE__ */ __name((body, old = {}) => {
  const due = "due_day" in body ? int(body.due_day) : old.due_day;
  if (!(due >= 1 && due <= 31)) bad("Due day must be 1\u201331.");
  const amount = "amount" in body ? cents(body.amount) : old.amount;
  if (amount === null || amount === void 0 || amount < 0) bad("Enter the bill amount.");
  return [
    str(body.name, 80) || old.name || bad("Name the bill."),
    amount,
    due,
    "category_id" in body ? int(body.category_id) : old.category_id ?? null,
    "autopay" in body ? body.autopay ? 1 : 0 : old.autopay ?? 0,
    "match_text" in body ? str(body.match_text, 80) || null : old.match_text ?? null,
    "notes" in body ? str(body.notes, 300) || null : old.notes ?? null,
    "active" in body ? body.active ? 1 : 0 : old.active ?? 1
  ];
}, "billFields");
route("POST", "/api/bills", async ({ db, body }) => {
  const res = await db.prepare("INSERT INTO bills (name, amount, due_day, category_id, autopay, match_text, notes, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(...billFields(body)).run();
  await matchBills(db);
  return json({ id: res.meta.last_row_id });
});
route("PATCH", "/api/bills/:id", async ({ db, params, body }) => {
  const b = await db.prepare("SELECT * FROM bills WHERE id = ?").bind(params.id).first();
  if (!b) throw new HttpError(404, "Bill not found.");
  await db.prepare("UPDATE bills SET name = ?, amount = ?, due_day = ?, category_id = ?, autopay = ?, match_text = ?, notes = ?, active = ? WHERE id = ?").bind(...billFields(body, b), b.id).run();
  await matchBills(db);
  return json({ ok: true });
});
route("DELETE", "/api/bills/:id", async ({ db, params }) => {
  await db.prepare("DELETE FROM bills WHERE id = ?").bind(params.id).run();
  return json({ ok: true });
});
route("POST", "/api/bills/:id/pay", async ({ db, user, params, body }) => {
  const b = await db.prepare("SELECT * FROM bills WHERE id = ?").bind(params.id).first();
  if (!b) throw new HttpError(404, "Bill not found.");
  if (!isMonth(body.month)) bad("Missing month.");
  const paidOn = isDate(body.paid_on) ? body.paid_on : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  await db.prepare(`INSERT INTO bill_payments (bill_id, month, amount, paid_on, paid_by) VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(bill_id, month) DO UPDATE SET amount = excluded.amount, paid_on = excluded.paid_on, paid_by = excluded.paid_by`).bind(b.id, body.month, cents(body.amount) ?? b.amount, paidOn, user.id).run();
  return json({ ok: true });
});
route("DELETE", "/api/bills/:id/pay/:month", async ({ db, params }) => {
  await db.prepare("DELETE FROM bill_payments WHERE bill_id = ? AND month = ?").bind(params.id, params.month).run();
  return json({ ok: true });
});
route("POST", "/api/goals", async ({ db, body }) => {
  const name = str(body.name, 60) || bad("Name the goal.");
  const target = cents(body.target) || bad("Enter a target amount.");
  const res = await db.prepare("INSERT INTO goals (name, icon, target, saved, target_date) VALUES (?, ?, ?, ?, ?)").bind(name, str(body.icon, 8) || "\u{1F3AF}", target, cents(body.saved) ?? 0, isDate(body.target_date) ? body.target_date : null).run();
  return json({ id: res.meta.last_row_id });
});
route("PATCH", "/api/goals/:id", async ({ db, params, body, user }) => {
  const g = await db.prepare("SELECT * FROM goals WHERE id = ?").bind(params.id).first();
  if (!g) throw new HttpError(404, "Goal not found.");
  const saved = "add" in body ? Math.max(0, g.saved + (cents(body.add) || 0)) : "saved" in body ? cents(body.saved) ?? g.saved : g.saved;
  await db.prepare("UPDATE goals SET name = ?, icon = ?, target = ?, saved = ?, target_date = ? WHERE id = ?").bind(
    str(body.name, 60) || g.name,
    str(body.icon, 8) || g.icon,
    "target" in body ? cents(body.target) || g.target : g.target,
    saved,
    "target_date" in body ? isDate(body.target_date) ? body.target_date : null : g.target_date,
    g.id
  ).run();
  if ("add" in body && saved !== g.saved) {
    await db.prepare("INSERT INTO goal_contributions (goal_id, amount, date, user_id) VALUES (?, ?, ?, ?)").bind(g.id, saved - g.saved, isDate(body.date) ? body.date : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10), user.id).run();
  }
  return json({ ok: true });
});
route("DELETE", "/api/goals/:id", async ({ db, params }) => {
  await db.prepare("DELETE FROM goals WHERE id = ?").bind(params.id).run();
  return json({ ok: true });
});
route("POST", "/api/bank/connect", async ({ db, env, body }) => {
  const token = str(body.token, 2e3) || bad("Paste your SimpleFIN setup token.");
  let accessUrl;
  try {
    accessUrl = await claimSetupToken(token);
  } catch (e) {
    bad(e.message);
  }
  await setSetting(db, "simplefin_access", accessUrl);
  await setSetting(db, "last_sync_ok_at", null);
  const result = await syncBank(env);
  return json(result);
});
route("POST", "/api/bank/sync", async ({ env }) => json(await syncBank(env)));
route("DELETE", "/api/bank", async ({ db }) => {
  await setSetting(db, "simplefin_access", null);
  await setSetting(db, "last_sync_ok_at", null);
  return json({ ok: true });
});
route("GET", "/api/export", async ({ db }) => {
  const tables = ["accounts", "categories", "transactions", "rules", "bills", "bill_payments", "goals"];
  const out = { exported_at: (/* @__PURE__ */ new Date()).toISOString() };
  for (const t of tables) out[t] = (await db.prepare(`SELECT * FROM ${t}`).all()).results;
  return json(out, 200, { "Content-Disposition": `attachment; filename="budget-export-${out.exported_at.slice(0, 10)}.json"` });
});
export {
  worker_default as default
};
//# sourceMappingURL=worker.js.map
