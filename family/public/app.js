// Wiebe family archive: albums, a timeline, a lightbox, uploads and managing who can see it.
// No build step: plain modules served as-is.

import { makePreviews, uploadFile } from './upload.js';

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const root = $('#root');
const modal = $('#modal');
const lightbox = $('#lightbox');

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (id, cls = 'ic') => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function fmtTaken(t) {
  if (!t) return '';
  const [y, m, d] = t.split('-');
  if (!m) return y;
  if (!d) return `${MONTHS[+m - 1]} ${y}`;
  return `${MONTHS[+m - 1]} ${+d}, ${y}`;
}
export const fmtBytes = (n) => {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
};
const fmtDuration = (s) => {
  if (!s) return '';
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const TAKEN_HINT = 'A year (1987), year and month (1987-06), or a full date (1987-06-14). Leave blank if nobody knows.';

let toastTimer;
export function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, isError ? 6000 : 3000);
}

export async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'X-Requested-With': 'fetch', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (res.status === 401 && !path.startsWith('/api/auth') && !path.startsWith('/api/invite')) { state.me = null; route(); }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
  return data;
}

// Wire a form to an async action: disables the button, shows errors under the form.
function onSubmit(form, action) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    const msg = $('.form-msg', form);
    if (msg) msg.textContent = '';
    btn.disabled = true;
    try { await action(Object.fromEntries(new FormData(form))); } catch (err) {
      if (msg) msg.textContent = err.message; else toast(err.message, true);
    } finally { btn.disabled = false; }
  });
}

// A preview that can't load (a TIFF the browser can't show, say) becomes an icon instead of a broken image.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG') return;
  if (img.closest('.tile')) img.closest('.tile').classList.add('noimg');
  else if (img.closest('.cover')) img.remove();
}, true);

// ---------- state ----------
const state = { me: null, status: null, lib: null };
const canUpload = () => state.me && (state.me.role === 'uploader' || state.me.role === 'admin');
const canEdit = (row) => state.me && (state.me.role === 'admin' || (canUpload() && row.created_by === state.me.id));
const albumById = (id) => state.lib.albums.find((a) => a.id === id);
const inAlbum = (id) => state.lib.media.filter((m) => m.album_id === id);
const sortTaken = (a, b) => (a.taken || '9999').localeCompare(b.taken || '9999') || a.created_at - b.created_at;

async function loadLibrary() { state.lib = await api('GET', '/api/library'); }
export async function refresh() { await loadLibrary(); route(); }

// ---------- router ----------
window.addEventListener('hashchange', () => route());

async function start() {
  try {
    state.status = await api('GET', '/api/auth/status');
    state.me = state.status.user;
    if (state.me) await loadLibrary();
  } catch (e) {
    root.innerHTML = `<div class="auth"><div class="auth-card"><h1>Can’t reach the archive</h1><p class="sub">${esc(e.message)}</p></div></div>`;
    return;
  }
  route();
}

