// Articles, the writers' login and picture uploads.
//
// Logins: one or more writers, each with a password hashed with PBKDF2. A login gets a random
// session token in an HttpOnly cookie; only a hash of it is stored. A first login (or a forgotten
// password) is set up with a one-time code made by scripts/admin-code.js, so no password ever
// passes through anyone else. Every change has to come from this site (Origin check), and the
// cookie is SameSite=Strict.
//
// Pictures go to the R2 bucket bound as MEDIA and are served from /media/<key>.

const SESSION_DAYS = 30;
const COOKIE = 'mi_session';
const ITERATIONS = 100000;
const MAX_UPLOAD = 15 * 1024 * 1024;
const TOPICS = ['news', 'sx', 'mx', 'stats'];

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS writers (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
    pass_hash TEXT NOT NULL, salt TEXT NOT NULL, iterations INTEGER NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS writer_sessions (token_hash TEXT PRIMARY KEY, writer_id INTEGER NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS writer_codes (code_hash TEXT PRIMARY KEY, username TEXT, expires_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT NOT NULL, at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS articles (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, summary TEXT, topic TEXT NOT NULL DEFAULT 'news',
    body TEXT NOT NULL DEFAULT '', cover_key TEXT, cover_alt TEXT, status TEXT NOT NULL DEFAULT 'draft', writer_id INTEGER, author TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, published_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS articles_pub ON articles (status, published_at)`,
  `CREATE TABLE IF NOT EXISTS media (key TEXT PRIMARY KEY, type TEXT NOT NULL, size INTEGER NOT NULL, writer_id INTEGER, created_at TEXT NOT NULL)`,
];
let ready = false;
async function ensure(db) {
  if (ready) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  ready = true;
}

const out = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
});
const fail = (status, error) => out({ error }, status);

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (bytes) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations }, key, 256);
  return hex(bits);
}
// Compare without leaking where the first difference is.
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 80).replace(/-$/, '');
const str = (v, max) => String(v ?? '').trim().slice(0, max);

function cookieValue(request) {
  const m = (request.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`));
  return m ? m[1] : null;
}
const sessionCookie = (token, maxAge) => `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

async function currentWriter(request, db) {
  const token = cookieValue(request);
  if (!token) return null;
  return db.prepare(`SELECT w.id, w.username, w.name FROM writer_sessions s JOIN writers w ON w.id = s.writer_id
    WHERE s.token_hash = ? AND s.expires_at > datetime('now')`).bind(await sha256(token)).first();
}
async function startSession(db, writerId) {
  const token = randomHex(32);
  await db.batch([
    db.prepare("DELETE FROM writer_sessions WHERE expires_at <= datetime('now')"),
    db.prepare(`INSERT INTO writer_sessions (token_hash, writer_id, expires_at, created_at) VALUES (?, ?, datetime('now', '+${SESSION_DAYS} days'), datetime('now'))`)
      .bind(await sha256(token), writerId),
  ]);
  return sessionCookie(token, SESSION_DAYS * 86400);
}
async function setPassword(db, id, password) {
  const salt = randomHex(16);
  await db.prepare('UPDATE writers SET pass_hash = ?, salt = ?, iterations = ? WHERE id = ?').bind(await pbkdf2(password, salt, ITERATIONS), salt, ITERATIONS, id).run();
  await db.prepare('DELETE FROM writer_sessions WHERE writer_id = ?').bind(id).run();
}
const passwordProblem = (p) => (p.length < 10 ? 'Use at least 10 characters for the password.' : p.length > 200 ? 'That password is too long.' : null);

// ---------- writer actions ----------
async function login(request, db) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const recent = await db.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND at > datetime('now', '-15 minutes')").bind(ip).first();
  if (recent.n >= 8) return fail(429, 'Too many tries. Wait 15 minutes and try again.');
  const body = await request.json().catch(() => ({}));
  const username = str(body.username, 80);
  const password = String(body.password || '');
  const w = await db.prepare('SELECT * FROM writers WHERE username = ?').bind(username).first();
  // Hash even when there is no such writer, so the answer takes the same time either way.
  const hash = await pbkdf2(password, w ? w.salt : 'no-such-writer', w ? w.iterations : ITERATIONS);
  if (!w || !same(hash, w.pass_hash)) {
    await db.batch([
      db.prepare("DELETE FROM login_attempts WHERE at <= datetime('now', '-1 day')"),
      db.prepare("INSERT INTO login_attempts (ip, at) VALUES (?, datetime('now'))").bind(ip),
    ]);
    return fail(401, 'That username and password don’t match.');
  }
  return out({ writer: { username: w.username, name: w.name } }, 200, { 'Set-Cookie': await startSession(db, w.id) });
}

// Use a one-time code: create the first login, or set a new password for an existing one.
async function setup(request, db) {
  const body = await request.json().catch(() => ({}));
  const codeHash = await sha256(str(body.code, 100));
  const code = await db.prepare("SELECT * FROM writer_codes WHERE code_hash = ? AND expires_at > datetime('now')").bind(codeHash).first();
  if (!code) return fail(403, 'That setup link has expired or was already used. Ask for a new one.');
  const password = String(body.password || '');
  const problem = passwordProblem(password);
  if (problem) return fail(400, problem);
  let w;
  if (code.username) {
    w = await db.prepare('SELECT * FROM writers WHERE username = ?').bind(code.username).first();
    if (!w) return fail(400, 'That login no longer exists.');
  } else {
    const username = str(body.username, 40).toLowerCase();
    const name = str(body.name, 80);
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) return fail(400, 'Pick a username of 3 to 40 letters, numbers, dots or dashes.');
    if (!name) return fail(400, 'Add the name to show on your articles.');
    if (await db.prepare('SELECT 1 FROM writers WHERE username = ?').bind(username).first()) return fail(400, 'That username is taken.');
    const r = await db.prepare("INSERT INTO writers (username, name, pass_hash, salt, iterations, created_at) VALUES (?, ?, '', '', 0, datetime('now')) RETURNING id")
      .bind(username, name).first();
    w = { id: r.id, username, name };
  }
  await setPassword(db, w.id, password);
  await db.prepare('DELETE FROM writer_codes WHERE code_hash = ?').bind(codeHash).run();
  return out({ writer: { username: w.username, name: w.name } }, 200, { 'Set-Cookie': await startSession(db, w.id) });
}

async function codeInfo(db, q) {
  const code = await db.prepare("SELECT username FROM writer_codes WHERE code_hash = ? AND expires_at > datetime('now')").bind(await sha256(str(q.get('code'), 100))).first();
  if (!code) return fail(404, 'That setup link has expired or was already used. Ask for a new one.');
  return out({ reset: !!code.username, username: code.username || null });
}

async function changePassword(request, db, me) {
  const body = await request.json().catch(() => ({}));
  const w = await db.prepare('SELECT * FROM writers WHERE id = ?').bind(me.id).first();
  if (!same(await pbkdf2(String(body.current || ''), w.salt, w.iterations), w.pass_hash)) return fail(400, 'Your current password is not right.');
  const problem = passwordProblem(String(body.password || ''));
  if (problem) return fail(400, problem);
  await setPassword(db, me.id, String(body.password));
  return out({ ok: true }, 200, { 'Set-Cookie': await startSession(db, me.id) });
}

const ADMIN_FIELDS = 'a.id, a.slug, a.title, a.summary, a.topic, a.cover_key, a.cover_alt, a.status, a.author, a.created_at, a.updated_at, a.published_at';

async function saveArticle(request, db, me) {
  const b = await request.json().catch(() => ({}));
  const title = str(b.title, 200);
  if (!title) return fail(400, 'Give the article a title.');
  const topic = TOPICS.includes(b.topic) ? b.topic : 'news';
  const status = b.status === 'published' ? 'published' : 'draft';
  const cover = /^img\/[\w./-]+$/.test(b.cover_key || '') ? b.cover_key : null;
  const fields = [title, str(b.summary, 400) || null, topic, String(b.body || '').slice(0, 200000), cover, str(b.cover_alt, 300) || null, status];
  const id = Number(b.id) || null;
  const existing = id ? await db.prepare('SELECT * FROM articles WHERE id = ?').bind(id).first() : null;
  if (id && !existing) return fail(404, 'That article was deleted.');
  let slug = slugify(b.slug || title) || 'article';
  for (let n = 2; await db.prepare('SELECT 1 FROM articles WHERE slug = ? AND id IS NOT ?').bind(slug, id).first(); n++) slug = `${slugify(b.slug || title)}-${n}`;
  let row;
  if (existing) {
    row = await db.prepare(`UPDATE articles SET slug = ?, title = ?, summary = ?, topic = ?, body = ?, cover_key = ?, cover_alt = ?, status = ?, updated_at = datetime('now'),
      published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, datetime('now')) ELSE published_at END WHERE id = ? RETURNING id, slug, status, published_at`)
      .bind(slug, ...fields, status, id).first();
  } else {
    row = await db.prepare(`INSERT INTO articles (slug, title, summary, topic, body, cover_key, cover_alt, status, writer_id, author, created_at, updated_at, published_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'), CASE WHEN ? = 'published' THEN datetime('now') END) RETURNING id, slug, status, published_at`)
      .bind(slug, ...fields, me.id, me.name, status).first();
  }
  return out({ article: row });
}

