// The Moto Index front end: a small router and one render function per page.
import { renderArticle, readingTime, TOPICS } from './article.js';
const $ = (sel, el = document) => el.querySelector(sel);
const app = $('#app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('en-US'));
const SITE = 'The Moto Index';

let META = null;
let version = '';
async function api(path, params) {
  const qs = new URLSearchParams(params || {});
  for (const [k, v] of [...qs]) if (v === '' || v === null || v === 'undefined') qs.delete(k);
  if (version) qs.set('v', version);
  const res = await fetch(`/api/${path}${qs.toString() ? `?${qs}` : ''}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
async function meta() {
  if (!META) {
    META = await fetch('/api/meta').then((r) => r.json());
    version = META.updated_at || '';
    $('#foot-meta').textContent = META.results
      ? `${n(META.riders)} riders, ${n(META.events)} events and ${n(META.results)} results from ${META.first_season} to ${META.last_season}.`
      : '';
  }
  return META;
}

// ---------- names, addresses and formatting ----------
const DISC = { SX: 'Supercross', MX: 'Motocross', SMX: 'SuperMotocross', WMX: "Women's motocross" };
const DISC_LONG = { SX: 'Supercross', MX: 'Pro Motocross', SMX: 'SuperMotocross', WMX: "Women's motocross" };
const disc = (d) => DISC[d] || d;
const DISC_PATH = { SX: 'supercross', MX: 'motocross', SMX: 'supermotocross', WMX: 'womens-motocross' };
const PATH_DISC = Object.fromEntries(Object.entries(DISC_PATH).map(([k, v]) => [v, k]));
const SUFFIX = { SX: 'SX', MX: 'MX', SMX: ' SMX' };
// Class names the way fans write them: 450SX, 250SX East, 125MX, 500MX.
function classLabel(c, d, region) {
  const base = /^\d+$/.test(String(c)) && SUFFIX[d] ? `${c}${SUFFIX[d]}` : c === 'WMX' ? 'WMX' : String(c ?? '');
  return `${base}${region ? ` ${region === 'Showdown' ? 'East/West Showdown' : region}` : ''}`;
}
const TIER_PLAIN = { premier: '450 class', lites: '250 class', middle: '250 class (500cc era)', women: "Women's" };
function tierLabel(t, d) {
  if (t === 'women') return 'WMX';
  if (SUFFIX[d] && t === 'premier') return `450${SUFFIX[d]}`;
  if (SUFFIX[d] && t === 'lites') return `250${SUFFIX[d]}`;
  if (SUFFIX[d] && t === 'middle') return `250${SUFFIX[d]} (500cc era)`;
  return TIER_PLAIN[t] || t;
}
const KIND = { main: 'Main event', overall: 'Overall', moto: 'Moto', heat: 'Heat', semi: 'Semi', lcq: 'LCQ', qualifying: 'Qualifying' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const date = (d) => { if (!d) return '—'; const [y, m, day] = d.split('-'); return `${MONTHS[+m - 1]} ${+day}, ${y}`; };
const ordinal = (k) => `${k}${['th', 'st', 'nd', 'rd'][(k % 100 > 10 && k % 100 < 14) || k % 10 > 3 ? 0 : k % 10]}`;
function fmt(v, f) {
  if (v === null || v === undefined || v === '') return '—';
  switch (f) {
    case 'pct': return `${Number(v).toFixed(1)}%`;
    case 'dec': return Number(v).toFixed(2).replace(/\.?0+$/, (m) => (m.startsWith('.') ? '' : m));
    case 'age': { const y = Math.floor(v); return `${y}y ${Math.round((v - y) * 365.25)}d`; }
    case 'date': return date(v);
    case 'time': { const s = v / 1000; return `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, '0')}`; }
    default: return n(v);
  }
}
const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-');
const riderHref = (slug) => `/riders/${slug}`;
const seasonHref = (d, y) => `/${DISC_PATH[d] || 'results'}/${y}`;
// Event addresses read like /results/1563-2026-sx-anaheim-1; only the number matters to the server.
const eventHref = (id, info = {}) => {
  const y = info.season || (info.date ? info.date.slice(0, 4) : '');
  const rest = [y, info.discipline && info.discipline.toLowerCase(), slugify(info.name || info.venue)].filter(Boolean).join('-');
  return `/results/${id}${rest ? `-${rest}` : ''}`;
};
const riderLink = (name, slug) => (slug ? `<a href="${riderHref(esc(slug))}" data-link>${esc(name)}</a>` : esc(name));
const eventLink = (id, label, info) => `<a href="${esc(eventHref(id, info))}" data-link>${esc(label)}</a>`;
const pos = (p, status) => (p ? `<span class="pos ${p === 1 ? 'p1' : ''}">${p}</span>` : `<span class="pos dnf">${esc(status || '—')}</span>`);
const loading = () => { app.innerHTML = '<div class="wrap page"><p class="loading">Loading…</p></div>'; };
const empty = (msg) => `<p class="notice">${msg}</p>`;
const noData = () => empty('No results have been loaded yet.');
const big = (v) => `<span class="number">${v}</span>`;
const pageHead = (title, lede, label) => `<header class="page-head">${label ? `<p class="label">${label}</p>` : ''}<h1 class="headline">${title}</h1>${lede ? `<p class="lede">${lede}</p>` : ''}</header>`;
function setMeta(title, desc) {
  document.title = title === SITE ? `${SITE} | Motocross and supercross, by the numbers` : `${title} | ${SITE}`;
  if (desc) document.querySelector('meta[name="description"]')?.setAttribute('content', desc);
}

function options(list, value, all = 'All') {
  return (all === null ? '' : `<option value="">${esc(all)}</option>`) + list.map((o) => {
    const v = typeof o === 'object' ? o.value : o;
    const l = typeof o === 'object' ? (o.label ?? o.value) : o;
    return `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(l)}</option>`;
  }).join('');
}

// Tabs that work with a keyboard and a screen reader.
function tabs(id, labels, selected = 0) {
  return `<div class="tabs" role="tablist" id="${id}">${labels.map((l, i) => `<button type="button" role="tab" data-i="${i}" aria-selected="${i === selected}" tabindex="${i === selected ? 0 : -1}">${esc(l)}</button>`).join('')}</div>`;
}
function wireTabs(el, onPick) {
  const pick = (b) => {
    el.querySelectorAll('[role="tab"]').forEach((x) => { const on = x === b; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; });
    onPick(+b.dataset.i);
  };
  el.addEventListener('click', (e) => { const b = e.target.closest('[role="tab"]'); if (b) pick(b); });
  el.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const all = [...el.querySelectorAll('[role="tab"]')];
    const i = all.indexOf(document.activeElement);
    const next = all[(i + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length];
    next.focus(); pick(next);
  });
}

// Leaning bar list: names, bars and values in the wide italic. Widths are set after render (no inline styles under the CSP).
function barList(rows, { label, value, href, cls = '', lead = -1, fmtv = n }) {
  const max = Math.max(1, ...rows.map(value));
  return `<ul class="bars">${rows.map((r, i) => `<li><span>${href ? `<a href="${esc(href(r))}" data-link>${esc(label(r))}</a>` : esc(label(r))}</span>
    <span class="bar ${cls} ${i === lead ? 'lead' : ''}" data-w="${(value(r) / max) * 100}"></span><span class="number">${fmtv(value(r))}</span></li>`).join('')}</ul>`;
}
const sizeBars = (root = app) => root.querySelectorAll('.bar[data-w]').forEach((el) => { el.style.width = `${el.dataset.w}%`; });

// ---------- rider search box ----------
function searchBox(input, list, onPick) {
  let timer, hits = [], sel = -1;
  input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-expanded', 'false');
  const close = () => { list.hidden = true; sel = -1; input.setAttribute('aria-expanded', 'false'); };
  const draw = () => {
    list.hidden = false; input.setAttribute('aria-expanded', 'true');
    list.innerHTML = hits.length
      ? hits.map((h, i) => `<a class="hit ${i === sel ? 'sel' : ''}" href="${riderHref(esc(h.slug))}" data-i="${i}">
          <span class="nm">${esc(h.name)}<span class="sub">${[h.number && `#${h.number}`, h.country, h.years].filter(Boolean).map(esc).join(' · ')}</span></span>
          <span class="w">${big(n(h.wins))} wins</span></a>`).join('')
      : '<div class="empty-hit">No riders found.</div>';
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) return close();
    timer = setTimeout(async () => { hits = await api('search', { q }).catch(() => []); sel = -1; draw(); }, 140);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && list.hidden && input.value.trim().length >= 2) { e.preventDefault(); go(`/riders?q=${encodeURIComponent(input.value.trim())}`); return; }
    if (list.hidden) return;
    if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, hits.length - 1); draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); }
    if (e.key === 'Enter' && hits[Math.max(sel, 0)]) { e.preventDefault(); onPick(hits[Math.max(sel, 0)]); close(); }
    if (e.key === 'Escape') close();
  });
  list.addEventListener('click', (e) => {
    const a = e.target.closest('.hit'); if (!a) return;
    e.preventDefault(); e.stopPropagation(); onPick(hits[+a.dataset.i]); close();
  });
  document.addEventListener('click', (e) => { if (!list.contains(e.target) && e.target !== input) close(); });
}
// The search-everything box: riders, races and tracks, seasons, and a question for the Stat finder.
function lookupBox(input, list) {
  let timer, items = [], sel = -1, seq = 0;
  input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-expanded', 'false');
  const close = () => { list.hidden = true; sel = -1; input.setAttribute('aria-expanded', 'false'); };
  const askItem = (q) => ({ section: 'Ask', href: `/finder?ask=${encodeURIComponent(q)}`, title: `Ask the Stat finder: “${q}”`, sub: 'For questions like “most laps led in 2010” or “Tomac wins at Anaheim”' });
  const draw = () => {
    list.hidden = false; input.setAttribute('aria-expanded', 'true');
    let last = '';
    list.innerHTML = items.map((h, i) => {
      const head = h.section !== last ? `<div class="hit-sec">${esc(h.section)}</div>` : '';
      last = h.section;
      return `${head}<a class="hit ${i === sel ? 'sel' : ''}" href="${esc(h.href)}" data-i="${i}"><span class="nm">${esc(h.title)}<span class="sub">${esc(h.sub || '')}</span></span>${h.right ? `<span class="w">${h.right}</span>` : ''}</a>`;
    }).join('');
  };
  const load = async (q) => {
    const mine = ++seq;
    const d = await api('lookup', { q }).catch(() => ({ riders: [], events: [], seasons: [] }));
    if (mine !== seq) return;
    const seasons = d.seasons.map((x) => ({ section: 'Seasons', href: seasonHref(x.discipline, x.season), title: `${x.season} ${DISC_LONG[x.discipline] || x.discipline}`, sub: `${x.rounds} rounds, winners and standings` }));
    // "anaheim 2010": the races first; "2004" on its own: the seasons first.
    const placeFirst = d.events.length && /[a-z]{3}/i.test(q.replace(/\b(supercross|motocross|season)\b/gi, ''));
    items = [
      ...(placeFirst ? [] : seasons),
      ...d.riders.map((h) => ({ section: 'Riders', href: riderHref(h.slug), title: h.name, sub: [h.number && `#${h.number}`, h.country, h.years].filter(Boolean).join(' · '), right: `${big(n(h.wins))} wins` })),
      ...d.events.map((e) => ({ section: 'Races', href: eventHref(e.id, e), title: `${e.season} ${e.name || e.venue}`, sub: `${disc(e.discipline)}${e.round ? `, round ${e.round}` : ''} · ${[e.venue !== e.name && e.venue, e.city, e.state].filter(Boolean).join(', ')} · ${date(e.date)}` })),
      ...(placeFirst ? seasons : []),
      askItem(q),
    ];
    sel = -1; draw();
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) return close();
    timer = setTimeout(() => load(q), 140);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && !list.hidden) { sel = Math.min(sel + 1, items.length - 1); draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp' && !list.hidden) { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); }
    if (e.key === 'Escape') close();
  });
  list.addEventListener('click', (e) => { const a = e.target.closest('.hit'); if (!a) return; e.preventDefault(); close(); go(items[+a.dataset.i].href); });
  document.addEventListener('click', (e) => { if (!list.contains(e.target) && e.target !== input) close(); });
  // Enter: the highlighted item; otherwise a question goes to the Stat finder, anything else to the best match.
  return async () => {
    const q = input.value.trim();
    if (!q) return;
    if (sel >= 0 && items[sel]) { close(); return go(items[sel].href); }
    const question = /\b(most|least|fewest|who|how|wins?|podiums?|laps led|holeshots?|top|best|fastest|record)\b/i.test(q) && q.split(' ').length > 1;
    if (!question) {
      if (!items.length || items.at(-1).href !== askItem(q).href) { clearTimeout(timer); await load(q); }
      const first = items.find((h) => h.section !== 'Ask');
      if (first) { close(); return go(first.href); }
    }
    close(); go(askItem(q).href);
  };
}
function wireLookup(id) {
  const enter = lookupBox($(`#${id}`), $(`#${id}-hits`));
  $(`#${id}-form`).addEventListener('submit', (e) => { e.preventDefault(); enter(); });
}

