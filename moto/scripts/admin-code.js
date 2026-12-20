// Make a one-time link for the writer desk.
//   node scripts/admin-code.js              a link to create a new login
//   node scripts/admin-code.js winston      a link to set a new password for the login "winston"
//   add --local to use the local dev database instead of the live one
// The link works once and expires after 7 days. Only a hash of the code is stored.
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const local = args.includes('--local');
const username = args.find((a) => !a.startsWith('--')) || null;
if (username && !/^[a-z0-9._-]{3,40}$/i.test(username)) throw new Error('That is not a valid username.');
const code = randomBytes(24).toString('base64url');
const hash = createHash('sha256').update(code).digest('hex');
const sql = [
  'CREATE TABLE IF NOT EXISTS writer_codes (code_hash TEXT PRIMARY KEY, username TEXT, expires_at TEXT NOT NULL);',
  "DELETE FROM writer_codes WHERE expires_at <= datetime('now');",
  `INSERT INTO writer_codes (code_hash, username, expires_at) VALUES ('${hash}', ${username ? `'${username.toLowerCase()}'` : 'NULL'}, datetime('now', '+7 days'));`,
].join(' ');
execFileSync('npx', ['wrangler', 'd1', 'execute', 'moto-stats', local ? '--local' : '--remote', '--command', sql, '-y'], { stdio: ['ignore', 'ignore', 'inherit'] });
const origin = local ? 'http://localhost:8787' : 'https://moto.wordswithwinston.com';
console.log(`${origin}/admin?setup=${code}`);
