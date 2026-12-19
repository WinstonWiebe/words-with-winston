// Turn the cached Racer X Vault pages into SQL for the D1 database.
//   node scraper/parse.js   → scraper/out/data.sql (wipes and refills every table)
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addAma, addAmaOld } from './ama-parse.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE = join(HERE, 'cache');
const read = (p) => readFile(join(CACHE, p.replace(/^\//, '') + '.html'), 'utf8').catch(() => null);

const DISCIPLINE = { sx: 'SX', mx: 'MX', smx: 'SMX', wmx: 'WMX' };
const SERIES = { SX: 'AMA Supercross', MX: 'AMA Pro Motocross', SMX: 'SuperMotocross', WMX: "Women's Motocross" };
const SKIP_CLASSES = new Set(['smx-next']); // amateur support series

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&rsquo;|&#039;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
  .replace(/&eacute;/g, 'é').replace(/&[a-z]+;/g, '');
const clean = (s) => decode(String(s ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

// ---------- classes ----------
// The Vault names classes by era ("250sx" was the premier class in 1985, "sx-lites-w" the
// West 250 class in 2010). Map each to a displacement, a region and a tier:
// premier = today's 450 class, lites = today's 250 class, middle = 250cc while 500cc existed.
export function classify(code, season, discipline) {
  const c = code.toLowerCase().replace(/\s+/g, '-');
  let region = null;
  if (/shootout|showdown/.test(c)) region = 'Showdown';
  else if (/(^|-)e(-|$)|esx|east|ewsx/.test(c) && !/ewsx/.test(c)) region = 'East';
  else if (/(^|-)w(-|$)|wsx|west/.test(c)) region = 'West';
  if (/ewsx/.test(c)) region = 'East/West';
  if (discipline === 'WMX' || /wmx/.test(c)) return { cls: 'WMX', tier: 'women', region: null };
  const disp = (c.match(/(125|250|450|500)/) || [])[1];
  if (/lites|shootout/.test(c)) return { cls: season >= 2006 ? '250' : '125', tier: 'lites', region };
  if (disp === '125') return { cls: '125', tier: 'lites', region };
  if (disp === '500') return { cls: '500', tier: 'premier', region };
  if (disp === '450') return { cls: '450', tier: 'premier', region };
  if (disp === '250') {
    if (season >= 2006 || region) return { cls: '250', tier: 'lites', region };
    if (discipline === 'MX' && season <= 1993) return { cls: '250', tier: 'middle', region };
    return { cls: '250', tier: 'premier', region };
  }
  // Plain "SX" / "MX": the premier class of that era.
  return { cls: season >= 2003 ? '450' : '250', tier: 'premier', region };
}

// ---------- bikes ----------
const BRANDS = ['Husqvarna', 'Kawasaki', 'Yamaha', 'Suzuki', 'Honda', 'KTM', 'GasGas', 'Gas Gas', 'Triumph', 'Ducati', 'Beta', 'TM', 'CCM', 'Maico',
  'CZ', 'Bultaco', 'Montesa', 'Ossa', 'Penton', 'Can-Am', 'ATK', 'Cobra', 'BSA', 'Greeves', 'Hodaka', 'Rokon', 'Puch', 'SWM', 'Fantic', 'Cagiva', 'Aprilia', 'Vor', 'Husaberg', 'Sherco', 'Stark', 'Jawa', 'Harley-Davidson', 'Ossa'];
export function bike(machine, brandSlug, season) {
  const m = clean(machine);
  let brand = BRANDS.find((b) => m.toLowerCase().startsWith(b.toLowerCase()));
  if (!brand && brandSlug) brand = brandSlug.split('-').map((w) => (w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
  if (brand === 'Gas Gas') brand = 'GasGas';
  const model = brand ? m.slice(brand.length).trim() || null : m || null;
  // Before 1997 the pro field was all two-strokes; from 1997 to 2003 the Vault gives no model, so it's unknown.
  return { brand: brand || null, model, stroke: model ? stroke(model, season) : brand && season < 1997 ? 2 : null };
}
// Two-stroke or four-stroke, from the model name. Four-strokes say so (CRF, YZ450F, RM-Z, SX-F, FC ...);
// anything at 350cc+ after 1997 is a four-stroke too (KTM's "350" or "450" with no suffix).
function stroke(model, season) {
  const m = model.toUpperCase().replace(/\s+/g, '');
  if (/CRF|RM-?Z|SX-?F|XC-?F|EXC-?F|^FC|^FE|^MC\d+F|KX\d+F|YZ\d+F|YZF|\d+F$|\dF\b|FX\d|TM\d+F|RR4T|4T|FOUR|XR|XL|SM\d/.test(m)) return 4;
  const disp = Number((m.match(/(\d{3})/) || [])[1]);
  if (season >= 1997 && [350, 400, 426, 449, 450, 505].includes(disp)) return 4;
  if (/^(CR|YZ|KX|RM|SX|TC|MC|EC|XC|CZ|WR|MX|PE|DT|ATK|GP)/.test(m) || disp) return 2;
  return null;
}

// ---------- places ----------
const STATES = new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(' '));
const CA_PROV = new Set('AB BC MB NB NL NS ON PE QC SK'.split(' '));
export function place(s) {
  const parts = clean(s).split(',').map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return { city: null, state: null, country: null };
  const last = parts.at(-1);
  if (STATES.has(last)) return { city: parts.slice(0, -1).join(', ') || null, state: last, country: 'USA' };
  if (CA_PROV.has(last)) return { city: parts.slice(0, -1).join(', ') || null, state: last, country: 'Canada' };
  if (/^(United States|USA|U\.S\.A\.)$/i.test(last)) {
    const st = parts.length > 1 && STATES.has(parts.at(-2)) ? parts.at(-2) : null;
    return { city: parts.slice(0, st ? -2 : -1).join(', ') || null, state: st, country: 'USA' };
  }
  return { city: parts.slice(0, -1).join(', ') || null, state: null, country: last };
}

// ---------- tables in a page ----------
function tables(html) {
  const out = [];
  for (const t of html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/g)) {
    const head = [...t[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => clean(m[1]));
    const rows = [...t[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1])).filter((r) => r.length);
    out.push({ head, rows, index: t.index });
  }
  return out;
}
const posOf = (v) => { const s = clean(v); const n = parseInt(s, 10); return Number.isFinite(n) && n > 0 ? { pos: n, status: null } : { pos: null, status: s ? s.toUpperCase().slice(0, 6) : null }; };

// ---------- build ----------
const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

async function main() {
  const riders = new Map(); // slug -> {id, name, hometown...}
  const events = []; const races = []; const results = []; const standings = [];
  const eventKey = new Map();
  const rider = (slug, name, hometown) => {
    let r = riders.get(slug);
    if (!r) riders.set(slug, (r = { id: riders.size + 1, slug, name: clean(name), hometown: null }));
    if (hometown && !r.hometown) r.hometown = clean(hometown);
    return r;
  };

  const years = (await readdir(CACHE)).filter((d) => /^\d{4}$/.test(d)).sort();
  for (const y of years) {
    const season = Number(y);
    for (const d of (await readdir(join(CACHE, y)).catch(() => [])).sort()) {
      const discipline = DISCIPLINE[d]; if (!discipline) continue;
      const list = await read(`${y}/${d}/races`); if (!list) continue;
      // Listing: one <li> per event with its name and links to each class's race page.
      const items = [...list.matchAll(/<li class="clearfix">([\s\S]*?)<\/li>/g)];
      let round = 0;
      for (const [, li] of items) {
        const links = [...li.matchAll(/href="\/(\d{4}-\d{2}-\d{2})\/([^/"]+)\/([^"]+)"/g)];
        if (!links.length) continue;
        const name = clean((li.match(/<h2>([\s\S]*?)<\/h2>/) || [])[1]);
        const date = links[0][1];
        const key = `${discipline}|${date}|${links[0][3]}`;
        let ev = eventKey.get(key);
        if (!ev) {
          ev = { id: events.length + 1, src_id: `${date}/${discipline}/${links[0][3]}`, discipline, series: SERIES[discipline], season, round: ++round, name, date };
          events.push(ev); eventKey.set(key, ev);
        }
        // At an East/West Showdown the Vault also lists each region's riders in their own order;
        // that's the same race again, so keep only the combined Showdown result.
        const hasShowdown = links.some(([, , c]) => classify(c, season, discipline).region === 'Showdown');
        for (const [, , code, venueSlug] of links) {
          if (SKIP_CLASSES.has(code)) continue;
          const kk = classify(code, season, discipline);
          if (hasShowdown && kk.tier === 'lites' && kk.region !== 'Showdown') continue;
          const page = await read(`${date}/${code}/${venueSlug}`); if (!page) continue;
          if (!ev.venue) {
            const vm = page.match(/<a href="\/venue\/[^"]+">([\s\S]*?)<\/a><br>\s*([^<]*)/);
            if (vm) { ev.venue = clean(vm[1]); Object.assign(ev, place(vm[2])); }
            else ev.venue = name;
          }
          const k = classify(code, season, discipline);
          const t = tables(page)[0]; if (!t) continue;
          const col = (re) => t.head.findIndex((h) => re.test(h));
          const iPos = col(/^(overall|pos|position)$/i), iRider = col(/rider/i), iHome = col(/hometown/i), iBike = col(/machine|bike/i);
          const motoCols = t.head.map((h, i) => [h, i]).filter(([h]) => /^moto \d|^race \d/i.test(h));
          const mk = (kind, label) => { const r = { id: races.length + 1, event_id: ev.id, cls: k.cls, region: k.region, tier: k.tier, kind, label }; races.push(r); return r; };
          const main = mk(discipline === 'SX' || (!motoCols.length && discipline !== 'MX') ? 'main' : 'overall', discipline === 'SX' ? 'Main Event' : 'Overall');
          const motos = motoCols.map(([h]) => mk(/race/i.test(h) ? 'main' : 'moto', h.replace(/^race/i, 'Race').replace(/^moto/i, 'Moto')));
          // An SMX round's "Race 1/2" are main-event-style races; its first column is the round overall.
          if (motoCols.length && discipline !== 'MX') { main.kind = 'overall'; }
          for (const row of t.rows) {
            const link = (row[iRider] || '').match(/href="\/rider\/([^/"]+)/);
            if (!link) continue;
            const r = rider(link[1], row[iRider], iHome >= 0 ? row[iHome] : null);
            const b = iBike >= 0 ? bike(row[iBike], ((row[iBike] || '').match(/\/brand\/([^"]+)/) || [])[1], season) : {};
            const base = { rider_id: r.id, bike: b.brand, model: b.model, stroke: b.stroke };
            results.push({ race_id: main.id, ...posOf(row[iPos >= 0 ? iPos : 0]), ...base });
            motoCols.forEach(([, i], j) => { const p = posOf(row[i]); if (p.pos || p.status) results.push({ race_id: motos[j].id, ...p, ...base }); });
          }
        }
      }
      // Final standings, one table per class under an <h3> label.
      const pts = await read(`${y}/${d}/points`);
      if (pts) {
        const body = pts.slice(pts.indexOf('<div id="content">'));
        for (const m of body.matchAll(/<h3>([\s\S]*?)<\/h3>\s*<table[^>]*>([\s\S]*?)<\/table>/g)) {
          const label = clean(m[1]);
          if (/next/i.test(label)) continue;
          const k = classify(label, season, discipline);
          for (const t of tables(`<table>${m[2]}</table>`)) {
            const iP = t.head.findIndex((h) => /points/i.test(h));
            for (const row of t.rows) {
              const link = (row[1] || '').match(/href="\/rider\/([^/"]+)/); if (!link) continue;
              const pos = parseInt(clean(row[0]), 10); if (!pos) continue;
              const r = rider(link[1], row[1], row[2]);
              standings.push({ discipline, series: SERIES[discipline], season, cls: k.cls, region: k.region || '', rider_id: r.id, pos, points: parseInt(clean(row[iP]), 10) || null });
            }
          }
        }
      }
    }
  }

  // Merge the official AMA timing archive (2013+): numbers, laps led, holeshots, heats, LCQs, qualifying ...
  const ama = await addAma({ riders, events, races, results, classify }, join(CACHE, 'ama'));
  console.log(`AMA archive: ${ama.events} events merged, ${ama.matched} Vault results enriched, ${ama.added} results added`);
  if (ama.unmatchedEvents.length) console.log(`  no Vault event on these dates: ${ama.unmatchedEvents.join(', ')}`);
  // ... and the older supercross timing archive (2003-2012): laps led, lap-one order, gate picks, best laps, heats, LCQs.
  const old = await addAmaOld({ riders, events, races, results, classify }, join(CACHE, 'amaold'));
  console.log(`AMA 2003-2012 supercross archive: ${old.events} rounds merged, ${old.matched} Vault results enriched, ${old.added} results added`);
  if (old.unmatchedEvents.length) console.log(`  no Vault event for: ${old.unmatchedEvents.join(', ')}`);

  // Riders: hometown → city/state/country.
  // Rebuild every table from src/schema.sql, so schema changes go live with the data.
  const schema = await readFile(join(HERE, '..', 'src', 'schema.sql'), 'utf8');
  const lines = ['PRAGMA defer_foreign_keys = true;', ...['laps', 'results', 'standings', 'races', 'events', 'riders'].map((t) => `DROP TABLE IF EXISTS ${t};`), schema];
  const batch = (table, cols, rows) => {
    for (let i = 0; i < rows.length; i += 200) {
      lines.push(`INSERT OR IGNORE INTO ${table} (${cols.join(',')}) VALUES\n${rows.slice(i, i + 200).map((r) => `(${r.map(q).join(',')})`).join(',\n')};`);
    }
  };
  batch('riders', ['id', 'src_id', 'slug', 'name', 'hometown', 'state', 'country'], [...riders.values()].map((r) => {
    const p = place(r.hometown || '');
    return [r.id, r.slug, r.slug, r.name, r.hometown || null, p.state || null, p.country || null];
  }));
  batch('events', ['id', 'src_id', 'discipline', 'series', 'season', 'round', 'name', 'venue', 'city', 'state', 'country', 'date', 'conditions', 'temp_f'],
    events.map((e) => [e.id, e.src_id, e.discipline, e.series, e.season, e.round, e.name, e.venue || e.name, e.city, e.state, e.country, e.date, e.conditions, e.temp_f]));
  batch('races', ['id', 'event_id', 'class', 'region', 'tier', 'kind', 'label', 'laps'], races.map((r) => [r.id, r.event_id, r.cls, r.region, r.tier, r.kind, r.label, r.laps]));
  const COLS = ['race_id', 'rider_id', 'pos', 'status', 'number', 'bike', 'model', 'stroke', 'team', 'points', 'laps', 'laps_led', 'holeshot', 'start_pos', 'gate', 'best_lap_ms', 'best_lap_rank', 'gap', 'gap_ms'];
  batch('results', COLS, results.map((r) => COLS.map((c) => r[c] ?? null)));
  // Standings: if a class has the same rider twice (East and West tables both labelled the same), keep the first.
  batch('standings', ['discipline', 'series', 'season', 'class', 'region', 'rider_id', 'pos', 'points'],
    standings.map((s) => [s.discipline, s.series, s.season, s.cls, s.region, s.rider_id, s.pos, s.points]));
  lines.push(`INSERT INTO meta (key, value) VALUES ('updated_at', '${new Date().toISOString()}') ON CONFLICT(key) DO UPDATE SET value = excluded.value;`);

  await mkdir(join(HERE, 'out'), { recursive: true });
  await writeFile(join(HERE, 'out', 'data.sql'), lines.join('\n') + '\n');
  console.log(`${riders.size} riders, ${events.length} events, ${races.length} races, ${results.length} results, ${standings.length} standings rows → scraper/out/data.sql`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