function route() {
  closeLightbox();
  const hash = location.hash.replace(/^#/, '') || '/';
  const parts = hash.split('/').filter(Boolean);
  if (parts[0] === 'join' && parts[1]) return joinPage(parts[1]);
  if (!state.me) return state.status?.needsSetup ? setupPage() : loginPage();
  if (!state.lib) return refresh();
  const views = {
    '': homePage,
    album: () => albumPage(parseInt(parts[1], 10)),
    unsorted: () => albumPage(null),
    timeline: timelinePage,
    upload: () => (canUpload() ? uploadPage(parts[1] ? parseInt(parts[1], 10) : null) : homePage()),
    people: () => (state.me.role === 'admin' ? peoplePage() : homePage()),
    account: accountPage,
  };
  (views[parts[0] || ''] || homePage)();
  window.scrollTo(0, 0);
}

// ---------- shell ----------
function shell(active, content) {
  const link = (href, label, key) => `<a href="#/${href}" class="${active === key ? 'on' : ''}">${label}</a>`;
  root.innerHTML = `
    <header class="top">
      <a href="#/" class="brand"><svg class="crest" width="30" height="35"><use href="#crest"/></svg>
        <span><span class="wordmark">The Wiebes</span><span class="eyebrow">Family Archive</span></span></a>
      <nav class="nav">
        ${link('', 'Albums', 'home')}
        ${link('timeline', 'Timeline', 'timeline')}
        ${canUpload() ? link('upload', 'Upload', 'upload') : ''}
        ${state.me.role === 'admin' ? link('people', 'People', 'people') : ''}
        ${link('account', esc(state.me.name.split(' ')[0]), 'account')}
      </nav>
    </header>
    <main class="main">${content}</main>`;
}

function tile(m) {
  const label = m.caption || m.filename;
  return `<button class="tile" data-id="${m.id}" title="${esc(label)}" aria-label="${esc(label)}">
    <img src="/media/${m.id}/thumb" alt="" loading="lazy" decoding="async">
    <span class="tile-fallback">${icon(m.kind === 'video' ? 'i-film' : 'i-photo')}</span>
    ${m.kind === 'video' ? `<span class="badge">${icon('i-play', 'ic-sm')}${fmtDuration(m.duration)}</span>` : ''}
  </button>`;
}

function bindTiles(list) {
  $$('.tile[data-id]', root).forEach((el) => el.addEventListener('click', () => {
    const id = +el.dataset.id;
    openLightbox(list, list.findIndex((m) => m.id === id));
  }));
}

function albumCover(a) {
  const items = inAlbum(a.id);
  const cover = items.find((m) => m.id === a.cover_id) || items.find((m) => m.kind === 'photo') || items[0];
  return cover ? `<img src="/media/${cover.id}/thumb" alt="" loading="lazy">` : `<span class="empty-cover">${icon('i-photo')}</span>`;
}

function countLine(items) {
  const p = items.filter((m) => m.kind === 'photo').length, v = items.length - p;
  return [p && plural(p, 'photo'), v && plural(v, 'video')].filter(Boolean).join(' · ') || 'Empty';
}

// ---------- home ----------
function homePage() {
  const { albums, media, totals } = state.lib;
  const unsorted = media.filter((m) => !m.album_id || !albumById(m.album_id));
  const recent = [...media].sort((a, b) => b.created_at - a.created_at).slice(0, 12);
  const years = media.map((m) => m.taken?.slice(0, 4)).filter(Boolean).sort();
  const span = years.length ? (years[0] === years.at(-1) ? years[0] : `${years[0]} – ${years.at(-1)}`) : '';
  shell('home', `
    <section class="hero">
      <div>
        <p class="eyebrow">Welcome, ${esc(state.me.name.split(' ')[0])}</p>
        <h1>Our family, all in one place</h1>
        <p class="muted">${totals.n ? `${countLine(media)}${span ? ` · ${span}` : ''}` : 'Nothing here yet.'}</p>
      </div>
      ${canUpload() ? `<div class="hero-actions"><button class="btn" id="new-album">${icon('i-plus')} New album</button><a class="btn primary" href="#/upload">${icon('i-up')} Upload</a></div>` : ''}
    </section>
    ${!media.length && !albums.length ? `<div class="empty">
        <h2>The archive is empty</h2>
        <p>${canUpload() ? 'Start by creating an album (say, “Christmas 1985”) and uploading the scans and videos for it.' : 'Photos and videos will show up here as the family adds them.'}</p>
        ${canUpload() ? '<a class="btn primary" href="#/upload">Upload the first photos</a>' : ''}
      </div>` : ''}
    ${albums.length || unsorted.length ? `<h2 class="section-title">Albums</h2>
    <div class="albums">
      ${albums.map((a) => `<a class="album-card" href="#/album/${a.id}">
        <div class="cover">${albumCover(a)}</div>
        <div class="album-meta"><h3>${esc(a.title)}</h3><p>${[fmtTaken(a.taken), countLine(inAlbum(a.id))].filter(Boolean).join(' · ')}</p></div>
      </a>`).join('')}
      ${unsorted.length ? `<a class="album-card unsorted" href="#/unsorted"><div class="cover">${icon('i-photo')}</div>
        <div class="album-meta"><h3>Not in an album</h3><p>${countLine(unsorted)}</p></div></a>` : ''}
    </div>` : ''}
    ${recent.length ? `<h2 class="section-title">Recently added</h2><div class="grid">${recent.map(tile).join('')}</div>` : ''}
  `);
  bindTiles(recent);
  $('#new-album')?.addEventListener('click', () => albumForm());
}

// ---------- album ----------
function albumPage(id) {
  const a = id === null ? null : albumById(id);
  if (id !== null && !a) { location.hash = '#/'; return; }
  const items = (a ? inAlbum(a.id) : state.lib.media.filter((m) => !m.album_id || !albumById(m.album_id))).sort(sortTaken);
  const totalBytes = items.reduce((s, m) => s + m.size, 0);
  shell('home', `
    <a class="back" href="#/">${icon('i-left', 'ic-sm')} All albums</a>
    <section class="album-head">
      <div>
        <h1>${a ? esc(a.title) : 'Not in an album'}</h1>
        <p class="muted">${[a && fmtTaken(a.taken), countLine(items), items.length && fmtBytes(totalBytes)].filter(Boolean).join(' · ')}</p>
        ${a?.description ? `<p class="desc">${esc(a.description)}</p>` : ''}
      </div>
      <div class="hero-actions">
        ${a && canEdit(a) ? '<button class="btn" id="edit-album">Edit album</button>' : ''}
        ${a && canUpload() ? `<a class="btn primary" href="#/upload/${a.id}">${icon('i-up')} Add to this album</a>` : ''}
      </div>
    </section>
    ${items.length ? `<div class="grid">${items.map(tile).join('')}</div>` : `<div class="empty"><p>No photos or videos in this album yet.</p></div>`}
  `);
  bindTiles(items);
  $('#edit-album')?.addEventListener('click', () => albumForm(a));
}

function albumForm(a = null, onCreated) {
  modal.innerHTML = `
    <form method="dialog" class="modal-body">
      <h2>${a ? 'Edit album' : 'New album'}</h2>
      <label class="field">Name<input type="text" name="title" required maxlength="120" value="${esc(a?.title)}" placeholder="Christmas at Grandma’s"></label>
      <label class="field">When<input type="text" name="taken" value="${esc(a?.taken)}" placeholder="1985-12" inputmode="numeric"><span class="hint">${TAKEN_HINT}</span></label>
      <label class="field">Story or notes<textarea name="description" maxlength="2000" placeholder="Who’s there, where it was, what happened">${esc(a?.description)}</textarea></label>
      <p class="form-msg"></p>
      <div class="modal-actions">
        ${a ? '<button type="button" class="btn danger" id="del-album">Delete album</button>' : ''}
        <span class="spacer"></span>
        <button type="button" class="btn" id="cancel">Cancel</button>
        <button type="submit" class="btn primary">${a ? 'Save' : 'Create album'}</button>
      </div>
    </form>`;
  modal.showModal();
  $('#cancel', modal).onclick = () => modal.close();
  onSubmit($('form', modal), async (v) => {
    if (a) {
      await api('PATCH', `/api/albums/${a.id}`, v);
      modal.close();
      toast('Album saved.');
      await refresh();
    } else {
      const { id } = await api('POST', '/api/albums', v);
      modal.close();
      await loadLibrary();
      if (onCreated) onCreated(id); else location.hash = `#/album/${id}`;
    }
  });
  $('#del-album', modal)?.addEventListener('click', async () => {
    if (!confirm(`Delete the album “${a.title}”? The photos and videos in it are kept and move to “Not in an album”.`)) return;
    try {
      await api('DELETE', `/api/albums/${a.id}`);
      modal.close();
      location.hash = '#/';
      await refresh();
    } catch (e) { toast(e.message, true); }
  });
}

// ---------- timeline ----------
const tl = { kind: 'all', q: '' };
function timelinePage() {
  shell('timeline', `
    <section class="album-head">
      <div><h1>Timeline</h1><p class="muted">Everything, oldest first. Items without a date are at the end.</p></div>
    </section>
    <div class="filters">
      <div class="seg" role="group">
        ${['all', 'photo', 'video'].map((k) => `<button class="${tl.kind === k ? 'on' : ''}" data-kind="${k}">${{ all: 'All', photo: 'Photos', video: 'Videos' }[k]}</button>`).join('')}
      </div>
      <input type="search" id="q" placeholder="Search captions and file names" value="${esc(tl.q)}">
    </div>
    <div id="tl-body"></div>`);
  const draw = () => {
    const q = tl.q.toLowerCase();
    const list = state.lib.media
      .filter((m) => tl.kind === 'all' || m.kind === tl.kind)
      .filter((m) => !q || `${m.caption || ''} ${m.filename} ${albumById(m.album_id)?.title || ''}`.toLowerCase().includes(q))
      .sort(sortTaken);
    const groups = new Map();
    for (const m of list) {
      const y = m.taken ? m.taken.slice(0, 4) : 'Date unknown';
      if (!groups.has(y)) groups.set(y, []);
      groups.get(y).push(m);
    }
    $('#tl-body').innerHTML = list.length ? [...groups].map(([y, items]) => `
      <h2 class="year">${esc(y)} <span>${countLine(items)}</span></h2>
      <div class="grid">${items.map(tile).join('')}</div>`).join('') : '<div class="empty"><p>Nothing matches.</p></div>';
    bindTiles(list);
  };
  $$('.seg button', root).forEach((b) => b.addEventListener('click', () => {
    tl.kind = b.dataset.kind;
    $$('.seg button', root).forEach((x) => x.classList.toggle('on', x === b));
    draw();
  }));
  $('#q').addEventListener('input', (e) => { tl.q = e.target.value; draw(); });
  draw();
}

// ---------- lightbox ----------
const lb = { list: [], i: 0, editing: false };
let touchX = null;

function openLightbox(list, i) {
  if (i < 0) return;
  Object.assign(lb, { list, i, editing: false });
  lightbox.hidden = false;
  document.body.classList.add('noscroll');
  drawLightbox();
}
function closeLightbox() {
  if (lightbox.hidden) return;
  $('video', lightbox)?.pause();
  lightbox.hidden = true;
  lightbox.innerHTML = '';
  document.body.classList.remove('noscroll');
}
function stepLightbox(d) {
  const n = lb.i + d;
  if (n < 0 || n >= lb.list.length) return;
  lb.i = n;
  lb.editing = false;
  drawLightbox();
}

function drawLightbox() {
  const m = lb.list[lb.i];
  const album = albumById(m.album_id);
  const editable = canEdit(m);
  const viewer = m.kind === 'video'
    ? `<video src="/media/${m.id}/original" controls playsinline preload="metadata" ${m.has_display ? `poster="/media/${m.id}/display"` : ''}></video>`
    : `<img src="/media/${m.id}/display" alt="${esc(m.caption || m.filename)}">`;
  const info = lb.editing ? `
    <form class="lb-edit">
      <label class="field">Caption<textarea name="caption" maxlength="2000" placeholder="Who’s in it, where, what’s happening">${esc(m.caption)}</textarea></label>
      <label class="field">When<input type="text" name="taken" value="${esc(m.taken)}" placeholder="1987-06"><span class="hint">${TAKEN_HINT}</span></label>
      <label class="field">Album<select name="album_id"><option value="">Not in an album</option>
        ${state.lib.albums.map((a) => `<option value="${a.id}" ${a.id === m.album_id ? 'selected' : ''}>${esc(a.title)}</option>`).join('')}</select></label>
      <p class="form-msg"></p>
      <div class="row"><button type="button" class="btn ghost" id="lb-cancel">Cancel</button><button type="submit" class="btn primary">Save</button></div>
    </form>` : `
    <div class="lb-text">
      ${m.caption ? `<p class="caption">${esc(m.caption)}</p>` : `<p class="caption none">${editable ? 'No caption yet. Add who’s in it and where.' : 'No caption.'}</p>`}
      <p class="lb-meta">${[fmtTaken(m.taken) || 'Date unknown', album ? `<a href="#/album/${album.id}">${esc(album.title)}</a>` : '', m.kind === 'video' && fmtDuration(m.duration)].filter(Boolean).join(' · ')}</p>
      <p class="lb-meta small">${esc(m.filename)} · ${fmtBytes(m.size)}${m.width ? ` · ${m.width}×${m.height}` : ''} · added by ${esc(m.uploaded_by_name || 'someone')}</p>
    </div>
    <div class="lb-actions">
      <a class="btn ghost" href="/media/${m.id}/original?download">${icon('i-down', 'ic-sm')} Download original</a>
      ${editable ? '<button class="btn ghost" id="lb-edit">Edit details</button>' : ''}
      ${album && canEdit(album) && m.kind === 'photo' && album.cover_id !== m.id ? '<button class="btn ghost" id="lb-cover">Make album cover</button>' : ''}
      ${editable ? '<button class="btn ghost danger" id="lb-del">Delete</button>' : ''}
    </div>`;
  lightbox.innerHTML = `
    <div class="lb-top"><span class="lb-count">${lb.i + 1} of ${lb.list.length}</span>
      <button class="icon-btn" id="lb-close" aria-label="Close">${icon('i-x')}</button></div>
    <div class="lb-stage">
      <button class="icon-btn lb-nav prev" aria-label="Previous" ${lb.i === 0 ? 'disabled' : ''}>${icon('i-left')}</button>
      <div class="lb-media">${viewer}</div>
      <button class="icon-btn lb-nav next" aria-label="Next" ${lb.i === lb.list.length - 1 ? 'disabled' : ''}>${icon('i-right')}</button>
    </div>
    <div class="lb-info">${info}</div>`;
  $('#lb-close', lightbox).onclick = closeLightbox;
  $('.lb-nav.prev', lightbox).onclick = () => stepLightbox(-1);
  $('.lb-nav.next', lightbox).onclick = () => stepLightbox(1);
  $('#lb-edit', lightbox)?.addEventListener('click', () => { lb.editing = true; drawLightbox(); $('textarea', lightbox).focus(); });
  $('#lb-cancel', lightbox)?.addEventListener('click', () => { lb.editing = false; drawLightbox(); });
  const form = $('.lb-edit', lightbox);
  if (form) onSubmit(form, async (v) => {
    await api('PATCH', `/api/media/${m.id}`, { caption: v.caption, taken: v.taken, album_id: v.album_id || null });
    Object.assign(m, { caption: v.caption.trim() || null, taken: v.taken.trim() || null, album_id: v.album_id ? +v.album_id : null });
    lb.editing = false;
    drawLightbox();
    toast('Saved.');
    loadLibrary().catch(() => {});
  });
  $('#lb-cover', lightbox)?.addEventListener('click', async () => {
    try { await api('PATCH', `/api/albums/${album.id}`, { cover_id: m.id }); album.cover_id = m.id; toast('Album cover set.'); drawLightbox(); } catch (e) { toast(e.message, true); }
  });
  $('#lb-del', lightbox)?.addEventListener('click', async () => {
    if (!confirm(`Delete “${m.caption || m.filename}” for everyone? This can’t be undone.`)) return;
    try {
      await api('DELETE', `/api/media/${m.id}`);
      toast('Deleted.');
      closeLightbox();
      await refresh();
    } catch (e) { toast(e.message, true); }
  });
  const stage = $('.lb-stage', lightbox);
  stage.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 50) stepLightbox(dx < 0 ? 1 : -1);
  });
}