const searchForm = (id, placeholder, boxed) => `<form class="search ${boxed ? 'boxed' : ''}" id="${id}-form" role="search">
    <label class="skip" for="${id}">Search</label>
    <input id="${id}" type="search" placeholder="${esc(placeholder)}" autocomplete="off">
    <button class="button" type="submit">Search</button>
    <div class="hits" id="${id}-hits" hidden></div></form>`;
function wireSearch(id) {
  searchBox($(`#${id}`), $(`#${id}-hits`), (h) => go(riderHref(h.slug)));
  $(`#${id}-form`).addEventListener('submit', (e) => { e.preventDefault(); const q = $(`#${id}`).value.trim(); if (q) go(`/riders?q=${encodeURIComponent(q)}`); });
}

// ---------- ready-made questions: each is a Stat finder link ----------
const PRESETS = {
  Supercross: [
    ['Most 450SX main event wins', { metric: 'wins', discipline: 'SX', tier: 'premier' }],
    ['Most 250SX main event wins', { metric: 'wins', discipline: 'SX', tier: 'lites' }],
    ['Most laps led in supercross', { metric: 'laps_led', discipline: 'SX' }],
    ['Most supercross holeshots', { metric: 'holeshots', discipline: 'SX' }],
    ['Most heat race wins', { metric: 'wins', session: 'heat' }],
    ['Most LCQ wins', { metric: 'wins', session: 'lcq' }],
    ['Most qualifying poles', { metric: 'wins', session: 'qualifying' }],
    ['Wins by brand, 450SX', { metric: 'wins', group: 'bike', discipline: 'SX', tier: 'premier' }],
  ],
  Motocross: [
    ['Most 450MX overall wins', { metric: 'wins', discipline: 'MX', tier: 'premier' }],
    ['Most 250MX overall wins', { metric: 'wins', discipline: 'MX', tier: 'lites' }],
    ['Most 450MX moto wins', { metric: 'wins', discipline: 'MX', tier: 'premier', session: 'moto' }],
    ['Most laps led outdoors', { metric: 'laps_led', discipline: 'MX', session: 'moto' }],
    ['Most wins in the rain', { metric: 'wins', weather: 'rain' }],
    ['Two-stroke against four-stroke wins', { metric: 'wins', group: 'stroke' }],
    ['Most wins at one track', { metric: 'wins', group: 'rider_venue' }],
    ['Most podiums all-time', { metric: 'podiums' }],
  ],
  'Odd ones': [
    ['Most wins from 5th or worse on lap one', { metric: 'comeback_wins' }],
    ['Most wins from a bad gate pick', { metric: 'bad_gate_wins' }],
    ['Most wins by under a second', { metric: 'close_wins' }],
    ['Best career win rate', { metric: 'win_pct', min: 30 }],
    ['Seasons with the most different winners', { metric: 'winners', group: 'season' }],
    ['Most wins by riders from outside the US', { metric: 'wins', group: 'country' }],
    ['Winningest race numbers', { metric: 'wins', group: 'number' }],
    ['Most laps led in a single race', { metric: 'laps_led', group: 'rider_race' }],
  ],
};
const ALL_PRESETS = Object.values(PRESETS).flat();
const finderHref = (p) => `/finder?${new URLSearchParams(p)}`;
const presetList = (list) => `<table class="list-links"><tbody>${list.map(([t, p]) => `<tr><td><a href="${esc(finderHref(p))}" data-link>${esc(t)}</a></td></tr>`).join('')}</tbody></table>`;

// ---------- home ----------
async function home() {
  const [m, news] = await Promise.all([meta(), api('articles', { limit: 7 }).catch(() => ({ articles: [] }))]);
  setMeta(SITE);
  const [lead, ...rest] = news.articles;
  const searchBlock = searchForm('q', 'Search a rider, race, track or year');
  app.innerHTML = `
    ${lead ? `<section class="feature dark lead-story">
      <div class="wrap">
        <div class="feature-text">
          <p class="label">${esc(TOPICS[lead.topic] || 'News')} · ${esc(storyDate(lead.published_at))}</p>
          <h1 class="headline"><a href="/articles/${esc(lead.slug)}" data-link>${esc(lead.title)}</a></h1>
          ${lead.summary ? `<p class="feature-intro">${esc(lead.summary)}</p>` : ''}
          <a class="button" href="/articles/${esc(lead.slug)}" data-link>Read the story</a>
        </div>
        ${lead.cover_key ? `<a class="lead-cover" href="/articles/${esc(lead.slug)}" data-link tabindex="-1" aria-hidden="true"><img src="/media/${esc(lead.cover_key)}" alt="" width="640" height="400"></a>`
          : '<div class="feature-mark"><img src="/logo/mark-white.svg" alt="" width="300" height="224"></div>'}
      </div>
    </section>
    <section class="lookup-band">
      <div class="wrap">
        <h2 class="headline">Look it up.</h2>
        <p>Every motocross and supercross result, ${m.first_season || 1972} to now. Search any rider, race, track or season, or ask a question like “most laps led in 2010”.</p>
        ${searchBlock}
      </div>
    </section>` : `<section class="feature dark">
      <div class="wrap">
        <div class="feature-text">
          <p class="label">Look it up.</p>
          <h1 class="headline">Every motocross and supercross result, ${m.first_season || 1972} to now.</h1>
          <p class="feature-intro">Look up any rider, race, track or season, or ask a question like “most laps led in 2010”.</p>
          ${searchBlock}
        </div>
        <div class="feature-mark"><img src="/logo/mark-white.svg" alt="" width="300" height="224"></div>
      </div>
    </section>`}
    <div class="wrap page">
      ${rest.length ? `<section class="section">
        <div class="section-head"><h2 class="headline">Latest stories</h2><a href="/articles" data-link>All articles</a></div>
        <div class="cards">${rest.slice(0, 6).map((a) => articleCard(a)).join('')}</div>
      </section>` : ''}
      ${m.results ? `<div class="totals section">
        <div class="stat">${big(n(m.riders))}<span class="l">riders</span></div>
        <div class="stat">${big(n(m.events))}<span class="l">events</span></div>
        <div class="stat">${big(n(m.results))}<span class="l">results</span></div>
        <div class="stat">${big(`${m.first_season}–${m.last_season}`)}<span class="l">seasons</span></div>
      </div>` : noData()}
      <div class="cols section" id="home-latest"><p class="loading">Loading the latest results…</p></div>
      <section class="section">
        <h2 class="headline">Ask a question</h2>
        <div class="cols three">${Object.entries(PRESETS).map(([topic, list], i) => `<div class="topic ${i === 1 ? 'mx' : ''}">
          <p class="label">${esc(topic)}</p>${presetList(list)}</div>`).join('')}</div>
        <p class="note"><a href="/finder" data-link>Build your own in the Stat finder</a> or <a href="/records" data-link>browse the records</a>.</p>
      </section>
    </div>`;
  wireLookup('q');
  if (!m.results) return;
  const sx = m.disciplines.find((d) => d.value === 'SX');
  const [season, leaders] = await Promise.all([
    sx ? api('season', { discipline: 'SX', season: sx.last }).catch(() => null) : null,
    api('stats', { metric: 'wins', discipline: 'SX', tier: 'premier', limit: 8 }).catch(() => null),
  ]);
  const rows = (season?.events || []).filter((e) => e.winners).slice(-6).reverse();
  $('#home-latest').innerHTML = `
    <section>
      <h2 class="headline">${sx.last} supercross winners</h2>
      ${rows.length ? `<div class="scroll" tabindex="0" role="region" aria-label="${sx.last} supercross winners"><table>
        <thead><tr><th scope="col">Round</th><th scope="col">450SX</th><th scope="col">250SX</th></tr></thead><tbody>
        ${rows.map((e) => { const w = winnersOf(e.winners, 'SX'); return `<tr><th scope="row">${eventLink(e.id, e.name || e.venue, { ...e, season: sx.last, discipline: 'SX' })}</th>
          <td class="winner">${w.premier.join(', ') || '—'}</td><td>${w.lites.join(', ') || '—'}</td></tr>`; }).join('')}
        </tbody></table></div>
        <p class="note">The latest ${rows.length} rounds. <a href="${seasonHref('SX', sx.last)}" data-link>See the full ${sx.last} season</a>.</p>` : empty('No results for this season yet.')}
    </section>
    <section>
      <h2 class="headline">Most 450SX wins</h2>
      ${leaders?.rows?.length ? barList(leaders.rows, { label: (r) => r.label, value: (r) => r.value, href: (r) => riderHref(r.slug) }) : empty('No wins recorded yet.')}
      <p class="note">Main event wins in the premier supercross class, ${sx.first}–${sx.last}. <a href="${esc(finderHref({ metric: 'wins', discipline: 'SX', tier: 'premier' }))}" data-link>See the full list</a>.</p>
    </section>`;
  sizeBars();
}
// "250 West~Max Anstie~max-anstie|450~Eli Tomac~eli-tomac" → winners by class.
function winnersOf(str, d) {
  const out = { premier: [], lites: [], other: [] };
  for (const w of (str || '').split('|').filter(Boolean)) {
    const [c, nm, sl] = w.split('~');
    const k = /^(450|500)/.test(c) ? 'premier' : /^(250|125)/.test(c) ? 'lites' : 'other';
    out[k].push(`${riderLink(nm, sl)}${/ (East|West|Showdown)/.test(c) ? ` <span class="muted">(${esc(c.split(' ').slice(1).join(' ').replace('Showdown', 'East/West Showdown'))})</span>` : ''}`);
  }
  return out;
}

// ---------- riders ----------
async function ridersPage(params) {
  const m = await meta();
  const q = params.get('q') || '';
  const letter = (params.get('letter') || (q ? '' : 'A')).toUpperCase();
  setMeta('Riders', 'Search every motocross and supercross rider from 1972 to now, or browse them A to Z.');
  app.innerHTML = `<div class="wrap page">
    ${pageHead('Riders', `Every rider with a pro result since ${m.first_season || 1972}. Search by name or race number, or browse by surname.`)}
    ${searchForm('rq', 'Search a rider by name or number', true)}
    <nav class="letters section" aria-label="Surnames A to Z">${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => `<a href="/riders?letter=${l}" data-link ${l === letter ? 'aria-current="true"' : ''}>${l}</a>`).join('')}</nav>
    <div id="rlist"><p class="loading">Loading…</p></div></div>`;
  wireSearch('rq');
  if (q) $('#rq').value = q;
  if (!m.results) { $('#rlist').innerHTML = noData(); return; }
  const rows = q ? await api('search', { q }) : await api('riders', { letter });
  const table = (list) => `<div class="scroll"><table><thead><tr><th>Rider</th><th>Country</th><th class="n">Years</th>${q ? '' : '<th class="n">Starts</th>'}<th class="n">Wins</th>${q ? '' : '<th class="n">Podiums</th>'}</tr></thead><tbody>
    ${list.map((r) => `<tr><td>${riderLink(r.name, r.slug)}${r.number ? ` <span class="muted">#${esc(r.number)}</span>` : ''}</td><td>${esc(r.country || '')}</td>
      <td class="n">${esc(r.years || (r.first === r.last ? r.first : `${r.first}–${r.last}`))}</td>${q ? '' : `<td class="n">${n(r.starts)}</td>`}<td class="n ${r.wins ? 'val' : ''}">${n(r.wins)}</td>${q ? '' : `<td class="n">${n(r.podiums)}</td>`}</tr>`).join('')}
    </tbody></table></div>`;
  $('#rlist').innerHTML = `<h2 class="headline">${q ? `Riders matching “${esc(q)}”` : `Surnames starting with ${esc(letter)}`}</h2>
    ${rows.length ? `<p class="note">${n(rows.length)} riders.</p>${table(rows)}` : empty(q ? 'No riders match that search.' : 'No riders under that letter.')}`;
}

// stat grid for rider pages
const stat = (v, l) => `<div class="stat">${big(v)}<span class="l">${esc(l)}</span></div>`;
function statGrid(s, m) {
  const has = (k) => m.metrics[k]?.available;
  const t = [stat(n(s.wins), 'Wins'), stat(n(s.podiums), 'Podiums'), stat(n(s.starts), 'Starts'), stat(fmt(s.win_pct, 'pct'), 'Win rate'),
    stat(fmt(s.podium_pct, 'pct'), 'Podium rate'), stat(fmt(s.avg_finish, 'dec'), 'Average finish'), stat(n(s.top5), 'Top fives'), stat(n(s.top10), 'Top tens')];
  if (has('laps_led')) t.push(stat(n(s.laps_led), 'Laps led'), stat(n(s.races_led), 'Races led'), stat(fmt(s.laps_led_pct, 'pct'), 'Of laps led'), stat(n(s.wire_to_wire), 'Wire-to-wire wins'));
  if (has('holeshots')) t.push(stat(n(s.holeshots), 'Holeshots'), stat(n(s.holeshot_wins), 'Holeshot wins'));
  if (has('lap1_leads')) t.push(stat(fmt(s.avg_start, 'dec'), 'Average lap-one position'), stat(n(s.comeback_wins), 'Wins from 5th or worse on lap one'));
  if (has('avg_gate') && s.avg_gate) t.push(stat(fmt(s.avg_gate, 'dec'), 'Average gate pick'), stat(n(s.bad_gate_wins), 'Wins from gate 10 or worse'));
  if (has('close_wins')) t.push(stat(n(s.close_wins), 'Wins by under a second'));
  if (has('fastest_laps')) t.push(stat(n(s.fastest_laps), 'Fastest laps'));
  if (has('dnfs')) t.push(stat(n(s.dnfs), 'DNFs'));
  t.push(stat(n(s.venues_won), 'Tracks won at'), stat(n(s.seasons), 'Seasons'));
  if (has('youngest_win') && s.youngest_win) t.push(stat(fmt(s.youngest_win, 'age'), 'Age at first win'), stat(fmt(s.oldest_win, 'age'), 'Age at last win'));
  return `<div class="stats-grid">${t.join('')}</div>`;
}

