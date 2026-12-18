// Wiebe family archive. The pages in /public are bundled in (src/static.js);
// /api/* (data) and /media/* (the photos and videos themselves) come here first,
// and every one of those needs a signed-in family member.
//
// Roles: viewer (look and download), uploader (also add photos and albums, edit their own),
// admin (everything, plus inviting and managing people).

import {
  hashPassword, safeEqual, passwordProblem, createSession, sessionCookie, currentUser,
  readCookie, sha256, randomToken, isLocked, recordFailure, clearFailures,
} from './auth.js';
import { serveStatic } from './static.js';

const ROLES = ['viewer', 'uploader', 'admin'];
const INVITE_DAYS = 14;
const SINGLE_MAX = 90 * 1024 * 1024; // Workers accept request bodies up to 100 MB; bigger files go up in parts
const PART_SIZE = 50 * 1024 * 1024;
const PREVIEW_MAX = 8 * 1024 * 1024;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'viewer',
  pw_hash TEXT NOT NULL,
  pw_salt TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (key TEXT PRIMARY KEY, failures INTEGER NOT NULL, last_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invites (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'invite',
  role TEXT NOT NULL DEFAULT 'viewer',
  name TEXT,
  user_id INTEGER,
  created_by INTEGER,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS albums (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT,
  taken TEXT,
  cover_id INTEGER,
  created_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  album_id INTEGER,
  kind TEXT NOT NULL,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  r2_key TEXT NOT NULL,
  has_thumb INTEGER NOT NULL DEFAULT 0,
  has_display INTEGER NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  duration REAL,
  taken TEXT,
  caption TEXT,
  status TEXT NOT NULL DEFAULT 'uploading',
  upload_id TEXT,
  uploaded_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS media_album ON media(album_id);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)
`;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const bad = (msg) => { throw new HttpError(400, msg); };
const forbid = (msg = 'You don’t have permission to do that.') => { throw new HttpError(403, msg); };

const str = (v, max = 200) => (v === undefined || v === null ? null : String(v).trim().slice(0, max));
const int = (v) => (v === undefined || v === null || v === '' ? null : parseInt(v, 10));
const validEmail = (e) => !!e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
// A date can be as loose as the family remembers it: "1987", "1987-06" or "1987-06-14".
function taken(v) {
  const s = str(v, 10);
  if (!s) return null;
  if (!/^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/.test(s)) bad('Write the date as a year (1987), year and month (1987-06), or a full date (1987-06-14).');
  return s;
}
const isSecure = (request) => new URL(request.url).protocol === 'https:';
const clientIp = (request) => request.headers.get('CF-Connecting-IP') || 'local';
const canUpload = (user) => user.role === 'uploader' || user.role === 'admin';
const canEdit = (user, row) => user.role === 'admin' || (canUpload(user) && row.created_by === user.id);
const previewKey = (m, variant) => `previews/${m.id}/${variant}.jpg`;

// ---------- schema ----------
let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch(SCHEMA.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean).map((s) => db.prepare(s)));
  schemaReady = true;
}

// ---------- router ----------
const routes = [];
const route = (method, pattern, handler, opts = {}) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, auth: opts.auth !== false, admin: !!opts.admin });
};
const readJson = async (request) => {
  const text = await request.text();
  if (text.length > 200_000) bad('That request is too large.');
  try { return text ? JSON.parse(text) : {}; } catch { bad('Invalid request body.'); }
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isApi = url.pathname.startsWith('/api/');
    if (!isApi && !url.pathname.startsWith('/media/')) return serveStatic(request);
    try {
      if (!env.DB) throw new HttpError(500, 'The database is not connected. Add a D1 binding named DB.');
      if (!env.MEDIA) throw new HttpError(500, 'Photo storage is not connected. Add an R2 binding named MEDIA.');
      await ensureSchema(env.DB);
      // CSRF guard: browsers can't send this header cross-site without CORS permission.
      if (!['GET', 'HEAD'].includes(request.method) && request.headers.get('X-Requested-With') !== 'fetch') {
        throw new HttpError(403, 'Missing request header.');
      }
      const method = request.method === 'HEAD' ? 'GET' : request.method;
      for (const r of routes) {
        if (r.method !== method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        const user = await currentUser(env.DB, request);
        if (r.auth && !user) throw new HttpError(401, 'Please sign in.');
        if (r.admin && user.role !== 'admin') forbid();
        // File uploads (PUT) stream their body straight to storage; everything else is JSON.
        const body = ['POST', 'PATCH'].includes(method) ? await readJson(request) : {};
        return await r.handler({ request, env, db: env.DB, bucket: env.MEDIA, url, params, body, user });
      }
      throw new HttpError(404, 'Not found.');
    } catch (e) {
      if (e instanceof HttpError) {
        if (!isApi) return new Response(e.message, { status: e.status, headers: { 'Cache-Control': 'no-store' } });
        return json({ error: e.message }, e.status);
      }
      console.error(e);
      return json({ error: 'Something went wrong on the server.' }, 500);
    }
  },

  // Daily: abort uploads abandoned for more than two days and forget their rows.
  async scheduled(event, env, ctx) {
    if (!env.DB || !env.MEDIA) return;
    ctx.waitUntil((async () => {
      await ensureSchema(env.DB);
      const cutoff = Date.now() - 2 * 864e5;
      const { results } = await env.DB.prepare(`SELECT * FROM media WHERE status = 'uploading' AND created_at < ?`).bind(cutoff).all();
      for (const m of results) await removeMedia(env.DB, env.MEDIA, m);
      console.log('cleaned abandoned uploads', results.length);
    })());
  },
};

// ---------- auth ----------
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

route('GET', '/api/auth/status', async ({ db, env, user }) => {
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM users').first();
  return json({ needsSetup: n === 0, needsCode: n === 0 && !!env.SETUP_CODE, user: user ? publicUser(user) : null });
}, { auth: false });

async function newUser(db, { name, email, password, role }) {
  if (!name) bad('Enter your name.');
  if (!validEmail(email)) bad('Enter a valid email address.');
  const problem = passwordProblem(password);
  if (problem) bad(problem);
  if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) bad('That email already has an account. Sign in instead.');
  const { hash, salt } = await hashPassword(password);
  const r = await db.prepare('INSERT INTO users (email, name, role, pw_hash, pw_salt, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(email, name, role, hash, salt, Date.now()).run();
  return r.meta.last_row_id;
}

// The very first account becomes the admin. If a SETUP_CODE secret is set, it's required.
route('POST', '/api/auth/setup', async ({ db, env, body, request }) => {
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM users').first();
  if (n > 0) forbid('This archive is already set up. Ask the family admin for an invite link.');
  if (env.SETUP_CODE && !safeEqual(String(body.code || ''), env.SETUP_CODE)) forbid('That setup code isn’t right.');
  const id = await newUser(db, { name: str(body.name, 60), email: str(body.email, 200)?.toLowerCase(), password: body.password, role: 'admin' });
  const token = await createSession(db, id);
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(token, isSecure(request)) });
}, { auth: false });

async function findInvite(db, token) {
  if (!token) return null;
  return await db.prepare('SELECT * FROM invites WHERE token_hash = ? AND expires_at > ?').bind(await sha256(String(token)), Date.now()).first();
}

route('GET', '/api/invite/:token', async ({ db, params }) => {
  const inv = await findInvite(db, params.token);
  if (!inv) throw new HttpError(404, 'This link has expired or was already used. Ask for a new one.');
  let name = inv.name, email = null;
  if (inv.kind === 'reset') {
    const u = await db.prepare('SELECT name, email FROM users WHERE id = ?').bind(inv.user_id).first();
    if (!u) throw new HttpError(404, 'This link is no longer valid.');
    ({ name, email } = u);
  }
  return json({ kind: inv.kind, name, email });
}, { auth: false });

route('POST', '/api/invite/:token', async ({ db, params, body, request }) => {
  const inv = await findInvite(db, params.token);
  if (!inv) throw new HttpError(404, 'This link has expired or was already used. Ask for a new one.');
  let id;
  if (inv.kind === 'reset') {
    const problem = passwordProblem(body.password);
    if (problem) bad(problem);
    const { hash, salt } = await hashPassword(body.password);
    id = inv.user_id;
    await db.prepare('UPDATE users SET pw_hash = ?, pw_salt = ? WHERE id = ?').bind(hash, salt, id).run();
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
  } else {
    id = await newUser(db, { name: str(body.name, 60), email: str(body.email, 200)?.toLowerCase(), password: body.password, role: inv.role });
  }
  await db.prepare('DELETE FROM invites WHERE token_hash = ?').bind(inv.token_hash).run();
  const token = await createSession(db, id);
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
  const token = readCookie(request);
  if (token) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(null, isSecure(request)) });
}, { auth: false });

route('PATCH', '/api/me', async ({ db, user, body }) => {
  const name = str(body.name, 60);
  if (!name) bad('Enter your name.');
  await db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, user.id).run();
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
  // Sign out other devices, keep this one.
  await db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(user.id, await sha256(readCookie(request))).run();
  return json({ ok: true });
});

// ---------- people (admin) ----------
route('GET', '/api/people', async ({ db }) => {
  const { results: users } = await db.prepare(
    `SELECT u.id, u.name, u.email, u.role, u.created_at,
       (SELECT COUNT(*) FROM media m WHERE m.uploaded_by = u.id AND m.status = 'ready') AS uploads
     FROM users u ORDER BY u.name COLLATE NOCASE`).all();
  const { results: invites } = await db.prepare(
    `SELECT substr(token_hash, 1, 16) AS id, kind, role, name, user_id, created_at, expires_at FROM invites
     WHERE expires_at > ? ORDER BY created_at DESC`).bind(Date.now()).all();
  return json({ users, invites });
}, { admin: true });


route('POST', '/api/people/invite', async ({ db, user, body }) => {
  const role = ROLES.includes(body.role) ? body.role : 'viewer';
  const token = randomToken(18);
  const now = Date.now();
  await db.prepare('INSERT INTO invites (token_hash, kind, role, name, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(await sha256(token), 'invite', role, str(body.name, 60), user.id, now, now + INVITE_DAYS * 864e5).run();
  // The browser turns this into a link on whatever address the admin is using.
  return json({ token, days: INVITE_DAYS });
}, { admin: true });

route('POST', '/api/people/:id/reset', async ({ db, user, params }) => {
  const target = await db.prepare('SELECT id FROM users WHERE id = ?').bind(int(params.id)).first();
  if (!target) throw new HttpError(404, 'No such person.');
  await db.prepare(`DELETE FROM invites WHERE kind = 'reset' AND user_id = ?`).bind(target.id).run();
  const token = randomToken(18);
  const now = Date.now();
  await db.prepare('INSERT INTO invites (token_hash, kind, user_id, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256(token), 'reset', target.id, user.id, now, now + 3 * 864e5).run();
  return json({ token, days: 3 });
}, { admin: true });

route('DELETE', '/api/invites/:id', async ({ db, params }) => {
  await db.prepare('DELETE FROM invites WHERE substr(token_hash, 1, 16) = ?').bind(params.id).run();
  return json({ ok: true });
}, { admin: true });

const adminCount = async (db) => (await db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'admin'`).first()).n;