document.addEventListener('keydown', (e) => {
  if (lightbox.hidden || modal.open || lb.editing) return;
  if (e.key === 'Escape') closeLightbox();
  else if (e.key === 'ArrowLeft') stepLightbox(-1);
  else if (e.key === 'ArrowRight') stepLightbox(1);
});

// ---------- upload ----------
const queue = [];
let running = 0;
const CONCURRENCY = 3;
const uploading = () => queue.some((q) => q.state === 'waiting' || q.state === 'working');
window.addEventListener('beforeunload', (e) => { if (uploading()) { e.preventDefault(); e.returnValue = ''; } });

function uploadPage(albumId) {
  const albums = state.lib.albums;
  shell('upload', `
    <section class="album-head"><div>
      <h1>Upload photos and videos</h1>
      <p class="muted">Pick the album and date first, then add files. You can fix captions and dates on each one afterwards.</p>
    </div></section>
    <div class="upload-layout">
      <form class="card upload-opts" id="opts">
        <label class="field">Album
          <select name="album_id" id="album-pick">
            <option value="">Not in an album</option>
            ${albums.map((a) => `<option value="${a.id}" ${a.id === albumId ? 'selected' : ''}>${esc(a.title)}</option>`).join('')}
            <option value="new">+ New album…</option>
          </select></label>
        <label class="field">When were these taken?<input type="text" name="taken" placeholder="1985-12" inputmode="numeric"><span class="hint">${TAKEN_HINT}</span></label>
        <label class="field"><span>Caption for all of them <span class="opt">(optional)</span></span><input type="text" name="caption" maxlength="2000" placeholder="Grandpa’s 60th birthday"></label>
      </form>
      <div>
        <label class="drop" id="drop">
          <input type="file" id="files" multiple accept="image/*,video/*" hidden>
          ${icon('i-up', 'ic-lg')}
          <strong>Drop photos and videos here</strong>
          <span>or click to choose files</span>
          <span class="hint">Best formats: JPEG for photos, MP4 for videos. Large videos are fine; they go up in pieces.</span>
        </label>
        <div id="queue-head"></div>
        <ul class="queue" id="queue"></ul>
      </div>
    </div>`);
  const pick = $('#album-pick');
  pick.addEventListener('change', () => {
    if (pick.value !== 'new') return;
    pick.value = '';
    albumForm(null, (id) => {
      const a = albumById(id);
      const opt = new Option(a.title, id, true, true);
      pick.insertBefore(opt, pick.querySelector('option[value=new]'));
      if (!$('[name=taken]', $('#opts')).value && a.taken) $('[name=taken]', $('#opts')).value = a.taken;
    });
  });
  const add = (files) => {
    const opts = Object.fromEntries(new FormData($('#opts')));
    const takenVal = opts.taken.trim();
    if (takenVal && !/^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/.test(takenVal)) { toast(TAKEN_HINT, true); return; }
    for (const file of files) {
      queue.push({ file, album_id: opts.album_id ? +opts.album_id : null, taken: takenVal || null, caption: opts.caption.trim() || null, state: 'waiting', progress: 0, note: '' });
    }
    drawQueue();
    pump();
  };
  $('#files').addEventListener('change', (e) => { add([...e.target.files]); e.target.value = ''; });
  const drop = $('#drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); add([...e.dataTransfer.files]); });
  drawQueue();
}

function drawQueue() {
  const list = $('#queue');
  if (!list) return;
  const done = queue.filter((q) => q.state === 'done').length;
  const failed = queue.filter((q) => q.state === 'failed').length;
  $('#queue-head').innerHTML = queue.length ? `<div class="queue-head">
      <span>${done} of ${queue.length} uploaded${failed ? ` · <span class="bad">${failed} failed</span>` : ''}${uploading() ? ' · keep this page open' : ''}</span>
      <span>${failed ? '<button class="btn small" id="retry">Retry failed</button>' : ''}
      ${!uploading() && done ? '<button class="btn small" id="clear">Clear list</button>' : ''}</span></div>` : '';
  list.innerHTML = queue.map((q, i) => `<li class="q ${q.state}" data-i="${i}">
      <span class="q-name">${esc(q.file.name)}</span><span class="q-size">${fmtBytes(q.file.size)}</span>
      <span class="q-state">${{ waiting: 'Waiting', working: `${Math.round(q.progress * 100)}%`, done: 'Done', failed: 'Failed' }[q.state]}</span>
      <span class="bar"><span style="width:${q.state === 'done' ? 100 : Math.round(q.progress * 100)}%"></span></span>
      ${q.note ? `<span class="q-note">${esc(q.note)}</span>` : ''}
    </li>`).join('');
  $('#retry')?.addEventListener('click', () => { queue.forEach((q) => { if (q.state === 'failed') Object.assign(q, { state: 'waiting', progress: 0, note: '' }); }); drawQueue(); pump(); });
  $('#clear')?.addEventListener('click', () => { for (let i = queue.length - 1; i >= 0; i--) if (queue[i].state === 'done') queue.splice(i, 1); drawQueue(); });
}

// Redraw at most a few times a second while bytes are moving.
let drawPending = false;
const scheduleDraw = () => { if (drawPending) return; drawPending = true; setTimeout(() => { drawPending = false; drawQueue(); }, 250); };

function pump() {
  while (running < CONCURRENCY) {
    const q = queue.find((x) => x.state === 'waiting');
    if (!q) break;
    q.state = 'working';
    running++;
    (async () => {
      try {
        const previews = await makePreviews(q.file);
        await uploadFile(api, q, previews, (p) => { q.progress = p; scheduleDraw(); });
        q.state = 'done';
        if (!previews.thumb) q.note = 'Uploaded. This browser couldn’t make a preview, so it shows as an icon (common for TIFF and HEIC).';
      } catch (e) {
        q.state = 'failed';
        q.note = e.message;
      } finally {
        running--;
        drawQueue();
        if (!uploading()) { loadLibrary().catch(() => {}); if (queue.some((x) => x.state === 'done')) toast('Uploads finished.'); }
        pump();
      }
    })();
  }
  drawQueue();
}

// ---------- people (admin) ----------
const ROLE_INFO = {
  viewer: 'Can look at and download everything.',
  uploader: 'Can also upload, make albums, and edit what they added.',
  admin: 'Can do everything, including inviting and removing people.',
};

const joinLink = (token) => `${location.origin}/#/join/${token}`;

async function peoplePage() {
  shell('people', '<div class="loading">Loading…</div>');
  let data;
  try { data = await api('GET', '/api/people'); } catch (e) { $('.main').innerHTML = `<div class="empty"><p>${esc(e.message)}</p></div>`; return; }
  const roleSelect = (u) => `<select class="role" data-id="${u.id}" aria-label="Role for ${esc(u.name)}">
    ${Object.keys(ROLE_INFO).map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${r[0].toUpperCase() + r.slice(1)}</option>`).join('')}</select>`;
  $('.main').innerHTML = `
    <section class="album-head"><div><h1>People</h1><p class="muted">Only the people listed here can sign in and see the archive.</p></div></section>
    <div class="people-layout">
      <form class="card" id="invite">
        <h2>Invite someone</h2>
        <p class="muted small">You get a private sign-up link to text or email them. It works once and expires in 14 days.</p>
        <label class="field"><span>Their name <span class="opt">(optional)</span></span><input type="text" name="name" maxlength="60" placeholder="Aunt Linda"></label>
        <label class="field">What they can do<select name="role">
          ${Object.entries(ROLE_INFO).map(([r, d]) => `<option value="${r}">${r[0].toUpperCase() + r.slice(1)}: ${d}</option>`).join('')}</select></label>
        <p class="form-msg"></p>
        <button type="submit" class="btn primary">Make invite link</button>
        <div id="link-out"></div>
      </form>
      <div>
        <div class="card flush">
          <table class="people">
            <thead><tr><th>Name</th><th>Role</th><th class="num">Uploads</th><th></th></tr></thead>
            <tbody>${data.users.map((u) => `<tr>
              <td><strong>${esc(u.name)}</strong>${u.id === state.me.id ? ' <span class="tag">You</span>' : ''}<br><span class="muted small">${esc(u.email)}</span></td>
              <td>${roleSelect(u)}</td>
              <td class="num">${u.uploads}</td>
              <td class="row-actions"><button class="btn small" data-reset="${u.id}" data-name="${esc(u.name)}">Password link</button>
                ${u.id !== state.me.id ? `<button class="btn small danger" data-remove="${u.id}" data-name="${esc(u.name)}">Remove</button>` : ''}</td>
            </tr>`).join('')}</tbody>
          </table>
        </div>
        ${data.invites.length ? `<h2 class="section-title">Open links</h2><div class="card flush"><table class="people"><tbody>
          ${data.invites.map((i) => `<tr><td>${i.kind === 'reset' ? `Password reset for <strong>${esc(data.users.find((u) => u.id === i.user_id)?.name || 'someone')}</strong>` : `Invite${i.name ? ` for <strong>${esc(i.name)}</strong>` : ''} as ${i.role}`}
            <br><span class="muted small">Expires ${new Date(i.expires_at).toLocaleDateString()}</span></td>
            <td class="row-actions"><button class="btn small" data-revoke="${i.id}">Cancel link</button></td></tr>`).join('')}
        </tbody></table></div>` : ''}
        <p class="muted small roles-note">${Object.entries(ROLE_INFO).map(([r, d]) => `<strong>${r[0].toUpperCase() + r.slice(1)}:</strong> ${d}`).join('<br>')}</p>
      </div>
    </div>`;

  const showLink = (el, link, who, days) => {
    el.innerHTML = `<div class="link-box">
      <p class="small">Send this to ${esc(who)}. It works once and expires in ${days} days.</p>
      <input type="text" readonly value="${esc(link)}">
      <div class="row"><button type="button" class="btn small primary copy">Copy link</button>
      <a class="btn small" href="mailto:?subject=${encodeURIComponent('The Wiebe family photo archive')}&body=${encodeURIComponent(`Here's your link to the family photo and video archive:\n\n${link}\n\nOpen it to make your password.`)}">Email it</a>
      <a class="btn small" href="sms:?&body=${encodeURIComponent(`Here's your link to the Wiebe family photo archive: ${link}`)}">Text it</a></div></div>`;
    $('input', el).addEventListener('focus', (e) => e.target.select());
    $('.copy', el).addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(link); toast('Link copied.'); } catch { $('input', el).select(); toast('Press Ctrl+C (or ⌘C) to copy.'); }
    });
  };
  onSubmit($('#invite'), async (v) => {
    const r = await api('POST', '/api/people/invite', v);
    showLink($('#link-out'), joinLink(r.token), v.name || 'them', r.days);
    $('#invite [name=name]').value = '';
  });
  $$('select.role').forEach((s) => s.addEventListener('change', async () => {
    try { await api('PATCH', `/api/people/${s.dataset.id}`, { role: s.value }); toast('Role updated.'); } catch (e) { toast(e.message, true); peoplePage(); }
  }));
  $$('[data-reset]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const r = await api('POST', `/api/people/${b.dataset.reset}/reset`);
      modal.innerHTML = `<div class="modal-body"><h2>Password link for ${esc(b.dataset.name)}</h2><div id="reset-out"></div>
        <div class="modal-actions"><span class="spacer"></span><button class="btn" id="close">Done</button></div></div>`;
      showLink($('#reset-out', modal), joinLink(r.token), b.dataset.name, r.days);
      modal.showModal();
      $('#close', modal).onclick = () => { modal.close(); peoplePage(); };
    } catch (e) { toast(e.message, true); }
  }));
  $$('[data-remove]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm(`Remove ${b.dataset.name}? They won’t be able to sign in anymore. Anything they uploaded stays in the archive.`)) return;
    try { await api('DELETE', `/api/people/${b.dataset.remove}`); toast('Removed.'); peoplePage(); } catch (e) { toast(e.message, true); }
  }));
  $$('[data-revoke]').forEach((b) => b.addEventListener('click', async () => {
    try { await api('DELETE', `/api/invites/${b.dataset.revoke}`); peoplePage(); } catch (e) { toast(e.message, true); }
  }));
}

// ---------- account ----------
function accountPage() {
  const { totals } = state.lib;
  shell('account', `
    <section class="album-head"><div><h1>Your account</h1>
      <p class="muted">${esc(state.me.email)} · ${state.me.role[0].toUpperCase() + state.me.role.slice(1)}. ${ROLE_INFO[state.me.role]}</p></div>
      <div class="hero-actions"><button class="btn" id="logout">Sign out</button></div></section>
    <div class="people-layout">
      <form class="card" id="me"><h2>Your name</h2>
        <label class="field">Name<input type="text" name="name" required maxlength="60" value="${esc(state.me.name)}"></label>
        <p class="form-msg"></p><button type="submit" class="btn primary">Save</button></form>
      <form class="card" id="pw"><h2>Change password</h2>
        <label class="field">Current password<input type="password" name="current" required autocomplete="current-password"></label>
        <label class="field">New password<input type="password" name="next" required minlength="8" autocomplete="new-password"></label>
        <p class="form-msg"></p><button type="submit" class="btn primary">Change password</button></form>
    </div>
    ${state.me.role === 'admin' ? `<p class="muted small storage">Archive size: ${plural(totals.n, 'item')}, ${fmtBytes(totals.bytes)} stored.
      Cloudflare R2 includes 10 GB free, then about $0.015 per GB each month (so ${fmtBytes(Math.max(0, totals.bytes - 10 * 1024 ** 3))} billable ≈ $${(Math.max(0, totals.bytes / 1024 ** 3 - 10) * 0.015).toFixed(2)}/month).</p>` : ''}`);
  onSubmit($('#me'), async (v) => { await api('PATCH', '/api/me', v); state.me.name = v.name.trim(); toast('Saved.'); accountPage(); });
  onSubmit($('#pw'), async (v) => { await api('POST', '/api/me/password', v); $('#pw').reset(); toast('Password changed. Other devices were signed out.'); });
  $('#logout').addEventListener('click', async () => {
    if (uploading() && !confirm('Uploads are still running. Sign out anyway?')) return;
    await api('POST', '/api/auth/logout');
    state.me = null; state.lib = null;
    location.hash = '#/';
    route();
  });
}

// ---------- sign in / set up / join ----------
function authCard(title, sub, form) {
  root.innerHTML = `<div class="auth"><div class="auth-card">
    <svg class="crest" width="64" height="74"><use href="#crest"/></svg>
    <h1>${title}</h1><p class="sub">${sub}</p>${form}</div></div>`;
}
async function afterSignIn() {
  state.status = await api('GET', '/api/auth/status');
  state.me = state.status.user;
  await loadLibrary();
  location.hash = '#/';
  route();
}

function loginPage() {
  authCard('The Wiebes', 'Family photo &amp; video archive', `
    <form id="f">
      <label class="field">Email<input type="email" name="email" required autocomplete="username"></label>
      <label class="field">Password<input type="password" name="password" required autocomplete="current-password"></label>
      <p class="form-msg auth-msg"></p>
      <button type="submit" class="btn primary block">Sign in</button>
    </form>
    <p class="auth-foot">New here or forgot your password? Ask the family admin for a link.</p>`);
  onSubmit($('#f'), async (v) => { await api('POST', '/api/auth/login', v); await afterSignIn(); });
}

function setupPage() {
  authCard('Set up the archive', 'You’re the first one here, so this account becomes the admin.', `
    <form id="f">
      <label class="field">Your name<input type="text" name="name" required maxlength="60" autocomplete="name"></label>
      <label class="field">Email<input type="email" name="email" required autocomplete="username"></label>
      <label class="field">Password<input type="password" name="password" required minlength="8" autocomplete="new-password"></label>
      ${state.status.needsCode ? '<label class="field">Setup code<input type="password" name="code" required></label>' : ''}
      <p class="form-msg auth-msg"></p>
      <button type="submit" class="btn primary block">Create admin account</button>
    </form>`);
  onSubmit($('#f'), async (v) => { await api('POST', '/api/auth/setup', v); await afterSignIn(); });
}

async function joinPage(token) {
  authCard('The Wiebes', 'Checking your link…', '');
  let inv;
  try { inv = await api('GET', `/api/invite/${encodeURIComponent(token)}`); } catch (e) {
    authCard('Link not valid', esc(e.message), '<a class="btn primary block" href="#/">Go to sign in</a>');
    return;
  }
  if (inv.kind === 'reset') {
    authCard('Choose a new password', `For ${esc(inv.name)} (${esc(inv.email)})`, `
      <form id="f">
        <input type="email" name="email" value="${esc(inv.email)}" autocomplete="username" hidden>
        <label class="field">New password<input type="password" name="password" required minlength="8" autocomplete="new-password"></label>
        <p class="form-msg auth-msg"></p>
        <button type="submit" class="btn primary block">Save and sign in</button>
      </form>`);
  } else {
    authCard(`Welcome${inv.name ? `, ${esc(inv.name.split(' ')[0])}` : ''}!`, 'You’ve been invited to the Wiebe family photo &amp; video archive. Make your account to see it.', `
      <form id="f">
        <label class="field">Your name<input type="text" name="name" required maxlength="60" value="${esc(inv.name)}" autocomplete="name"></label>
        <label class="field">Email<input type="email" name="email" required autocomplete="username"></label>
        <label class="field">Choose a password<input type="password" name="password" required minlength="8" autocomplete="new-password"><span class="hint">At least 8 characters.</span></label>
        <p class="form-msg auth-msg"></p>
        <button type="submit" class="btn primary block">Join the archive</button>
      </form>`);
  }
  onSubmit($('#f'), async (v) => {
    if (state.me) await api('POST', '/api/auth/logout');
    await api('POST', `/api/invite/${encodeURIComponent(token)}`, v);
    await afterSignIn();
  });
}

start();
