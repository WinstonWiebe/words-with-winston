// Moto Stats front end: a small router and one render function per page.
const $ = (sel, el = document) => el.querySelector(sel);
const app = $('#app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString());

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
      ? `${n(META.riders)} riders · ${n(META.events)} events · ${n(META.results)} results · ${META.first_season}–${META.last_season}`
      : '';
  }
  return META;
}

// ---------- labels & formatting ----------
const DISC = { SX: 'Supercross', MX: 'Motocross', SMX: 'SuperMotocross', MXGP: 'MXGP', MXoN: 'Motocross of Nations' };
const disc = (d) => DISC[d] || d;
const TIERS = { premier: '450 class', lites: '250 class', middle: '250 (500cc era)', women: 'Women' };
const KIND = { main: 'Main', overall: 'Overall', moto: 'Moto', heat: 'Heat', semi: 'Semi', lcq: 'LCQ', qualifying: 'Qualifying' };
const cls = (c, region) => `${c}${region ? ` ${region}` : ''}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const date = (d) => { if (!d) return '—'; const [y, m, day] = d.split('-'); return `${MONTHS[+m - 1]} ${+day}, ${y}`; };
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
const posBadge = (p, status) => (p ? `<span class="pos ${p <= 3 ? `p${p}` : ''}">${p}</span>` : `<span class="pos dnf">${esc(status || '—')}</span>`);
const riderLink = (name, slug) => (slug ? `<a href="/rider/${esc(slug)}" data-link>${esc(name)}</a>` : esc(name));
const eventLink = (id, label) => `<a href="/event/${id}" data-link>${esc(label)}</a>`;
const loading = () => { app.innerHTML = '<div class="loading">Loading…</div>'; };
const empty = (msg) => `<div class="notice">${msg}</div>`;
const noData = () => empty(`<b>No results loaded yet.</b> The scraper hasn't filled the database. Once it runs, every rider, race and season shows up here.`);

function options(list, value, all = 'All') {
  return `<option value="">${esc(all)}</option>` + list.map((o) => {
    const v = typeof o === 'object' ? o.value : o;
    const l = typeof o === 'object' ? (o.label ?? o.value) : o;
    return `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(l)}</option>`;
  }).join('');
}

