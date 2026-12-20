// The writer desk at /admin: log in, write, add pictures and videos, publish.
import { renderArticle, youtube, TOPICS } from './article.js';

const $ = (sel, el = document) => el.querySelector(sel);
const desk = $('#desk');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let me = null;
let dirty = false;

async function call(path, { method = 'GET', body, raw, type } = {}) {
  const res = await fetch(`/api/admin/${path}`, {
    method,
    credentials: 'same-origin',
    headers: raw ? { 'Content-Type': type || 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {},
    body: raw || (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== 'login' && path !== 'me') { me = null; showLogin('You were logged out. Log in again.'); throw new Error('Log in first.'); }
  if (!res.ok) throw new Error(data.error || 'That didn’t work. Try again.');
  return data;
}
const when = (d) => (d ? new Date(`${d.replace(' ', 'T')}Z`).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const say = (el, msg, ok) => { el.textContent = msg; el.classList.toggle('ok', !!ok); };

// ---------- login and setup ----------
function showLogin(msg = '') {
  $('#desk-nav').hidden = true;
  desk.innerHTML = `<div class="wrap page narrow">
    <h1 class="headline">Writer desk</h1>
    <form id="login" class="finder stack">
      <label class="fld"><span>Username</span><input name="username" autocomplete="username" required autocapitalize="none"></label>
      <label class="fld"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
      <div><button class="button" type="submit">Log in</button><p class="form-msg" id="msg" role="status">${esc(msg)}</p></div>
    </form></div>`;
  $('#login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      me = (await call('login', { method: 'POST', body: { username: f.get('username'), password: f.get('password') } })).writer;
      start();
    } catch (err) { say($('#msg'), err.message); }
  });
  $('#login input').focus();
}

async function showSetup(code) {
  let info;
  try { info = await call(`code?code=${encodeURIComponent(code)}`); } catch (err) {
    desk.innerHTML = `<div class="wrap page narrow"><h1 class="headline">Writer desk</h1><p class="notice">${esc(err.message)}</p><p><a href="/admin">Go to the login</a></p></div>`;
    return;
  }
  desk.innerHTML = `<div class="wrap page narrow">
    <h1 class="headline">${info.reset ? 'Set a new password' : 'Create your login'}</h1>
    <p class="lede">${info.reset ? `For the login <strong>${esc(info.username)}</strong>.` : 'This link works once. You’ll use this username and password to write articles.'}</p>
    <form id="setup" class="finder stack">
      ${info.reset ? '' : `<label class="fld"><span>Your name, as shown on articles</span><input name="name" autocomplete="name" required maxlength="80"></label>
      <label class="fld"><span>Username</span><input name="username" autocomplete="username" required pattern="[a-zA-Z0-9._\\-]{3,40}" autocapitalize="none"></label>`}
      <label class="fld"><span>Password (10 characters or more)</span><input name="password" type="password" autocomplete="new-password" required minlength="10"></label>
      <label class="fld"><span>Password again</span><input name="again" type="password" autocomplete="new-password" required minlength="10"></label>
      <div><button class="button" type="submit">${info.reset ? 'Save the password' : 'Create the login'}</button><p class="form-msg" id="msg" role="status"></p></div>
    </form></div>`;
  $('#setup').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (f.password !== f.again) return say($('#msg'), 'The two passwords don’t match.');
    try {
      me = (await call('setup', { method: 'POST', body: { ...f, code } })).writer;
      history.replaceState(null, '', '/admin');
      start();
    } catch (err) { say($('#msg'), err.message); }
  });
}