async function riderPage(slug) {
  loading();
  const [m, d] = await Promise.all([meta(), api(`rider/${slug}`)]);
  const r = d.rider;
  setMeta(`${r.name} results and stats`, `${r.name}'s motocross and supercross career: wins, podiums, championships, results by season and every race.`);
  const latestNo = d.numbers.at(-1)?.number;
  const age = r.birthdate ? Math.floor((Date.now() - Date.parse(r.birthdate)) / 31557600000) : null;
  const titleTags = d.titles.map((t) => `<span class="tag line">${t.season} ${esc(classLabel(t.class, t.discipline, t.region))} champion</span>`).join('');
  const splitTabs = [{ label: 'Career', s: d.career }, ...d.splits.map((s) => ({ label: tierLabel(s.tier, s.discipline), s }))];
  const years = d.career.seasons ? `${d.bySeason.at(-1)?.season}–${d.bySeason[0]?.season}` : '';

  app.innerHTML = `
    <section class="plate dark">
      <div class="wrap">
        ${latestNo ? `<div class="no number" aria-label="Race number ${esc(latestNo)}">${esc(latestNo)}</div>` : ''}
        <div class="who">
          <p class="label">Rider</p>
          <h1 class="headline">${esc(r.name)}</h1>
          <div class="facts">
            ${r.country ? `<span>${esc(r.country)}</span>` : ''}
            ${r.hometown || r.state ? `<span>${esc(r.hometown && r.state && r.hometown.endsWith(`, ${r.state}`) ? r.hometown : [r.hometown, r.state].filter(Boolean).join(', '))}</span>` : ''}
            ${r.birthdate ? `<span>Born ${date(r.birthdate)}${age ? ` (${age})` : ''}</span>` : ''}
            ${years ? `<span>Raced ${years}</span>` : ''}
            ${d.bikes.length ? `<span>${[...new Set(d.bikes.map((b) => b.bike))].map(esc).join(', ')}</span>` : ''}
          </div>
          ${titleTags ? `<div class="tags">${titleTags}</div>` : ''}
        </div>
      </div>
    </section>
    <div class="wrap page">
      <section>
        <h2 class="headline">Career totals</h2>
        ${tabs('split-tabs', splitTabs.map((t) => t.label))}
        <div id="split-body" role="tabpanel">${statGrid(d.career, m)}</div>
        <p class="note">Wins and averages count supercross main events and motocross overalls, ${years}. ${d.streaks.win ? `Longest win streak: ${d.streaks.win.value} (${date(d.streaks.win.start)} to ${date(d.streaks.win.finish)}). ` : ''}${d.streaks.podium ? `Longest podium streak: ${d.streaks.podium.value}.` : ''}
        <a href="${esc(finderHref({ rider: slug, metric: 'wins', group: 'rider_venue' }))}" data-link>Dig deeper in the Stat finder</a>.</p>
      </section>
      <section class="section">
        ${tabs('tabs', ['By season', 'Deep dive', 'Every race', 'Tracks', 'Bikes and numbers', 'Finishes', 'Sessions'])}
        <div id="tab-body" role="tabpanel"></div>
      </section>
    </div>`;

  wireTabs($('#split-tabs'), (i) => { $('#split-body').innerHTML = statGrid(splitTabs[i].s, m); });
  const body = [
    () => seasonTable(d),
    () => deepDiveShell(d),
    () => resultsTab(d),
    () => `<div class="scroll"><table><thead><tr><th>Track</th><th>Series</th><th class="n">Starts</th><th class="n">Wins</th><th class="n">Podiums</th><th class="n">Average</th></tr></thead><tbody>
      ${d.venues.map((v) => `<tr><td><a href="${esc(finderHref({ venue: v.venue, metric: 'wins' }))}" data-link>${esc(v.venue)}</a></td><td>${esc(disc(v.discipline))}</td>
        <td class="n">${n(v.starts)}</td><td class="n val">${n(v.wins)}</td><td class="n">${n(v.podiums)}</td><td class="n">${fmt(v.avg, 'dec')}</td></tr>`).join('')}</tbody></table></div>`,
    () => `<div class="cols"><div><h3 class="headline">Brands</h3><div class="scroll"><table><thead><tr><th>Brand</th><th>Years</th><th class="n">Starts</th><th class="n">Wins</th><th class="n">Podiums</th></tr></thead><tbody>
      ${d.bikes.map((b) => `<tr><td><b>${esc(b.bike)}</b></td><td>${b.first}–${b.last}</td><td class="n">${n(b.starts)}</td><td class="n val">${n(b.wins)}</td><td class="n">${n(b.podiums)}</td></tr>`).join('')}</tbody></table></div></div>
      <div><h3 class="headline">Numbers</h3>${d.numbers.length ? `<div class="scroll"><table><thead><tr><th>Number</th><th>Years</th><th class="n">Starts</th><th class="n">Wins</th></tr></thead><tbody>
      ${d.numbers.map((b) => `<tr><td><b>#${esc(b.number)}</b></td><td>${b.first}–${b.last}</td><td class="n">${n(b.starts)}</td><td class="n val">${n(b.wins)}</td></tr>`).join('')}</tbody></table></div>` : empty('No race numbers on record.')}</div></div>`,
    () => finishChart(d.finishes),
    () => `<div class="scroll"><table><thead><tr><th>Races</th><th class="n">Starts</th><th class="n">Wins</th><th class="n">Podiums</th></tr></thead><tbody>
      ${d.sessions.map((s) => `<tr><td>${esc(disc(s.discipline))} ${esc((KIND[s.kind] || s.kind).toLowerCase())}s</td><td class="n">${n(s.starts)}</td><td class="n val">${n(s.wins)}</td><td class="n">${n(s.podiums)}</td></tr>`).join('')}</tbody></table></div>`,
  ];
  const show = (i) => { $('#tab-body').innerHTML = body[i](); sizeBars(); if (i === 1) wireDeepDive(d, slug); if (i === 2) wireResults(d); };
  wireTabs($('#tabs'), show);
  show(0);
}

function seasonTable(d) {
  const ll = META.metrics.laps_led.available, hs = META.metrics.holeshots.available;
  return `${winsChart(d.bySeason)}<div class="scroll section"><table><thead><tr>
    <th>Season</th><th>Class</th><th>Bike</th><th class="n">Starts</th><th class="n">Wins</th><th class="n">Podiums</th><th class="n">Top 5</th>
    <th class="n">Average</th>${ll ? '<th class="n">Laps led</th>' : ''}${hs ? '<th class="n">Holeshots</th>' : ''}<th class="n">Final</th><th class="n">Points</th></tr></thead><tbody>
    ${d.bySeason.map((s) => `<tr class="${s.champ_pos === 1 ? 'title-row' : ''}">
      <td><a href="${seasonHref(s.discipline, s.season)}" data-link>${s.season}</a></td><td>${esc(classLabel(s.class, s.discipline, s.region))}</td>
      <td>${esc(s.bikes || '')}</td><td class="n">${n(s.starts)}</td><td class="n">${n(s.wins)}</td><td class="n">${n(s.podiums)}</td><td class="n">${n(s.top5)}</td>
      <td class="n">${fmt(s.avg_finish, 'dec')}</td>${ll ? `<td class="n">${n(s.laps_led)}</td>` : ''}${hs ? `<td class="n">${n(s.holeshots)}</td>` : ''}
      <td class="n">${s.champ_pos === 1 ? '<span class="tag">Champion</span>' : s.champ_pos ? ordinal(s.champ_pos) : '—'}</td><td class="n">${n(s.champ_points)}</td></tr>`).join('')}
    </tbody></table></div>`;
}