// ---------- rider search box (used on home, compare) ----------
function searchBox(input, list, onPick) {
  let timer, hits = [], sel = -1;
  const close = () => { list.hidden = true; sel = -1; };
  const draw = () => {
    list.hidden = false;
    list.innerHTML = hits.length
      ? hits.map((h, i) => `<a class="hit ${i === sel ? 'sel' : ''}" href="/rider/${esc(h.slug)}" data-i="${i}">
          <span class="nm">${esc(h.name)}<br><span class="sub">${[h.number && `#${h.number}`, h.country, h.years].filter(Boolean).map(esc).join(' · ')}</span></span>
          <span class="w">${n(h.wins)}<small>wins</small></span></a>`).join('')
      : '<div class="empty-hit">No riders found</div>';
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) return close();
    timer = setTimeout(async () => { hits = await api('search', { q }).catch(() => []); sel = -1; draw(); }, 140);
  });
  input.addEventListener('keydown', (e) => {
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

// ---------- preset questions: each is a Stat Finder link ----------
const PRESETS = [
  ['Most 450 Supercross wins', { metric: 'wins', discipline: 'SX', tier: 'premier' }],
  ['Most 250 Supercross wins', { metric: 'wins', discipline: 'SX', tier: 'lites' }],
  ['Most 450 Motocross overall wins', { metric: 'wins', discipline: 'MX', tier: 'premier' }],
  ['Most 450 moto wins outdoors', { metric: 'wins', discipline: 'MX', tier: 'premier', session: 'moto' }],
  ['Most laps led in Supercross', { metric: 'laps_led', discipline: 'SX' }],
  ['Most holeshots', { metric: 'holeshots' }],
  ['Most podiums all-time', { metric: 'podiums' }],
  ['Best career win %', { metric: 'win_pct', min: 30 }],
  ['Wins by brand, 450 Supercross', { metric: 'wins', group: 'bike', discipline: 'SX', tier: 'premier' }],
  ['Most wins at one track', { metric: 'wins', group: 'rider_venue' }],
  ['Most wins in one season', { metric: 'wins', group: 'rider_season' }],
  ['Most heat race wins', { metric: 'wins', session: 'heat' }],
  ['Most LCQ wins', { metric: 'wins', session: 'lcq' }],
  ['Most qualifying poles', { metric: 'wins', session: 'qualifying' }],
  ['Most wins from a bad start', { metric: 'comeback_wins' }],
  ['Seasons with the most different winners', { metric: 'winners', group: 'season' }],
  ['Most wins by a non-American', { metric: 'wins', group: 'country' }],
  ['Winningest race numbers', { metric: 'wins', group: 'number' }],
  ['Most laps led in a single race', { metric: 'laps_led', group: 'rider_race' }],
  ['Two-stroke vs four-stroke wins', { metric: 'wins', group: 'stroke' }],
  ['Winningest bike models', { metric: 'wins', group: 'model' }],
  ['Most wins from a bad gate pick', { metric: 'bad_gate_wins' }],
  ['Most wins in the rain', { metric: 'wins', weather: 'rain' }],
  ['Most wins by under a second', { metric: 'close_wins' }],
  ['Most laps led in one season', { metric: 'laps_led', group: 'rider_season' }],
];
const finderHref = (p) => `/finder?${new URLSearchParams(p)}`;

// ---------- pages ----------
async function home() {
  const m = await meta();
  app.innerHTML = `
    <section class="hero">
      <h1>Every rider. Every race. <em>Every stat.</em></h1>
      <p>Supercross and motocross results back to the beginning: wins, podiums, laps led, holeshots, streaks, titles, and every odd record you can think of.</p>
      <div class="search">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
        <input id="q" placeholder="Search any rider, past or present (name or #number)" autocomplete="off" autofocus>
        <div class="hits" id="hits" hidden></div>
      </div>
    </section>
    ${m.results ? `<div class="kpis">
      <div class="kpi"><div class="v">${n(m.riders)}</div><div class="l">riders</div></div>
      <div class="kpi"><div class="v">${n(m.events)}</div><div class="l">events</div></div>
      <div class="kpi"><div class="v">${n(m.results)}</div><div class="l">individual results</div></div>
      <div class="kpi hot"><div class="v">${m.first_season}–${m.last_season}</div><div class="l">seasons covered</div></div>
    </div>` : `<div class="kpis"></div>${noData()}<br>`}
    <div class="grid2">
      <section class="card"><h2>Ask a question <span class="aside"><a href="/finder" data-link>Build your own →</a></span></h2>
        <table><tbody>${PRESETS.slice(0, 10).map(([t, p]) => `<tr><td><a href="${finderHref(p)}" data-link>${esc(t)}</a></td></tr>`).join('')}</tbody></table></section>
      <section class="card"><h2>Weird ones <span class="aside"><a href="/records" data-link>All records →</a></span></h2>
        <table><tbody>${PRESETS.slice(10).map(([t, p]) => `<tr><td><a href="${finderHref(p)}" data-link>${esc(t)}</a></td></tr>`).join('')}</tbody></table></section>
    </div>`;
  searchBox($('#q'), $('#hits'), (h) => go(`/rider/${h.slug}`));
}

// stat tile helper for rider pages
const tile = (v, l, hot) => `<div class="kpi ${hot ? 'hot' : ''}"><div class="v">${v}</div><div class="l">${esc(l)}</div></div>`;
function statTiles(s, m) {
  const has = (k) => m.metrics[k]?.available;
  const t = [
    tile(n(s.wins), 'Wins', true), tile(n(s.podiums), 'Podiums'), tile(n(s.starts), 'Starts'),
    tile(fmt(s.win_pct, 'pct'), 'Win rate'), tile(fmt(s.podium_pct, 'pct'), 'Podium rate'), tile(fmt(s.avg_finish, 'dec'), 'Avg finish'),
    tile(n(s.top5), 'Top 5s'), tile(n(s.top10), 'Top 10s'),
  ];
  if (has('laps_led')) t.push(tile(n(s.laps_led), 'Laps led', true), tile(n(s.races_led), 'Races led'), tile(fmt(s.laps_led_pct, 'pct'), 'of laps led'), tile(n(s.wire_to_wire), 'Wire-to-wire wins'));
  if (has('holeshots')) t.push(tile(n(s.holeshots), 'Holeshots'), tile(n(s.holeshot_wins), 'Holeshot wins'));
  if (has('lap1_leads')) t.push(tile(fmt(s.avg_start, 'dec'), 'Avg lap-1 pos'), tile(n(s.comeback_wins), 'Wins from 5th+ on lap 1'));
  if (has('avg_gate') && s.avg_gate) t.push(tile(fmt(s.avg_gate, 'dec'), 'Avg gate pick'), tile(n(s.bad_gate_wins), 'Wins from gate 10+'));
  if (has('close_wins')) t.push(tile(n(s.close_wins), 'Wins by under 1s'));
  if (has('fastest_laps')) t.push(tile(n(s.fastest_laps), 'Fastest laps'));
  if (has('dnfs')) t.push(tile(n(s.dnfs), 'DNFs'));
  t.push(tile(n(s.venues_won), 'Tracks won at'), tile(n(s.seasons), 'Seasons'));
  if (has('youngest_win') && s.youngest_win) t.push(tile(fmt(s.youngest_win, 'age'), 'Age at first win'), tile(fmt(s.oldest_win, 'age'), 'Age at last win'));
  return `<div class="kpis">${t.join('')}</div>`;
}

async function riderPage(slug) {
  loading();
  const [m, d] = await Promise.all([meta(), api(`rider/${slug}`)]);
  const r = d.rider;
  document.title = `${r.name} · Moto Stats`;
  const latestNo = d.numbers.at(-1)?.number;
  const age = r.birthdate ? Math.floor((Date.now() - Date.parse(r.birthdate)) / 31557600000) : null;
  const titleChips = d.titles.map((t) => `<span class="chip">🏆 ${t.season} ${esc(disc(t.discipline))} ${esc(cls(t.class, t.region))}</span>`).join('');
  const splitTabs = [{ key: 'all', label: 'Career', s: d.career }, ...d.splits.map((s) => ({ key: `${s.discipline}-${s.tier}`, label: `${disc(s.discipline)} · ${TIERS[s.tier] || s.class}`, s }))];

  app.innerHTML = `
    <section class="plate">
      ${latestNo ? `<div class="no">${esc(latestNo)}</div>` : ''}
      <div>
        <h1>${esc(r.name)}</h1>
        <div class="facts">
          ${r.country ? `<span>${esc(r.country)}</span>` : ''}
          ${r.hometown || r.state ? `<span>${esc([r.hometown, r.state].filter(Boolean).join(', '))}</span>` : ''}
          ${r.birthdate ? `<span>Born ${date(r.birthdate)}${age ? ` (${age})` : ''}</span>` : ''}
          ${d.career.seasons ? `<span>${d.bySeason.at(-1)?.season}–${d.bySeason[0]?.season}</span>` : ''}
          ${d.bikes.length ? `<span>${d.bikes.map((b) => esc(b.bike)).join(' → ')}</span>` : ''}
        </div>
        ${titleChips ? `<div class="titles">${titleChips}</div>` : ''}
      </div>
    </section>
    <div class="card gap-top">
      <div class="tabs" id="split-tabs">${splitTabs.map((t, i) => `<button data-k="${t.key}" class="${i ? '' : 'on'}">${esc(t.label)}</button>`).join('')}</div>
      <div id="split-body">${statTiles(d.career, m)}</div>
      <div class="small muted">Wins and averages count main events (supercross) and overalls (motocross). ${d.streaks.win ? `Longest win streak: <b>${d.streaks.win.value}</b> (${date(d.streaks.win.start)} – ${date(d.streaks.win.finish)}). ` : ''}${d.streaks.podium ? `Longest podium streak: <b>${d.streaks.podium.value}</b>.` : ''}
      <a href="${finderHref({ rider: slug, metric: 'wins', group: 'rider_venue' })}" data-link>Dig deeper in the Stat Finder →</a></div>
    </div>
    <div class="card">
      <div class="tabs" id="tabs">
        ${['Seasons', 'Deep dive', 'Results', 'Tracks', 'Bikes & numbers', 'Finishes', 'Sessions'].map((t, i) => `<button data-t="${i}" class="${i ? '' : 'on'}">${t}</button>`).join('')}
      </div>
      <div id="tab-body"></div>
    </div>`;

  $('#split-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $('#split-tabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    $('#split-body').innerHTML = statTiles(splitTabs.find((t) => t.key === b.dataset.k).s, m);
  });

  const tabs = [
    () => seasonTable(d),
    () => deepDiveShell(d),
    () => resultsTab(d),
    () => `<div class="scroll"><table><thead><tr><th>Track</th><th></th><th class="n">Starts</th><th class="n">Wins</th><th class="n">Podiums</th><th class="n">Avg</th></tr></thead><tbody>
      ${d.venues.map((v) => `<tr><td><a href="${finderHref({ venue: v.venue, metric: 'wins' })}" data-link>${esc(v.venue)}</a></td><td class="muted small">${esc(disc(v.discipline))}</td>
        <td class="n">${n(v.starts)}</td><td class="n big">${n(v.wins)}</td><td class="n">${n(v.podiums)}</td><td class="n">${fmt(v.avg, 'dec')}</td></tr>`).join('')}</tbody></table></div>`,
    () => `<div class="grid2"><div><h3>Brands</h3><table><thead><tr><th>Brand</th><th>Years</th><th class="n">Starts</th><th class="n">Wins</th><th class="n">Podiums</th></tr></thead><tbody>
      ${d.bikes.map((b) => `<tr><td><b>${esc(b.bike)}</b></td><td class="muted">${b.first}–${b.last}</td><td class="n">${n(b.starts)}</td><td class="n big">${n(b.wins)}</td><td class="n">${n(b.podiums)}</td></tr>`).join('')}</tbody></table></div>
      <div><h3>Numbers</h3><table><thead><tr><th>Number</th><th>Years</th><th class="n">Starts</th><th class="n">Wins</th></tr></thead><tbody>
      ${d.numbers.map((b) => `<tr><td><b>#${esc(b.number)}</b></td><td class="muted">${b.first}–${b.last}</td><td class="n">${n(b.starts)}</td><td class="n big">${n(b.wins)}</td></tr>`).join('')}</tbody></table></div></div>`,
    () => finishChart(d.finishes),
    () => `<table><thead><tr><th>Session</th><th class="n">Starts</th><th class="n">Wins</th><th class="n">Podiums</th></tr></thead><tbody>
      ${d.sessions.map((s) => `<tr><td>${esc(disc(s.discipline))} ${esc(KIND[s.kind] || s.kind)}s</td><td class="n">${n(s.starts)}</td><td class="n big">${n(s.wins)}</td><td class="n">${n(s.podiums)}</td></tr>`).join('')}</tbody></table>`,
  ];
  const show = (i) => { $('#tab-body').innerHTML = tabs[i](); if (i === 1) wireDeepDive(d, slug); if (i === 2) wireResults(d); };
  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $('#tabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    show(+b.dataset.t);
  });
  show(0);
}

function seasonTable(d) {
  const ll = META.metrics.laps_led.available, hs = META.metrics.holeshots.available;
  return `${winsChart(d.bySeason)}<div class="scroll"><table><thead><tr>
    <th>Season</th><th>Series</th><th>Class</th><th>Bike</th><th class="n">Starts</th><th class="n">Wins</th><th class="n">Podiums</th><th class="n">Top 5</th>
    <th class="n">Avg</th>${ll ? '<th class="n">Laps led</th>' : ''}${hs ? '<th class="n">Holeshots</th>' : ''}<th class="n">Champ.</th><th class="n">Pts</th></tr></thead><tbody>
    ${d.bySeason.map((s) => `<tr class="${s.champ_pos === 1 ? 'title-row' : ''}">
      <td><a href="/season/${esc(s.discipline)}/${s.season}" data-link>${s.season}</a></td><td>${esc(s.series)}</td><td>${esc(cls(s.class, s.region))}</td>
      <td class="muted small">${esc(s.bikes || '')}</td><td class="n">${n(s.starts)}</td><td class="n big">${n(s.wins)}</td><td class="n">${n(s.podiums)}</td><td class="n">${n(s.top5)}</td>
      <td class="n">${fmt(s.avg_finish, 'dec')}</td>${ll ? `<td class="n">${n(s.laps_led)}</td>` : ''}${hs ? `<td class="n">${n(s.holeshots)}</td>` : ''}
      <td class="n">${s.champ_pos === 1 ? '<span class="crown">🏆 1st</span>' : s.champ_pos ? ordinal(s.champ_pos) : '—'}</td><td class="n">${n(s.champ_points)}</td></tr>`).join('')}
    </tbody></table></div>`;
}
const ordinal = (k) => `${k}${['th', 'st', 'nd', 'rd'][(k % 100 > 10 && k % 100 < 14) || k % 10 > 3 ? 0 : k % 10]}`;

// ---------- rider deep dive: any slice of one career, broken down any way ----------
const DD_COLS = [
  ['starts', 'Starts'], ['wins', 'Wins', 'int', true], ['podiums', 'Podiums'], ['top5', 'Top 5'], ['top10', 'Top 10'], ['win_pct', 'Win %', 'pct'],
  ['podium_pct', 'Podium %', 'pct'], ['avg_finish', 'Avg finish', 'dec'], ['best_finish', 'Best'], ['dnfs', 'DNFs'], ['points', 'Points'],
  ['laps_led', 'Laps led'], ['races_led', 'Races led'], ['wire_to_wire', 'Wire to wire'], ['holeshots', 'Holeshots'], ['lap1_leads', 'Led lap 1'],
  ['avg_start', 'Avg lap-1 pos', 'dec'], ['avg_gained', 'Avg gained', 'dec'], ['comeback_wins', 'Wins from 5th+'], ['avg_gate', 'Avg gate', 'dec'],
  ['fastest_laps', 'Fastest laps'], ['best_lap', 'Best lap', 'time'], ['avg_lap_rank', 'Avg lap rank', 'dec'], ['close_wins', 'Wins < 1s'], ['win_margin', 'Avg win margin', 'dec'],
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
      <label class="fld"><span>Discipline</span><select name="discipline">${options(discs.map((x) => ({ value: x, label: disc(x) })), '', 'All')}</select></label>
      <label class="fld"><span>Class</span><select name="tier">${options(tiers.map((t) => ({ value: t, label: TIERS[t] || t })), '', 'All')}</select></label>
      <label class="fld"><span>Races</span><select name="session">${Object.entries(m.sessions).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
      <label class="fld"><span>From</span><select name="from">${options(seasons, '', 'First')}</select></label>
      <label class="fld"><span>To</span><select name="to">${options(seasons, '', 'Last')}</select></label>
      <label class="fld"><span>Track</span><select name="venue">${options(venues, '', 'Any')}</select></label>
      <label class="fld"><span>Brand</span><select name="bike">${options(bikes, '', 'Any')}</select></label>
      <label class="fld wide"><span>Break down by</span><select name="by">${Object.entries(m.splits).map(([k, l]) => `<option value="${k}" ${k === 'season' ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    </div></form><div id="dd-out"><div class="loading">Loading…</div></div>`;
}
function wireDeepDive(d, slug) {
  const form = $('#dd');
  const draw = async () => {
    const p = Object.fromEntries(new FormData(form));
    $('#dd-out').innerHTML = '<div class="loading">Loading…</div>';
    try {
      const r = await api('rider-stats', { ...p, rider: slug });
      const cols = DD_COLS.filter(([k]) => r.summary[k] !== null && r.summary[k] !== undefined && (META.metrics[k]?.available ?? true));
      const cell = (row, [k, , f, hot]) => `<td class="n ${hot ? 'big' : ''}">${fmt(row[k], f || 'int')}</td>`;
      $('#dd-out').innerHTML = `
        <div class="kpis">${cols.slice(0, 12).map(([k, l, f], i) => tile(fmt(r.summary[k], f || 'int'), l, i === 1)).join('')}</div>
        ${r.rows.length ? `<div class="scroll"><table><thead><tr><th>${esc(META.splits[r.by])}</th>${cols.map(([, l]) => `<th class="n">${esc(l)}</th>`).join('')}</tr></thead><tbody>
          ${r.rows.map((row) => `<tr><td><b>${esc(splitLabel(r.by, row.key))}</b></td>${cols.map((c) => cell(row, c)).join('')}</tr>`).join('')}
        </tbody></table></div>` : r.by === 'none' ? '' : empty('No races match those filters.')}`;
    } catch (err) { $('#dd-out').innerHTML = empty(esc(err.message)); }
  };
  form.addEventListener('change', draw);
  draw();
}
function splitLabel(by, key) {
  if (by === 'discipline') return disc(key);
  if (by === 'tier') return TIERS[key] || key;
  if (by === 'month') return MONTHS[+key - 1] || key;
  if (by === 'gate') return `Gate pick ${key}`;
  if (by === 'start') return `${ordinal(+key)} on lap 1`;
  if (by === 'round') return `Round ${key}`;
  if (by === 'age') return `Age ${key}`;
  if (by === 'kind') { const [k, ...rest] = String(key).split(' '); return rest.join(' ') || KIND[k] || k; }
  return key;
}

function resultsTab(d) {
  const discs = [...new Set(d.results.map((r) => r.discipline))];
  const classes = [...new Set(d.results.map((r) => r.class))];
  return `<div class="controls">
      <select id="rf-d">${options(discs.map((x) => ({ value: x, label: disc(x) })), '', 'All disciplines')}</select>
      <select id="rf-c">${options(classes, '', 'All classes')}</select>
      <select id="rf-k">${options([{ value: 'scored', label: 'Mains & overalls' }, { value: 'moto', label: 'Individual motos' }], 'scored', 'Every race')}</select>
      <select id="rf-p">${options([{ value: '1', label: 'Wins only' }, { value: '3', label: 'Podiums only' }, { value: '10', label: 'Top 10s' }], '', 'Any finish')}</select>
    </div><div id="rf-out"></div>`;
}
function wireResults(d) {
  const draw = () => {
    const fd = $('#rf-d').value, fc = $('#rf-c').value, fk = $('#rf-k').value, fp = +$('#rf-p').value || 0;
    const rows = d.results.filter((r) => (!fd || r.discipline === fd) && (!fc || r.class === fc)
      && (!fk || (fk === 'scored' ? r.kind === 'main' || r.kind === 'overall' : r.kind === fk)) && (!fp || (r.pos && r.pos <= fp)));
    const ll = rows.some((r) => r.laps_led !== null), hs = rows.some((r) => r.holeshot !== null), st = rows.some((r) => r.start_pos !== null);
    $('#rf-out').innerHTML = `<div class="small muted">${n(rows.length)} races</div><div class="scroll"><table><thead><tr>
      <th>Date</th><th>Event</th><th>Class</th><th>Race</th><th class="n">Finish</th>${st ? '<th class="n">Lap 1</th>' : ''}${ll ? '<th class="n">Led</th>' : ''}${hs ? '<th>HS</th>' : ''}<th>Bike</th><th class="n">#</th></tr></thead><tbody>
      ${rows.slice(0, 600).map((r) => `<tr><td class="muted small">${date(r.date)}</td><td>${eventLink(r.event_id, r.name || r.venue)} <span class="muted small">${esc(disc(r.discipline))}</span></td>
        <td>${esc(cls(r.class, r.region))}</td><td class="small">${esc(r.label || KIND[r.kind])}</td><td class="n">${posBadge(r.pos, r.status)}</td>
        ${st ? `<td class="n">${n(r.start_pos)}</td>` : ''}${ll ? `<td class="n">${r.laps_led ? n(r.laps_led) : ''}</td>` : ''}${hs ? `<td>${r.holeshot ? '⚡' : ''}</td>` : ''}
        <td class="small">${esc(r.bike || '')}</td><td class="n small">${esc(r.number || '')}</td></tr>`).join('')}</tbody></table></div>
      ${rows.length > 600 ? '<div class="small muted">Showing the latest 600. Narrow the filters to see more.</div>' : ''}`;
  };
  ['#rf-d', '#rf-c', '#rf-k', '#rf-p'].forEach((s) => $(s).addEventListener('change', draw));
  draw();
}

// Wins (bars) per season, stacked supercross/motocross.
function winsChart(bySeason) {
  const yrs = {};
  for (const s of bySeason) {
    const y = (yrs[s.season] ||= { SX: 0, MX: 0, other: 0, starts: 0 });
    y[s.discipline === 'SX' || s.discipline === 'MX' ? s.discipline : 'other'] += s.wins || 0;
    y.starts += s.starts || 0;
  }
  const seasons = Object.keys(yrs).map(Number).sort();
  if (seasons.length < 2) return '';
  const max = Math.max(1, ...seasons.map((y) => yrs[y].SX + yrs[y].MX + yrs[y].other));
  const W = 900, H = 170, pad = 24, bw = Math.min(36, (W - pad) / seasons.length - 4);
  const x = (i) => pad + i * ((W - pad) / seasons.length) + 2;
  const y = (v) => H - 20 - (v / max) * (H - 40);
  const bars = seasons.map((yr, i) => {
    const s = yrs[yr]; let top = H - 20; let out = '';
    for (const [k, c] of [['SX', '#121212'], ['MX', '#ff5a1f'], ['other', '#8d96a0']]) {
      if (!s[k]) continue; const h = (s[k] / max) * (H - 40); top -= h;
      out += `<rect x="${x(i)}" y="${top}" width="${bw}" height="${h}" rx="2" fill="${c}"><title>${yr}: ${s[k]} ${k} wins</title></rect>`;
    }
    const total = s.SX + s.MX + s.other;
    return out + (total ? `<text x="${x(i) + bw / 2}" y="${top - 4}" text-anchor="middle">${total}</text>` : '')
      + (seasons.length <= 25 || i % 2 === 0 ? `<text x="${x(i) + bw / 2}" y="${H - 4}" text-anchor="middle">${String(yr).slice(-2)}</text>` : '');
  }).join('');
  return `<h3>Wins per season</h3><svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Wins per season">
    <line x1="${pad}" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="#e4e1db"/>${bars}</svg>
    <div class="legend"><span><i class="sw-sx"></i>Supercross</span><span><i class="sw-mx"></i>Motocross</span></div><br>`;
}

// How often they finished in each position.
function finishChart(rows) {
  if (!rows.length) return empty('No finishes yet.');
  const by = {};
  for (const r of rows) by[r.pos] = (by[r.pos] || 0) + r.n;
  const maxPos = Math.min(22, Math.max(...Object.keys(by).map(Number)));
  const max = Math.max(...Object.values(by));
  const W = 900, H = 200, bw = (W - 30) / maxPos - 6;
  const bars = Array.from({ length: maxPos }, (_, i) => {
    const p = i + 1, v = by[p] || 0, h = (v / max) * (H - 44), x = 30 + i * ((W - 30) / maxPos);
    const c = p === 1 ? '#c99a1c' : p === 2 ? '#8d96a0' : p === 3 ? '#a8653a' : '#121212';
    return `<rect x="${x}" y="${H - 22 - h}" width="${bw}" height="${h}" rx="2" fill="${c}"><title>${ordinal(p)}: ${v}</title></rect>
      ${v ? `<text x="${x + bw / 2}" y="${H - 26 - h}" text-anchor="middle">${v}</text>` : ''}<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${p}</text>`;
  }).join('');
  return `<h3>Finishing positions (mains & overalls)</h3><svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Finishing position counts">${bars}</svg>`;
}

// ---------- Stat Finder ----------
async function finder(params) {
  const m = await meta();
  const q = Object.fromEntries(params);
  const metric = q.metric || 'wins';
  const metricGroups = {};
  for (const [k, v] of Object.entries(m.metrics)) (metricGroups[v.group] ||= []).push([k, v]);
  const sel = (name, list, all) => `<label class="fld"><span>${esc(all[0])}</span><select name="${name}">${options(list, q[name], all[1])}</select></label>`;
  const seasons = m.seasons.map(String);

  app.innerHTML = `
    <h1 class="page-title">Stat Finder</h1>
    <p class="page-sub">Pick a stat, slice it however you like. Every combination works, and the link updates so you can share it.</p>
    <form class="card finder" id="ff">
      <div class="finder-row">
        <label class="fld wide"><span>Stat</span><select name="metric">
          ${Object.entries(metricGroups).map(([g, list]) => `<optgroup label="${esc(g)}">${list.map(([k, v]) =>
            `<option value="${k}" ${k === metric ? 'selected' : ''} ${v.available ? '' : 'disabled'}>${esc(v.label)}${v.available ? '' : ' (no data yet)'}</option>`).join('')}</optgroup>`).join('')}
        </select></label>
        <label class="fld"><span>Ranked by</span><select name="group">${Object.entries(m.groups).map(([k, l]) => `<option value="${k}" ${k === (q.group || 'rider') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label class="fld"><span>Races</span><select name="session">${Object.entries(m.sessions).map(([k, l]) => `<option value="${k}" ${k === (q.session || 'scored') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      </div>
      <div class="finder-row">
        ${sel('discipline', m.disciplines.map((d) => ({ value: d.value, label: disc(d.value) })), ['Discipline', 'SX + MX + everything'])}
        ${sel('tier', Object.entries(TIERS).map(([value, label]) => ({ value, label })), ['Class', '450s + 250s'])}
        ${sel('class', m.classes.map((c) => c.value), ['Exact class', 'Any'])}
        ${sel('region', ['East', 'West', 'Showdown'], ['250 SX region', 'Any'])}
        ${sel('series', m.series.map((s) => s.value), ['Series', 'Any'])}
        ${sel('from', seasons, ['From', 'First season'])}
        ${sel('to', seasons, ['To', 'Latest'])}
      </div>
      <details ${['venue', 'bike', 'country', 'number', 'team', 'state', 'start_max', 'start_min', 'age_max', 'age_min', 'round', 'holeshot', 'conditions', 'rider', 'model', 'stroke', 'gate_max', 'gate_min', 'weather', 'temp_max'].some((k) => q[k]) ? 'open' : ''}>
        <summary>More filters: track, brand, nationality, number, starts, age…</summary>
        <div class="finder-row">
          ${sel('venue', m.venues.map((v) => v.value), ['Track', 'Any'])}
          ${sel('bike', m.bikes.map((b) => b.value), ['Brand', 'Any'])}
          ${sel('country', m.countries.map((c) => c.value), ['Rider country', 'Any'])}
          ${sel('model', (m.models || []).map((c) => c.value), ['Bike model', 'Any'])}
          ${sel('stroke', [{ value: '2', label: 'Two-strokes' }, { value: '4', label: 'Four-strokes' }], ['Engine', 'Either'])}
          <label class="fld"><span>Race number</span><input name="number" value="${esc(q.number || '')}" placeholder="e.g. 4"></label>
          <label class="fld"><span>Round</span><input name="round" value="${esc(q.round || '')}" placeholder="e.g. 1" inputmode="numeric"></label>
          <label class="fld"><span>Lap-1 pos. at least</span><input name="start_min" value="${esc(q.start_min || '')}" placeholder="e.g. 10" inputmode="numeric"></label>
          <label class="fld"><span>Lap-1 pos. at most</span><input name="start_max" value="${esc(q.start_max || '')}" placeholder="e.g. 3" inputmode="numeric"></label>
          <label class="fld"><span>Gate pick at most</span><input name="gate_max" value="${esc(q.gate_max || '')}" placeholder="e.g. 5" inputmode="numeric"></label>
          <label class="fld"><span>Gate pick at least</span><input name="gate_min" value="${esc(q.gate_min || '')}" placeholder="e.g. 15" inputmode="numeric"></label>
          <label class="fld"><span>Weather mentions</span><input name="weather" value="${esc(q.weather || '')}" placeholder="e.g. rain"></label>
          <label class="fld"><span>Temp °F at most</span><input name="temp_max" value="${esc(q.temp_max || '')}" placeholder="e.g. 45" inputmode="numeric"></label>
          <label class="fld"><span>Age under</span><input name="age_max" value="${esc(q.age_max || '')}" placeholder="e.g. 21" inputmode="decimal"></label>
          <label class="fld"><span>Age at least</span><input name="age_min" value="${esc(q.age_min || '')}" placeholder="e.g. 30" inputmode="decimal"></label>
          <label class="fld"><span>Holeshot</span><select name="holeshot">${options([{ value: '1', label: 'Took the holeshot' }, { value: '0', label: 'Didn\'t' }], q.holeshot, 'Either')}</select></label>
          <label class="fld"><span>Rider (slug)</span><input name="rider" value="${esc(q.rider || '')}" placeholder="e.g. ricky-carmichael"></label>
        </div>
      </details>
      <div class="finder-row end">
        <label class="fld"><span>Min. starts</span><input name="min" value="${esc(q.min || '')}" placeholder="${m.metrics[metric]?.minStarts || 1}" inputmode="numeric"></label>
        <label class="fld"><span>Order</span><select name="order">${options([{ value: 'desc', label: 'Highest first' }, { value: 'asc', label: 'Lowest first' }], q.order, 'Best first')}</select></label>
        <button class="btn" type="submit">Find</button>
        <a class="btn ghost" href="/finder" data-link>Reset</a>
      </div>
    </form>
    <div class="chips">${PRESETS.map(([t, p]) => `<a class="chip" href="${finderHref(p)}" data-link>${esc(t)}</a>`).join('')}</div>
    <section class="card" id="fout"><div class="loading">Loading…</div></section>`;

  $('#ff').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new URLSearchParams(new FormData(e.target));
    for (const [k, v] of [...fd]) if (!v || (k === 'group' && v === 'rider') || (k === 'session' && v === 'scored')) fd.delete(k);
    go(`/finder?${fd}`);
  });
  $('#ff').addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') $('#ff').requestSubmit(); });

  if (!m.results) { $('#fout').innerHTML = noData(); return; }
  try {
    const d = await api('stats', { ...q, limit: 100 });
    const isRider = ['rider', 'rider_season', 'rider_venue', 'rider_bike', 'rider_race'].includes(q.group || 'rider');
    $('#fout').innerHTML = `<h2>${esc(d.metric.label)} <span class="aside">by ${esc(d.group.toLowerCase())}${d.min > 1 ? ` · min. ${d.min} starts` : ''}</span></h2>
      ${d.rows.length ? `<div class="scroll"><table><thead><tr><th></th><th>${esc(d.group)}</th><th></th><th class="n">${esc(d.metric.label)}</th><th class="n">Starts</th><th class="n">Wins</th><th class="n">Years</th></tr></thead><tbody>
      ${d.rows.map((r, i) => `<tr><td class="rank">${i + 1}</td>
        <td>${isRider ? riderLink(r.label, r.slug) : r.event_id ? eventLink(r.event_id, r.label) : `<b>${esc(r.label)}</b>`}</td>
        <td class="muted small">${r.event_id && isRider ? eventLink(r.event_id, r.sub) : esc(r.sub ?? '')}</td>
        <td class="n big">${fmt(r.value, d.metric.fmt)}</td><td class="n">${n(r.starts)}</td><td class="n">${n(r.wins)}</td>
        <td class="n muted small">${r.first === r.last ? r.first : `${r.first}–${r.last}`}</td></tr>`).join('')}</tbody></table></div>`
        : empty('Nothing matches those filters. Try widening them.')}`;
  } catch (err) { $('#fout').innerHTML = empty(esc(err.message)); }
}

// ---------- Records ----------
async function recordsPage(params) {
  const m = await meta();
  const q = Object.fromEntries(params);
  app.innerHTML = `
    <h1 class="page-title">Records & oddities</h1>
    <p class="page-sub">Streaks, droughts, the youngest and oldest, the nearly-men and the one-hit wonders.</p>
    <form class="controls" id="rf">
      <div class="seg" data-name="discipline">${[['', 'Everything'], ...m.disciplines.map((d) => [d.value, disc(d.value)])].map(([v, l]) => `<button type="button" data-v="${v}" class="${(q.discipline || '') === v ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
      <div class="seg" data-name="tier">${[['', 'All classes'], ...Object.entries(TIERS)].map(([v, l]) => `<button type="button" data-v="${v}" class="${(q.tier || '') === v ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
      <select name="session">${Object.entries(m.sessions).filter(([k]) => ['scored', 'moto', 'heat', 'lcq'].includes(k)).map(([k, l]) => `<option value="${k}" ${k === (q.session || 'scored') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
    </form>
    <div id="rout"><div class="loading">Loading…</div></div>`;
  const update = (name, v) => { const p = new URLSearchParams(params); v ? p.set(name, v) : p.delete(name); go(`/records${p.toString() ? `?${p}` : ''}`); };
  $('#rf').addEventListener('click', (e) => { const b = e.target.closest('.seg button'); if (b) update(b.parentElement.dataset.name, b.dataset.v); });
  $('#rf').addEventListener('change', (e) => update('session', e.target.value === 'scored' ? '' : e.target.value));
  if (!m.results) { $('#rout').innerHTML = noData(); return; }
  const list = await api('records', q);
  $('#rout').innerHTML = list.length ? `<div class="grid2">${list.map((rec) => `
    <section class="card"><h2>${esc(rec.title)}${rec.note ? ` <span class="aside">${esc(rec.note)}</span>` : ''}</h2>
      <table><tbody>${rec.rows.slice(0, 10).map((r, i) => `<tr><td class="rank">${i + 1}</td>
        <td>${r.slug ? riderLink(r.label, r.slug) : `<b>${esc(r.label)}</b>`}<div class="muted small">${r.event_id ? eventLink(r.event_id, r.sub) : esc(r.sub ?? '')}${r.start ? ` · ${date(r.start)} – ${date(r.finish)}` : ''}</div></td>
        <td class="n big">${fmt(r.value, rec.fmt)}</td></tr>`).join('')}</tbody></table></section>`).join('')}</div>` : empty('No records for that combination.');
}

// ---------- Seasons ----------
async function seasonsPage() {
  const m = await meta();
  if (!m.results) { app.innerHTML = `<h1 class="page-title">Seasons</h1>${noData()}`; return; }
  const by = {};
  for (const d of m.disciplines) by[d.value] = [];
  const years = await Promise.all(m.disciplines.map((d) => api('stats', { metric: 'races', group: 'season', discipline: d.value, limit: 200, order: 'desc' }).then((r) => [d.value, r.rows])));
  app.innerHTML = `<h1 class="page-title">Seasons</h1><p class="page-sub">Every round, every winner and the final standings.</p>
    ${years.map(([dv, rows]) => `<section class="card"><h2>${esc(disc(dv))} <span class="aside">${rows.length} seasons</span></h2>
      <div class="season-grid">${rows.map((r) => Number(r.label)).sort((a, b) => b - a).map((y) => `<a href="/season/${esc(dv)}/${y}" data-link>${y}</a>`).join('')}</div></section>`).join('')}`;
}

async function seasonPage(dv, year) {
  loading();
  const [, d] = await Promise.all([meta(), api('season', { discipline: dv, season: year })]);
  document.title = `${year} ${disc(dv)} · Moto Stats`;
  const champs = {};
  for (const s of d.standings) (champs[`${s.series} · ${cls(s.class, s.region)}`] ||= []).push(s);
  const leaders = {};
  for (const l of d.leaders) (leaders[l.class] ||= []).push(l);
  const ll = META.metrics.laps_led.available, hs = META.metrics.holeshots.available;
  app.innerHTML = `
    <h1 class="page-title">${year} ${esc(disc(dv))}</h1>
    <div class="controls"><a class="btn ghost" href="/season/${esc(dv)}/${year - 1}" data-link>← ${year - 1}</a><a class="btn ghost" href="/season/${esc(dv)}/${year + 1}" data-link>${year + 1} →</a>
      <a class="btn ghost" href="${finderHref({ discipline: dv, from: year, to: year, metric: 'wins' })}" data-link>Every stat for this season →</a></div>
    ${d.story.length ? `<section class="card story"><h2>The ${year} season <span class="aside">${d.source ? `<a href="${esc(d.source)}" rel="noopener">Racer X's season story →</a>` : ''}</span></h2>
      ${d.story.map((st) => `<div class="story-block"><h3>${esc(className(st))}</h3><p>${storyText(st, year)}</p></div>`).join('')}</section>` : ''}
    <section class="card"><h2>Rounds</h2><div class="scroll"><table><thead><tr><th>Rd</th><th>Date</th><th>Event</th><th>Winners</th></tr></thead><tbody>
      ${d.events.map((e) => `<tr><td class="rank">${e.round ?? ''}</td><td class="muted small">${date(e.date)}</td>
        <td>${eventLink(e.id, e.name || e.venue)}<div class="muted small">${esc([e.venue !== e.name && e.venue, e.city, e.state].filter(Boolean).join(', '))}${e.conditions ? ` · ${esc(e.conditions)}` : ''}</div></td>
        <td class="small">${(e.winners || '').split('|').filter(Boolean).map((w) => { const [c, nm, sl] = w.split('~'); return `<div><span class="muted">${esc(c)}</span> ${riderLink(nm, sl)}</div>`; }).join('')}</td></tr>`).join('')}
    </tbody></table></div></section>
    <div class="grid2">
      ${Object.entries(champs).map(([k, rows]) => `<section class="card"><h2>${esc(k)} <span class="aside">Final standings</span></h2><table><tbody>
        ${rows.slice(0, 20).map((s) => `<tr><td class="rank">${s.pos}</td><td>${riderLink(s.name, s.slug)} <span class="muted small">${esc(s.country || '')}</span></td><td class="n big">${n(s.points)}</td></tr>`).join('')}</tbody></table></section>`).join('')}
      ${Object.entries(leaders).map(([c, rows]) => `<section class="card"><h2>${esc(c)} <span class="aside">Wins & podiums</span></h2><table><thead><tr><th>Rider</th><th class="n">Wins</th><th class="n">Podiums</th>${ll ? '<th class="n">Laps led</th>' : ''}${hs ? '<th class="n">Holeshots</th>' : ''}</tr></thead><tbody>
        ${rows.map((l) => `<tr><td>${riderLink(l.name, l.slug)}</td><td class="n big">${n(l.wins)}</td><td class="n">${n(l.podiums)}</td>${ll ? `<td class="n">${n(l.laps_led)}</td>` : ''}${hs ? `<td class="n">${n(l.holeshots)}</td>` : ''}</tr>`).join('')}</tbody></table></section>`).join('')}
    </div>`;
}

// ---------- written season recap, built only from the results ----------
const className = (st) => `${TIERS[st.tier] || st.class}${st.region ? ` ${st.region}` : ''}${st.tier !== 'women' && st.class !== (st.tier === 'premier' ? '450' : '250') ? ` (${st.class}cc)` : ''}`;
const R = (x) => (x ? riderLink(x.name, x.slug) : '');
const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
const listAnd = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
function storyText(st, year) {
  const out = [];
  const c = st.champion;
  if (c) {
    let line = `${R(c)} ${st.defended ? 'defended the title' : 'won the championship'}`;
    if (c.bikes) line += ` on ${esc(c.bikes.split(',')[0])}`;
    if (st.margin !== null && st.runner_up) {
      line += st.margin === 0 ? `, level on points with ${R(st.runner_up)} and taking it on the tiebreaker`
        : st.margin <= 5 ? `, edging ${R(st.runner_up)} by just ${plural(st.margin, 'point')}`
        : st.margin >= 50 ? `, a runaway ${st.margin} points clear of ${R(st.runner_up)}`
        : ` by ${plural(st.margin, 'point')} over ${R(st.runner_up)}`;
    }
    line += '.';
    if (c.starts) line += ` ${c.wins ? `${plural(c.wins, 'win')} and ${plural(c.podiums, 'podium')}` : `Not a single win, but ${plural(c.podiums, 'podium')}`} from ${c.starts} starts.`;
    if (!st.defended && st.previous && st.previous.slug !== c.slug) line += ` Last year's champion was ${R(st.previous)}.`;
    out.push(line);
  }
  if (st.most_wins && (!c || st.most_wins.slug !== c.slug) && st.most_wins.wins) {
    out.push(`${R(st.most_wins)} won the most races (${st.most_wins.wins}) but ${c ? 'not the title' : 'there were no final standings recorded'}.`);
  }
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
  if (st.laps_led) out.push(`${R(st.laps_led)} led the most laps (${st.laps_led.laps}).`);
  if (st.holeshots) out.push(`Most holeshots: ${R(st.holeshots)} (${st.holeshots.n}).`);
  return out.join(' ');
}

async function eventPage(id) {
  loading();
  const [, d] = await Promise.all([meta(), api(`event/${id}`)]);
  const e = d.event;
  document.title = `${e.season} ${e.name || e.venue} · Moto Stats`;
  const classes = [...new Set(d.races.map((r) => cls(r.class, r.region)))];
  app.innerHTML = `
    <div class="eyebrow">${esc(e.series)} · ${e.season}${e.round ? ` · Round ${e.round}` : ''}</div>
    <h1 class="page-title">${esc(e.name || e.venue)}</h1>
    <p class="page-sub">${esc([e.venue !== e.name && e.venue, e.city, e.state, e.country].filter(Boolean).join(', '))} · ${date(e.date)}${e.conditions ? ` · ${esc(e.conditions)}` : ''}
      · <a href="/season/${esc(e.discipline)}/${e.season}" data-link>${e.season} season</a></p>
    ${classes.map((c) => `<h2 class="class-h">${esc(c)}</h2><div class="grid2">${d.races.filter((r) => cls(r.class, r.region) === c).map(raceCard).join('')}</div>`).join('')}`;
}
function raceCard(r) {
  const has = (k) => r.results.some((x) => x[k] !== null && x[k] !== undefined);
  const cols = [['gate', 'Gate'], ['start_pos', 'Lap 1'], ['laps_led', 'Led'], ['best_lap_ms', 'Best lap'], ['gap', 'Gap'], ['points', 'Pts']].filter(([k]) => has(k));
  return `<section class="card"><h2>${esc(r.label || KIND[r.kind])}${r.laps ? ` <span class="aside">${r.laps} laps</span>` : ''}</h2><div class="scroll"><table>
    <thead><tr><th class="n">Pos</th><th>Rider</th><th>Bike</th>${cols.map(([, l]) => `<th class="n">${l}</th>`).join('')}</tr></thead><tbody>
    ${r.results.map((x) => `<tr><td class="n">${posBadge(x.pos, x.status)}</td>
      <td>${x.number ? `<span class="muted small">#${esc(x.number)}</span> ` : ''}${riderLink(x.name, x.slug)}${x.holeshot ? ' <span title="Holeshot">⚡</span>' : ''}${x.best_lap_rank === 1 ? ' <span class="chip">fastest lap</span>' : ''}</td>
      <td class="small">${esc(x.bike || '')}</td>
      ${cols.map(([k]) => `<td class="n small">${k === 'best_lap_ms' ? fmt(x[k], 'time') : k === 'gap' ? esc(x.gap || '') : n(x[k])}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div></section>`;
}

// ---------- Head to head ----------
async function comparePage(params) {
  const m = await meta();
  const q = Object.fromEntries(params);
  app.innerHTML = `
    <h1 class="page-title">Head to head</h1>
    <p class="page-sub">Career numbers side by side, and every race they both finished.</p>
    <div class="vs">
      <div class="picker"><input id="pa" placeholder="First rider" autocomplete="off" value="${esc(q.a || '')}"><div class="hits" id="ha" hidden></div></div>
      <div class="mid">VS</div>
      <div class="picker"><input id="pb" placeholder="Second rider" autocomplete="off" value="${esc(q.b || '')}"><div class="hits" id="hb" hidden></div></div>
    </div>
    <div class="controls gap-top">
      <select id="cd">${options(m.disciplines.map((d) => ({ value: d.value, label: disc(d.value) })), q.discipline, 'All disciplines')}</select>
      <select id="ct">${options(Object.entries(TIERS).map(([value, label]) => ({ value, label })), q.tier, 'All classes')}</select>
    </div>
    <div id="cout"></div>`;
  const set = (k, v) => { const p = new URLSearchParams(params); v ? p.set(k, v) : p.delete(k); go(`/compare?${p}`); };
  searchBox($('#pa'), $('#ha'), (h) => set('a', h.slug));
  searchBox($('#pb'), $('#hb'), (h) => set('b', h.slug));
  $('#cd').addEventListener('change', (e) => set('discipline', e.target.value));
  $('#ct').addEventListener('change', (e) => set('tier', e.target.value));
  if (!q.a || !q.b) { $('#cout').innerHTML = m.results ? '' : noData(); return; }
  const d = await api('compare', q);
  $('#pa').value = d.riders[0].name; $('#pb').value = d.riders[1].name;
  const [A, B] = d.summaries;
  const rows = [['titles', 'Championships'], ['wins', 'Wins'], ['podiums', 'Podiums'], ['top5', 'Top 5s'], ['starts', 'Starts', true], ['win_pct', 'Win %', false, 'pct'],
    ['podium_pct', 'Podium %', false, 'pct'], ['avg_finish', 'Average finish', false, 'dec', true], ['laps_led', 'Laps led'], ['holeshots', 'Holeshots'],
    ['avg_start', 'Avg lap-1 position', false, 'dec', true], ['fastest_laps', 'Fastest laps'], ['venues_won', 'Tracks won at'], ['seasons', 'Seasons', true]]
    .filter(([k]) => A[k] !== null || B[k] !== null);
  const h = d.h2h;
  app.querySelector('#cout').innerHTML = `
    <section class="card"><table class="stat-rows"><thead><tr><th>${riderLink(d.riders[0].name, d.riders[0].slug)}</th><th></th><th>${riderLink(d.riders[1].name, d.riders[1].slug)}</th></tr></thead><tbody>
      ${rows.map(([k, l, neutral, f, low]) => {
        const a = A[k], b = B[k], aw = !neutral && a !== b && a !== null && b !== null && (low ? a < b : a > b), bw = !neutral && a !== b && a !== null && b !== null && !aw;
        return `<tr><td class="${aw ? 'win' : ''}">${fmt(a, f)}</td><td class="l">${l}</td><td class="${bw ? 'win' : ''}">${fmt(b, f)}</td></tr>`;
      }).join('')}</tbody></table></section>
    <section class="card"><h2>When they raced each other <span class="aside">${n(h.races)} races both finished</span></h2>
      ${h.races ? `<div class="h2h-bar"><div class="a" data-w="${h.a_ahead}">${h.a_ahead}</div><div class="b" data-w="${h.b_ahead}">${h.b_ahead}</div></div>
      <div class="small muted">${esc(d.riders[0].name)} finished ahead ${h.a_ahead} times; ${esc(d.riders[1].name)} ${h.b_ahead}.</div>
      <div class="scroll"><table><thead><tr><th>Date</th><th>Race</th><th>Class</th><th class="n">${esc(d.riders[0].name.split(' ').at(-1))}</th><th class="n">${esc(d.riders[1].name.split(' ').at(-1))}</th></tr></thead><tbody>
      ${h.list.slice(0, 300).map((r) => `<tr><td class="muted small">${date(r.date)}</td><td>${eventLink(r.event_id, r.name || r.venue)}</td><td class="small">${esc(r.class)} ${esc(r.label || '')}</td>
        <td class="n">${posBadge(r.a_pos)}</td><td class="n">${posBadge(r.b_pos)}</td></tr>`).join('')}</tbody></table></div>` : empty('They never finished the same race.')}
    </section>`;
  // Size the bar segments with the flex-grow property (no inline styles under the CSP).
  app.querySelectorAll('.h2h-bar div').forEach((el) => { el.style.flexGrow = el.dataset.w || '0'; });
}

// ---------- router ----------
const ROUTES = [
  [/^\/$/, () => home()],
  [/^\/rider\/([\w-]+)$/, (m) => riderPage(m[1])],
  [/^\/(?:finder|leaders)$/, (m, p) => finder(p)],
  [/^\/records$/, (m, p) => recordsPage(p)],
  [/^\/seasons$/, () => seasonsPage()],
  [/^\/season\/(\w+)\/(\d{4})$/, (m) => seasonPage(m[1], +m[2])],
  [/^\/event\/(\d+)$/, (m) => eventPage(m[1])],
  [/^\/compare$/, (m, p) => comparePage(p)],
];
async function render() {
  const { pathname, search } = location;
  document.title = 'Moto Stats · Words with Winston';
  document.querySelectorAll('.top nav a').forEach((a) => {
    const h = a.getAttribute('href');
    a.classList.toggle('on', h === '/' ? pathname === '/' || pathname.startsWith('/rider') : pathname.startsWith(h) || (h === '/seasons' && /^\/(season|event)\//.test(pathname)));
  });
  for (const [re, fn] of ROUTES) {
    const m = pathname.match(re);
    if (!m) continue;
    try { await fn(m, new URLSearchParams(search)); } catch (err) { app.innerHTML = empty(`<b>Couldn't load that.</b> ${esc(err.message)}`); }
    return;
  }
  app.innerHTML = empty('Page not found. <a href="/" data-link>Back to search</a>');
}
function go(href) { history.pushState(null, '', href); window.scrollTo(0, 0); render(); }
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || a.target) return;
  e.preventDefault(); go(a.getAttribute('href'));
});
addEventListener('popstate', render);
render();