// ---------- article list ----------
async function list() {
  desk.innerHTML = '<div class="wrap page"><p class="loading">Loading…</p></div>';
  const { articles } = await call('articles');
  desk.innerHTML = `<div class="wrap page">
    <div class="section-head"><h1 class="headline">Articles</h1><a class="button" href="#/new">New article</a></div>
    <p class="muted">Logged in as ${esc(me.name)}.</p>
    ${articles.length ? `<div class="scroll"><table class="desk-list"><thead><tr><th scope="col">Title</th><th scope="col">Status</th><th scope="col">Last change</th><th scope="col"><span class="skip">Actions</span></th></tr></thead><tbody>
      ${articles.map((a) => `<tr>
        <th scope="row"><a href="#/edit/${a.id}">${esc(a.title)}</a><span class="muted block">${esc(TOPICS[a.topic] || '')}</span></th>
        <td><span class="tag ${a.status === 'published' ? 'points' : 'line'}">${a.status === 'published' ? 'Published' : 'Draft'}</span></td>
        <td>${esc(when(a.updated_at))}</td>
        <td class="actions"><a href="#/edit/${a.id}">Edit</a>${a.status === 'published' ? ` <a href="/articles/${esc(a.slug)}" target="_blank" rel="noopener">View</a>` : ''}</td>
      </tr>`).join('')}</tbody></table></div>` : '<p class="notice">No articles yet. Start your first one.</p>'}
  </div>`;
}

// ---------- pictures ----------
// Shrink big photos in the browser before upload: faster on a phone, and plenty sharp on the site.
async function shrink(file) {
  if (file.type === 'image/gif' || !/^image\//.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const max = 2400;
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    let blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.86));
    if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
    return blob || file;
  } catch { return file; }
}
async function uploadPicture(file) {
  const blob = await shrink(file);
  return call('upload', { method: 'POST', raw: blob, type: blob.type || file.type });
}
const altFrom = (file) => (file.name || 'Picture').replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/^(img|dsc|pxl|image)\s*\d*\s*/i, '').trim();

// ---------- editor ----------
const TOOLS = [
  ['h2', 'Heading', 'H2'], ['h3', 'Small heading', 'H3'], ['bold', 'Bold', 'B'], ['italic', 'Italic', 'I'], ['link', 'Link', 'Link'],
  ['quote', 'Quote', '“ ”'], ['ul', 'List', '• List'], ['ol', 'Numbered list', '1. List'], ['hr', 'Dividing line', '—'],
  ['picture', 'Add a picture', 'Picture'], ['video', 'Add a YouTube video', 'YouTube'],
];