// ---------- rider deep dive: any slice of one career, broken down any way ----------
const DD_COLS = [
  ['starts', 'Starts'], ['wins', 'Wins', 'int', true], ['podiums', 'Podiums'], ['top5', 'Top 5'], ['top10', 'Top 10'], ['win_pct', 'Win rate', 'pct'],
  ['podium_pct', 'Podium rate', 'pct'], ['avg_finish', 'Average finish', 'dec'], ['best_finish', 'Best'], ['dnfs', 'DNFs'], ['points', 'Points'],
  ['laps_led', 'Laps led'], ['races_led', 'Races led'], ['wire_to_wire', 'Wire to wire'], ['holeshots', 'Holeshots'], ['lap1_leads', 'Led lap one'],
  ['avg_start', 'Average lap-one position', 'dec'], ['avg_gained', 'Places gained', 'dec'], ['comeback_wins', 'Wins from 5th or worse'], ['avg_gate', 'Average gate pick', 'dec'],
  ['fastest_laps', 'Fastest laps'], ['best_lap', 'Best lap', 'time'], ['avg_lap_rank', 'Average lap rank', 'dec'], ['close_wins', 'Wins by under 1s'], ['win_margin', 'Average win margin (s)', 'dec'],
];
function deepDiveShell(d) {
  const m = META;
  const discs = [...new Set(d.splits.map((x) => x.discipline))];
  const tiers = [...new Set(d.splits.map((x) => x.tier))];
  const venues = [...new Set(d.venues.map((v) => v.venue))].sort();
  const bikes = d.bikes.map((b) => b.bike).filter((b, i, a) => a.indexOf(b) === i);
  const seasons = [...new Set(d.bySeason.map((x) => x.season))].sort();
  return `<form class="finder" id="dd">
    <div class="finder-row">
      <label class="fld"><span>Series</span><select name="discipline">${options(discs.map((x) => ({ value: x, label: disc(x) })), '', 'All')}</select></label>
      <label class="fld"><span>Class</span><select name="tier">${options(tiers.map((t) => ({ value: t, label: TIER_PLAIN[t] || t })), '', 'All')}</select></label>
      <label class="fld"><span>Races</span><select name="session">${Object.entries(m.sessions).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
      <label class="fld"><span>From</span><select name="from">${options(seasons, '', 'First')}</select></label>
      <label class="fld"><span>To</span><select name="to">${options(seasons, '', 'Last')}</select></label>
      <label class="fld"><span>Track</span><select name="venue">${options(venues, '', 'Any')}</select></label>
      <label class="fld"><span>Brand</span><select name="bike">${options(bikes, '', 'Any')}</select></label>
      <label class="fld wide"><span>Break down by</span><select name="by">${Object.entries(m.splits).map(([k, l]) => `<option value="${k}" ${k === 'season' ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    </div></form><div id="dd-out" aria-live="polite"><p class="loading">Loading…</p></div>`;
}
function wireDeepDive(d, slug) {
  const form = $('#dd');
  const draw = async () => {
    const p = Object.fromEntries(new FormData(form));
    $('#dd-out').innerHTML = '<p class="loading">Loading…</p>';
    try {
      const r = await api('rider-stats', { ...p, rider: slug });
      const cols = DD_COLS.filter(([k]) => r.summary[k] !== null && r.summary[k] !== undefined && (META.metrics[k]?.available ?? true));
      $('#dd-out').innerHTML = `
        <div class="stats-grid">${cols.slice(0, 12).map(([k, l, f]) => stat(fmt(r.summary[k], f || 'int'), l)).join('')}</div>
        ${r.rows.length ? `<div class="scroll"><table><thead><tr><th>${esc(META.splits[r.by])}</th>${cols.map(([, l]) => `<th class="n">${esc(l)}</th>`).join('')}</tr></thead><tbody>
          ${r.rows.map((row) => `<tr><td><b>${esc(splitLabel(r.by, row.key))}</b></td>${cols.map(([k, , f, hot]) => `<td class="n ${hot ? 'val' : ''}">${fmt(row[k], f || 'int')}</td>`).join('')}</tr>`).join('')}
        </tbody></table></div>` : r.by === 'none' ? '' : empty('No races match those filters.')}`;
    } catch (err) { $('#dd-out').innerHTML = empty(esc(err.message)); }
  };
  form.addEventListener('change', draw);
  draw();
}
function splitLabel(by, key) {
  if (by === 'discipline') return disc(key);
  if (by === 'tier') return TIER_PLAIN[key] || key;
  if (by === 'month') return MONTHS[+key - 1] || key;
  if (by === 'gate') return `Gate pick ${key}`;
  if (by === 'start') return `${ordinal(+key)} on lap one`;
  if (by === 'round') return `Round ${key}`;
  if (by === 'age') return `Age ${key}`;
  if (by === 'kind') { const [k, ...rest] = String(key).split(' '); return rest.join(' ') || KIND[k] || k; }
  return key;
}

function resultsTab(d) {
  const discs = [...new Set(d.results.map((r) => r.discipline))];
  const classes = [...new Set(d.results.map((r) => `${r.discipline}|${r.class}`))];
  return `<div class="controls">
      <label class="fld"><span>Series</span><select id="rf-d">${options(discs.map((x) => ({ value: x, label: disc(x) })), '', 'All')}</select></label>
      <label class="fld"><span>Class</span><select id="rf-c">${options(classes.map((c) => { const [dd, cc] = c.split('|'); return { value: c, label: classLabel(cc, dd) }; }), '', 'All')}</select></label>
      <label class="fld"><span>Races</span><select id="rf-k">${options([{ value: 'scored', label: 'Mains and overalls' }, { value: 'moto', label: 'Single motos' }], 'scored', 'Every race')}</select></label>
      <label class="fld"><span>Finish</span><select id="rf-p">${options([{ value: '1', label: 'Wins' }, { value: '3', label: 'Podiums' }, { value: '10', label: 'Top tens' }], '', 'Any')}</select></label>
    </div><div id="rf-out"></div>`;
}
function wireResults(d) {
  const draw = () => {
    const fd = $('#rf-d').value, fc = $('#rf-c').value, fk = $('#rf-k').value, fp = +$('#rf-p').value || 0;
    const rows = d.results.filter((r) => (!fd || r.discipline === fd) && (!fc || `${r.discipline}|${r.class}` === fc)
      && (!fk || (fk === 'scored' ? r.kind === 'main' || r.kind === 'overall' : r.kind === fk)) && (!fp || (r.pos && r.pos <= fp)));
    const ll = rows.some((r) => r.laps_led !== null), hs = rows.some((r) => r.holeshot !== null), st = rows.some((r) => r.start_pos !== null);
    $('#rf-out').innerHTML = `<p class="note">${n(rows.length)} races.</p><div class="scroll"><table><thead><tr>
      <th>Date</th><th>Event</th><th>Class</th><th>Race</th><th class="n">Finish</th>${st ? '<th class="n">Lap one</th>' : ''}${ll ? '<th class="n">Laps led</th>' : ''}${hs ? '<th>Holeshot</th>' : ''}<th>Bike</th><th class="n">Number</th></tr></thead><tbody>
      ${rows.slice(0, 600).map((r) => `<tr><td class="num">${date(r.date)}</td><td>${eventLink(r.event_id, r.name || r.venue, r)}</td>
        <td>${esc(classLabel(r.class, r.discipline, r.region))}</td><td>${esc(sentence(r.label || KIND[r.kind]))}</td><td class="n">${pos(r.pos, r.status)}</td>
        ${st ? `<td class="n">${n(r.start_pos)}</td>` : ''}${ll ? `<td class="n">${r.laps_led ? n(r.laps_led) : ''}</td>` : ''}${hs ? `<td>${r.holeshot ? 'Yes' : ''}</td>` : ''}
        <td>${esc(r.bike || '')}</td><td class="n">${esc(r.number || '')}</td></tr>`).join('')}</tbody></table></div>
      ${rows.length > 600 ? '<p class="note">Showing the latest 600. Narrow the filters to see more.</p>' : ''}`;
  };
  ['#rf-d', '#rf-c', '#rf-k', '#rf-p'].forEach((s) => $(s).addEventListener('change', draw));
  draw();
}

// Leaning bars in SVG: each bar skews 12 degrees around its own base, like the logo.
const lean = (x, base) => `transform="translate(${x} ${base}) skewX(-12) translate(${-x} ${-base})"`;

// Wins per season, stacked: supercross black, motocross loam.
function winsChart(bySeason) {
  const yrs = {};
  for (const s of bySeason) {
    const y = (yrs[s.season] ||= { SX: 0, MX: 0, other: 0 });
    y[s.discipline === 'SX' || s.discipline === 'MX' ? s.discipline : 'other'] += s.wins || 0;
  }
  const seasons = Object.keys(yrs).map(Number).sort();
  if (seasons.length < 2 || !seasons.some((y) => yrs[y].SX + yrs[y].MX + yrs[y].other)) return '';
  const max = Math.max(1, ...seasons.map((y) => yrs[y].SX + yrs[y].MX + yrs[y].other));
  const W = 900, H = 200, pad = 8, step = (W - pad) / seasons.length, bw = Math.min(30, step - 6), base = H - 24;
  const bars = seasons.map((yr, i) => {
    const s = yrs[yr]; const x = pad + i * step + (step - bw) / 2; let top = base; let out = '';
    for (const [k, c] of [['SX', 'var(--supercross)'], ['MX', 'var(--motocross)'], ['other', 'var(--muted)']]) {
      if (!s[k]) continue; const h = (s[k] / max) * (H - 56); top -= h;
      out += `<rect x="${x}" y="${top}" width="${bw}" height="${h}" fill="${c}" ${lean(x + bw / 2, base)}><title>${yr}: ${s[k]} ${k === 'other' ? 'other' : disc(k).toLowerCase()} wins</title></rect>`;
    }
    const total = s.SX + s.MX + s.other;
    return out + (total ? `<text class="v" x="${x + bw / 2}" y="${top - 6}" text-anchor="middle">${total}</text>` : '')
      + (seasons.length <= 25 || i % 2 === 0 ? `<text x="${x + bw / 2}" y="${H - 4}" text-anchor="middle">${String(yr).slice(-2)}</text>` : '');
  }).join('');
  return `<h3 class="headline">Wins by season</h3><svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Wins by season, ${seasons[0]} to ${seasons.at(-1)}">
    <line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="var(--black)" stroke-width="2"/>${bars}</svg>
    <p class="legend"><span><i class="sw-sx"></i>Supercross</span><span><i class="sw-mx"></i>Motocross</span>${seasons.some((y) => yrs[y].other) ? '<span><i class="sw-other"></i>Other series</span>' : ''}</p>`;
}

// How often they finished in each position.
function finishChart(rows) {
  if (!rows.length) return empty('No finishes on record yet.');
  const by = {};
  for (const r of rows) by[r.pos] = (by[r.pos] || 0) + r.n;
  const maxPos = Math.min(22, Math.max(...Object.keys(by).map(Number)));
  const max = Math.max(...Object.values(by));
  const W = 900, H = 220, step = W / maxPos, bw = step - 10, base = H - 24;
  const bars = Array.from({ length: maxPos }, (_, i) => {
    const p = i + 1, v = by[p] || 0, h = (v / max) * (H - 60), x = i * step + 5;
    return `<rect x="${x}" y="${base - h}" width="${bw}" height="${h}" fill="var(--black)" ${lean(x + bw / 2, base)}><title>${ordinal(p)}: ${v}</title></rect>
      ${v ? `<text class="v" x="${x + bw / 2}" y="${base - h - 6}" text-anchor="middle">${v}</text>` : ''}<text x="${x + bw / 2}" y="${H - 4}" text-anchor="middle">${p}</text>`;
  }).join('');
  return `<h3 class="headline">Finishing positions</h3><svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="How many times they finished in each position">
    <line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="var(--black)" stroke-width="2"/>${bars}</svg>
    <p class="note">Supercross main events and motocross overalls. Positions 1 to ${maxPos}.</p>`;
}

// ---------- Stat finder ----------
// Plain questions → filters. "most laps led in 450 supercross since 2010", "Tomac wins at Anaheim",
// "holeshots by brand in the 2010s", "fewest DNFs 250 motocross 2015".
const ASK_METRICS = [
  [/\blaps? led\b|\bled the most laps\b/, { metric: 'laps_led' }],
  [/\braces led\b/, { metric: 'races_led' }],
  [/\bholeshot wins?\b|\bwins? from the holeshot\b/, { metric: 'holeshot_wins' }],
  [/\bholeshots?\b/, { metric: 'holeshots' }],
  [/\bwire[- ]to[- ]wire\b/, { metric: 'wire_to_wire' }],
  [/\bled lap (1|one)\b/, { metric: 'lap1_leads' }],
  [/\bpoles?\b|\bfastest qualif\w*\b|\bqualifying wins?\b/, { metric: 'wins', session: 'qualifying' }],
  [/\bheat (race )?wins?\b|\bheats?\b/, { metric: 'wins', session: 'heat' }],
  [/\blcq( wins?)?\b|\blast chance\b/, { metric: 'wins', session: 'lcq' }],
  [/\bsemi( wins?)?\b/, { metric: 'wins', session: 'semi' }],
  [/\bmoto wins?\b|\bmotos\b/, { metric: 'wins', session: 'moto' }],
  [/\bcomeback\b|\bfrom the back\b|\bbad start\b|\bfrom 5th\b/, { metric: 'comeback_wins' }],
  [/\bbad gate\b|\bgate (pick )?10\b/, { metric: 'bad_gate_wins' }],
  [/\bgate picks?\b/, { metric: 'avg_gate' }],
  [/\bunder (a|1) second\b|\bclose wins?\b|\bclosest\b/, { metric: 'close_wins' }],
  [/\bblowouts?\b|\bby 10\b/, { metric: 'blowouts' }],
  [/\bwinning margin\b|\bmargin\b/, { metric: 'win_margin' }],
  [/\bfastest laps?\b/, { metric: 'fastest_laps' }],
  [/\bbest lap\b|\bquickest lap\b|\blap times?\b/, { metric: 'best_lap' }],
  [/\bwin (rate|%|percentage)\b|\bwin pct\b/, { metric: 'win_pct' }],
  [/\bpodium (rate|%|percentage)\b/, { metric: 'podium_pct' }],
  [/\baverage finish\b|\bavg finish\b/, { metric: 'avg_finish' }],
  [/\bdnf'?s?\b|\bdid not finish\b/, { metric: 'dnfs' }],
  [/\bpodiums?\b/, { metric: 'podiums' }],
  [/\btop (5|five)s?\b/, { metric: 'top5' }],
  [/\btop (10|ten)s?\b/, { metric: 'top10' }],
  [/\b(second|2nd) places?\b|\bseconds\b/, { metric: 'seconds' }],
  [/\b(third|3rd) places?\b/, { metric: 'thirds' }],
  [/\bfirst[- ]time winners\b/, { metric: 'first_time_winners' }],
  [/\bdifferent winners\b|\bwinners\b/, { metric: 'winners' }],
  [/\btwo[- ]stroke wins\b/, { metric: 'two_stroke_wins' }],
  [/\bfour[- ]stroke wins\b/, { metric: 'four_stroke_wins' }],
  [/\b(different )?tracks won\b|\bwon at the most tracks\b/, { metric: 'venues_won' }],
  [/\bseasons with a win\b/, { metric: 'seasons_won' }],
  [/\bpoints\b/, { metric: 'points' }],
  [/\bstarts\b|\bmost races\b|\braced the most\b/, { metric: 'starts' }],
  [/\bseasons\b/, { metric: 'seasons' }],
  [/\bwins?\b|\bvictor(y|ies)\b|\bwon\b/, { metric: 'wins' }],
];
const ASK_GROUPS = [
  [/\bin (a|one) single race\b|\bin (a|one) race\b|\bsingle race\b/, 'rider_race'],
  [/\bin (a|one) (single )?season\b|\bsingle season\b/, 'rider_season'],
  [/\bat (a|one) (single )?track\b/, 'rider_venue'],
  [/\bon (a|one) brand\b/, 'rider_bike'],
  [/\bby (brand|manufacturer|make)s?\b|\bbrands\b|\bmanufacturers\b/, 'bike'],
  [/\bby (bike|model)s?\b|\bmodels\b/, 'model'],
  [/\bby track\b|\bwhich tracks?\b/, 'venue'],
  [/\bby (season|year)\b|\bwhich (season|year)\b/, 'season'],
  [/\bby decade\b/, 'decade'],
  [/\bby (country|nationality)\b|\bcountries\b/, 'country'],
  [/\bby state\b/, 'state'],
  [/\bby (race )?number\b|\bnumbers\b/, 'number'],
  [/\bby team\b|\bteams\b/, 'team'],
  [/\btwo[- ]strokes? (vs|versus|against) four[- ]strokes?\b|\bby engine\b/, 'stroke'],
];
const STOP = new Set('most the in of a an by with who has have had ever all time alltime career rider riders race races class show me what which list are is was for on at from to and since after before during between than more less least fewest best worst top highest lowest number many how much did do does any every one single season seasons year years era'.split(' '));
const DEMONYM = { american: 'USA', americans: 'USA', australian: 'Australia', australians: 'Australia', french: 'France', canadian: 'Canada', japanese: 'Japan', british: 'United Kingdom', english: 'United Kingdom', german: 'Germany', dutch: 'Netherlands', swedish: 'Sweden', belgian: 'Belgium', italian: 'Italy', kiwi: 'New Zealand', 'south african': 'South Africa' };

async function parseQuestion(raw, m) {
  let t = ` ${raw.toLowerCase().replace(/[’']/g, "'").replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ')} `;
  const p = {};
  const take = (re) => { const hit = t.match(re); if (hit) t = t.replace(new RegExp(re.source, 'g'), ' '); return hit; };
  // classes written together: 450sx, 250mx, 250sx east
  let c;
  if ((c = take(/\b(450|250|125|500)\s?(sx|mx)\b/))) { p.discipline = c[2].toUpperCase(); if (c[1] === '450') p.tier = 'premier'; else if (c[1] === '250') p.tier = 'lites'; else p.class = c[1]; }
  if (take(/\bsupermotocross\b|\bsmx\b|\bplayoffs?\b/)) p.discipline = 'SMX';
  else if (take(/\bsupercross\b|\bsx\b|\bindoors?\b|\bstadium\b/)) p.discipline = 'SX';
  else if (take(/\bmotocross\b|\bmx\b|\boutdoors?\b|\bnationals?\b|\bpro motocross\b/)) p.discipline = 'MX';
  else if (take(/\bwomen'?s?\b|\bwmx\b/)) p.discipline = 'WMX';
  if (!p.tier && !p.class) {
    if (take(/\b450s?\b|\bpremier\b|\bopen class\b/)) p.tier = 'premier';
    else if (take(/\b250s?\b|\blites\b/)) p.tier = 'lites';
    else if ((c = take(/\b(125|500)s?\b/))) p.class = c[1];
  }
  if ((c = take(/\b(east|west)\b/))) p.region = c[1][0].toUpperCase() + c[1].slice(1);
  // years
  const yr = (y) => (y.length === 2 ? (Number(y) > 50 ? 1900 : 2000) + Number(y) : Number(y));
  if ((c = take(/\b(?:from |between )?((?:19|20)\d\d)\s?(?:-|–|to|and|through)\s?((?:19|20)?\d\d)\b/))) { p.from = yr(c[1]); p.to = c[2].length === 2 ? Math.floor(p.from / 100) * 100 + Number(c[2]) : yr(c[2]); }
  else if ((c = take(/\b(?:the )?((?:19|20)?\d0)'?s\b/))) { const d = yr(c[1].length === 2 ? c[1] : c[1]); p.from = d; p.to = d + 9; }
  else if ((c = take(/\b(?:since|after) ((?:19|20)\d\d)\b/))) p.from = Number(c[1]) + (/after/.test(c[0]) ? 1 : 0);
  else if ((c = take(/\bbefore ((?:19|20)\d\d)\b/))) p.to = Number(c[1]) - 1;
  else if ((c = take(/\b(?:in )?((?:19|20)\d\d)\b/))) { p.from = Number(c[1]); p.to = Number(c[1]); }
  else if (take(/\bthis (year|season)\b/)) { p.from = m.last_season; p.to = m.last_season; }
  else if (take(/\blast (year|season)\b/)) { p.from = m.last_season - 1; p.to = m.last_season - 1; }
  // order
  if (take(/\b(fewest|least|lowest|worst|slowest)\b/)) p.order = 'asc';
  // grouping, then the stat
  for (const [re, g] of ASK_GROUPS) if (take(re)) { p.group = g; break; }
  for (const [re, v] of ASK_METRICS) if (take(re)) { Object.assign(p, v); break; }
  if (/\bnon[- ]american|\bforeign|\boutside the us\b/.test(raw.toLowerCase()) && !p.group) p.group = 'country';
  // engine, brand, country, track
  if (take(/\btwo[- ]strokes?\b|\b2[- ]strokes?\b/)) p.stroke = '2';
  else if (take(/\bfour[- ]strokes?\b|\b4[- ]strokes?\b/)) p.stroke = '4';
  for (const b of m.bikes.map((x) => x.value)) {
    const re = new RegExp(`\\b${b.toLowerCase().replace(/[-\s]/g, '[- ]?')}s?\\b`);
    if (re.test(t)) { if (p.group !== 'bike') p.bike = b; t = t.replace(re, ' '); break; }
  }
  for (const [w, country] of Object.entries(DEMONYM)) if (take(new RegExp(`\\b${w}\\b`))) { p.country = country; break; }
  for (const co of m.countries.map((x) => x.value)) if (co.length > 3 && take(new RegExp(`\\b(from )?${co.toLowerCase()}\\b`))) { p.country = co; break; }
  if ((c = take(/\b(?:at|in) ([a-z][a-z .'-]{2,30}?)(?= by | in | since | before | after | during |$| (?:19|20)\d\d)/))) {
    const place = c[1].trim();
    if (place && !STOP.has(place)) p.place = place;
  }
  if ((c = take(/#\s?(\d{1,3})\b|\bnumber (\d{1,3})\b/))) p.number = c[1] || c[2];
  // whatever is left may be a rider's name
  const rest = t.split(' ').filter((w) => w.length > 1 && !STOP.has(w)).join(' ');
  if (rest.length >= 3) {
    const hits = await api('search', { q: rest }).catch(() => []);
    const words = rest.split(' ');
    const hit = hits.find((h) => words.every((w) => h.name.toLowerCase().includes(w)));
    if (hit) { p.rider = hit.slug; p._riderName = hit.name; }
    else if (!p.place && words.length <= 3) p.place = rest; // "most wins Daytona"
  }
  if (!p.metric) p.metric = 'wins';
  return p;
}

// The common stats, shown first in the Stat box.
const POPULAR = ['wins', 'podiums', 'top5', 'starts', 'laps_led', 'holeshots', 'win_pct', 'avg_finish', 'fastest_laps', 'comeback_wins', 'close_wins', 'dnfs'];

async function finder(params) {
  const m = await meta();
  const q = Object.fromEntries(params);
  if (q.ask && !q.metric) {
    const p = await parseQuestion(q.ask, m);
    delete p._riderName;
    history.replaceState(null, '', `/finder?${new URLSearchParams({ ...p, ask: q.ask })}`);
    return render();
  }
  const metric = q.metric || 'wins';
  setMeta('Stat finder', 'Ask a question about motocross and supercross results and get the answer: wins, podiums, laps led, holeshots and more.');
  const more = Object.entries(m.metrics).filter(([k]) => !POPULAR.includes(k));
  const groups = {};
  for (const [k, v] of more) (groups[v.group] ||= []).push([k, v]);
  const opt = ([k, v]) => `<option value="${k}" ${k === metric ? 'selected' : ''} ${v.available ? '' : 'disabled'}>${esc(v.label)}${v.available ? '' : ' (no data yet)'}</option>`;
  const decades = [...new Set(m.seasons.map((y) => Math.floor(y / 10) * 10))].sort((a, b) => b - a);
  const yearsVal = q.from && q.to ? (q.from === q.to ? `y${q.from}` : Number(q.to) - Number(q.from) === 9 && Number(q.from) % 10 === 0 ? `d${q.from}` : 'custom') : q.from || q.to ? 'custom' : '';
  const inp = (name, label, ph, mode) => `<label class="fld"><span>${esc(label)}</span><input name="${name}" value="${esc(q[name] || '')}" placeholder="${esc(ph)}" ${mode ? `inputmode="${mode}"` : ''}></label>`;
  const sel = (name, list, [label, all]) => `<label class="fld"><span>${esc(label)}</span><select name="${name}">${options(list, q[name], all)}</select></label>`;
  const advanced = ['group', 'session', 'place', 'venue', 'bike', 'model', 'stroke', 'country', 'number', 'round', 'start_min', 'start_max', 'gate_min', 'gate_max', 'weather', 'temp_max', 'age_min', 'age_max', 'holeshot', 'rider', 'min', 'order', 'region', 'class', 'series']
    .some((k) => q[k] && !(k === 'group' && q[k] === 'rider') && !(k === 'session' && q[k] === 'scored'));

  app.innerHTML = `<div class="wrap page">
    ${pageHead('Stat finder', 'Ask a question, or pick a stat below.')}
    <form class="ask" id="ask" role="search">
      <label class="skip" for="ask-q">Ask a question</label>
      <input id="ask-q" name="ask" type="search" value="${esc(q.ask || '')}" placeholder="e.g. most laps led in 450 supercross since 2010" autocomplete="off">
      <button class="button" type="submit">Answer</button>
    </form>
    <p class="ask-eg">Try: <a href="#" data-ask="Tomac wins at Anaheim">Tomac wins at Anaheim</a>, <a href="#" data-ask="holeshots by brand in the 2010s">holeshots by brand in the 2010s</a>, <a href="#" data-ask="most 250 motocross wins in a season">most 250 motocross wins in a season</a>.</p>
    <form class="finder simple" id="ff">
      <div class="finder-row">
        <label class="fld wide"><span>Stat</span><select name="metric">
          <optgroup label="Common">${POPULAR.filter((k) => m.metrics[k]).map((k) => opt([k, m.metrics[k]])).join('')}</optgroup>
          ${Object.entries(groups).map(([g, list]) => `<optgroup label="${esc(g)}">${list.map(opt).join('')}</optgroup>`).join('')}
        </select></label>
        ${sel('discipline', m.disciplines.map((d) => ({ value: d.value, label: disc(d.value) })), ['Series', 'All series'])}
        ${sel('tier', [{ value: 'premier', label: '450 class' }, { value: 'lites', label: '250 class' }], ['Class', 'Both classes'])}
        <label class="fld"><span>Years</span><select name="years">
          <option value="">All time</option>
          ${decades.map((d) => `<option value="d${d}" ${yearsVal === `d${d}` ? 'selected' : ''}>The ${d}s</option>`).join('')}
          ${m.seasons.map((y) => `<option value="y${y}" ${yearsVal === `y${y}` ? 'selected' : ''}>${y}</option>`).join('')}
          ${yearsVal === 'custom' ? `<option value="custom" selected>${esc(`${q.from || m.first_season}–${q.to || m.last_season}`)}</option>` : ''}
        </select></label>
      </div>
      <details ${advanced ? 'open' : ''}>
        <summary>More options</summary>
        <div class="finder-row">
          <label class="fld"><span>Rank</span><select name="group">${Object.entries(m.groups).map(([k, l]) => `<option value="${k}" ${k === (q.group || 'rider') ? 'selected' : ''}>${esc(k === 'rider' ? 'Riders' : l)}</option>`).join('')}</select></label>
          <label class="fld"><span>Races</span><select name="session">${Object.entries(m.sessions).map(([k, l]) => `<option value="${k}" ${k === (q.session || 'scored') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
          ${sel('from', m.seasons.map(String), ['From', 'First season'])}
          ${sel('to', m.seasons.map(String), ['To', 'Latest'])}
          ${inp('place', 'Track or city', 'e.g. Anaheim')}
          ${inp('rider', 'Rider', 'e.g. eli-tomac')}
          ${sel('bike', m.bikes.map((b) => b.value), ['Brand', 'Any'])}
          ${sel('country', m.countries.map((c) => c.value), ['Rider country', 'Any'])}
          ${sel('region', [{ value: 'East', label: 'East' }, { value: 'West', label: 'West' }, { value: 'Showdown', label: 'East/West Showdown' }], ['250SX region', 'Any'])}
          ${sel('class', m.classes.map((c) => ({ value: c.value, label: /^\d+$/.test(c.value) ? `${c.value}cc` : c.value })), ['Engine size', 'Any'])}
          ${sel('stroke', [{ value: '2', label: 'Two-strokes' }, { value: '4', label: 'Four-strokes' }], ['Engine', 'Either'])}
          ${sel('model', (m.models || []).map((c) => c.value), ['Bike model', 'Any'])}
          ${inp('number', 'Race number', 'e.g. 4')}
          ${inp('round', 'Round', 'e.g. 1', 'numeric')}
          ${inp('start_max', 'Lap-one position, at most', 'e.g. 3', 'numeric')}
          ${inp('start_min', 'Lap-one position, at least', 'e.g. 10', 'numeric')}
          ${inp('gate_max', 'Gate pick, at most', 'e.g. 5', 'numeric')}
          ${inp('gate_min', 'Gate pick, at least', 'e.g. 15', 'numeric')}
          <label class="fld"><span>Holeshot</span><select name="holeshot">${options([{ value: '1', label: 'Took the holeshot' }, { value: '0', label: 'Did not' }], q.holeshot, 'Either')}</select></label>
          ${inp('weather', 'Weather mentions', 'e.g. rain')}
          ${inp('temp_max', 'Temperature °F, at most', 'e.g. 45', 'numeric')}
          ${inp('min', 'Minimum starts', String(m.metrics[metric]?.minStarts || 1), 'numeric')}
          <label class="fld"><span>Order</span><select name="order">${options([{ value: 'desc', label: 'Highest first' }, { value: 'asc', label: 'Lowest first' }], q.order, 'Best first')}</select></label>
        </div>
        <div class="buttons"><button class="button" type="submit">Update</button><a class="button quiet" href="/finder" data-link>Start over</a></div>
      </details>
    </form>
    <section id="fout" aria-live="polite"><p class="loading">Loading…</p></section></div>`;

  // The question box fills in the filters.
  const ask = async (text) => {
    if (!text.trim()) return;
    $('#fout').innerHTML = '<p class="loading">Working it out…</p>';
    const p = await parseQuestion(text, m);
    delete p._riderName;
    go(`/finder?${new URLSearchParams({ ...p, ask: text.trim() })}`);
  };
  $('#ask').addEventListener('submit', (e) => { e.preventDefault(); ask($('#ask-q').value); });
  app.querySelectorAll('[data-ask]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); $('#ask-q').value = a.dataset.ask; ask(a.dataset.ask); }));
  // The boxes update the answer as soon as they change.
  const submit = () => {
    const fd = new URLSearchParams(new FormData($('#ff')));
    const years = fd.get('years'); fd.delete('years');
    if (years && years[0] === 'd') { fd.set('from', years.slice(1)); fd.set('to', String(Number(years.slice(1)) + 9)); }
    else if (years && years[0] === 'y') { fd.set('from', years.slice(1)); fd.set('to', years.slice(1)); }
    for (const [k, v] of [...fd]) if (!v || (k === 'group' && v === 'rider') || (k === 'session' && v === 'scored')) fd.delete(k);
    go(`/finder?${fd}`);
  };
  $('#ff').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  $('#ff').addEventListener('change', (e) => {
    if (e.target.name === 'years') { const f = $('#ff'); f.from.value = ''; f.to.value = ''; }
    if (e.target.name === 'from' || e.target.name === 'to') $('#ff').years.value = e.target.value ? 'custom' : '';
    if (e.target.tagName === 'SELECT') submit();
  });

  if (!m.results) { $('#fout').innerHTML = noData(); return; }
  try {
    const d = await api('stats', { ...q, ask: undefined, limit: 50 });
    const isRider = ['rider', 'rider_season', 'rider_venue', 'rider_bike', 'rider_race'].includes(q.group || 'rider');
    const years = q.from || q.to ? (q.from === q.to ? q.from : `${q.from || m.first_season}–${q.to || m.last_season}`) : `${m.first_season}–${m.last_season}`;
    // Say in words what was counted, so the answer can be checked.
    const scope = [
      q.discipline ? disc(q.discipline) : 'All series',
      q.tier ? TIER_PLAIN[q.tier] : q.class ? `${q.class}cc` : null,
      q.region ? (q.region === 'Showdown' ? 'East/West Showdown' : q.region) : null,
      q.session && q.session !== 'scored' ? m.sessions[q.session] : null,
      q.place ? `at ${q.place}` : null, q.bike ? q.bike : null, q.country ? `riders from ${q.country}` : null,
      q.rider ? `rider: ${q.rider.replace(/-/g, ' ')}` : null, years,
    ].filter(Boolean).join(' · ');
    const top = d.rows[0];
    $('#fout').innerHTML = `
      <div class="sub-h"><h2 class="headline">${esc(d.metric.label)}${(q.group || 'rider') === 'rider' ? '' : `, by ${esc(d.group.toLowerCase())}`}</h2></div>
      <p class="scope">${esc(scope)}${d.min > 1 ? ` · at least ${d.min} starts` : ''}</p>
      ${top ? `<p class="answer"><span class="number">${fmt(top.value, d.metric.fmt)}</span> <span>${isRider ? riderLink(top.label, top.slug) : top.event_id ? eventLink(top.event_id, top.label) : esc(top.label)}${top.sub ? ` <span class="muted">${esc(top.sub)}</span>` : ''}</span></p>` : ''}
      ${d.rows.length ? `<div class="scroll" tabindex="0" role="region" aria-label="Results"><table><thead><tr><th class="rank">#</th><th>${esc(d.group)}</th><th></th><th class="n">${esc(d.metric.label)}</th><th class="n">Starts</th><th class="n">Wins</th><th class="n">Years</th></tr></thead><tbody>
      ${d.rows.map((r, i) => `<tr><td class="rank">${i + 1}</td>
        <td class="${i === 0 ? 'winner' : ''}">${isRider ? riderLink(r.label, r.slug) : r.event_id ? eventLink(r.event_id, r.label) : esc(r.label)}</td>
        <td>${r.event_id && isRider ? eventLink(r.event_id, r.sub) : esc(r.sub ?? '')}</td>
        <td class="n val">${fmt(r.value, d.metric.fmt)}</td><td class="n">${n(r.starts)}</td><td class="n">${n(r.wins)}</td>
        <td class="n">${r.first === r.last ? r.first : `${r.first}–${r.last}`}</td></tr>`).join('')}</tbody></table></div>`
        : empty('Nothing matches. Try fewer filters, or ask the question a different way.')}`;
  } catch (err) { $('#fout').innerHTML = empty(esc(err.message)); }
}

// ---------- records ----------
async function recordsPage(params) {
  const m = await meta();
  const q = Object.fromEntries(params);
  setMeta('Records', 'Streaks, droughts, the youngest and oldest winners, the closest finishes and the strangest records in motocross and supercross.');
  const seg = (name, list) => `<div class="seg" role="group" aria-label="${name === 'discipline' ? 'Series' : 'Class'}" data-name="${name}">${list.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${(q[name] || '') === v}">${esc(l)}</button>`).join('')}</div>`;
  app.innerHTML = `<div class="wrap page">
    ${pageHead('Records and oddities', 'Streaks, droughts, the youngest and oldest, the nearly men and the one-hit wonders.')}
    <form class="controls" id="rf">
      ${seg('discipline', [['', 'All series'], ...m.disciplines.map((d) => [d.value, disc(d.value)])])}
      ${seg('tier', [['', 'All classes'], ...Object.entries(TIER_PLAIN)])}
      <label class="fld"><span>Races</span><select name="session">${Object.entries(m.sessions).filter(([k]) => ['scored', 'moto', 'heat', 'lcq'].includes(k)).map(([k, l]) => `<option value="${k}" ${k === (q.session || 'scored') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    </form>
    <div id="rout" aria-live="polite"><p class="loading">Loading…</p></div></div>`;
  const update = (name, v) => { const p = new URLSearchParams(params); v ? p.set(name, v) : p.delete(name); go(`/records${p.toString() ? `?${p}` : ''}`); };
  $('#rf').addEventListener('click', (e) => { const b = e.target.closest('.seg button'); if (b) update(b.parentElement.dataset.name, b.dataset.v); });
  $('#rf').addEventListener('change', (e) => update('session', e.target.value === 'scored' ? '' : e.target.value));
  if (!m.results) { $('#rout').innerHTML = noData(); return; }
  const list = await api('records', q);
  $('#rout').innerHTML = list.length ? `<div class="cols">${list.map((rec) => `
    <section class="section">
      <h2 class="headline">${esc(rec.title)}</h2>${rec.note ? `<p class="note">${esc(rec.note)}</p>` : ''}
      <div class="scroll"><table><tbody>${rec.rows.slice(0, 10).map((r, i) => `<tr><td class="rank">${i + 1}</td>
        <td class="${i === 0 ? 'winner' : ''}">${r.slug ? riderLink(r.label, r.slug) : esc(r.label)}<div class="small muted">${r.event_id ? eventLink(r.event_id, r.sub) : esc(r.sub ?? '')}${r.start ? ` · ${date(r.start)} to ${date(r.finish)}` : ''}</div></td>
        <td class="n val">${big(fmt(r.value, rec.fmt))}</td></tr>`).join('')}</tbody></table></div></section>`).join('')}</div>` : empty('No records for that combination.');
}

// ---------- series, results and seasons ----------
async function seasonList(dv) {
  const r = await api('stats', { metric: 'races', group: 'season', discipline: dv, limit: 200, order: 'desc' });
  return r.rows.map((x) => Number(x.label)).sort((a, b) => b - a);
}
const yearGrid = (dv, years) => `<nav class="year-grid ${dv === 'MX' ? 'mx' : ''}" aria-label="${esc(disc(dv))} seasons">${years.map((y) => `<a href="${seasonHref(dv, y)}" data-link>${y}</a>`).join('')}</nav>`;

async function seriesPage(dv) {
  const m = await meta();
  const name = DISC_LONG[dv];
  setMeta(`${name} results and standings`, `Every ${name} season: round by round winners, final standings and what happened each year.`);
  const info = m.disciplines.find((d) => d.value === dv);
  app.innerHTML = `<div class="wrap page">
    ${pageHead(esc(name), info ? `${n(info.n)} events from ${info.first} to ${info.last}. Pick a season for every round, the winners in each class and the final standings.` : '')}
    ${info ? `<div class="buttons"><a class="button" href="${seasonHref(dv, info.last)}" data-link>See the ${info.last} season</a></div>` : noData()}
    <div id="sp"></div></div>`;
  if (!info) return;
  const tiers = dv === 'SX' || dv === 'MX' || dv === 'SMX' ? ['premier', 'lites'] : ['women'];
  const [years, ...leaders] = await Promise.all([seasonList(dv), ...tiers.map((t) => api('stats', { metric: 'wins', discipline: dv, tier: t, limit: 10 }))]);
  $('#sp').innerHTML = `
    <section class="section"><h2 class="headline">Seasons</h2>${yearGrid(dv, years)}</section>
    <div class="cols section">${tiers.map((t, i) => `<section>
      <h2 class="headline">Most ${esc(tierLabel(t, dv))} wins</h2>
      ${leaders[i].rows.length ? barList(leaders[i].rows, { label: (r) => r.label, value: (r) => r.value, href: (r) => riderHref(r.slug), cls: dv === 'MX' ? 'mx' : '' }) : empty('No wins recorded yet.')}
      <p class="note">${dv === 'MX' ? 'Overall wins' : 'Main event wins'}, ${info.first}–${info.last}. <a href="${esc(finderHref({ metric: 'wins', discipline: dv, tier: t }))}" data-link>See the full list</a>.</p></section>`).join('')}</div>`;
  sizeBars();
}

async function resultsPage(params) {
  const m = await meta();
  setMeta('Results', 'Every supercross, motocross and SuperMotocross season and round, with winners and final standings.');
  const q = Object.fromEntries(params);
  app.innerHTML = `<div class="wrap page">
    ${pageHead('Results', 'Find any event by series, season or track, or jump straight to a season.')}
    <form class="finder" id="ef">
      <div class="finder-row">
        <label class="fld"><span>Series</span><select name="discipline">${options(m.disciplines.map((d) => ({ value: d.value, label: DISC_LONG[d.value] })), q.discipline, 'All series')}</select></label>
        <label class="fld"><span>Season</span><select name="season">${options(m.seasons.map(String), q.season, 'Any season')}</select></label>
        <label class="fld wide"><span>Track or city</span><input name="venue" value="${esc(q.venue || '')}" placeholder="e.g. Anaheim, Red Bud, Daytona"></label>
        <div class="buttons"><button class="button" type="submit">Find events</button></div>
      </div>
    </form>
    <div id="eout" aria-live="polite"></div>
    <div id="years"></div></div>`;
  $('#ef').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new URLSearchParams(new FormData(e.target));
    for (const [k, v] of [...fd]) if (!v) fd.delete(k);
    go(`/results${fd.toString() ? `?${fd}` : ''}`);
  });
  $('#ef').addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') $('#ef').requestSubmit(); });
  if (!m.results) { $('#eout').innerHTML = noData(); return; }
  if (q.discipline || q.season || q.venue) {
    $('#eout').innerHTML = '<p class="loading">Loading…</p>';
    try {
      const rows = await api('events', q);
      $('#eout').innerHTML = rows.length ? `<p class="note">${n(rows.length)} events${rows.length === 300 ? ' (the latest 300)' : ''}.</p>${eventsTable(rows)}` : empty('No events match that search.');
    } catch (err) { $('#eout').innerHTML = empty(esc(err.message)); }
  }
  const years = await Promise.all(m.disciplines.map((d) => seasonList(d.value).then((y) => [d.value, y])));
  $('#years').innerHTML = years.map(([dv, ys]) => `<section class="section"><div class="sub-h"><h2 class="headline">${esc(DISC_LONG[dv])}</h2><span class="aside">${ys.length} seasons</span></div>${yearGrid(dv, ys)}</section>`).join('');
}
const eventsTable = (rows, showSeason = true) => `<div class="scroll" tabindex="0" role="region" aria-label="Events"><table><thead><tr><th>Date</th>${showSeason ? '<th>Series</th>' : '<th class="n">Round</th>'}<th>Event</th><th>Winners</th></tr></thead><tbody>
  ${rows.map((e) => `<tr><td class="num">${date(e.date)}</td>${showSeason ? `<td>${esc(disc(e.discipline))}${e.round ? `, round ${e.round}` : ''}</td>` : `<td class="n">${e.round ?? ''}</td>`}
    <td>${eventLink(e.id, e.name || e.venue, e)}<div class="small muted">${esc([e.venue !== e.name && e.venue, e.city, e.state].filter(Boolean).join(', '))}${e.conditions ? `. ${esc(e.conditions)}` : ''}</div></td>
    <td>${winnersList(e.winners, e.discipline)}</td></tr>`).join('')}
  </tbody></table></div>`;
function winnersList(str, d) {
  return (str || '').split('|').filter(Boolean).map((w) => { const [c, nm, sl] = w.split('~'); const [cc, ...reg] = c.split(' '); return `<div><span class="muted">${esc(classLabel(cc, d, reg.join(' ')))}</span> ${riderLink(nm, sl)}</div>`; }).join('') || '—';
}

async function seasonPage(dv, year) {
  loading();
  const [, d] = await Promise.all([meta(), api('season', { discipline: dv, season: year })]);
  const name = DISC_LONG[dv] || dv;
  setMeta(`${year} ${name} results and standings`, `Every round of the ${year} ${name} season, the winners in each class, final standings and the story of the year.`);
  const champs = {};
  for (const s of d.standings) (champs[classLabel(s.class, dv, s.region)] ||= []).push(s);
  const leaders = {};
  for (const l of d.leaders) (leaders[classLabel(l.class, dv, l.region)] ||= []).push(l);
  const ll = META.metrics.laps_led.available, hs = META.metrics.holeshots.available;
  const events = d.events.map((e) => ({ ...e, season: year, discipline: dv }));
  // Once the last round is in the past, the standings leader is the champion.
  const done = !events.length || events.at(-1).date < new Date().toISOString().slice(0, 10);
  app.innerHTML = `<div class="wrap page">
    ${pageHead(`${year} ${esc(name)}`, `${d.events.length} rounds${d.events.length ? `, ${date(d.events[0].date)} to ${date(d.events.at(-1).date)}` : ''}.`, `<a href="/${DISC_PATH[dv]}" data-link>${esc(name)}</a>`)}
    <div class="buttons"><a class="button quiet" href="${seasonHref(dv, year - 1)}" data-link>${year - 1}</a><a class="button quiet" href="${seasonHref(dv, year + 1)}" data-link>${year + 1}</a>
      <a class="button" href="${esc(finderHref({ discipline: dv, from: year, to: year, metric: 'wins' }))}" data-link>Every stat for ${year}</a></div>
    ${d.story.length ? `<section class="section"><div class="sub-h"><h2 class="headline">The ${year} season</h2>${d.source ? `<a class="aside" href="${esc(d.source)}" rel="noopener">Read Racer X's season story</a>` : ''}</div>
      ${d.story.map((st) => `<div class="story-block"><h3 class="headline">${esc(className(st, dv))}</h3><p>${storyText(st)}</p></div>`).join('')}</section>` : ''}
    <section class="section"><h2 class="headline">Rounds</h2>${events.length ? eventsTable(events, false) : empty('No results for this season yet.')}</section>
    ${Object.keys(champs).length ? `<section class="section"><h2 class="headline">Final standings</h2><div class="cols">
      ${Object.entries(champs).map(([k, rows]) => `<div class="topic pts"><h3 class="headline">${esc(k)}</h3><div class="scroll"><table><thead><tr><th class="rank">Pos</th><th>Rider</th><th class="n">Points</th></tr></thead><tbody>
        ${rows.slice(0, 20).map((s) => `<tr><td class="rank">${s.pos}</td><td class="${s.pos === 1 ? 'winner' : ''}">${riderLink(s.name, s.slug)} ${s.pos === 1 ? `<span class="tag points">${done ? 'Champion' : 'Points leader'}</span>` : `<span class="muted small">${esc(s.country || '')}</span>`}</td><td class="n val">${n(s.points)}</td></tr>`).join('')}</tbody></table></div></div>`).join('')}
    </div></section>` : ''}
    ${Object.keys(leaders).length ? `<section class="section"><h2 class="headline">Wins and podiums</h2><div class="cols">
      ${Object.entries(leaders).map(([c, rows]) => `<div class="topic ${dv === 'MX' ? 'mx' : ''}"><h3 class="headline">${esc(c)}</h3><div class="scroll"><table><thead><tr><th>Rider</th><th class="n">Wins</th><th class="n">Podiums</th>${ll ? '<th class="n">Laps led</th>' : ''}${hs ? '<th class="n">Holeshots</th>' : ''}</tr></thead><tbody>
        ${rows.map((l, i) => `<tr><td class="${i === 0 ? 'winner' : ''}">${riderLink(l.name, l.slug)}</td><td class="n val">${n(l.wins)}</td><td class="n">${n(l.podiums)}</td>${ll ? `<td class="n">${n(l.laps_led)}</td>` : ''}${hs ? `<td class="n">${n(l.holeshots)}</td>` : ''}</tr>`).join('')}</tbody></table></div></div>`).join('')}
    </div></section>` : ''}</div>`;
}

// ---------- written season recap, built only from the results ----------
function className(st, dv) {
  const base = classLabel(st.class, dv, st.region);
  return st.tier === 'middle' ? `${base} (500cc era)` : base;
}
const R = (x) => (x ? riderLink(x.name, x.slug) : '');
const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
const listAnd = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
function storyText(st) {
  const out = [];
  const c = st.champion;
  if (c) {
    let line = `${R(c)} ${st.defended ? 'defended the title' : 'won the championship'}`;
    if (c.bikes) line += ` on a ${esc(c.bikes.split(',')[0])}`;
    if (st.margin !== null && st.runner_up) {
      line += st.margin === 0 ? `, level on points with ${R(st.runner_up)} and taking it on the tiebreaker`
        : st.margin <= 5 ? `, edging ${R(st.runner_up)} by just ${plural(st.margin, 'point')}`
        : st.margin >= 50 ? `, a runaway ${st.margin} points clear of ${R(st.runner_up)}`
        : ` by ${plural(st.margin, 'point')} over ${R(st.runner_up)}`;
    }
    line += '.';
    if (c.starts) line += ` ${c.wins ? `${plural(c.wins, 'win')} and ${plural(c.podiums, 'podium')}` : `Not a single win, but ${plural(c.podiums, 'podium')}`} from ${c.starts} starts.`;
    if (!st.defended && st.previous && st.previous.slug !== c.slug) line += ` The year before, the champion was ${R(st.previous)}.`;
    out.push(line);
  }
  if (st.most_wins && (!c || st.most_wins.slug !== c.slug) && st.most_wins.wins) {
    out.push(`${R(st.most_wins)} won the most races (${st.most_wins.wins}) but ${c ? 'not the title' : 'no final standings were recorded'}.`);
  }
  if (st.races === 1 && st.most_wins && !c) return `${R(st.most_wins)} won the only race.`;
  if (st.races) {
    const share = st.most_wins ? st.most_wins.wins / st.races : 0;
    out.push(st.winners === 1 ? `One rider won all ${st.races} races.`
      : share >= 0.6 ? `A season of domination: ${st.winners} different winners in ${st.races} races, and ${R(st.most_wins)} took ${st.most_wins.wins} of them.`
      : st.winners >= 7 ? `Wide open: ${st.winners} different winners in ${st.races} races.`
      : `${st.winners} different winners in ${st.races} races.`);
  }
  if (st.streak && st.streak.n >= 3) out.push(`${R(st.streak)} strung together ${st.streak.n} straight wins, from ${esc(st.streak.from)} to ${esc(st.streak.to)}.`);
  if (st.first_time.length) out.push(`First career win${st.first_time.length > 1 ? 's' : ''} in the class: ${listAnd(st.first_time.map((f) => `${R(f)} (${date(f.date)})`))}.`);
  if (st.brand) {
    const total = st.brands.reduce((s2, b) => s2 + b.wins, 0);
    out.push(st.brands.length === 1 ? `Every win went to ${esc(st.brand.bike)}.` : `${esc(st.brand.bike)} won ${st.brand.wins} of ${total}${st.brands.length > 2 ? `, with ${st.brands.length} brands reaching the top step` : ''}.`);
  }
  if (st.showdown) out.push(`${R(st.showdown)} won the East/West Showdown${st.showdown.event ? ` at ${esc(st.showdown.event)}` : ''}.`);
  if (st.laps_led) out.push(`${R(st.laps_led)} led the most laps (${st.laps_led.laps}).`);
  if (st.holeshots) out.push(`Most holeshots: ${R(st.holeshots)} (${st.holeshots.n}).`);
  return out.join(' ');
}

async function eventPage(id) {
  loading();
  const [, d] = await Promise.all([meta(), api(`event/${id}`)]);
  const e = d.event;
  const name = DISC_LONG[e.discipline] || e.discipline;
  setMeta(`${e.season} ${e.name || e.venue} ${name} results`, `Full results from ${e.name || e.venue}, ${e.season} ${name}: every class, heat and main.`);
  const classes = [...new Set(d.races.map((r) => classLabel(r.class, e.discipline, r.region)))];
  const scored = (r) => r.kind === 'main' || r.kind === 'overall';
  app.innerHTML = `<div class="wrap page">
    ${pageHead(esc(e.name || e.venue), `${esc([e.venue !== e.name && e.venue, e.city, e.state, e.country].filter(Boolean).join(', '))}. ${date(e.date)}.${e.conditions ? ` ${esc(e.conditions)}.` : ''}`,
      `<a href="${seasonHref(e.discipline, e.season)}" data-link>${e.season} ${esc(name)}</a>${e.round ? `, round ${e.round}` : ''}`)}
    ${classes.length ? classes.map((c) => {
      const races = d.races.filter((r) => classLabel(r.class, e.discipline, r.region) === c);
      const main = races.filter(scored), rest = races.filter((r) => !scored(r));
      return `<section class="section"><h2 class="headline">${esc(c)}</h2>${main.map((r) => raceTable(r, e)).join('')}
        ${rest.length ? `<div class="cols">${rest.map((r) => raceTable(r, e)).join('')}</div>` : ''}</section>`;
    }).join('') : empty('No results for this round yet.')}</div>`;
}
// "Main Event" → "Main event"; all-caps words such as LCQ stay as they are.
const sentence = (t) => String(t || '').split(' ').map((w, i) => (i && /^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w)).join(' ');
function raceTable(r, e) {
  const has = (k) => r.results.some((x) => x[k] !== null && x[k] !== undefined);
  const cols = [['gate', 'Gate pick'], ['start_pos', 'Lap one'], ['laps_led', 'Laps led'], ['best_lap_ms', 'Best lap'], ['gap', 'Gap'], ['points', 'Points']].filter(([k]) => has(k));
  const label = sentence(r.label || KIND[r.kind]);
  return `<div class="race"><div class="sub-h"><h3 class="headline">${esc(label)}</h3>${r.laps ? `<span class="aside">${r.laps} laps</span>` : ''}</div>
    <div class="scroll" tabindex="0" role="region" aria-label="${esc(`${classLabel(r.class, e.discipline, r.region)} ${label}`)}"><table>
    <thead><tr><th class="n">Pos</th><th>Rider</th><th>Bike</th>${cols.map(([, l]) => `<th class="n">${l}</th>`).join('')}</tr></thead><tbody>
    ${r.results.map((x) => `<tr><td class="n">${pos(x.pos, x.status)}</td>
      <td class="${x.pos === 1 ? 'winner' : ''}">${x.number ? `<span class="muted">#${esc(x.number)}</span> ` : ''}${riderLink(x.name, x.slug)}${x.holeshot ? ' <span class="tag line">Holeshot</span>' : ''}${x.best_lap_rank === 1 ? ' <span class="tag line">Fastest lap</span>' : ''}</td>
      <td>${esc(x.bike || '')}</td>
      ${cols.map(([k]) => `<td class="n">${k === 'best_lap_ms' ? fmt(x[k], 'time') : k === 'gap' ? esc(x.gap || '') : n(x[k])}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div></div>`;
}

// ---------- head to head ----------
async function comparePage(params) {
  const m = await meta();
  const q = Object.fromEntries(params);
  setMeta('Head to head', 'Put two riders side by side: career numbers and every race they both finished.');
  app.innerHTML = `<div class="wrap page">
    ${pageHead('Head to head', 'Career numbers side by side, and every race they both finished.')}
    <div class="vs">
      <div class="picker"><label class="skip" for="pa">First rider</label><input id="pa" type="search" placeholder="First rider" autocomplete="off" value="${esc(q.a || '')}"><div class="hits" id="ha" hidden></div></div>
      <div class="mid" aria-hidden="true">vs</div>
      <div class="picker"><label class="skip" for="pb">Second rider</label><input id="pb" type="search" placeholder="Second rider" autocomplete="off" value="${esc(q.b || '')}"><div class="hits" id="hb" hidden></div></div>
    </div>
    <div class="controls">
      <label class="fld"><span>Series</span><select id="cd">${options(m.disciplines.map((d) => ({ value: d.value, label: disc(d.value) })), q.discipline, 'All series')}</select></label>
      <label class="fld"><span>Class</span><select id="ct">${options(Object.entries(TIER_PLAIN).map(([value, label]) => ({ value, label })), q.tier, 'All classes')}</select></label>
    </div>
    <div id="cout" aria-live="polite"></div></div>`;
  const set = (k, v) => { const p = new URLSearchParams(params); v ? p.set(k, v) : p.delete(k); go(`/compare?${p}`); };
  searchBox($('#pa'), $('#ha'), (h) => set('a', h.slug));
  searchBox($('#pb'), $('#hb'), (h) => set('b', h.slug));
  $('#cd').addEventListener('change', (e) => set('discipline', e.target.value));
  $('#ct').addEventListener('change', (e) => set('tier', e.target.value));
  if (!q.a || !q.b) { $('#cout').innerHTML = m.results ? empty('Pick two riders to compare.') : noData(); return; }
  const d = await api('compare', q);
  $('#pa').value = d.riders[0].name; $('#pb').value = d.riders[1].name;
  setMeta(`${d.riders[0].name} vs ${d.riders[1].name}`);
  const [A, B] = d.summaries;
  const rows = [['titles', 'Championships'], ['wins', 'Wins'], ['podiums', 'Podiums'], ['top5', 'Top fives'], ['starts', 'Starts', true], ['win_pct', 'Win rate', false, 'pct'],
    ['podium_pct', 'Podium rate', false, 'pct'], ['avg_finish', 'Average finish', false, 'dec', true], ['laps_led', 'Laps led'], ['holeshots', 'Holeshots'],
    ['avg_start', 'Average lap-one position', false, 'dec', true], ['fastest_laps', 'Fastest laps'], ['venues_won', 'Tracks won at'], ['seasons', 'Seasons', true]]
    .filter(([k]) => A[k] !== null || B[k] !== null);
  const h = d.h2h;
  const last = (nm) => nm.split(' ').at(-1);
  $('#cout').innerHTML = `
    <section><div class="scroll"><table class="stat-rows"><thead><tr><th>${riderLink(d.riders[0].name, d.riders[0].slug)}</th><th></th><th>${riderLink(d.riders[1].name, d.riders[1].slug)}</th></tr></thead><tbody>
      ${rows.map(([k, l, neutral, f, low]) => {
        const a = A[k], b = B[k], aw = !neutral && a !== b && a !== null && b !== null && (low ? a < b : a > b), bw = !neutral && a !== b && a !== null && b !== null && !aw;
        return `<tr><td class="${aw ? 'win' : ''}">${fmt(a, f)}</td><td class="l">${l}</td><td class="${bw ? 'win' : ''}">${fmt(b, f)}</td></tr>`;
      }).join('')}</tbody></table></div><p class="note">The better number in each row is underlined.</p></section>
    <section class="section"><div class="sub-h"><h2 class="headline">When they raced each other</h2><span class="aside">${n(h.races)} races they both finished</span></div>
      ${h.races ? `<div class="h2h-bar" role="img" aria-label="${esc(d.riders[0].name)} ahead ${h.a_ahead} times, ${esc(d.riders[1].name)} ahead ${h.b_ahead} times"><div class="a" data-w="${h.a_ahead}">${h.a_ahead}</div><div class="b" data-w="${h.b_ahead}">${h.b_ahead}</div></div>
      <p class="legend"><span><i class="sw-sx"></i>${esc(d.riders[0].name)} ahead</span><span><i class="sw-mx"></i>${esc(d.riders[1].name)} ahead</span></p>
      <div class="scroll section"><table><thead><tr><th>Date</th><th>Race</th><th>Class</th><th class="n">${esc(last(d.riders[0].name))}</th><th class="n">${esc(last(d.riders[1].name))}</th></tr></thead><tbody>
      ${h.list.slice(0, 300).map((r) => `<tr><td class="num">${date(r.date)}</td><td>${eventLink(r.event_id, r.name || r.venue, r)}</td><td>${esc(r.class)} ${esc(r.label || '')}</td>
        <td class="n">${pos(r.a_pos)}</td><td class="n">${pos(r.b_pos)}</td></tr>`).join('')}</tbody></table></div>` : empty('They never finished the same race.')}
    </section>`;
  app.querySelectorAll('.h2h-bar div').forEach((el) => { el.style.flexGrow = el.dataset.w || '0'; });
}

// ---------- about ----------
async function aboutPage() {
  const m = await meta();
  setMeta('About', 'Where the numbers on The Moto Index come from, how they are counted and how to report an error.');
  app.innerHTML = `<div class="wrap page"><div class="prose">
    ${pageHead('About The Moto Index', 'Motocross and supercross, by the numbers. Look it up.')}
    <p>The Moto Index is a free place to look up any rider, race or season in American motocross and supercross, from ${m.first_season || 1972} to now. It is independent and is not affiliated with any race series, team or manufacturer.</p>
    <h2 class="headline">Where the numbers come from</h2>
    <p>Finishing orders, bikes, hometowns and final standings come from the <a href="https://vault.racerxonline.com" rel="noopener">Racer X Vault</a>. Laps led, holeshots, gate picks, lap-one positions, best laps, heats, LCQs and qualifying come from the AMA Pro Racing timing archives, which cover supercross from 2003 and Pro Motocross from 2013. Older races have finishing positions only.</p>
    <p>Every stat on the site is calculated from those stored results. Nothing is typed in by hand.</p>
    <h2 class="headline">How we count</h2>
    <ul>
      <li>A win is a supercross main event win or a motocross overall win, unless a page says otherwise. Moto wins, heat wins and LCQ wins are counted separately.</li>
      <li>The 450 class means the top class of each era: 500cc outdoors through 1993, 250cc two-strokes in supercross until 2002 and outdoors from 1994 to 2005, and 450cc since. The 250 class means the support class: 125cc until 2005 and 250cc four-strokes since. Outdoors before 1994, the 250cc class sat between the two and is listed on its own.</li>
      <li>Laps led and lap-one position come from the official lap charts. A holeshot is the rider first past the holeshot line.</li>
      <li>Ages need a birth date. Riders without one are left out of age records.</li>
    </ul>
    <h2 class="headline">Report an error</h2>
    <p>Spotted a wrong result, a rider listed twice or a missing race? Tell us which race and what looks wrong.</p>
    <form id="report" class="finder">
      <label class="fld"><span>Page or race</span><input name="page" placeholder="e.g. 1998 Anaheim 1, 250SX main"></label>
      <label class="fld"><span>What looks wrong</span><textarea name="message" required minlength="5"></textarea></label>
      <label class="fld"><span>Email, if you'd like a reply (optional)</span><input name="contact" type="email" autocomplete="email"></label>
      <div><button class="button" type="submit">Send the report</button><p class="form-msg" id="report-msg" role="status"></p></div>
    </form>
  </div></div>`;
  $('#report').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    const msg = $('#report-msg');
    msg.textContent = 'Sending…';
    try {
      const res = await fetch('/api/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || 'That did not send.');
      e.target.reset(); msg.textContent = 'Thanks. We read every report.';
    } catch (err) { msg.textContent = err.message; }
  });
}

function notFound() {
  setMeta('Page not found');
  app.innerHTML = `<div class="wrap page">
    ${pageHead('Page not found', 'That address does not match a rider, race or page. Try a search.')}
    ${searchForm('nf', 'Search a rider, race, track or year', true)}
    <div class="buttons section"><a class="button" href="/results" data-link>See all results</a><a class="button quiet" href="/" data-link>Go to the home page</a></div></div>`;
  wireLookup('nf');
}

// ---------- articles ----------
const TOPIC_CLASS = { sx: '', mx: 'mx', news: 'pts', stats: 'pts' };
function storyDate(d) {
  if (!d) return '';
  return new Date(`${d.replace(' ', 'T')}Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}
const articleCard = (a) => `<article class="card topic ${TOPIC_CLASS[a.topic] ?? 'pts'}">
    ${a.cover_key ? `<a href="/articles/${esc(a.slug)}" data-link tabindex="-1" aria-hidden="true" class="card-img"><img src="/media/${esc(a.cover_key)}" alt="" loading="lazy" width="480" height="300"></a>` : ''}
    <p class="label">${esc(TOPICS[a.topic] || 'News')} · ${esc(storyDate(a.published_at))}</p>
    <h3 class="headline"><a href="/articles/${esc(a.slug)}" data-link>${esc(a.title)}</a></h3>
    ${a.summary ? `<p>${esc(a.summary)}</p>` : ''}
  </article>`;

async function articlesPage(params) {
  const topic = TOPICS[params.get('topic')] ? params.get('topic') : '';
  const page = Math.max(parseInt(params.get('page'), 10) || 1, 1);
  setMeta(topic ? `${TOPICS[topic]} articles` : 'Articles', 'Stories, features and number-crunching on motocross and supercross from The Moto Index.');
  const d = await api('articles', { topic, limit: 12, offset: (page - 1) * 12 });
  const href = (t, pg) => `/articles${t || pg > 1 ? `?${new URLSearchParams({ ...(t ? { topic: t } : {}), ...(pg > 1 ? { page: pg } : {}) })}` : ''}`;
  app.innerHTML = `<div class="wrap page">
    ${pageHead('Articles', 'Stories, features and number-crunching from The Moto Index.')}
    <nav class="chips section" aria-label="Topics">
      <a href="/articles" data-link ${topic ? '' : 'aria-current="true"'}>All</a>
      ${Object.entries(TOPICS).map(([k, l]) => `<a href="${href(k, 1)}" data-link ${k === topic ? 'aria-current="true"' : ''}>${esc(l)}</a>`).join('')}
    </nav>
    ${d.articles.length ? `<div class="cards">${d.articles.map((a) => articleCard(a)).join('')}</div>` : empty(topic ? 'No articles on this topic yet.' : 'No articles yet. Check back soon.')}
    ${page > 1 || d.more ? `<div class="buttons section">
      ${page > 1 ? `<a class="button quiet" href="${href(topic, page - 1)}" data-link>Newer</a>` : ''}
      ${d.more ? `<a class="button" href="${href(topic, page + 1)}" data-link>Older articles</a>` : ''}</div>` : ''}
  </div>`;
}

async function articlePage(slug) {
  const d = await api(`article/${encodeURIComponent(slug)}`);
  const a = d.article;
  setMeta(a.title, a.summary);
  app.innerHTML = `<article class="story">
    <header class="wrap story-head">
      <p class="label"><a href="/articles?topic=${esc(a.topic)}" data-link>${esc(TOPICS[a.topic] || 'News')}</a></p>
      <h1 class="headline">${esc(a.title)}</h1>
      ${a.summary ? `<p class="lede">${esc(a.summary)}</p>` : ''}
      <p class="byline">${a.author ? `By ${esc(a.author)} · ` : ''}<time datetime="${esc(a.published_at.replace(' ', 'T'))}Z">${esc(storyDate(a.published_at))}</time> · ${readingTime(a.body)} min read</p>
    </header>
    ${a.cover_key ? `<figure class="wrap story-cover"><img src="/media/${esc(a.cover_key)}" alt="${esc(a.cover_alt || '')}"></figure>` : ''}
    <div class="wrap"><div class="prose story-body">${renderArticle(a.body)}</div></div>
  </article>
  ${d.more.length ? `<div class="wrap page"><section>
    <div class="section-head"><h2 class="headline">More stories</h2><a href="/articles" data-link>All articles</a></div>
    <div class="cards">${d.more.map((x) => articleCard(x)).join('')}</div></section></div>` : '<div class="page"></div>'}`;
}

// ---------- router ----------
const ROUTES = [
  [/^\/$/, () => home()],
  [/^\/riders$/, (m, p) => ridersPage(p)],
  [/^\/riders\/([\w-]+)$/, (m) => riderPage(m[1])],
  [/^\/finder$/, (m, p) => finder(p)],
  [/^\/records$/, (m, p) => recordsPage(p)],
  [/^\/results$/, (m, p) => resultsPage(p)],
  [/^\/results\/(\d+)(?:-[\w-]*)?$/, (m) => eventPage(m[1])],
  [/^\/compare$/, (m, p) => comparePage(p)],
  [/^\/about$/, () => aboutPage()],
  [/^\/articles$/, (m, p) => articlesPage(p)],
  [/^\/articles\/([\w-]+)$/, (m) => articlePage(m[1])],
  [/^\/([a-z-]+)$/, (m) => (PATH_DISC[m[1]] ? seriesPage(PATH_DISC[m[1]]) : notFound())],
  [/^\/([a-z-]+)\/(\d{4})$/, (m) => (PATH_DISC[m[1]] ? seasonPage(PATH_DISC[m[1]], +m[2]) : notFound())],
];
const SECTION = [['/articles', /^\/articles/], ['/supercross', /^\/supercross/], ['/motocross', /^\/motocross/], ['/riders', /^\/riders/], ['/results', /^\/(results|supermotocross|womens-motocross)/],
  ['/finder', /^\/finder/], ['/records', /^\/records/], ['/compare', /^\/compare/]];
async function render() {
  const pathname = location.pathname.replace(/\/+$/, '') || '/';
  const { search } = location;
  for (const a of document.querySelectorAll('.menu a')) {
    const re = SECTION.find(([h]) => h === a.getAttribute('href'))?.[1];
    if (re && re.test(pathname)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  for (const [re, fn] of ROUTES) {
    const m = pathname.match(re);
    if (!m) continue;
    try { await fn(m, new URLSearchParams(search)); } catch (err) {
      if (/not found/i.test(err.message)) notFound();
      else app.innerHTML = `<div class="wrap page">${empty(`That page did not load. ${esc(err.message)}`)}</div>`;
    }
    return;
  }
  notFound();
}
let first = true;
function go(href) { history.pushState(null, '', href); window.scrollTo(0, 0); render().then(() => { if (!first) app.focus({ preventScroll: true }); }); }
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || a.target) return;
  e.preventDefault(); go(a.getAttribute('href'));
});
addEventListener('popstate', render);
render().then(() => { first = false; });
