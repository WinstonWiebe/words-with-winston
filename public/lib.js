// Small helpers shared by every page: safe HTML templates, API calls, money and date formatting, modal and toast.

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s));
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
const part = (v) => (v === null || v === undefined || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : esc(String(v)));
// Tagged template: interpolated values are escaped unless wrapped in raw() or produced by html``.
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => { out += part(v) + strings[i + 1]; });
  return new Raw(out);
}
export const icon = (name, size = 18) => raw(`<svg width="${size}" height="${size}" aria-hidden="true"><use href="#i-${name}"/></svg>`);
export const crest = (size = 40) => raw(`<svg class="crest" width="${size}" height="${Math.round(size * 1.16)}" viewBox="0 0 100 116" aria-hidden="true"><use href="#crest"/></svg>`);

export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

// ---------- API ----------
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (res.status === 401 && !path.startsWith('/api/auth/')) {
    location.hash = '';
    location.reload();
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// ---------- money ----------
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
export const money = (cents, { whole = false, sign = false } = {}) => {
  const v = (cents || 0) / 100;
  const s = (whole ? usd0 : usd).format(Math.abs(v));
  if (v < 0) return '−' + s;
  return sign && v > 0 ? '+' + s : s;
};
export const moneyShort = (cents) => {
  const v = Math.abs(cents || 0) / 100;
  const s = v >= 10000 ? '$' + (v / 1000).toFixed(v >= 100000 ? 0 : 1) + 'k' : usd0.format(v);
  return (cents < 0 ? '−' : '') + s;
};
export const dollars = (cents) => (cents === null || cents === undefined ? '' : (cents / 100).toFixed(2));

// ---------- dates (all local) ----------
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
export const thisMonth = () => today().slice(0, 7);
export const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d || 1); };
export const addMonths = (month, n) => { const d = parseDate(month + '-01'); d.setMonth(d.getMonth() + n); return ymd(d).slice(0, 7); };
export const daysIn = (month) => { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate(); };
export const monthName = (month, opts = { month: 'long', year: 'numeric' }) => parseDate(month + '-01').toLocaleDateString('en-US', opts);
export const shortDate = (s) => parseDate(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export const longDate = (s) => parseDate(s).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
export const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
export const ago = (ms) => {
  const s = (Date.now() - ms) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} hr ago`;
  return `${Math.round(s / 86400)} days ago`;
};

// ---------- toast ----------
let toastTimer;
export function toast(msg, isError = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('err', isError);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), isError ? 5000 : 2800);
}

// ---------- modal form ----------
// fields: [{ name, label, type, value, options:[[value,label]], hint, required, step, placeholder, full }]
export function openForm({ title, fields = [], intro, submitLabel = 'Save', onSubmit, onDelete, deleteLabel = 'Delete', extra }) {
  const dlg = $('#modal');
  const fieldHtml = (f) => {
    const id = 'f_' + f.name;
    if (f.type === 'checkbox') return html`<label class="check"><input type="checkbox" name="${f.name}" ${f.value ? raw('checked') : ''}> ${f.label}</label>${f.hint ? html`<p class="hint">${f.hint}</p>` : ''}`;
    let input;
    if (f.type === 'select') {
      input = html`<select id="${id}" name="${f.name}">${f.options.map(([v, l]) => html`<option value="${v}" ${String(v) === String(f.value ?? '') ? raw('selected') : ''}>${l}</option>`)}</select>`;
    } else if (f.type === 'textarea') {
      input = html`<textarea id="${id}" name="${f.name}" placeholder="${f.placeholder || ''}">${f.value ?? ''}</textarea>`;
    } else {
      input = html`<input id="${id}" name="${f.name}" type="${f.type || 'text'}" value="${f.value ?? ''}" ${f.step ? raw(`step="${f.step}"`) : ''} ${f.required ? raw('required') : ''} placeholder="${f.placeholder || ''}" ${f.type === 'money' ? raw('inputmode="decimal"') : ''} autocomplete="off">`;
    }
    return html`<label class="field">${f.label}${input}</label>${f.hint ? html`<p class="hint">${f.hint}</p>` : ''}`;
  };
  // Pair up fields marked half: true into two-column rows.
  const rows = [];
  for (let i = 0; i < fields.length; i++) {
    if (fields[i].half && fields[i + 1]?.half) { rows.push(html`<div class="form-row"><div>${fieldHtml(fields[i])}</div><div>${fieldHtml(fields[i + 1])}</div></div>`); i++; }
    else rows.push(fieldHtml(fields[i]));
  }
  dlg.innerHTML = html`
    <form method="dialog" novalidate>
      <div class="modal-head"><h2>${title}</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x', 20)}</button></div>
      <div class="modal-body">
        ${intro ? html`<p class="hint" style="margin:0">${intro}</p>` : ''}
        ${rows}
        ${extra || ''}
        <p class="modal-msg" role="alert"></p>
      </div>
      <div class="modal-foot">
        ${onDelete ? html`<button type="button" class="btn danger left" data-delete>${deleteLabel}</button>` : ''}
        <button type="button" class="btn" data-close>Cancel</button>
        <button type="submit" class="btn primary">${submitLabel}</button>
      </div>
    </form>`.s.replace(/type="money"/g, 'type="text"');
  const form = $('form', dlg);
  const msg = $('.modal-msg', dlg);
  $$('[data-close]', dlg).forEach((b) => b.addEventListener('click', () => dlg.close()));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = {};
    for (const f of fields) {
      const el = form.elements[f.name];
      values[f.name] = f.type === 'checkbox' ? el.checked : el.value.trim();
      if (f.required && !values[f.name]) { msg.textContent = `${f.label} is required.`; el.focus(); return; }
    }
    const btn = $('button[type=submit]', form);
    btn.disabled = true;
    try {
      await onSubmit(values, form);
      dlg.close();
    } catch (err) {
      msg.textContent = err.message;
    } finally { btn.disabled = false; }
  });
  if (onDelete) {
    const del = $('[data-delete]', dlg);
    del.addEventListener('click', async () => {
      if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Click again to confirm'; return; }
      try { await onDelete(); dlg.close(); } catch (err) { msg.textContent = err.message; }
    });
  }
  dlg.showModal();
  const first = $('input:not([type=checkbox]), select, textarea', form);
  if (first && window.matchMedia('(min-width: 861px)').matches) first.focus();
  return dlg;
}

export function confirmBox(title, text, okLabel = 'OK') {
  return new Promise((resolve) => {
    let ok = false;
    const dlg = openForm({ title, intro: text, submitLabel: okLabel, onSubmit: async () => { ok = true; } });
    dlg.addEventListener('close', () => resolve(ok), { once: true });
  });
}

export function download(filename, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