async function editor(id) {
  let a = { title: '', summary: '', topic: 'news', body: '', slug: '', cover_key: '', cover_alt: '', status: 'draft' };
  if (id) a = (await call(`article/${id}`)).article;
  desk.innerHTML = `<div class="wrap page editor">
    <div class="section-head"><h1 class="headline">${id ? 'Edit article' : 'New article'}</h1>
      <span class="tag ${a.status === 'published' ? 'points' : 'line'}" id="status-tag">${a.status === 'published' ? 'Published' : 'Draft'}</span></div>
    <form id="ed" class="ed-grid">
      <div class="ed-main">
        <label class="fld"><span>Title</span><input name="title" value="${esc(a.title)}" required maxlength="200" class="big"></label>
        <label class="fld"><span>Summary <small>(shown under the title, on the home page and in link previews)</small></span><textarea name="summary" maxlength="400" rows="2">${esc(a.summary || '')}</textarea></label>
        <div class="ed-row">
          <label class="fld"><span>Topic</span><select name="topic">${Object.entries(TOPICS).map(([k, l]) => `<option value="${k}" ${k === a.topic ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
          <label class="fld"><span>Web address</span><span class="slug-row"><span class="muted">/articles/</span><input name="slug" value="${esc(a.slug)}" placeholder="made from the title" maxlength="80"></span></label>
        </div>
        <fieldset class="fld cover">
          <legend>Main picture</legend>
          <div class="cover-box" id="cover-box">${a.cover_key ? `<img src="/media/${esc(a.cover_key)}" alt="">` : '<span class="muted">No main picture yet.</span>'}</div>
          <div class="buttons"><label class="button quiet file-btn">Choose a picture<input type="file" accept="image/*" id="cover-file"></label>
            <button type="button" class="button quiet" id="cover-remove" ${a.cover_key ? '' : 'hidden'}>Remove</button></div>
          <label class="fld"><span>Describe the picture <small>(for people who can’t see it)</small></span><input name="cover_alt" value="${esc(a.cover_alt || '')}" maxlength="300"></label>
          <input type="hidden" name="cover_key" value="${esc(a.cover_key || '')}">
        </fieldset>
        <div class="fld">
          <span id="body-label">Article</span>
          <div class="toolbar" role="toolbar" aria-label="Formatting">${TOOLS.map(([k, label, txt]) => `<button type="button" data-tool="${k}" title="${esc(label)}" aria-label="${esc(label)}">${esc(txt)}</button>`).join('')}
            <input type="file" accept="image/*" id="body-file" hidden multiple></div>
          <textarea name="body" id="body" aria-labelledby="body-label" rows="22" spellcheck="true">${esc(a.body)}</textarea>
          <p class="note">Drop or paste pictures straight into the article. Paste a YouTube link on its own line to show the video. <button type="button" class="linkish" id="help-btn">Formatting help</button></p>
          <div class="help" id="help" hidden>
            <table><tbody>
              <tr><td><code>## Heading</code></td><td>A heading</td></tr>
              <tr><td><code>**bold**</code> <code>*italic*</code></td><td><strong>bold</strong> <em>italic</em></td></tr>
              <tr><td><code>[words](https://…)</code></td><td>A link</td></tr>
              <tr><td><code>- item</code> or <code>1. item</code></td><td>A list</td></tr>
              <tr><td><code>&gt; words</code></td><td>A quote</td></tr>
              <tr><td><code>![description](/media/… "Caption")</code></td><td>A picture with a caption</td></tr>
              <tr><td>A YouTube link on its own line</td><td>An embedded video</td></tr>
              <tr><td>Links to this site, like <code>[Eli Tomac](/riders/eli-tomac)</code></td><td>Open rider, race or stat pages</td></tr>
            </tbody></table>
          </div>
        </div>
      </div>
      <aside class="ed-side">
        <div class="ed-actions">
          <button type="submit" class="button" data-status="published">${a.status === 'published' ? 'Update' : 'Publish'}</button>
          <button type="submit" class="button quiet" data-status="draft">${a.status === 'published' ? 'Unpublish (make draft)' : 'Save draft'}</button>
          <p class="form-msg" id="msg" role="status"></p>
          <p class="muted" id="view-link">${a.status === 'published' ? `<a href="/articles/${esc(a.slug)}" target="_blank" rel="noopener">View on the site</a>` : ''}</p>
        </div>
        <div class="preview-wrap">
          <p class="label">Preview</p>
          <div class="preview story-body prose" id="preview"></div>
        </div>
        ${id ? '<button type="button" class="linkish danger" id="delete">Delete this article</button>' : ''}
      </aside>
    </form></div>`;

  const form = $('#ed');
  const body = $('#body');
  const msg = $('#msg');
  let articleId = id ? Number(id) : null;
  let status = a.status;
  const preview = () => {
    const f = new FormData(form);
    const cover = f.get('cover_key');
    $('#preview').innerHTML = `<h1 class="headline">${esc(f.get('title') || 'Untitled')}</h1>${f.get('summary') ? `<p class="lede">${esc(f.get('summary'))}</p>` : ''}
      ${cover ? `<figure><img src="/media/${esc(cover)}" alt=""></figure>` : ''}${renderArticle(body.value)}`;
  };
  let t;
  form.addEventListener('input', () => { dirty = true; clearTimeout(t); t = setTimeout(preview, 200); });
  preview();

  // Insert text at the cursor, or wrap the selection.
  const wrap = (before, after = '', placeholder = '') => {
    const { selectionStart: s, selectionEnd: e, value } = body;
    const sel = value.slice(s, e) || placeholder;
    body.setRangeText(before + sel + after, s, e, 'end');
    if (!value.slice(s, e) && placeholder) body.setSelectionRange(s + before.length, s + before.length + placeholder.length);
    body.focus(); dirty = true; preview();
  };
  const block = (text) => {
    const s = body.selectionEnd;
    const pre = body.value.slice(0, s);
    const lead = !pre || pre.endsWith('\n\n') ? '' : pre.endsWith('\n') ? '\n' : '\n\n';
    body.setRangeText(`${lead}${text}\n\n`, s, s, 'end');
    body.focus(); dirty = true; preview();
  };
  const linePrefix = (prefix) => {
    const { selectionStart: s, selectionEnd: e, value } = body;
    const start = value.lastIndexOf('\n', s - 1) + 1;
    const lines = value.slice(start, e).split('\n');
    const done = lines.map((l, i) => (typeof prefix === 'function' ? prefix(i) : prefix) + l.replace(/^(#{1,3}\s|>\s?|[-*]\s|\d+[.)]\s)/, '')).join('\n');
    body.setRangeText(done, start, e, 'end');
    body.focus(); dirty = true; preview();
  };
  const addPictures = async (files) => {
    for (const file of [...files].filter((f) => /^image\//.test(f.type))) {
      const mark = `![Uploading ${file.name || 'picture'}…]()`;
      block(mark);
      try {
        const r = await uploadPicture(file);
        body.value = body.value.replace(mark, `![${altFrom(file) || 'Picture'}](${r.url})`);
      } catch (err) {
        body.value = body.value.replace(`${mark}\n\n`, '').replace(mark, '');
        say(msg, err.message);
      }
      dirty = true; preview();
    }
  };
  $('.toolbar').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tool]');
    if (!b) return;
    const k = b.dataset.tool;
    if (k === 'h2') linePrefix('## ');
    if (k === 'h3') linePrefix('### ');
    if (k === 'bold') wrap('**', '**', 'bold words');
    if (k === 'italic') wrap('*', '*', 'italic words');
    if (k === 'quote') linePrefix('> ');
    if (k === 'ul') linePrefix('- ');
    if (k === 'ol') linePrefix((i) => `${i + 1}. `);
    if (k === 'hr') block('---');
    if (k === 'link') {
      const url = prompt('Paste the link (a web address, or a page on this site like /riders/eli-tomac):');
      if (url) wrap('[', `](${url.trim()})`, 'link words');
    }
    if (k === 'video') {
      const url = prompt('Paste the YouTube link:');
      if (!url) return;
      if (!youtube(url)) return say(msg, 'That doesn’t look like a YouTube link.');
      block(url.trim());
    }
    if (k === 'picture') $('#body-file').click();
  });
  $('#body-file').addEventListener('change', (e) => { addPictures(e.target.files); e.target.value = ''; });
  body.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) { e.preventDefault(); addPictures(files); return; }
    const txt = e.clipboardData?.getData('text/plain') || '';
    if (youtube(txt) && !txt.includes('\n')) { e.preventDefault(); block(txt.trim()); }
  });
  body.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); body.classList.add('drop'); } });
  body.addEventListener('dragleave', () => body.classList.remove('drop'));
  body.addEventListener('drop', (e) => { body.classList.remove('drop'); if (e.dataTransfer.files.length) { e.preventDefault(); addPictures(e.dataTransfer.files); } });
  $('#help-btn').addEventListener('click', () => { $('#help').hidden = !$('#help').hidden; });

  // Main picture.
  $('#cover-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    $('#cover-box').innerHTML = '<span class="muted">Uploading…</span>';
    try {
      const r = await uploadPicture(file);
      form.cover_key.value = r.key;
      if (!form.cover_alt.value) form.cover_alt.value = altFrom(file);
      $('#cover-box').innerHTML = `<img src="${esc(r.url)}" alt="">`;
      $('#cover-remove').hidden = false;
      dirty = true; preview();
    } catch (err) { $('#cover-box').innerHTML = '<span class="muted">No main picture yet.</span>'; say(msg, err.message); }
  });
  $('#cover-remove').addEventListener('click', () => {
    form.cover_key.value = '';
    $('#cover-box').innerHTML = '<span class="muted">No main picture yet.</span>';
    $('#cover-remove').hidden = true; dirty = true; preview();
  });

  const save = async (wanted) => {
    const f = Object.fromEntries(new FormData(form));
    if (!f.title.trim()) { say(msg, 'Give the article a title first.'); form.title.focus(); return; }
    say(msg, 'Saving…');
    try {
      const { article } = await call('article', { method: 'POST', body: { ...f, id: articleId, status: wanted } });
      articleId = article.id; status = article.status; dirty = false;
      form.slug.value = article.slug;
      if (!id) history.replaceState(null, '', `#/edit/${article.id}`);
      const pub = status === 'published';
      $('#status-tag').textContent = pub ? 'Published' : 'Draft';
      $('#status-tag').className = `tag ${pub ? 'points' : 'line'}`;
      form.querySelector('[data-status="published"]').textContent = pub ? 'Update' : 'Publish';
      form.querySelector('[data-status="draft"]').textContent = pub ? 'Unpublish (make draft)' : 'Save draft';
      $('#view-link').innerHTML = pub ? `<a href="/articles/${esc(article.slug)}" target="_blank" rel="noopener">View on the site</a>` : '';
      say(msg, pub ? 'Published. It’s live on the site.' : 'Saved as a draft. Only you can see it.', true);
    } catch (err) { say(msg, err.message); }
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    let wanted = e.submitter?.dataset.status || status;
    if (wanted === 'draft' && status === 'published' && !confirm('Take this article off the site and make it a draft?')) return;
    save(wanted);
  });
  form.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(status); } });
  $('#delete')?.addEventListener('click', async () => {
    if (!confirm('Delete this article for good? This can’t be undone.')) return;
    try { await call(`article/${articleId}`, { method: 'DELETE' }); dirty = false; location.hash = '#/'; } catch (err) { say(msg, err.message); }
  });
}

