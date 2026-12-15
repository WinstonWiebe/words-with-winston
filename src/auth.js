// Passwords, sessions and login throttling. Everything here runs on the server;
// the browser only ever holds an opaque, HttpOnly session cookie.

const enc = new TextEncoder();
const ITERATIONS = 100000; // the most PBKDF2 iterations Cloudflare Workers allow
export const SESSION_DAYS = 30;
const MAX_FAILURES = 8;
const LOCK_MS = 15 * 60 * 1000;

export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const randomToken = (bytes = 32) => {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

export async function hashPassword(password, saltHex) {
  const salt = saltHex ? Uint8Array.from(saltHex.match(/../g).map((h) => parseInt(h, 16))) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, key, 256);
  return { hash: hex(bits), salt: hex(salt) };
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 200) return 'That password is too long.';
  return null;
}

export async function createSession(db, userId) {
  const token = randomToken();
  const now = Date.now();
  await db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), userId, now + SESSION_DAYS * 864e5, now).run();
  // Clean up expired sessions while we're here.
  await db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now).run();
  return token;
}

export function sessionCookie(token, secure) {
  const maxAge = token ? SESSION_DAYS * 86400 : 0;
  return `sid=${token || ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export function readCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

export async function currentUser(db, request) {
  const token = readCookie(request, 'sid');
  if (!token) return null;
  const row = await db.prepare(
    `SELECT u.id, u.email, u.name, u.color, s.token_hash FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`
  ).bind(await sha256(token), Date.now()).first();
  return row || null;
}

// Throttle repeated failures per email and per IP address.
export async function isLocked(db, keys) {
  for (const key of keys) {
    const row = await db.prepare('SELECT failures, last_at FROM login_attempts WHERE key = ?').bind(key).first();
    if (row && row.failures >= MAX_FAILURES && Date.now() - row.last_at < LOCK_MS) return true;
  }
  return false;
}

export async function recordFailure(db, keys) {
  const now = Date.now();
  for (const key of keys) {
    await db.prepare(
      `INSERT INTO login_attempts (key, failures, last_at) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET failures = CASE WHEN ? - last_at > ? THEN 1 ELSE failures + 1 END, last_at = ?`
    ).bind(key, now, now, LOCK_MS, now).run();
  }
}

export async function clearFailures(db, keys) {
  for (const key of keys) await db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(key).run();
}
