# The Wiebes · Household Ledger

A private budget site for two: separate logins, shared money. It runs on Cloudflare
(a Worker for the private API plus a D1 database). Live at https://wordswithwinston.com.

## What it does

- **Bills by paycheck.** Every bill sorts into **1st–15th** or **16th–end of month**, showing
  how much is left to pay in each half. Check bills off, or have them check themselves off when the bank
  payment shows up.
- **Safe to spend:** checking balance minus this half's unpaid bills minus a cushion you choose.
- **Dashboard:** spending this month vs. last, where the money's going, income vs. spending,
  recent activity, what's due in the next 10 days, and savings goals.
- **Transactions:** auto-categorized (your rules, then whatever you picked last time, then built-in
  guesses). Change one and you can apply it to every similar charge.
- **Budget:** monthly limit per category, with "suggest from history".
- **Goals, accounts and net worth.** CSV import, JSON backup, and invite links for a spouse.
- **Phone vs. laptop.** On a phone you get a simpler app you can install: big numbers, check off bills,
  categorize, add a transaction, add to a goal. On a laptop you get everything plus all the editing.
  To install on iPhone: Safari → Share → **Add to Home Screen**.

## Bank connection (SimpleFIN Bridge)

Banks connect through [SimpleFIN Bridge](https://beta-bridge.simplefin.org) (about $15/year). It is
**read-only**: it can see balances and transactions but can never move money.

1. Create an account at beta-bridge.simplefin.org and connect each bank or card.
2. Under **Apps → New connection**, copy the **setup token**.
3. In the ledger, open **Settings → Bank connection**, paste the token and click **Connect**.

After that, transactions sync automatically twice a day (cron in `wrangler.jsonc`), and anytime you
click **Sync**.

## Security

- Passwords are hashed on the server (PBKDF2-SHA256). Sessions are HttpOnly, Secure cookies.
- After 8 failed logins, that email or IP address is locked out for 15 minutes.
- Once the first account exists, new accounts need a one-time invite link (expires in 7 days, 4 people max).
- Optional: set a Worker secret `SETUP_CODE` before the first sign-up so nobody else can claim the household.

## Layout

- `src/worker.js`: API routes. `src/auth.js`: logins and sessions. `src/bank.js`: SimpleFIN sync,
  auto-categorizing and bill matching. `src/schema.js`: database tables (created automatically on the first request).
- `public/`: the app. `pages.js` is the full laptop version, `mobile.js` is the phone version,
  `calc.js` holds the money math, and `charts.js` the SVG charts.
- The D1 database is `wiebe-budget`, bound as `DB` in `wrangler.jsonc`.

## Family archive

`family/` is a separate site, the family photo and video archive at family.wordswithwinston.com,
with its own logins and storage. See [family/README.md](family/README.md).

## Run locally

```bash
npx wrangler dev
```