route('PATCH', '/api/people/:id', async ({ db, params, body }) => {
  const id = int(params.id);
  const target = await db.prepare('SELECT id, role FROM users WHERE id = ?').bind(id).first();
  if (!target) throw new HttpError(404, 'No such person.');
  if (!ROLES.includes(body.role)) bad('Pick a role.');
  if (target.role === 'admin' && body.role !== 'admin' && (await adminCount(db)) <= 1) bad('The archive needs at least one admin.');
  await db.prepare('UPDATE users SET role = ? WHERE id = ?').bind(body.role, id).run();
  return json({ ok: true });
}, { admin: true });

route('DELETE', '/api/people/:id', async ({ db, params, user }) => {
  const id = int(params.id);
  if (id === user.id) bad('You can’t remove yourself.');
  const target = await db.prepare('SELECT id, role FROM users WHERE id = ?').bind(id).first();
  if (!target) throw new HttpError(404, 'No such person.');
  if (target.role === 'admin' && (await adminCount(db)) <= 1) bad('The archive needs at least one admin.');
  // Their photos stay in the archive; only the login goes away.
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    db.prepare(`DELETE FROM invites WHERE user_id = ?`).bind(id),
    db.prepare('DELETE FROM users WHERE id = ?').bind(id),
  ]);
  return json({ ok: true });
}, { admin: true });