// ---------- password ----------
function passwordPage() {
  desk.innerHTML = `<div class="wrap page narrow">
    <h1 class="headline">Change your password</h1>
    <form id="pw" class="finder stack">
      <input type="text" name="username" value="${esc(me.username)}" autocomplete="username" hidden>
      <label class="fld"><span>Current password</span><input name="current" type="password" autocomplete="current-password" required></label>
      <label class="fld"><span>New password (10 characters or more)</span><input name="password" type="password" autocomplete="new-password" required minlength="10"></label>
      <label class="fld"><span>New password again</span><input name="again" type="password" autocomplete="new-password" required minlength="10"></label>
      <div><button class="button" type="submit">Change the password</button><p class="form-msg" id="msg" role="status"></p></div>
    </form></div>`;
  $('#pw').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (f.password !== f.again) return say($('#msg'), 'The two new passwords don’t match.');
    try { await call('password', { method: 'POST', body: f }); e.target.reset(); say($('#msg'), 'Password changed. Other devices were logged out.', true); } catch (err) { say($('#msg'), err.message); }
  });
}

// ---------- routing ----------
async function route() {
  if (!me) return;
  const h = location.hash.replace(/^#/, '') || '/';
  for (const a of document.querySelectorAll('#desk-nav a')) {
    if (a.getAttribute('href') === `#${h}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
  let m;
  try {
    if (h === '/new') await editor(null);
    else if ((m = h.match(/^\/edit\/(\d+)$/))) await editor(m[1]);
    else if (h === '/password') passwordPage();
    else await list();
  } catch (err) {
    if (me) desk.innerHTML = `<div class="wrap page"><p class="notice">${esc(err.message)}</p></div>`;
  }
}
function start() {
  $('#desk-nav').hidden = false;
  route();
}
let lastHash = location.hash;
addEventListener('hashchange', () => {
  if (dirty && !confirm('You have changes that aren’t saved. Leave anyway?')) { history.replaceState(null, '', lastHash || '#/'); return; }
  dirty = false; lastHash = location.hash; route();
});
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
$('#logout').addEventListener('click', async () => {
  if (dirty && !confirm('You have changes that aren’t saved. Log out anyway?')) return;
  await call('logout', { method: 'POST' }).catch(() => {});
  me = null; dirty = false; history.replaceState(null, '', '/admin'); showLogin('Logged out.');
});

const setupCode = new URLSearchParams(location.search).get('setup');
if (setupCode) showSetup(setupCode);
else {
  try { me = (await call('me')).writer; start(); } catch { showLogin(); }
}