// Pictures: check what the bytes really are, then store them under a random name.
const KINDS = [
  ['image/jpeg', 'jpg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/png', 'png', (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ['image/webp', 'webp', (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50],
  ['image/gif', 'gif', (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46],
];
async function upload(request, env, me) {
  if (!env.MEDIA) return fail(500, 'Picture storage is not set up.');
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_UPLOAD) return fail(413, 'That picture is too big (15 MB at most).');
  const buf = await request.arrayBuffer();
  if (buf.byteLength > MAX_UPLOAD) return fail(413, 'That picture is too big (15 MB at most).');
  const bytes = new Uint8Array(buf.slice(0, 16));
  const kind = KINDS.find(([, , test]) => test(bytes));
  if (!kind) return fail(415, 'Upload a JPEG, PNG, WebP or GIF picture.');
  const d = new Date();
  const key = `img/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${randomHex(10)}.${kind[1]}`;
  await env.MEDIA.put(key, buf, { httpMetadata: { contentType: kind[0], cacheControl: 'public, max-age=31536000, immutable' } });
  await env.DB.prepare("INSERT INTO media (key, type, size, writer_id, created_at) VALUES (?, ?, ?, ?, datetime('now'))").bind(key, kind[0], buf.byteLength, me.id).run();
  return out({ key, url: `/media/${key}` });
}

// /api/admin/*: everything a logged-in writer can do.
export async function admin(request, env) {
  const db = env.DB;
  await ensure(db);
  const url = new URL(request.url);
  const p = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  if (method !== 'GET') {
    const origin = request.headers.get('Origin');
    if (origin !== url.origin) return fail(403, 'Changes have to come from this site.');
  }
  if (p === '/api/admin/login' && method === 'POST') return login(request, db);
  if (p === '/api/admin/setup' && method === 'POST') return setup(request, db);
  if (p === '/api/admin/code' && method === 'GET') return codeInfo(db, url.searchParams);
  const me = await currentWriter(request, db);
  if (p === '/api/admin/me') return me ? out({ writer: me }) : fail(401, 'Log in first.');
  if (!me) return fail(401, 'Log in first.');
  if (p === '/api/admin/logout' && method === 'POST') {
    const token = cookieValue(request);
    if (token) await db.prepare('DELETE FROM writer_sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return out({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0) });
  }
  if (p === '/api/admin/password' && method === 'POST') return changePassword(request, db, me);
  if (p === '/api/admin/upload' && method === 'POST') return upload(request, env, me);
  if (p === '/api/admin/articles' && method === 'GET') {
    return out({ articles: (await db.prepare(`SELECT ${ADMIN_FIELDS} FROM articles a ORDER BY a.updated_at DESC`).all()).results });
  }
  if (p === '/api/admin/article' && method === 'POST') return saveArticle(request, db, me);
  let m;
  if ((m = p.match(/^\/api\/admin\/article\/(\d+)$/))) {
    if (method === 'GET') {
      const a = await db.prepare('SELECT * FROM articles WHERE id = ?').bind(Number(m[1])).first();
      return a ? out({ article: a }) : fail(404, 'No such article.');
    }
    if (method === 'DELETE') {
      await db.prepare('DELETE FROM articles WHERE id = ?').bind(Number(m[1])).run();
      return out({ ok: true });
    }
  }
  return fail(404, 'No such action.');
}

// ---------- public ----------
const PUBLIC_FIELDS = 'slug, title, summary, topic, cover_key, cover_alt, author, published_at, updated_at';
const pub = (data) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } });

export async function articlesApi(request, env) {
  const db = env.DB;
  await ensure(db);
  const url = new URL(request.url);
  const q = url.searchParams;
  const p = url.pathname.replace(/\/+$/, '');
  if (p === '/api/articles') {
    const topic = TOPICS.includes(q.get('topic')) ? q.get('topic') : null;
    const limit = Math.min(Math.max(parseInt(q.get('limit'), 10) || 12, 1), 50);
    const offset = Math.max(parseInt(q.get('offset'), 10) || 0, 0);
    const rows = (await db.prepare(`SELECT ${PUBLIC_FIELDS} FROM articles WHERE status = 'published' ${topic ? 'AND topic = ?1' : ''}
      ORDER BY published_at DESC LIMIT ${limit + 1} OFFSET ${offset}`).bind(...(topic ? [topic] : [])).all()).results;
    return pub({ articles: rows.slice(0, limit), more: rows.length > limit });
  }
  const m = p.match(/^\/api\/article\/([\w-]+)$/);
  if (m) {
    const a = await db.prepare(`SELECT ${PUBLIC_FIELDS}, body FROM articles WHERE slug = ? AND status = 'published'`).bind(m[1]).first();
    if (!a) return new Response(JSON.stringify({ error: 'Article not found' }), { status: 404, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    const more = (await db.prepare(`SELECT ${PUBLIC_FIELDS} FROM articles WHERE status = 'published' AND slug != ? ORDER BY (topic = ?) DESC, published_at DESC LIMIT 3`)
      .bind(a.slug, a.topic).all()).results;
    return pub({ article: a, more });
  }
  return new Response(JSON.stringify({ error: 'No such endpoint' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
}

// For the page title, description and share picture.
export async function articleMeta(db, slug) {
  await ensure(db);
  return db.prepare("SELECT title, summary, cover_key, published_at FROM articles WHERE slug = ? AND status = 'published'").bind(slug).first();
}

export async function media(request, env, key) {
  if (!env.MEDIA || !/^img\/[\w./-]+$/.test(key) || key.includes('..')) return new Response('Not found', { status: 404 });
  const obj = await env.MEDIA.get(key);
  if (!obj) return new Response('Not found', { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('ETag', obj.httpEtag);
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
  return new Response(obj.body, { headers });
}
