// Parse the official AMA timing archive (cached by ama-crawl.js) and merge it into the
// Vault data: race numbers, teams, laps, gaps, best laps, gate picks, lap-1 positions,
// laps led and holeshots for mains and motos, plus heats, semis, LCQs and qualifying,
// which the Vault doesn't have at all.
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const MONTHS = { JANUARY: 1, FEBRUARY: 2, MARCH: 3, APRIL: 4, MAY: 5, JUNE: 6, JULY: 7, AUGUST: 8, SEPTEMBER: 9, OCTOBER: 10, NOVEMBER: 11, DECEMBER: 12 };
const isoDay = (s) => {
  const m = String(s).toUpperCase().match(/([A-Z]+)\s+(\d{1,2}),\s*(\d{4})/);
  return m && MONTHS[m[1]] ? `${m[3]}-${String(MONTHS[m[1]]).padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
};
const ms = (t) => {
  const m = String(t).match(/^(?:(\d+):)?(\d+)\.(\d{1,3})$/);
  return m ? (Number(m[1] || 0) * 60 + Number(m[2])) * 1000 + Number(m[3].padEnd(3, '0')) : null;
};
export const norm = (name) => String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\b(jr|sr|ii|iii)\b\.?/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
const shortKey = (n) => { const p = norm(n).split(' '); return p.length > 1 ? `${p[0]} ${p.at(-1)}` : p[0]; };
const last = (n) => norm(n).split(' ').at(-1);
const slugify = (n) => norm(n).replace(/ /g, '-');

const lines = (txt) => (txt || '').split('\n');
const body = (txt) => { const i = txt.indexOf('SEASON STATISTICS'); return i >= 0 ? txt.slice(0, i) : txt; };

// "PROVISIONAL RESULTS": pos, number, rider, hometown, bike, interval, best lap, team.
function parseRes(txt) {
  const out = [];
  let laps = null;
  const all = lines(body(txt));
  for (let i = 0; i < all.length; i++) {
    let l = all[i];
    const head = l.match(/^\s*(\d+|DNF|DNS|DQ|DSQ)\s+(\d+)\s+(\S.*)$/);
    if (!head) continue;
    // Long bike names wrap the interval onto the next line.
    if (!/(\d+\s+Laps?|\+[\d:.]+|DNF|DNS|DQ|--)\s+([\d:]*\d\.\d{3}|-+[-.:]*)/.test(l) && all[i + 1] && /^\s{20,}(\+|\d+\s+Lap)/.test(all[i + 1])) l += ' ' + all[++i];
    const m = l.match(/^\s*(\S+)\s+(\d+)\s+(.+?)\s+(\d+\s+Laps?|\+[\d:.]+|DNF|DNS|DQ|-{2,})\s+([\d:]*\d\.\d{3}|-+[-.:]*)\s*(.*)$/);
    if (!m) continue;
    const [, pos, num, mid, interval, best, team] = m;
    const parts = mid.split(/\s{2,}/);
    const lapsM = interval.match(/^(\d+)\s+Laps?/);
    if (lapsM) laps = Number(lapsM[1]);
    out.push({
      pos: /^\d+$/.test(pos) ? Number(pos) : null, status: /^\d+$/.test(pos) ? null : pos.replace('DSQ', 'DQ'),
      number: num, name: parts[0].trim(), laps, gap: lapsM ? null : interval.startsWith('+') ? interval : null,
      best_lap_ms: ms(best), team: team.trim() || null,
    });
  }
  return out;
}

// "STARTING LINE-UP": gate pick order.
function parseLineup(txt) {
  const out = [];
  for (const l of lines(txt)) {
    const m = l.match(/^\s*(\d+)\s+(\d+)\s+(\S.+?)(\s{2,}|$)/);
    if (m && !/^POS/.test(l.trim())) out.push({ gate: Number(m[1]), number: m[2], name: m[3].trim() });
  }
  return out;
}

// "LAP CHART": row k lists who was k-th on each lap; the first value is lap 1.
// Plus the official "LAPS LED" table at the bottom.
function parseLap(txt) {
  const lap1 = new Map(); const led = new Map();
  let inLed = false;
  for (const l of lines(txt)) {
    if (/LAPS LED/.test(l)) { inLed = true; continue; }
    if (/LAP CHART|^\s*\d+\s+\d+\s+\d+\s+\d+\s+\d+\s+\d+/.test(l) && !inLed && /LAP CHART/.test(l)) continue;
    if (inLed) {
      const m = l.match(/^\s*(\d+)\s+\S.*?\s(\d+)\s*$/);
      if (m) led.set(m[1], Number(m[2]));
      else if (/page \d|^\s*$/.test(l)) continue;
      continue;
    }
    const m = l.match(/^\s*(?:#\d+\s+-\s+.+?\s{2,})?(\d+)\s{2,}(\d+)\b/);
    if (m && Number(m[1]) <= 60 && !lap1.has(Number(m[1]))) lap1.set(Number(m[1]), m[2]);
  }
  // number -> lap-1 position
  const start = new Map([...lap1].map(([pos, num]) => [num, pos]));
  return { start, led };
}

// "BOX SCORE" (official results, recent years): qual, holeshot, start, laps led, finish, points.
function parseBox(txt) {
  const out = new Map();
  const all = lines(body(txt));
  const header = all.find((l) => /HOLESHOT/.test(l));
  if (!header) return out;
  const hsCol = header.indexOf('HOLESHOT');
  for (const l of all) {
    const m = l.match(/^\s*(\d+)\s+(\d+)\s+\S.*?\s(\d+)?\s+(?:X\s+)?(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/);
    if (!m) continue;
    const near = l.slice(Math.max(0, hsCol - 2), hsCol + 10);
    out.set(m[2], { qual: m[3] ? Number(m[3]) : null, holeshot: /\bX\b/.test(near) ? 1 : 0, start: Number(m[4]), led: Number(m[5]), points: Number(m[7]) });
  }
  return out;
}

// Combined qualifying: pos, number, name, bike, best time.
function parseQual(txt) {
  const out = [];
  for (const l of lines(txt)) {
    const m = l.match(/^\s*(\d+)\s+(\d+)\s+(\S.+?)\s{2,}.*?\s([\d:]*\d\.\d{3})\s/);
    if (m) out.push({ pos: Number(m[1]), number: m[2], name: m[3].trim(), best_lap_ms: ms(m[4]) });
  }
  return out;
}

const header = (txt) => {
  const l = lines(txt).slice(0, 8).join('\n');
  return { date: isoDay(l), weather: (txt.match(/Condition:\s*([^\n]+?)\s{2,}|Condition:\s*([^\n]+)/) || []).slice(1).find(Boolean)?.trim() || null,
    temp: Number((txt.match(/Temp:\s*(\d+)/) || [])[1]) || null };
};

export async function addAma(ctx, dir) {
  const { riders, events, races, results, classify } = ctx;
  const ids = (await readdir(dir).catch(() => [])).filter((d) => /^[SM]\d{4}$/.test(d)).sort();
  // Indexes over the Vault data.
  const byName = new Map(); const byShort = new Map();
  const index = (r) => { byName.set(norm(r.name), r); const s = shortKey(r.name); byShort.set(s, byShort.has(s) && byShort.get(s) !== r ? null : r); };
  for (const r of riders.values()) index(r);
  const eventsByDate = new Map();
  for (const e of events) (eventsByDate.get(e.date) || eventsByDate.set(e.date, []).get(e.date)).push(e);
  const racesByEvent = new Map();
  for (const r of races) (racesByEvent.get(r.event_id) || racesByEvent.set(r.event_id, []).get(r.event_id)).push(r);
  const resultsByRace = new Map();
  for (const x of results) (resultsByRace.get(x.race_id) || resultsByRace.set(x.race_id, []).get(x.race_id)).push(x);

  const findRider = (name, hint) => {
    if (hint) return hint;
    let r = byName.get(norm(name)) || byShort.get(shortKey(name));
    if (!r) {
      let slug = slugify(name); let n = 2;
      while ([...riders.values()].some((x) => x.slug === slug)) slug = `${slugify(name)}-${n++}`;
      r = { id: riders.size + 1, slug, name: name.trim(), hometown: null };
      riders.set(slug, r); index(r);
    }
    return r;
  };
  const newRace = (ev, k, kind, label) => {
    const r = { id: races.length + 1, event_id: ev.id, cls: k.cls, region: k.region, tier: k.tier, kind, label };
    races.push(r); (racesByEvent.get(ev.id) || racesByEvent.set(ev.id, []).get(ev.id)).push(r); resultsByRace.set(r.id, []);
    return r;
  };
  let stats = { events: 0, matched: 0, added: 0, unmatchedEvents: [] };

  for (const id of ids) {
    const xml = await readFile(join(dir, id, 'SchedRes.xml'), 'utf8').catch(() => null);
    if (!xml) continue;
    const discipline = id[0] === 'S' ? 'SX' : 'MX';
    const season = 2000 + Number(id.slice(1, 3));
    const read = (f) => readFile(join(dir, id, `${f}.txt`), 'utf8').catch(() => '');
    // Sessions grouped by class.
    const sessions = [];
    for (const day of xml.matchAll(/<C D="([^"]*)">([\s\S]*?)<\/C>/g)) {
      for (const f of day[2].matchAll(/<F ([^>]*)>/g)) {
        const a = Object.fromEntries([...f[1].matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
        if (!/^[HSLF]$/.test(a.TYPE) || /futures|jr|wmx|women|amateur|vet/i.test(a.CLSNAME)) continue;
        sessions.push({ ...a, day: isoDay(day[1]) });
      }
    }
    const qualClasses = [...new Set([...xml.matchAll(/\/(\w+?)QCOVR\.pdf/gi)].map((m) => m[1]))];
    if (!sessions.length) continue;
    const date = sessions.find((s) => s.TYPE === 'F')?.day || sessions.at(-1).day;
    const ev = (eventsByDate.get(date) || []).find((e) => e.discipline === discipline || e.discipline === 'SMX')
      || (eventsByDate.get(date) || [])[0];
    if (!ev) { stats.unmatchedEvents.push(`${id} ${date}`); continue; }
    stats.events++;
    ev.ama_id = id;

    const finals = {}; // count of F sessions per class (Triple Crown has 3)
    for (const s of sessions) if (s.TYPE === 'F') finals[s.CLS] = (finals[s.CLS] || 0) + 1;

    for (const s of sessions) {
      const k = classify(s.CLSNAME.replace(/sx|mx/i, (m) => ` ${m}`).replace(/\//g, '-'), season, discipline === 'SX' ? 'SX' : 'MX');
      if (/showdown/i.test(s.CLSNAME)) k.region = 'Showdown';
      const res = parseRes(await read(`${s.SID}RES`));
      if (!res.length) continue;
      const lap = parseLap(await read(`${s.SID}LAP`));
      const gate = new Map(parseLineup(await read(`${s.SID}LINEUP`)).map((g) => [g.number, g.gate]));
      const box = parseBox(await read(`${s.SID}PRESS`));
      const h = header(await read(`${s.SID}RES`));
      if (s.TYPE === 'F' && h.weather && !ev.conditions) { ev.conditions = h.weather; ev.temp_f = h.temp; }

      // Which race is this? Mains and motos exist in the Vault already; the rest are new.
      let kind, label;
      const nth = (s.SID.match(/[HSLF](\d+)$/) || [])[1] || s.RNUM;
      if (s.TYPE === 'H') { kind = 'heat'; label = `Heat ${nth}`; }
      else if (s.TYPE === 'S') { kind = 'semi'; label = `Semi ${nth}`; }
      else if (s.TYPE === 'L') { kind = 'lcq'; label = 'LCQ'; }
      else if (discipline === 'MX') { kind = 'moto'; label = `Moto ${nth}`; }
      else if (finals[s.CLS] > 1) { kind = 'moto'; label = `Race ${nth}`; } // Triple Crown races
      else { kind = 'main'; label = 'Main Event'; }
      const vaultRaces = (racesByEvent.get(ev.id) || []).filter((r) => r.tier === k.tier && (!k.region || !r.region || r.region === k.region || k.region === 'Showdown'));
      // "250SX" with no region on a night only one region races: take the region from the Vault's race.
      if (!k.region) k.region = vaultRaces.find((r) => r.region)?.region || null;
      let race = vaultRaces.find((r) => r.kind === kind && (r.label === label || (kind === 'main' && r.kind === 'main') || (kind === 'overall')));
      if (!race) race = newRace(ev, k, kind, label);
      const leaderLaps = res.find((r) => r.laps)?.laps;
      if (leaderLaps) race.laps = leaderLaps;
      const existing = resultsByRace.get(race.id) || [];
      // best-lap ranks
      const ranked = res.filter((r) => r.best_lap_ms).sort((a, b) => a.best_lap_ms - b.best_lap_ms);
      ranked.forEach((r, i) => { r.best_lap_rank = i + 1; });

      for (const r of res) {
        // Prefer the Vault row at the same finishing position when the surname agrees.
        const samePos = existing.find((x) => x.pos && x.pos === r.pos && last(riderById(riders, x.rider_id)?.name || '') === last(r.name));
        const sameName = existing.find((x) => { const rr = riderById(riders, x.rider_id); return rr && (norm(rr.name) === norm(r.name) || shortKey(rr.name) === shortKey(r.name)); });
        const hit = samePos || sameName;
        const rider = findRider(r.name, hit ? riderById(riders, hit.rider_id) : null);
        const b = box.get(r.number);
        const extra = {
          number: r.number, team: r.team, laps: r.laps, gap: r.gap, gap_ms: r.gap ? ms(r.gap.replace('+', '')) : null, best_lap_ms: r.best_lap_ms, best_lap_rank: r.best_lap_rank || null,
          gate: gate.get(r.number) ?? null,
          start_pos: b?.start ?? lap.start.get(r.number) ?? null,
          laps_led: b?.led ?? (lap.led.size || lap.start.size ? (lap.led.get(r.number) || 0) : null),
          holeshot: b ? b.holeshot : null, points: b?.points ?? null,
        };
        if (hit) { Object.assign(hit, Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== null && v !== undefined))); stats.matched++; }
        else {
          const row = { race_id: race.id, rider_id: rider.id, pos: r.pos, status: r.status, ...extra };
          results.push(row); existing.push(row); stats.added++;
        }
      }
      resultsByRace.set(race.id, existing);
    }

    // Combined qualifying, one race per class.
    for (const cls of qualClasses) {
      const q = parseQual(await read(`${cls}QCOVR`));
      if (!q.length) continue;
      const name = xml.match(new RegExp(`CLS="${cls}" CLSNAME="([^"]+)"`))?.[1] || cls;
      if (/futures|jr|wmx|women/i.test(name)) continue;
      const k = classify(name.replace(/sx|mx/i, (m) => ` ${m}`), season, discipline);
      if (!k.region) k.region = (racesByEvent.get(ev.id) || []).find((r) => r.tier === k.tier && r.region)?.region || null;
      const race = newRace(ev, k, 'qualifying', 'Combined qualifying');
      for (const r of q) {
        const rider = findRider(r.name);
        results.push({ race_id: race.id, rider_id: rider.id, pos: r.pos, number: r.number, best_lap_ms: r.best_lap_ms, best_lap_rank: r.pos });
      }
    }
  }

  // Motocross overalls: laps led is the two motos added together.
  for (const [eid, rs] of racesByEvent) {
    for (const overall of rs.filter((r) => r.kind === 'overall')) {
      const motos = rs.filter((r) => r.kind === 'moto' && r.tier === overall.tier && r.region === overall.region);
      if (!motos.length) continue;
      for (const x of resultsByRace.get(overall.id) || []) {
        const m = motos.flatMap((r) => (resultsByRace.get(r.id) || []).filter((y) => y.rider_id === x.rider_id));
        if (m.some((y) => y.laps_led !== null && y.laps_led !== undefined)) x.laps_led = m.reduce((s, y) => s + (y.laps_led || 0), 0);
        if (m.some((y) => y.holeshot !== null && y.holeshot !== undefined)) x.holeshot = m.reduce((s, y) => s + (y.holeshot || 0), 0) ? 1 : 0;
        const n = m.find((y) => y.number); if (n && !x.number) x.number = n.number;
      }
    }
  }
  return stats;
}

let byIdCache = null;
function riderById(riders, id) {
  if (!byIdCache || byIdCache.size !== riders.size) byIdCache = new Map([...riders.values()].map((r) => [r.id, r]));
  return byIdCache.get(id);
}
