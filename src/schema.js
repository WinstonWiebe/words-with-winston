// Database schema. Applied automatically on the first request (see ensureSchema in worker.js).
// All money is stored in integer cents; negative transaction amounts are money out.

export const SCHEMA_VERSION = 4;

export const SCHEMA = `CREATE TABLE IF NOT EXISTS users (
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
  icon        TEXT NOT NULL DEFAULT '•',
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
  icon        TEXT NOT NULL DEFAULT '🎯',
  target      INTEGER NOT NULL,
  saved       INTEGER NOT NULL DEFAULT 0,
  target_date TEXT
);
`;

export const SEED = `INSERT INTO categories (name, icon, kind, budget, sort) VALUES
  ('Groceries',      '🛒', 'expense', 0, 1),
  ('Dining out',     '🍔', 'expense', 0, 2),
  ('Gas & auto',     '⛽', 'expense', 0, 3),
  ('Housing',        '🏠', 'expense', 0, 4),
  ('Utilities',      '💡', 'expense', 0, 5),
  ('Insurance',      '🛡️', 'expense', 0, 6),
  ('Phone & internet','📱', 'expense', 0, 7),
  ('Subscriptions',  '🔁', 'expense', 0, 8),
  ('Shopping',       '🛍️', 'expense', 0, 9),
  ('Health',         '🩺', 'expense', 0, 10),
  ('Kids',           '🧸', 'expense', 0, 11),
  ('Giving',         '🤲', 'expense', 0, 12),
  ('Entertainment',  '🎬', 'expense', 0, 13),
  ('Travel',         '✈️', 'expense', 0, 14),
  ('Debt payments',  '💳', 'expense', 0, 15),
  ('Snacks & drinks','🥤', 'expense', 0, 3),
  ('Other',          '📦', 'expense', 0, 99),
  ('Paycheck',       '💵', 'income',  0, 100),
  ('Other income',   '➕', 'income',  0, 101),
  ('Transfer',       '🔄', 'transfer',0, 200);
`;

// Upgrades for databases created by an earlier version. Key = the version it brings the database to.
export const MIGRATIONS = {
  2: [
    // Golden Doodle of the Ozarks: business transactions, categories, rules and accounts.
    `ALTER TABLE transactions ADD COLUMN business INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE categories ADD COLUMN scope TEXT NOT NULL DEFAULT 'household'`,
    `ALTER TABLE rules ADD COLUMN business INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE accounts ADD COLUMN business INTEGER NOT NULL DEFAULT 0`,
    `INSERT INTO categories (name, icon, kind, budget, sort, scope) VALUES
      ('Puppy sales', '🐶', 'income', 0, 300, 'business'),
      ('Deposits received', '🤝', 'income', 0, 301, 'business'),
      ('Dog food & supplies', '🦴', 'expense', 0, 310, 'business'),
      ('Vet & health testing', '🩺', 'expense', 0, 311, 'business'),
      ('Breeding & stud fees', '🐾', 'expense', 0, 312, 'business'),
      ('Marketing & website', '📣', 'expense', 0, 313, 'business'),
      ('Licenses & fees', '📜', 'expense', 0, 314, 'business'),
      ('Equipment & kennels', '🏠', 'expense', 0, 315, 'business'),
      ('Mileage & travel', '🚗', 'expense', 0, 316, 'business'),
      ('Other business', '📦', 'expense', 0, 317, 'business')`,
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('business_name', 'Golden Doodle of the Ozarks')`,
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
    `CREATE INDEX IF NOT EXISTS goal_contributions_date ON goal_contributions (date)`,
  ],
  4: [
    // One charge split across categories: JSON [{ category_id, amount }] with amounts summing to the charge.
    `ALTER TABLE transactions ADD COLUMN splits TEXT`,
  ],
};