// ---------- library ----------
// The whole catalog in one go: a family archive is thousands of rows at most.
route('GET', '/api/library', async ({ db }) => {
  const { results: albums } = await db.prepare(
    `SELECT a.*, u.name AS created_by_name FROM albums a LEFT JOIN users u ON u.id = a.created_by
     ORDER BY COALESCE(a.taken, '9999') DESC, a.created_at DESC`).all();
  const { results: media } = await db.prepare(
    `SELECT m.id, m.album_id, m.kind, m.filename, m.content_type, m.size, m.has_thumb, m.has_display,
       m.width, m.height, m.duration, m.taken, m.caption, m.uploaded_by AS created_by, m.created_at, u.name AS uploaded_by_name
     FROM media m LEFT JOIN users u ON u.id = m.uploaded_by
     WHERE m.status = 'ready' ORDER BY COALESCE(m.taken, '9999'), m.created_at`).all();
  const totals = await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM media WHERE status = 'ready'`).first();
  return json({ albums, media, totals });
});

// ---------- albums ----------
route('POST', '/api/albums', async ({ db, user, body }) => {
  if (!canUpload(user)) forbid();
  const title = str(body.title, 120);
  if (!title) bad('Give the album a name.');
  const r = await db.prepare('INSERT INTO albums (title, description, taken, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(title, str(body.description, 2000), taken(body.taken), user.id, Date.now()).run();
  return json({ id: r.meta.last_row_id });
});

route('PATCH', '/api/albums/:id', async ({ db, user, params, body }) => {
  const a = await db.prepare('SELECT * FROM albums WHERE id = ?').bind(int(params.id)).first();
  if (!a) throw new HttpError(404, 'No such album.');
  if (!canEdit(user, a)) forbid();
  const title = body.title !== undefined ? str(body.title, 120) : a.title;
  if (!title) bad('Give the album a name.');
  let cover = a.cover_id;
  if (body.cover_id !== undefined) {
    cover = int(body.cover_id);
    if (cover && !(await db.prepare('SELECT 1 FROM media WHERE id = ? AND album_id = ?').bind(cover, a.id).first())) bad('That photo isn’t in this album.');
  }
  await db.prepare('UPDATE albums SET title = ?, description = ?, taken = ?, cover_id = ? WHERE id = ?').bind(
    title,
    body.description !== undefined ? str(body.description, 2000) : a.description,
    body.taken !== undefined ? taken(body.taken) : a.taken,
    cover, a.id).run();
  return json({ ok: true });
});

// Deleting an album keeps its photos: they move to "Not in an album".
route('DELETE', '/api/albums/:id', async ({ db, user, params }) => {
  const a = await db.prepare('SELECT * FROM albums WHERE id = ?').bind(int(params.id)).first();
  if (!a) throw new HttpError(404, 'No such album.');
  if (!canEdit(user, a)) forbid();
  await db.batch([
    db.prepare('UPDATE media SET album_id = NULL WHERE album_id = ?').bind(a.id),
    db.prepare('DELETE FROM albums WHERE id = ?').bind(a.id),
  ]);
  return json({ ok: true });
});

// ---------- uploads ----------
// 1. POST /api/media           → creates the record; says whether to send the file whole or in parts
// 2. PUT  /api/media/:id/file  (whole) or PUT /api/media/:id/part/:n + POST /api/media/:id/complete (parts)
// 3. PUT  /api/media/:id/preview/thumb|display  (small JPEGs the browser made, optional)
// 4. POST /api/media/:id/finish → shows up in the archive
const mediaKind = (type, name) => {
  if (/^image\//.test(type) || /\.(jpe?g|png|gif|webp|heic|heif|tiff?|bmp)$/i.test(name)) return 'photo';
  if (/^video\//.test(type) || /\.(mp4|m4v|mov|webm|avi|mkv|mpe?g|3gp|wmv)$/i.test(name)) return 'video';
  return null;
};

async function ownUpload(db, user, id) {
  const m = await db.prepare('SELECT * FROM media WHERE id = ?').bind(int(id)).first();
  if (!m) throw new HttpError(404, 'No such upload.');
  if (m.uploaded_by !== user.id && user.role !== 'admin') forbid();
  return m;
}

route('POST', '/api/media', async ({ db, bucket, user, body }) => {
  if (!canUpload(user)) forbid('Ask the family admin to let you upload.');
  const filename = str(body.filename, 200);
  const size = int(body.size);
  if (!filename) bad('Missing file name.');
  if (!(size > 0)) bad('That file is empty.');
  const contentType = /^[\w.+-]+\/[\w.+-]+$/.test(body.contentType || '') ? body.contentType : 'application/octet-stream';
  const kind = mediaKind(contentType, filename);
  if (!kind) bad(`${filename} isn’t a photo or video.`);
  const albumId = int(body.album_id);
  if (albumId && !(await db.prepare('SELECT 1 FROM albums WHERE id = ?').bind(albumId).first())) bad('That album no longer exists.');
  const r = await db.prepare(
    `INSERT INTO media (album_id, kind, filename, content_type, size, r2_key, taken, caption, uploaded_by, created_at)
     VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?)`).bind(albumId, kind, filename, contentType, size, taken(body.taken), str(body.caption, 2000), user.id, Date.now()).run();
  const id = r.meta.last_row_id;
  const key = `originals/${id}/${filename.replace(/[^\w.() -]+/g, '_')}`;
  let uploadId = null;
  if (size > SINGLE_MAX) {
    const mp = await bucket.createMultipartUpload(key, { httpMetadata: { contentType } });
    uploadId = mp.uploadId;
  }
  await db.prepare('UPDATE media SET r2_key = ?, upload_id = ? WHERE id = ?').bind(key, uploadId, id).run();
  return json({ id, kind, mode: uploadId ? 'parts' : 'whole', partSize: PART_SIZE });
});

function contentLength(request, max) {
  const n = int(request.headers.get('Content-Length'));
  if (!(n > 0)) bad('Missing file size.');
  if (n > max) bad('That piece is too large.');
  return n;
}

route('PUT', '/api/media/:id/file', async ({ db, bucket, user, params, request }) => {
  const m = await ownUpload(db, user, params.id);
  if (m.status !== 'uploading' || m.upload_id) bad('This upload is not waiting for a file.');
  if (contentLength(request, SINGLE_MAX) !== m.size) bad('The file size changed during upload. Try again.');
  await bucket.put(m.r2_key, request.body, { httpMetadata: { contentType: m.content_type } });
  return json({ ok: true });
});

route('PUT', '/api/media/:id/part/:n', async ({ db, bucket, user, params, request }) => {
  const m = await ownUpload(db, user, params.id);
  if (m.status !== 'uploading' || !m.upload_id) bad('This upload is not waiting for parts.');
  const n = int(params.n);
  if (!(n >= 1 && n <= 10000)) bad('Bad part number.');
  contentLength(request, PART_SIZE);
  const part = await bucket.resumeMultipartUpload(m.r2_key, m.upload_id).uploadPart(n, request.body);
  return json({ partNumber: part.partNumber, etag: part.etag });
});

route('POST', '/api/media/:id/complete', async ({ db, bucket, user, params, body }) => {
  const m = await ownUpload(db, user, params.id);
  if (m.status !== 'uploading' || !m.upload_id) bad('This upload is not waiting for parts.');
  const parts = Array.isArray(body.parts) ? body.parts.map((p) => ({ partNumber: int(p.partNumber), etag: String(p.etag) })) : [];
  if (!parts.length) bad('No parts were uploaded.');
  const obj = await bucket.resumeMultipartUpload(m.r2_key, m.upload_id).complete(parts);
  if (obj.size !== m.size) bad('The uploaded file is incomplete. Try again.');
  await db.prepare('UPDATE media SET upload_id = NULL WHERE id = ?').bind(m.id).run();
  return json({ ok: true });
});

route('PUT', '/api/media/:id/preview/:variant', async ({ db, bucket, user, params, request }) => {
  const m = await ownUpload(db, user, params.id);
  const col = { thumb: 'has_thumb', display: 'has_display' }[params.variant];
  if (!col) throw new HttpError(404, 'Not found.');
  contentLength(request, PREVIEW_MAX);
  await bucket.put(previewKey(m, params.variant), request.body, { httpMetadata: { contentType: 'image/jpeg' } });
  await db.prepare(`UPDATE media SET ${col} = 1 WHERE id = ?`).bind(m.id).run();
  return json({ ok: true });
});

route('POST', '/api/media/:id/finish', async ({ db, bucket, user, params, body }) => {
  const m = await ownUpload(db, user, params.id);
  if (m.upload_id) bad('The file hasn’t finished uploading.');
  const head = await bucket.head(m.r2_key);
  if (!head || head.size !== m.size) bad('The file didn’t arrive. Try again.');
  const num = (v) => (Number.isFinite(+v) && +v > 0 ? +v : null);
  await db.prepare(`UPDATE media SET status = 'ready', width = ?, height = ?, duration = ? WHERE id = ?`)
    .bind(num(body.width) && Math.round(body.width), num(body.height) && Math.round(body.height), num(body.duration), m.id).run();
  return json({ ok: true });
});

// ---------- editing ----------
route('PATCH', '/api/media/:id', async ({ db, user, params, body }) => {
  const m = await db.prepare('SELECT *, uploaded_by AS created_by FROM media WHERE id = ?').bind(int(params.id)).first();
  if (!m) throw new HttpError(404, 'Not found.');
  if (!canEdit(user, m)) forbid();
  let albumId = m.album_id;
  if (body.album_id !== undefined) {
    albumId = int(body.album_id);
    if (albumId && !(await db.prepare('SELECT 1 FROM albums WHERE id = ?').bind(albumId).first())) bad('That album no longer exists.');
  }
  await db.prepare('UPDATE media SET caption = ?, taken = ?, album_id = ? WHERE id = ?').bind(
    body.caption !== undefined ? str(body.caption, 2000) : m.caption,
    body.taken !== undefined ? taken(body.taken) : m.taken,
    albumId, m.id).run();
  if (albumId !== m.album_id) await db.prepare('UPDATE albums SET cover_id = NULL WHERE cover_id = ?').bind(m.id).run();
  return json({ ok: true });
});

async function removeMedia(db, bucket, m) {
  if (m.upload_id) { try { await bucket.resumeMultipartUpload(m.r2_key, m.upload_id).abort(); } catch {} }
  const keys = [previewKey(m, 'thumb'), previewKey(m, 'display')];
  if (m.r2_key) keys.push(m.r2_key);
  await bucket.delete(keys);
  await db.batch([
    db.prepare('UPDATE albums SET cover_id = NULL WHERE cover_id = ?').bind(m.id),
    db.prepare('DELETE FROM media WHERE id = ?').bind(m.id),
  ]);
}

route('DELETE', '/api/media/:id', async ({ db, bucket, user, params }) => {
  const m = await db.prepare('SELECT *, uploaded_by AS created_by FROM media WHERE id = ?').bind(int(params.id)).first();
  if (!m) throw new HttpError(404, 'Not found.');
  if (!canEdit(user, m)) forbid();
  await removeMedia(db, bucket, m);
  return json({ ok: true });
});

// ---------- serving the files ----------
// /media/:id/original | display | thumb. Supports Range requests so videos can seek.
route('GET', '/media/:id/:variant', async ({ db, bucket, params, request, url }) => {
  const m = await db.prepare(`SELECT * FROM media WHERE id = ? AND status = 'ready'`).bind(int(params.id)).first();
  if (!m) throw new HttpError(404, 'Not found.');
  let key;
  if (params.variant === 'original') key = m.r2_key;
  else if (params.variant === 'thumb' || params.variant === 'display') {
    const has = params.variant === 'thumb' ? m.has_thumb : m.has_display;
    // No preview: fall back to the bigger preview, then the original photo (never a whole video).
    key = has ? previewKey(m, params.variant) : m.has_display ? previewKey(m, 'display') : m.kind === 'photo' ? m.r2_key : null;
    if (!key) throw new HttpError(404, 'No preview.');
  } else throw new HttpError(404, 'Not found.');

  // Videos seek with Range requests ("bytes=a-b", "bytes=a-" or "bytes=-n"). Parse it ourselves so the
  // reply's Content-Range is always exact; anything unusual (several ranges) just gets the whole file.
  const rangeHeader = request.headers.get('Range');
  let range = null;
  if (rangeHeader) {
    const head = await bucket.head(key);
    if (!head) throw new HttpError(404, 'That file is missing from storage.');
    const mm = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (mm && (mm[1] || mm[2])) {
      let start, end;
      if (mm[1]) { start = +mm[1]; end = mm[2] ? Math.min(+mm[2], head.size - 1) : head.size - 1; }
      else { start = Math.max(0, head.size - +mm[2]); end = head.size - 1; }
      if (start >= head.size || end < start) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${head.size}` } });
      }
      range = { offset: start, length: end - start + 1 };
    }
  }
  const obj = await bucket.get(key, range ? { range } : { onlyIf: request.headers });
  if (!obj) throw new HttpError(404, 'That file is missing from storage.');
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('ETag', obj.httpEtag);
  headers.set('Accept-Ranges', 'bytes');
  // Files never change once uploaded, but only signed-in browsers may keep them.
  headers.set('Cache-Control', 'private, max-age=604800');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (url.searchParams.has('download')) {
    headers.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(m.filename)}`);
  }
  if (!('body' in obj) || !obj.body) return new Response(null, { status: 304, headers });
  let status = 200;
  if (range) {
    headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${obj.size}`);
    headers.set('Content-Length', String(range.length));
    status = 206;
  } else {
    headers.set('Content-Length', String(obj.size));
  }
  return new Response(request.method === 'HEAD' ? null : obj.body, { status, headers });
});
