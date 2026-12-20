import STATIC from './static.js';
import { admin, articlesApi, articleMeta, media } from './articles.js';

// moto.wordswithwinston.com: a public, read-only stats API over the D1 database
// that scraper/ fills. Static pages in /public; every /api/* request comes here.
//
// The heart of it is /api/stats: pick a metric, a grouping and any filters, and it
// builds one SQL query from the whitelisted pieces below. Nothing from the URL is ever
// put into SQL except through bound parameters.

const json = (data, status = 200, maxAge = 600) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${maxAge}` },
  });

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg) => { throw new HttpError(400, msg); };
const notFound = (what) => { throw new HttpError(404, `${what} not found`); };
const int = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
const text = (v, max = 80) => (v ? String(v).trim().slice(0, max) : null);
const all = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
const one = (db, sql, ...args) => db.prepare(sql).bind(...args).first();

const FROM = `FROM results x JOIN races ra ON ra.id = x.race_id JOIN events e ON e.id = ra.event_id JOIN riders r ON r.id = x.rider_id`;
const AGE = `((julianday(e.date) - julianday(r.birthdate)) / 365.25)`;
const WIN = `(x.pos = 1)`;

// ---------- sessions ----------
// 'scored' is the race that decides the night: a supercross main event or a motocross overall.
const SESSIONS = {
  scored: { label: 'Main events & overalls', sql: `ra.kind IN ('main','overall')` },
  main: { label: 'Main events', sql: `ra.kind = 'main'` },
  overall: { label: 'Overalls', sql: `ra.kind = 'overall'` },
  moto: { label: 'Individual motos', sql: `ra.kind = 'moto'` },
  racing: { label: 'Every main & moto', sql: `ra.kind IN ('main','moto')` },
  heat: { label: 'Heat races', sql: `ra.kind = 'heat'` },
  semi: { label: 'Semis', sql: `ra.kind = 'semi'` },
  lcq: { label: 'LCQs', sql: `ra.kind = 'lcq'` },
  qualifying: { label: 'Qualifying', sql: `ra.kind = 'qualifying'` },
};

// ---------- metrics ----------
// needs: the column that must have data for the metric to mean anything (used for coverage).
// fmt: int | pct | dec | age | date | time.  asc: lower is better.  minStarts: default floor for rates.
const M = (label, expr, o = {}) => ({ label, expr, fmt: 'int', ...o });
const METRICS = {
  // results
  wins: M('Wins', `SUM(${WIN})`, { group: 'Results' }),
  podiums: M('Podiums', 'SUM(x.pos <= 3)', { group: 'Results' }),
  seconds: M('2nd places', 'SUM(x.pos = 2)', { group: 'Results' }),
  thirds: M('3rd places', 'SUM(x.pos = 3)', { group: 'Results' }),
  top5: M('Top 5s', 'SUM(x.pos <= 5)', { group: 'Results' }),
  top10: M('Top 10s', 'SUM(x.pos <= 10)', { group: 'Results' }),
  starts: M('Starts', 'COUNT(*)', { group: 'Results' }),
  win_pct: M('Win %', `ROUND(100.0 * SUM(${WIN}) / COUNT(*), 1)`, { group: 'Results', fmt: 'pct', minStarts: 20 }),
  podium_pct: M('Podium %', 'ROUND(100.0 * SUM(x.pos <= 3) / COUNT(*), 1)', { group: 'Results', fmt: 'pct', minStarts: 20 }),
  top10_pct: M('Top 10 %', 'ROUND(100.0 * SUM(x.pos <= 10) / COUNT(*), 1)', { group: 'Results', fmt: 'pct', minStarts: 20 }),
  avg_finish: M('Average finish', 'ROUND(AVG(x.pos), 2)', { group: 'Results', fmt: 'dec', asc: true, minStarts: 20 }),
  best_finish: M('Best finish', 'MIN(x.pos)', { group: 'Results', asc: true }),
  dnfs: M('DNFs', `SUM(x.status = 'DNF')`, { group: 'Results', needs: 'status' }),
  dnf_pct: M('DNF %', `ROUND(100.0 * SUM(x.status = 'DNF') / COUNT(*), 1)`, { group: 'Results', fmt: 'pct', minStarts: 20, needs: 'status' }),
  points: M('Points scored', 'SUM(x.points)', { group: 'Results', needs: 'points' }),
  avg_points: M('Points per race', 'ROUND(AVG(x.points), 2)', { group: 'Results', fmt: 'dec', minStarts: 10, needs: 'points' }),
  // leading
  laps_led: M('Laps led', 'SUM(x.laps_led)', { group: 'Leading', needs: 'laps_led' }),
  races_led: M('Races led (any lap)', 'SUM(x.laps_led > 0)', { group: 'Leading', needs: 'laps_led' }),
  laps_led_pct: M('% of laps led', 'ROUND(100.0 * SUM(x.laps_led) / NULLIF(SUM(ra.laps), 0), 1)', { group: 'Leading', fmt: 'pct', minStarts: 10, needs: 'laps_led' }),
  lead_lost: M('Led but didn\'t win', 'SUM(x.laps_led > 0 AND x.pos > 1)', { group: 'Leading', needs: 'laps_led' }),
  wire_to_wire: M('Wire-to-wire wins', 'SUM(x.pos = 1 AND x.laps_led = ra.laps)', { group: 'Leading', needs: 'laps_led' }),
  // starts
  holeshots: M('Holeshots', 'SUM(x.holeshot)', { group: 'Starts', needs: 'holeshot' }),
  holeshot_wins: M('Wins from the holeshot', 'SUM(x.holeshot = 1 AND x.pos = 1)', { group: 'Starts', needs: 'holeshot' }),
  holeshot_conv: M('Holeshot → win %', 'ROUND(100.0 * SUM(x.holeshot = 1 AND x.pos = 1) / NULLIF(SUM(x.holeshot), 0), 1)', { group: 'Starts', fmt: 'pct', needs: 'holeshot' }),
  lap1_leads: M('Led lap 1', 'SUM(x.start_pos = 1)', { group: 'Starts', needs: 'start_pos' }),
  avg_start: M('Average lap-1 position', 'ROUND(AVG(x.start_pos), 2)', { group: 'Starts', fmt: 'dec', asc: true, minStarts: 20, needs: 'start_pos' }),
  top5_starts: M('Top-5 starts', 'SUM(x.start_pos <= 5)', { group: 'Starts', needs: 'start_pos' }),
  gained: M('Positions gained after lap 1', 'SUM(x.start_pos - x.pos)', { group: 'Starts', needs: 'start_pos' }),
  avg_gained: M('Avg positions gained', 'ROUND(AVG(x.start_pos - x.pos), 2)', { group: 'Starts', fmt: 'dec', minStarts: 20, needs: 'start_pos' }),
  comeback_wins: M('Wins from 5th or worse on lap 1', 'SUM(x.pos = 1 AND x.start_pos >= 5)', { group: 'Starts', needs: 'start_pos' }),
  worst_start_win: M('Worst lap-1 spot to win from', 'MAX(CASE WHEN x.pos = 1 THEN x.start_pos END)', { group: 'Starts', needs: 'start_pos' }),
  // gate picks (supercross line-ups, 2013 on)
  avg_gate: M('Average gate pick', 'ROUND(AVG(x.gate), 2)', { group: 'Starts', fmt: 'dec', asc: true, minStarts: 10, needs: 'gate' }),
  first_gate: M('Took the first gate pick', 'SUM(x.gate = 1)', { group: 'Starts', needs: 'gate' }),
  bad_gate_wins: M('Wins from gate pick 10 or worse', 'SUM(x.pos = 1 AND x.gate >= 10)', { group: 'Starts', needs: 'gate' }),
  // margins
  win_margin: M('Average winning margin (s)', `ROUND(AVG(CASE WHEN x.pos = 1 THEN (SELECT y.gap_ms FROM results y WHERE y.race_id = x.race_id AND y.pos = 2) END) / 1000.0, 2)`, { group: 'Speed', fmt: 'dec', needs: 'gap_ms' }),
  close_wins: M('Wins by under 1 second', `SUM(x.pos = 1 AND (SELECT y.gap_ms FROM results y WHERE y.race_id = x.race_id AND y.pos = 2) < 1000)`, { group: 'Speed', needs: 'gap_ms' }),
  blowouts: M('Wins by 10+ seconds', `SUM(x.pos = 1 AND (SELECT y.gap_ms FROM results y WHERE y.race_id = x.race_id AND y.pos = 2) >= 10000)`, { group: 'Speed', needs: 'gap_ms' }),
  // speed
  fastest_laps: M('Fastest laps', 'SUM(x.best_lap_rank = 1)', { group: 'Speed', needs: 'best_lap_rank' }),
  best_lap: M('Quickest lap time', 'MIN(x.best_lap_ms)', { group: 'Speed', fmt: 'time', asc: true, needs: 'best_lap_ms' }),
  avg_lap_rank: M('Avg fastest-lap rank', 'ROUND(AVG(x.best_lap_rank), 2)', { group: 'Speed', fmt: 'dec', asc: true, minStarts: 20, needs: 'best_lap_rank' }),
  // age (needs birthdates)
  youngest_win: M('Youngest win', `MIN(CASE WHEN x.pos = 1 THEN ${AGE} END)`, { group: 'Age', fmt: 'age', asc: true, needs: 'birthdate' }),
  oldest_win: M('Oldest win', `MAX(CASE WHEN x.pos = 1 THEN ${AGE} END)`, { group: 'Age', fmt: 'age', needs: 'birthdate' }),
  youngest_podium: M('Youngest podium', `MIN(CASE WHEN x.pos <= 3 THEN ${AGE} END)`, { group: 'Age', fmt: 'age', asc: true, needs: 'birthdate' }),
  oldest_podium: M('Oldest podium', `MAX(CASE WHEN x.pos <= 3 THEN ${AGE} END)`, { group: 'Age', fmt: 'age', needs: 'birthdate' }),
  youngest_start: M('Youngest start', `MIN(${AGE})`, { group: 'Age', fmt: 'age', asc: true, needs: 'birthdate' }),
  oldest_start: M('Oldest start', `MAX(${AGE})`, { group: 'Age', fmt: 'age', needs: 'birthdate' }),
  // breadth & career
  venues_won: M('Different tracks won at', 'COUNT(DISTINCT CASE WHEN x.pos = 1 THEN e.venue END)', { group: 'Career' }),
  seasons_won: M('Seasons with a win', 'COUNT(DISTINCT CASE WHEN x.pos = 1 THEN e.season END)', { group: 'Career' }),
  brands_won: M('Brands won on', 'COUNT(DISTINCT CASE WHEN x.pos = 1 THEN x.bike END)', { group: 'Career', needs: 'bike' }),
  two_stroke_wins: M('Two-stroke wins', 'SUM(x.pos = 1 AND x.stroke = 2)', { group: 'Career', needs: 'stroke' }),
  four_stroke_wins: M('Four-stroke wins', 'SUM(x.pos = 1 AND x.stroke = 4)', { group: 'Career', needs: 'stroke' }),
  models_won: M('Bike models won on', 'COUNT(DISTINCT CASE WHEN x.pos = 1 THEN x.bike || x.model END)', { group: 'Career', needs: 'bike' }),
  brands: M('Brands raced', 'COUNT(DISTINCT x.bike)', { group: 'Career', needs: 'bike' }),
  seasons: M('Seasons raced', 'COUNT(DISTINCT e.season)', { group: 'Career' }),
  win_span: M('Years between first & last win', `ROUND((julianday(MAX(CASE WHEN x.pos = 1 THEN e.date END)) - julianday(MIN(CASE WHEN x.pos = 1 THEN e.date END))) / 365.25, 1)`, { group: 'Career', fmt: 'dec' }),
  first_win: M('First win', 'MIN(CASE WHEN x.pos = 1 THEN e.date END)', { group: 'Career', fmt: 'date', asc: true }),
  last_win: M('Most recent win', 'MAX(CASE WHEN x.pos = 1 THEN e.date END)', { group: 'Career', fmt: 'date' }),
  // counting groups (most useful when grouping by season, track, brand ...)
  winners: M('Different winners', 'COUNT(DISTINCT CASE WHEN x.pos = 1 THEN x.rider_id END)', { group: 'Counts' }),
  podium_riders: M('Different podium finishers', 'COUNT(DISTINCT CASE WHEN x.pos <= 3 THEN x.rider_id END)', { group: 'Counts' }),
  riders: M('Different riders', 'COUNT(DISTINCT x.rider_id)', { group: 'Counts' }),
  races: M('Races', 'COUNT(DISTINCT x.race_id)', { group: 'Counts' }),
  first_time_winners: M('First-time winners', `SUM(x.pos = 1 AND NOT EXISTS (SELECT 1 FROM results x2 JOIN races r2 ON r2.id = x2.race_id JOIN events e2 ON e2.id = r2.event_id
      WHERE x2.rider_id = x.rider_id AND x2.pos = 1 AND r2.kind = ra.kind AND r2.class = ra.class AND (e2.date < e.date OR (e2.date = e.date AND r2.id < ra.id))))`, { group: 'Counts' }),
};

// ---------- groupings ----------
// key: GROUP BY; cols: what to show. Rider-ish groups link to the rider page.
const GROUPS = {
  rider: { label: 'Rider', key: 'x.rider_id', cols: `r.name AS label, r.slug, r.country AS sub` },
  bike: { label: 'Brand', key: 'x.bike', cols: `x.bike AS label`, where: 'x.bike IS NOT NULL' },
  country: { label: 'Rider country', key: 'r.country', cols: `r.country AS label`, where: 'r.country IS NOT NULL' },
  state: { label: 'Rider home state', key: 'r.state', cols: `r.state AS label`, where: 'r.state IS NOT NULL' },
  venue: { label: 'Track', key: 'e.venue', cols: `e.venue AS label, e.city || COALESCE(', ' || e.state, '') AS sub` },
  season: { label: 'Season', key: 'e.season', cols: `e.season AS label` },
  decade: { label: 'Decade', key: '(e.season / 10)', cols: `(e.season / 10 * 10) || 's' AS label` },
  model: { label: 'Bike model', key: 'x.bike, x.model', cols: `x.bike || ' ' || x.model AS label`, where: 'x.model IS NOT NULL' },
  stroke: { label: 'Two-stroke vs four-stroke', key: 'x.stroke', cols: `x.stroke || '-stroke' AS label`, where: 'x.stroke IS NOT NULL' },
  number: { label: 'Race number', key: 'x.number', cols: `'#' || x.number AS label`, where: 'x.number IS NOT NULL' },
  team: { label: 'Team', key: 'x.team', cols: `x.team AS label`, where: 'x.team IS NOT NULL' },
  event: { label: 'Race', key: 'ra.id', cols: `e.season || ' ' || COALESCE(e.name, e.venue) AS label, ra.class || COALESCE(' ' || ra.region, '') || ' · ' || COALESCE(ra.label, ra.kind) AS sub, e.id AS event_id` },
  rider_season: { label: 'Rider in a season', key: 'x.rider_id, e.season', cols: `r.name AS label, r.slug, e.season AS sub` },
  rider_venue: { label: 'Rider at a track', key: 'x.rider_id, e.venue', cols: `r.name AS label, r.slug, e.venue AS sub` },
  rider_bike: { label: 'Rider on a brand', key: 'x.rider_id, x.bike', cols: `r.name AS label, r.slug, x.bike AS sub`, where: 'x.bike IS NOT NULL' },
  rider_race: { label: 'Rider in one race', key: 'x.rider_id, ra.id', cols: `r.name AS label, r.slug, e.season || ' ' || COALESCE(e.name, e.venue) || ' · ' || ra.class || COALESCE(' ' || ra.label, '') AS sub, e.id AS event_id` },
};

// ---------- filters ----------
// Every filter the Stat Finder offers. Each maps a query param to a bound condition.
const FILTERS = {
  discipline: (v) => ['e.discipline = ?', v],
  series: (v) => ['e.series = ?', v],
  tier: (v) => [`${TIER} = ?`, v],
  class: (v) => ['ra.class = ?', v],
  region: (v) => ['ra.region = ?', v],
  from: (v) => ['e.season >= ?', int(v)],
  to: (v) => ['e.season <= ?', int(v)],
  venue: (v) => ['e.venue = ?', v],
  // A track, event name or city, typed loosely: "Anaheim", "Red Bud", "Daytona".
  place: (v) => ["(REPLACE(e.venue, ' ', '') LIKE ?1x OR REPLACE(e.name, ' ', '') LIKE ?1x OR REPLACE(e.city, ' ', '') LIKE ?1x)", `%${v.replace(/\s+/g, '')}%`, 3],
  state: (v) => ['e.state = ?', v],
  event_country: (v) => ['e.country = ?', v],
  conditions: (v) => ['e.conditions = ?', v],
  bike: (v) => ['x.bike = ?', v],
  model: (v) => [`x.bike || ' ' || x.model = ?`, v],
  stroke: (v) => ['x.stroke = ?', int(v)],
  team: (v) => ['x.team = ?', v],
  number: (v) => ['x.number = ?', v],
  country: (v) => ['r.country = ?', v],
  rider: (v) => ['r.slug = ?', v],
  round: (v) => ['e.round = ?', int(v)],
  start_max: (v) => ['x.start_pos <= ?', int(v)],
  start_min: (v) => ['x.start_pos >= ?', int(v)],
  holeshot: (v) => ['x.holeshot = ?', v === '1' ? 1 : 0],
  gate_max: (v) => ['x.gate <= ?', int(v)],
  gate_min: (v) => ['x.gate >= ?', int(v)],
  weather: (v) => ['e.conditions LIKE ?', `%${v}%`],
  temp_max: (v) => ['e.temp_f <= ?', int(v)],
  temp_min: (v) => ['e.temp_f >= ?', int(v)],
  age_max: (v) => [`${AGE} < ?`, Number(v)],
  age_min: (v) => [`${AGE} >= ?`, Number(v)],
};
// races.tier: 'premier' = today's 450 class (250cc two-strokes before 2003ish, 500cc outdoors early on),
// 'lites' = today's 250 class (the 125s before 2006), 'middle' = 250cc outdoors while 500cc existed, 'women'.
const TIER = 'ra.tier';

function where(q, extra = []) {
  const conds = [SESSIONS[q.get('session')]?.sql || SESSIONS.scored.sql, ...extra];
  const args = [];
  for (const [name, fn] of Object.entries(FILTERS)) {
    const v = text(q.get(name));
    if (v === null) continue;
    const [sql, arg, times = 1] = fn(v);
    if (arg === null || Number.isNaN(arg)) continue;
    conds.push(sql.replaceAll('?1x', '?')); for (let i = 0; i < times; i++) args.push(arg);
  }
  return { sql: conds.join(' AND '), args };
}

async function stats(db, q) {
  const metric = METRICS[q.get('metric') || 'wins'] || bad('Unknown stat');
  const group = GROUPS[q.get('group') || 'rider'] || bad('Unknown grouping');
  const w = where(q, group.where ? [group.where] : []);
  const min = int(q.get('min')) ?? metric.minStarts ?? 1;
  const dir = q.get('order') === 'asc' || (q.get('order') !== 'desc' && metric.asc) ? 'ASC' : 'DESC';
  const limit = Math.min(int(q.get('limit')) || 50, 500);
  const sql = `
    SELECT ${group.cols}, ${metric.expr} AS value, COUNT(*) AS starts, SUM(${WIN}) AS wins,
           MIN(e.season) AS first, MAX(e.season) AS last
    ${FROM} WHERE ${w.sql}
    GROUP BY ${group.key}
    HAVING value IS NOT NULL ${metric.fmt === 'int' && !metric.asc ? 'AND value > 0' : ''} AND COUNT(*) >= ?
    ORDER BY value ${dir}, starts DESC LIMIT ?`;
  const rows = await all(db, sql, ...w.args, min, limit);
  return { metric: { key: q.get('metric') || 'wins', label: metric.label, fmt: metric.fmt }, group: group.label, min, rows };
}

// ---------- streaks ----------
// Consecutive starts (by date, within one discipline and class) where a condition held.
// Races a rider missed don't break a streak; a start that didn't meet the condition does.
async function streaks(db, q, cond, limit = 15) {
  const w = where(q);
  return all(db, `
    WITH s AS (
      SELECT x.rider_id, e.discipline, ra.class, e.date, e.season, (${cond}) AS hit,
             ROW_NUMBER() OVER (PARTITION BY x.rider_id, e.discipline, ra.class ORDER BY e.date, ra.id) AS rn
      ${FROM} WHERE ${w.sql}),
    g AS (SELECT *, rn - ROW_NUMBER() OVER (PARTITION BY rider_id, discipline, class, hit ORDER BY rn) AS grp FROM s)
    SELECT r.name AS label, r.slug, g.discipline || ' ' || g.class AS sub, COUNT(*) AS value, MIN(g.date) AS start, MAX(g.date) AS finish
    FROM g JOIN riders r ON r.id = g.rider_id WHERE g.hit
    GROUP BY g.rider_id, g.discipline, g.class, g.grp ORDER BY value DESC, start LIMIT ?`, ...w.args, limit);
}
const STREAKS = {
  win_streak: ['Longest win streak', `x.pos = 1`],
  podium_streak: ['Longest podium streak', `x.pos <= 3`],
  top5_streak: ['Longest top-5 streak', `x.pos <= 5`],
  top10_streak: ['Longest top-10 streak', `x.pos <= 10`],
  finish_streak: ['Most starts in a row without a DNF', `x.pos IS NOT NULL AND COALESCE(x.status, '') <> 'DNF'`],
  winless_streak: ['Longest winless streak', `COALESCE(x.pos, 99) <> 1`],
};

// ---------- records: curated weird and wonderful stats ----------
async function records(db, q) {
  const w = where(q);
  const run = (sql, ...extra) => all(db, sql, ...w.args, ...extra);
  const list = [];
  const add = async (key, title, note, fmt, promise) => {
    try { const rows = await promise; if (rows.length) list.push({ key, title, note, fmt, rows }); } catch (err) { console.error(key, err); }
  };
  const riderAgg = (expr, having, dir = 'DESC', extraWhere = '') => run(`
    SELECT r.name AS label, r.slug, r.country AS sub, ${expr} AS value, COUNT(*) AS starts, MIN(e.season) AS first, MAX(e.season) AS last
    ${FROM} WHERE ${w.sql} ${extraWhere} GROUP BY x.rider_id HAVING ${having} ORDER BY value ${dir}, starts DESC LIMIT 15`);
  const titleCounts = `(SELECT COUNT(*) FROM standings s WHERE s.rider_id = x.rider_id AND s.pos = 1)`;

  await Promise.all([
    ...Object.entries(STREAKS).map(([key, [title, cond]]) =>
      add(key, title, 'Consecutive starts in one discipline and class', 'int', streaks(db, q, cond))),
    add('no_title', 'Most wins without a championship', 'Across every series', 'int',
      riderAgg(`SUM(${WIN})`, `value > 0 AND ${titleCounts} = 0`)),
    add('podiums_no_win', 'Most podiums without ever winning', null, 'int',
      riderAgg('SUM(x.pos <= 3)', `value > 0 AND SUM(${WIN}) = 0`)),
    add('starts_no_win', 'Most starts without a win', null, 'int', riderAgg('COUNT(*)', `SUM(${WIN}) = 0`)),
    add('starts_no_podium', 'Most starts without a podium', null, 'int', riderAgg('COUNT(*)', `SUM(x.pos <= 3) = 0`)),
    add('one_win', 'One-hit wonders: a single win in the longest career', null, 'int', riderAgg('COUNT(*)', `SUM(${WIN}) = 1`)),
    add('seconds_no_win', 'Most 2nd places without a win', null, 'int', riderAgg('SUM(x.pos = 2)', `value > 0 AND SUM(${WIN}) = 0`)),
    add('youngest_win', 'Youngest winners', 'Age on race day', 'age',
      run(`SELECT r.name AS label, r.slug, e.season || ' ' || COALESCE(e.name, e.venue) AS sub, ${AGE} AS value, e.id AS event_id
           ${FROM} WHERE ${w.sql} AND x.pos = 1 AND r.birthdate IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM results x2 JOIN races r2 ON r2.id = x2.race_id JOIN events e2 ON e2.id = r2.event_id
             WHERE x2.rider_id = x.rider_id AND x2.pos = 1 AND r2.kind = ra.kind AND e2.date < e.date)
           ORDER BY value LIMIT 15`)),
    add('oldest_win', 'Oldest winners', 'Age on race day of their last win', 'age',
      run(`SELECT r.name AS label, r.slug, MAX(e.season) AS sub, MAX(${AGE}) AS value ${FROM}
           WHERE ${w.sql} AND x.pos = 1 AND r.birthdate IS NOT NULL GROUP BY x.rider_id ORDER BY value DESC LIMIT 15`)),
    add('season_wins', 'Most wins in a single season', null, 'int',
      run(`SELECT r.name AS label, r.slug, e.season || ' ' || e.discipline || ' ' || ra.class AS sub, SUM(${WIN}) AS value, COUNT(*) AS starts
           ${FROM} WHERE ${w.sql} GROUP BY x.rider_id, e.season, e.discipline, ra.class HAVING value > 0 ORDER BY value DESC, starts LIMIT 15`)),
    add('perfect_season', 'Best single-season win rate', 'At least 8 starts', 'pct',
      run(`SELECT r.name AS label, r.slug, e.season || ' ' || e.discipline || ' ' || ra.class AS sub, ROUND(100.0 * SUM(${WIN}) / COUNT(*), 1) AS value, COUNT(*) AS starts
           ${FROM} WHERE ${w.sql} GROUP BY x.rider_id, e.season, e.discipline, ra.class HAVING COUNT(*) >= 8 AND value > 0 ORDER BY value DESC LIMIT 15`)),
    add('venue_wins', 'Most wins at one track', null, 'int',
      run(`SELECT r.name AS label, r.slug, e.venue AS sub, SUM(${WIN}) AS value, COUNT(*) AS starts
           ${FROM} WHERE ${w.sql} GROUP BY x.rider_id, e.venue HAVING value > 1 ORDER BY value DESC LIMIT 15`)),
    add('venues_won', 'Won at the most different tracks', null, 'int', riderAgg('COUNT(DISTINCT CASE WHEN x.pos = 1 THEN e.venue END)', 'value > 0')),
    add('brands_won', 'Won on the most different brands', null, 'int', riderAgg('COUNT(DISTINCT CASE WHEN x.pos = 1 THEN x.bike END)', 'value > 1')),
    add('win_span', 'Longest gap between first and last win', 'Years', 'dec',
      riderAgg(`ROUND((julianday(MAX(CASE WHEN x.pos = 1 THEN e.date END)) - julianday(MIN(CASE WHEN x.pos = 1 THEN e.date END))) / 365.25, 1)`, 'value > 0')),
    add('seasons', 'Longest careers', 'Seasons raced', 'int', riderAgg('COUNT(DISTINCT e.season)', 'value > 0')),
    add('most_winners', 'Seasons with the most different winners', null, 'int',
      run(`SELECT e.season || ' ' || e.discipline AS label, ra.class AS sub, COUNT(DISTINCT CASE WHEN x.pos = 1 THEN x.rider_id END) AS value
           ${FROM} WHERE ${w.sql} GROUP BY e.season, e.discipline, ra.class ORDER BY value DESC LIMIT 15`)),
    add('fewest_winners', 'Most dominant seasons: fewest different winners', 'Seasons with 8+ races', 'int',
      run(`SELECT e.season || ' ' || e.discipline AS label, ra.class AS sub, COUNT(DISTINCT CASE WHEN x.pos = 1 THEN x.rider_id END) AS value
           ${FROM} WHERE ${w.sql} GROUP BY e.season, e.discipline, ra.class HAVING COUNT(DISTINCT ra.id) >= 8 ORDER BY value ASC LIMIT 15`)),
    add('brand_wins', 'Wins by brand', null, 'int',
      run(`SELECT x.bike AS label, MIN(e.season) || '–' || MAX(e.season) AS sub, SUM(${WIN}) AS value ${FROM}
           WHERE ${w.sql} AND x.bike IS NOT NULL GROUP BY x.bike HAVING value > 0 ORDER BY value DESC LIMIT 15`)),
    add('country_wins', 'Wins by rider nationality', null, 'int',
      run(`SELECT r.country AS label, COUNT(DISTINCT CASE WHEN x.pos = 1 THEN x.rider_id END) || ' winners' AS sub, SUM(${WIN}) AS value ${FROM}
           WHERE ${w.sql} AND r.country IS NOT NULL GROUP BY r.country HAVING value > 0 ORDER BY value DESC LIMIT 15`)),
    add('number_wins', 'Winningest race numbers', null, 'int',
      run(`SELECT '#' || x.number AS label, COUNT(DISTINCT CASE WHEN x.pos = 1 THEN x.rider_id END) || ' riders' AS sub, SUM(${WIN}) AS value ${FROM}
           WHERE ${w.sql} AND x.number IS NOT NULL GROUP BY x.number HAVING value > 0 ORDER BY value DESC LIMIT 15`)),
    add('laps_led_race', 'Most laps led in one season', null, 'int',
      run(`SELECT r.name AS label, r.slug, e.season || ' ' || e.discipline || ' ' || ra.class AS sub, SUM(x.laps_led) AS value ${FROM}
           WHERE ${w.sql} AND x.laps_led IS NOT NULL GROUP BY x.rider_id, e.season, e.discipline, ra.class HAVING value > 0 ORDER BY value DESC LIMIT 15`)),
    add('comeback', 'Biggest comebacks to win', 'Lap-1 position of the winner', 'int',
      run(`SELECT r.name AS label, r.slug, e.season || ' ' || COALESCE(e.name, e.venue) || ' · ' || ra.class AS sub, x.start_pos AS value, e.id AS event_id ${FROM}
           WHERE ${w.sql} AND x.pos = 1 AND x.start_pos IS NOT NULL ORDER BY value DESC LIMIT 15`)),
    add('closest', 'Closest finishes', 'Winning margin in seconds', 'dec',
      run(`SELECT r.name AS label, r.slug, e.season || ' ' || COALESCE(e.name, e.venue) || ' · ' || ra.class || COALESCE(' ' || ra.label, '') AS sub,
             ROUND(y.gap_ms / 1000.0, 3) AS value, e.id AS event_id ${FROM} JOIN results y ON y.race_id = x.race_id AND y.pos = 2
           WHERE ${w.sql} AND x.pos = 1 AND y.gap_ms IS NOT NULL ORDER BY y.gap_ms ASC LIMIT 15`)),
    add('blowout', 'Biggest winning margins', 'Seconds ahead of second place', 'dec',
      run(`SELECT r.name AS label, r.slug, e.season || ' ' || COALESCE(e.name, e.venue) || ' · ' || ra.class || COALESCE(' ' || ra.label, '') AS sub,
             ROUND(y.gap_ms / 1000.0, 3) AS value, e.id AS event_id ${FROM} JOIN results y ON y.race_id = x.race_id AND y.pos = 2
           WHERE ${w.sql} AND x.pos = 1 AND y.gap_ms IS NOT NULL ORDER BY y.gap_ms DESC LIMIT 15`)),
    add('gate_win', 'Wins from the worst gate pick', 'Starting gate pick of the winner', 'int',
      run(`SELECT r.name AS label, r.slug, e.season || ' ' || COALESCE(e.name, e.venue) || ' · ' || ra.class AS sub, x.gate AS value, e.id AS event_id ${FROM}
           WHERE ${w.sql} AND x.pos = 1 AND x.gate IS NOT NULL ORDER BY x.gate DESC LIMIT 15`)),
    add('cold_win', 'Coldest wins', '°F at the start of the race', 'int',
      run(`SELECT r.name AS label, r.slug, e.season || ' ' || COALESCE(e.name, e.venue) || ' · ' || ra.class AS sub, e.temp_f AS value, e.id AS event_id ${FROM}
           WHERE ${w.sql} AND x.pos = 1 AND e.temp_f IS NOT NULL ORDER BY e.temp_f ASC LIMIT 15`)),
    add('wet_wins', 'Most wins in the rain', 'Races where the weather report mentions rain', 'int',
      riderAgg(`SUM(${WIN} AND (e.conditions LIKE '%rain%' OR e.conditions LIKE '%shower%' OR e.conditions LIKE '%wet%' OR e.conditions LIKE '%mud%'))`, 'value > 0')),
    add('heat_wins', 'Most heat race wins', 'Supercross, 2013 on', 'int',
      all(db, `SELECT r.name AS label, r.slug, r.country AS sub, SUM(${WIN}) AS value ${FROM} WHERE ra.kind = 'heat' GROUP BY x.rider_id HAVING value > 0 ORDER BY value DESC LIMIT 15`)),
    add('poles', 'Most qualifying poles', 'Fastest in combined qualifying, 2013 on', 'int',
      all(db, `SELECT r.name AS label, r.slug, r.country AS sub, SUM(${WIN}) AS value ${FROM} WHERE ra.kind = 'qualifying' GROUP BY x.rider_id HAVING value > 0 ORDER BY value DESC LIMIT 15`)),
    add('holeshot_no_win', 'Most holeshots without ever winning', null, 'int',
      riderAgg('SUM(x.holeshot)', `value > 0 AND SUM(${WIN}) = 0`)),
    add('lead_no_win', 'Most laps led without a win', null, 'int', riderAgg('SUM(x.laps_led)', `value > 0 AND SUM(${WIN}) = 0`)),
    add('worst_win', 'Winners with the worst career average', 'At least 30 starts, at least one win', 'dec',
      riderAgg('ROUND(AVG(x.pos), 2)', `SUM(${WIN}) > 0 AND COUNT(*) >= 30`, 'DESC')),
    add('both_classes', 'Won in both classes in the same season', null, 'int',
      run(`SELECT r.name AS label, r.slug, e.season || ' ' || e.discipline AS sub, COUNT(DISTINCT ra.class) AS value ${FROM}
           WHERE ${w.sql} AND x.pos = 1 GROUP BY x.rider_id, e.season, e.discipline HAVING value > 1 ORDER BY e.season DESC LIMIT 15`)),
  ]);
  const order = [...Object.keys(STREAKS), 'no_title', 'podiums_no_win', 'starts_no_win', 'starts_no_podium', 'one_win', 'seconds_no_win',
    'youngest_win', 'oldest_win', 'season_wins', 'perfect_season', 'fewest_winners', 'most_winners', 'venue_wins', 'venues_won', 'brands_won',
    'win_span', 'seasons', 'laps_led_race', 'lead_no_win', 'comeback', 'gate_win', 'closest', 'blowout', 'heat_wins', 'poles', 'wet_wins', 'cold_win', 'holeshot_no_win', 'worst_win', 'both_classes', 'brand_wins', 'country_wins', 'number_wins'];
  list.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return list;
}

// ---------- meta, search, rider, season, event, compare ----------

async function meta(db) {
  const [counts, cover, disciplines, series, classes, seasons, venues, bikes, models, countries, updated] = await Promise.all([
    one(db, `SELECT (SELECT COUNT(*) FROM riders) AS riders, (SELECT COUNT(*) FROM events) AS events,
               (SELECT COUNT(*) FROM results) AS results, (SELECT MIN(season) FROM events) AS first_season,
               (SELECT MAX(season) FROM events) AS last_season`),
    one(db, `SELECT COUNT(x.laps_led) AS laps_led, COUNT(x.holeshot) AS holeshot, COUNT(x.start_pos) AS start_pos,
               COUNT(x.best_lap_rank) AS best_lap_rank, COUNT(x.best_lap_ms) AS best_lap_ms, COUNT(x.points) AS points,
               COUNT(x.status) AS status, COUNT(x.bike) AS bike, COUNT(x.stroke) AS stroke, COUNT(x.gate) AS gate, COUNT(x.gap_ms) AS gap_ms, (SELECT COUNT(*) FROM riders WHERE birthdate IS NOT NULL) AS birthdate
             FROM results x`),
    all(db, `SELECT discipline AS value, COUNT(*) AS n, MIN(season) AS first, MAX(season) AS last FROM events GROUP BY discipline ORDER BY n DESC`),
    all(db, `SELECT series AS value, discipline, COUNT(*) AS n, MIN(season) AS first, MAX(season) AS last FROM events GROUP BY series ORDER BY n DESC`),
    all(db, `SELECT class AS value, COUNT(*) AS n FROM races GROUP BY class ORDER BY n DESC`),
    all(db, `SELECT DISTINCT season AS value FROM events ORDER BY season DESC`),
    all(db, `SELECT venue AS value, COUNT(*) AS n FROM events WHERE venue IS NOT NULL GROUP BY venue ORDER BY venue`),
    all(db, `SELECT bike AS value, COUNT(*) AS n FROM results WHERE bike IS NOT NULL GROUP BY bike ORDER BY n DESC`),
    all(db, `SELECT bike || ' ' || model AS value, COUNT(*) AS n FROM results WHERE model IS NOT NULL GROUP BY bike, model HAVING n >= 20 ORDER BY bike, model`),
    all(db, `SELECT country AS value, COUNT(*) AS n FROM riders WHERE country IS NOT NULL GROUP BY country ORDER BY n DESC`),
    one(db, `SELECT value FROM meta WHERE key = 'updated_at'`),
  ]);
  const metrics = Object.fromEntries(Object.entries(METRICS).map(([k, m]) =>
    [k, { label: m.label, group: m.group, fmt: m.fmt, asc: !!m.asc, minStarts: m.minStarts || 1, available: !m.needs || cover[m.needs] > 0 }]));
  return {
    ...counts, coverage: cover, metrics,
    splits: Object.fromEntries(Object.entries(SPLITS).map(([k, v]) => [k, v ? v.label : 'No breakdown'])),
    groups: Object.fromEntries(Object.entries(GROUPS).map(([k, g]) => [k, g.label])),
    sessions: Object.fromEntries(Object.entries(SESSIONS).map(([k, s]) => [k, s.label])),
    streaks: Object.fromEntries(Object.entries(STREAKS).map(([k, s]) => [k, s[0]])),
    disciplines, series, classes, seasons: seasons.map((s) => s.value), venues, bikes, models, countries,
    updated_at: updated?.value || null,
  };
}

async function search(db, q) {
  const term = text(q.get('q'), 60);
  if (!term || term.length < 2) return [];
  return all(db, `
    SELECT r.slug, r.name, r.country,
      (SELECT COUNT(*) FROM results x JOIN races ra ON ra.id = x.race_id WHERE x.rider_id = r.id AND ra.kind IN ('main','overall') AND x.pos = 1) AS wins,
      (SELECT MIN(e.season) || '–' || MAX(e.season) FROM results x JOIN races ra ON ra.id = x.race_id JOIN events e ON e.id = ra.event_id WHERE x.rider_id = r.id) AS years,
      (SELECT x.number FROM results x JOIN races ra ON ra.id = x.race_id JOIN events e ON e.id = ra.event_id WHERE x.rider_id = r.id AND x.number IS NOT NULL ORDER BY e.date DESC LIMIT 1) AS number
    FROM riders r
    WHERE r.name LIKE ? OR r.name LIKE ? OR r.id IN (
      SELECT x.rider_id FROM results x WHERE x.number = ? GROUP BY x.rider_id ORDER BY COUNT(*) DESC LIMIT 10)
    ORDER BY wins DESC, r.name LIMIT 25`, `${term}%`, `% ${term}%`, term.replace(/^#/, ''));
}

// One search box for everything: riders, races and tracks, and seasons. "2004", "anaheim 2010",
// "red bud", "carmichael", "supercross 1998".
async function lookup(db, q) {
  const term = text(q.get('q'), 80) || '';
  const year = Number((term.match(/\b(19[7-9]\d|20\d\d)\b/) || [])[1]) || null;
  const discWord = /\bsupercross|\bsx\b/i.test(term) ? 'SX' : /\bmotocross|\bmx\b|\boutdoors?\b|\bnationals?\b/i.test(term) ? 'MX' : null;
  const rest = term.replace(/\b(19[7-9]\d|20\d\d)\b/, '').replace(/\b(supercross|motocross|sx|mx|outdoors?|nationals?|season|results?)\b/gi, '').trim();
  const flat = `%${rest.replace(/\s+/g, '')}%`;
  const [riders, events, seasons] = await Promise.all([
    rest.length >= 2 ? search(db, new URLSearchParams({ q: rest })).then((r) => r.slice(0, 6)) : [],
    rest.length >= 3 ? all(db, `SELECT e.id, e.discipline, e.season, e.round, e.name, e.venue, e.city, e.state, e.date FROM events e
        WHERE (REPLACE(e.name, ' ', '') LIKE ? OR REPLACE(e.venue, ' ', '') LIKE ? OR REPLACE(e.city, ' ', '') LIKE ?)
          ${year ? 'AND e.season = ?' : ''} ${discWord ? 'AND e.discipline = ?' : ''}
        ORDER BY e.date DESC LIMIT 8`, flat, flat, flat, ...(year ? [year] : []), ...(discWord ? [discWord] : [])) : [],
    year ? all(db, `SELECT discipline, season, COUNT(*) AS rounds FROM events WHERE season = ? ${discWord ? 'AND discipline = ?' : ''} GROUP BY discipline
        ORDER BY CASE discipline WHEN 'SX' THEN 1 WHEN 'MX' THEN 2 WHEN 'SMX' THEN 3 ELSE 4 END`, year, ...(discWord ? [discWord] : [])) : [],
  ]);
  return { riders, events, seasons };
}

// Event list for the Results page: filter by discipline, season and track.
async function events(db, q) {
  const where = [], args = [];
  const d = q.get('discipline'); if (d) { where.push('e.discipline = ?'); args.push(text(d, 10)); }
  const y = Number(q.get('season')); if (y) { where.push('e.season = ?'); args.push(y); }
  // Spaces are ignored, so "Red Bud" finds RedBud.
  const v = text(q.get('venue'), 80)?.replace(/\s+/g, '');
  if (v) { where.push("(REPLACE(e.venue, ' ', '') LIKE ? OR REPLACE(e.name, ' ', '') LIKE ? OR REPLACE(e.city, ' ', '') LIKE ?)"); args.push(`%${v}%`, `%${v}%`, `%${v}%`); }
  if (!where.length) bad('Pick a series, season or track');
  return all(db, `
    SELECT e.id, e.discipline, e.season, e.round, e.name, e.venue, e.city, e.state, e.date,
      (SELECT GROUP_CONCAT(w, '|') FROM (SELECT ra.class || CASE WHEN ra.region <> '' THEN ' ' || ra.region ELSE '' END || '~' || r.name || '~' || r.slug AS w
        FROM races ra JOIN results x ON x.race_id = ra.id AND x.pos = 1 JOIN riders r ON r.id = x.rider_id
        WHERE ra.event_id = e.id AND ra.kind IN ('main','overall') ORDER BY ra.tier, ra.region)) AS winners
    FROM events e WHERE ${where.join(' AND ')} ORDER BY e.date DESC LIMIT 300`, ...args);
}

// A to Z list: riders whose surname starts with one letter, with their career totals.
async function ridersByLetter(db, q) {
  const letter = (q.get('letter') || 'A').toUpperCase().slice(0, 1);
  if (!/[A-Z]/.test(letter)) bad('Pick a letter from A to Z');
  const rows = await all(db, `
    SELECT r.slug, r.name, r.country,
      SUM(ra.kind IN ('main','overall')) AS starts,
      SUM(ra.kind IN ('main','overall') AND x.pos = 1) AS wins,
      SUM(ra.kind IN ('main','overall') AND x.pos <= 3) AS podiums,
      MIN(e.season) AS first, MAX(e.season) AS last
    FROM riders r JOIN results x ON x.rider_id = r.id JOIN races ra ON ra.id = x.race_id JOIN events e ON e.id = ra.event_id
    WHERE r.name LIKE ? OR r.name LIKE ?
    GROUP BY r.id`, `% ${letter}%`, `${letter}%`);
  const surname = (nm) => nm.trim().split(/\s+/).filter((w) => !/^(jr\.?|sr\.?|ii|iii|iv)$/i.test(w)).at(-1) || nm;
  return rows.filter((r) => surname(r.name).toUpperCase().startsWith(letter))
    .sort((a, b) => surname(a.name).localeCompare(surname(b.name)) || a.name.localeCompare(b.name));
}

// Every stat on a rider page, for one slice of their career.
const RIDER_STATS = ['starts', 'wins', 'podiums', 'top5', 'top10', 'seconds', 'thirds', 'win_pct', 'podium_pct', 'avg_finish', 'best_finish',
  'dnfs', 'points', 'laps_led', 'races_led', 'laps_led_pct', 'wire_to_wire', 'lead_lost', 'holeshots', 'holeshot_wins', 'lap1_leads', 'avg_start',
  'top5_starts', 'avg_gained', 'comeback_wins', 'avg_gate', 'bad_gate_wins', 'close_wins', 'win_margin', 'fastest_laps', 'best_lap', 'avg_lap_rank', 'venues_won', 'seasons_won', 'brands_won', 'seasons', 'first_win', 'last_win',
  'youngest_win', 'oldest_win'];
const riderCols = RIDER_STATS.map((k) => `${METRICS[k].expr} AS ${k}`).join(', ');

async function rider(db, slug) {
  const r = await one(db, `SELECT * FROM riders WHERE slug = ?`, slug);
  if (!r) notFound('Rider');
  const scored = SESSIONS.scored.sql;
  const [career, splits, bySeason, sessions, titles, finishes, venues, bikes, numbers, results, wins] = await Promise.all([
    one(db, `SELECT ${riderCols} ${FROM} WHERE x.rider_id = ? AND ${scored}`, r.id),
    // supercross vs outdoors, premier vs support class
    all(db, `SELECT e.discipline, ${TIER} AS tier, MIN(ra.class) AS class, ${riderCols} ${FROM}
             WHERE x.rider_id = ? AND ${scored} GROUP BY e.discipline, tier ORDER BY e.discipline DESC, tier DESC`, r.id),
    all(db, `SELECT e.season, e.discipline, e.series, ra.class, ra.region, ${riderCols},
               GROUP_CONCAT(DISTINCT x.bike) AS bikes, GROUP_CONCAT(DISTINCT x.number) AS numbers,
               (SELECT s.pos FROM standings s WHERE s.rider_id = x.rider_id AND s.season = e.season AND s.series = e.series AND s.class = ra.class AND s.region = COALESCE(ra.region, '')) AS champ_pos,
               (SELECT s.points FROM standings s WHERE s.rider_id = x.rider_id AND s.season = e.season AND s.series = e.series AND s.class = ra.class AND s.region = COALESCE(ra.region, '')) AS champ_points
             ${FROM} WHERE x.rider_id = ? AND ${scored}
             GROUP BY e.season, e.series, ra.class, ra.region ORDER BY e.season DESC, e.discipline DESC, ra.class`, r.id),
    all(db, `SELECT ra.kind, e.discipline, COUNT(*) AS starts, SUM(${WIN}) AS wins, SUM(x.pos <= 3) AS podiums ${FROM}
             WHERE x.rider_id = ? GROUP BY ra.kind, e.discipline ORDER BY e.discipline DESC, ra.kind`, r.id),
    all(db, `SELECT discipline, series, season, class, region, points FROM standings WHERE rider_id = ? AND pos = 1 ORDER BY season`, r.id),
    all(db, `SELECT e.discipline, x.pos, COUNT(*) AS n ${FROM} WHERE x.rider_id = ? AND ${scored} AND x.pos IS NOT NULL
             GROUP BY e.discipline, x.pos ORDER BY x.pos`, r.id),
    all(db, `SELECT e.venue, e.discipline, COUNT(*) AS starts, SUM(${WIN}) AS wins, SUM(x.pos <= 3) AS podiums, ROUND(AVG(x.pos), 1) AS avg ${FROM}
             WHERE x.rider_id = ? AND ${scored} GROUP BY e.venue, e.discipline ORDER BY wins DESC, podiums DESC, starts DESC`, r.id),
    all(db, `SELECT x.bike, x.model, COUNT(*) AS starts, SUM(${WIN}) AS wins, SUM(x.pos <= 3) AS podiums, MIN(e.season) AS first, MAX(e.season) AS last ${FROM}
             WHERE x.rider_id = ? AND ${scored} AND x.bike IS NOT NULL GROUP BY x.bike, x.model ORDER BY first, last`, r.id),
    all(db, `SELECT x.number, COUNT(*) AS starts, SUM(${WIN}) AS wins, MIN(e.season) AS first, MAX(e.season) AS last ${FROM}
             WHERE x.rider_id = ? AND x.number IS NOT NULL GROUP BY x.number ORDER BY first`, r.id),
    all(db, `SELECT e.id AS event_id, e.date, e.season, e.round, e.discipline, e.series, e.name, e.venue, ra.class, ra.region, ra.kind, ra.label,
               x.pos, x.status, x.bike, x.model, x.number, x.points, x.laps_led, x.holeshot, x.start_pos, x.best_lap_rank ${FROM}
             WHERE x.rider_id = ? AND ra.kind IN ('main','overall','moto') ORDER BY e.date DESC, ra.id DESC`, r.id),
    one(db, `SELECT GROUP_CONCAT(e.id) AS ids FROM (SELECT e.id ${FROM} WHERE x.rider_id = ? AND ${scored} AND x.pos = 1 ORDER BY e.date LIMIT 1) e`, r.id),
  ]);
  const streakQ = new URLSearchParams({ rider: slug });
  const [winStreak, podiumStreak] = await Promise.all([streaks(db, streakQ, 'x.pos = 1', 1), streaks(db, streakQ, 'x.pos <= 3', 1)]);
  return {
    rider: r, career, splits, bySeason: foldShowdown(bySeason), sessions, titles, finishes, venues, bikes, numbers, results,
    streaks: { win: winStreak[0] || null, podium: podiumStreak[0] || null }, first_win_event: wins?.ids || null,
  };
}

// One rider's stats for any slice of their career, broken down any way.
const SPLITS = {
  none: null,
  season: { label: 'Season', key: 'e.season', order: 'e.season DESC' },
  discipline: { label: 'SX / MX', key: 'e.discipline' },
  tier: { label: 'Class', key: 'ra.tier' },
  kind: { label: 'Race type', key: "ra.kind || COALESCE(' ' || ra.label, '')" },
  venue: { label: 'Track', key: 'e.venue' },
  bike: { label: 'Brand', key: 'x.bike' },
  model: { label: 'Bike model', key: "x.bike || ' ' || x.model" },
  team: { label: 'Team', key: 'x.team' },
  number: { label: 'Number', key: "'#' || x.number" },
  round: { label: 'Round of the season', key: 'e.round', order: 'e.round' },
  month: { label: 'Month', key: "substr(e.date, 6, 2)", order: 'key' },
  gate: { label: 'Gate pick', key: 'x.gate', order: 'x.gate' },
  start: { label: 'Lap-1 position', key: 'x.start_pos', order: 'x.start_pos' },
  temp: { label: 'Temperature', key: "(e.temp_f / 10 * 10) || '–' || (e.temp_f / 10 * 10 + 9) || '°F'", order: 'MIN(e.temp_f)' },
  weather: { label: 'Weather', key: 'e.conditions' },
  state: { label: 'Race state / country', key: "COALESCE(e.state, e.country)" },
  age: { label: 'Age', key: `CAST(${AGE} AS INTEGER)`, order: 'key' },
};
async function riderSplit(db, q) {
  const slug = text(q.get('rider')) || bad('Pick a rider');
  const w = where(q);
  const summary = await one(db, `SELECT ${riderCols} ${FROM} WHERE ${w.sql}`, ...w.args);
  const split = SPLITS[q.get('by') || 'season'];
  let rows = [];
  if (split) {
    rows = await all(db, `SELECT ${split.key} AS key, ${riderCols}, MIN(e.date) AS first_date, MAX(e.date) AS last_date
      ${FROM} WHERE ${w.sql} AND ${split.key} IS NOT NULL GROUP BY 1 ORDER BY ${split.order || 'wins DESC, podiums DESC, starts DESC'} LIMIT 300`, ...w.args);
  }
  return { rider: slug, summary, by: q.get('by') || 'season', rows };
}

// A rider's East/West Showdown race joins their East or West season row instead of
// showing up as a one-race season of its own.
function foldShowdown(rows) {
  const SUM = ['starts', 'wins', 'podiums', 'seconds', 'thirds', 'top5', 'top10', 'dnfs', 'points', 'laps_led', 'races_led', 'wire_to_wire',
    'lead_lost', 'holeshots', 'holeshot_wins', 'lap1_leads', 'top5_starts', 'comeback_wins', 'bad_gate_wins', 'close_wins', 'fastest_laps'];
  const out = [];
  for (const row of rows) {
    if (row.region !== 'Showdown') { out.push(row); continue; }
    const h = rows.find((x) => x !== row && x.season === row.season && x.series === row.series && x.class === row.class && (x.region === 'East' || x.region === 'West'));
    if (!h) { out.push(row); continue; }
    const n = (h.starts || 0) + (row.starts || 0);
    if (h.avg_finish !== null && row.avg_finish !== null) h.avg_finish = (h.avg_finish * h.starts + row.avg_finish * row.starts) / n;
    for (const f of SUM) if (row[f] !== null && row[f] !== undefined) h[f] = (h[f] || 0) + row[f];
    if (n) { h.win_pct = (100 * h.wins) / n; h.podium_pct = (100 * h.podiums) / n; }
    if (row.best_finish && (!h.best_finish || row.best_finish < h.best_finish)) h.best_finish = row.best_finish;
  }
  return out;
}

async function season(db, q) {
  const discipline = text(q.get('discipline'));
  const year = int(q.get('season'));
  if (!discipline || !year) bad('Pick a discipline and season');
  const scored = SESSIONS.scored.sql;
  const [events, standings, leaders, winners, firsts, brands, prior] = await Promise.all([
    all(db, `SELECT e.id, e.round, e.series, e.name, e.venue, e.city, e.state, e.date, e.conditions, e.temp_f,
               (SELECT GROUP_CONCAT(ra.class || COALESCE(' ' || ra.region, '') || '~' || r.name || '~' || r.slug, '|')
                  FROM races ra JOIN results x ON x.race_id = ra.id AND x.pos = 1 JOIN riders r ON r.id = x.rider_id
                  WHERE ra.event_id = e.id AND ra.kind IN ('main','overall')) AS winners
             FROM events e WHERE e.discipline = ? AND e.season = ? ORDER BY e.date, e.round`, discipline, year),
    all(db, `SELECT s.series, s.class, s.region, s.pos, s.points, r.name, r.slug, r.country
             FROM standings s JOIN riders r ON r.id = s.rider_id
             WHERE s.discipline = ? AND s.season = ? ORDER BY s.series, s.class, s.region, s.pos`, discipline, year),
    all(db, `SELECT ra.class, ra.tier, COALESCE(ra.region, '') AS region, r.name, r.slug, SUM(${WIN}) AS wins, SUM(x.pos <= 3) AS podiums,
               SUM(x.laps_led) AS laps_led, SUM(x.holeshot) AS holeshots, COUNT(*) AS starts, ROUND(AVG(x.pos), 1) AS avg,
               GROUP_CONCAT(DISTINCT x.bike) AS bikes
             ${FROM} WHERE e.discipline = ? AND e.season = ? AND ${scored}
             GROUP BY ra.class, ra.tier, ra.region, x.rider_id HAVING SUM(x.pos <= 3) > 0 OR SUM(x.laps_led) > 0
             ORDER BY ra.tier DESC, ra.class DESC, region, wins DESC, podiums DESC`, discipline, year),
    // winners in date order, for streaks
    all(db, `SELECT ra.class, ra.tier, COALESCE(ra.region, '') AS region, e.date, e.name AS event, r.name, r.slug ${FROM}
             WHERE e.discipline = ? AND e.season = ? AND ${scored} AND x.pos = 1 ORDER BY e.date, ra.id`, discipline, year),
    // first career win in this class tier
    all(db, `SELECT ra.class, ra.tier, COALESCE(ra.region, '') AS region, r.name, r.slug, MIN(e.date) AS date ${FROM}
             WHERE e.discipline = ? AND e.season = ? AND ${scored} AND x.pos = 1
               AND NOT EXISTS (SELECT 1 FROM results x2 JOIN races r2 ON r2.id = x2.race_id JOIN events e2 ON e2.id = r2.event_id
                 WHERE x2.rider_id = x.rider_id AND x2.pos = 1 AND r2.kind IN ('main','overall') AND r2.tier = ra.tier AND e2.season < e.season)
             GROUP BY ra.class, ra.tier, ra.region, x.rider_id ORDER BY date`, discipline, year),
    all(db, `SELECT ra.class, ra.tier, COALESCE(ra.region, '') AS region, x.bike, SUM(${WIN}) AS wins ${FROM}
             WHERE e.discipline = ? AND e.season = ? AND ${scored} AND x.bike IS NOT NULL
             GROUP BY ra.class, ra.tier, ra.region, x.bike HAVING wins > 0 ORDER BY wins DESC`, discipline, year),
    // the previous season's champions, to spot title defences and new champions
    all(db, `SELECT s.class, s.region, r.slug, r.name FROM standings s JOIN riders r ON r.id = s.rider_id
             WHERE s.discipline = ? AND s.season = ? AND s.pos = 1`, discipline, year - 1),
  ]);

  // The East/West Showdown is one race that counts for both 250SX championships, not a class of its own.
  // Fold each rider's Showdown result into the region they raced that year, and tell its story separately.
  const SD = 'Showdown';
  const home = new Map();
  for (const l of leaders) if (l.region && l.region !== SD) {
    const k = `${l.slug}|${l.tier}`;
    if (!home.has(k) || home.get(k).starts < l.starts) home.set(k, l);
  }
  const showdowns = winners.filter((w) => w.region === SD);
  for (const l of leaders.filter((x) => x.region === SD)) {
    const h = home.get(`${l.slug}|${l.tier}`);
    if (!h) continue;
    h.avg = h.avg !== null && l.avg !== null ? Math.round(((h.avg * h.starts + l.avg * l.starts) / (h.starts + l.starts)) * 10) / 10 : h.avg;
    for (const f of ['wins', 'podiums', 'laps_led', 'holeshots', 'starts']) h[f] = l[f] === null ? h[f] : (h[f] || 0) + l[f];
  }
  const leadersOut = leaders.filter((x) => x.region !== SD).sort((a, b) => (a.tier === b.tier ? (a.region || '').localeCompare(b.region || '') || b.wins - a.wins || b.podiums - a.podiums : a.tier === 'premier' ? -1 : 1));
  const regionOf = (x) => (x.region === SD ? home.get(`${x.slug}|${x.tier}`)?.region ?? null : x.region);
  // Build one recap per class.
  const key = (x) => `${x.class}|${x.region || ''}`;
  const groups = new Map();
  const g = (x) => groups.get(key(x)) || groups.set(key(x), { class: x.class, tier: x.tier, region: x.region || '', leaders: [], winners: [], firsts: [], brands: [] }).get(key(x));
  for (const l of leadersOut) g(l).leaders.push(l);
  for (const w of winners) if (w.region !== SD) g(w).winners.push(w);
  for (const f of firsts) { const r = regionOf(f); if (r !== null || f.region !== SD) g({ ...f, region: r }).firsts.push(f); }
  for (const b of brands) if (b.region !== SD) g(b).brands.push(b);
  const story = [...groups.values()].map((grp) => {
    const table = standings.filter((s) => s.class === grp.class && (s.region || '') === grp.region);
    const champ = table.find((s) => s.pos === 1), second = table.find((s) => s.pos === 2);
    // longest run of consecutive wins by one rider within the class
    let best = null, run = null;
    for (const w of grp.winners) {
      run = run && run.slug === w.slug ? { ...run, n: run.n + 1, to: w.event } : { slug: w.slug, name: w.name, n: 1, from: w.event, to: w.event };
      if (!best || run.n > best.n) best = run;
    }
    const races = grp.winners.length;
    const winnerCount = new Set(grp.winners.map((w) => w.slug)).size;
    const top = grp.leaders[0];
    const champRow = champ && grp.leaders.find((l) => l.slug === champ.slug);
    const lapsLeader = [...grp.leaders].filter((l) => l.laps_led).sort((a, b) => b.laps_led - a.laps_led)[0];
    const hsLeader = [...grp.leaders].filter((l) => l.holeshots).sort((a, b) => b.holeshots - a.holeshots)[0];
    const prev = prior.find((p) => p.class === grp.class && (p.region || '') === grp.region);
    return {
      class: grp.class, tier: grp.tier, region: grp.region, races, winners: winnerCount,
      champion: champ ? { name: champ.name, slug: champ.slug, points: champ.points, wins: champRow?.wins ?? 0, podiums: champRow?.podiums ?? 0, starts: champRow?.starts ?? null, bikes: champRow?.bikes } : null,
      runner_up: second ? { name: second.name, slug: second.slug, points: second.points } : null,
      margin: champ && second && champ.points !== null && second.points !== null ? champ.points - second.points : null,
      defended: !!(champ && prev && prev.slug === champ.slug), previous: prev ? { name: prev.name, slug: prev.slug } : null,
      most_wins: top ? { name: top.name, slug: top.slug, wins: top.wins } : null,
      streak: best && best.n > 1 ? best : null,
      first_time: grp.firsts.map((f) => ({ name: f.name, slug: f.slug, date: f.date })),
      brand: grp.brands[0] || null, brands: grp.brands,
      laps_led: lapsLeader ? { name: lapsLeader.name, slug: lapsLeader.slug, laps: lapsLeader.laps_led } : null,
      holeshots: hsLeader ? { name: hsLeader.name, slug: hsLeader.slug, n: hsLeader.holeshots } : null,
      showdown: grp.region === 'East' || grp.region === 'West'
        ? showdowns.filter((w) => w.tier === grp.tier).map((w) => ({ name: w.name, slug: w.slug, event: w.event }))[0] || null : null,
    };
  }).sort((a, b) => (a.tier === b.tier ? a.region.localeCompare(b.region) : a.tier === 'premier' ? -1 : 1));
  const SRC = { SX: 'sx', MX: 'mx', SMX: 'smx', WMX: 'wmx' };
  return { discipline, season: year, events, standings, leaders: leadersOut, story, source: SRC[discipline] ? `https://vault.racerxonline.com/${year}/${SRC[discipline]}/intro` : null };
}

async function event(db, id) {
  const e = await one(db, `SELECT * FROM events WHERE id = ?`, id);
  if (!e) notFound('Event');
  const rows = await all(db, `
    SELECT ra.id AS race_id, ra.class, ra.region, ra.kind, ra.label, ra.laps AS race_laps,
           x.pos, x.status, x.number, x.bike, x.model, x.team, x.points, x.laps, x.laps_led, x.holeshot, x.start_pos, x.gate, x.best_lap_ms, x.best_lap_rank, x.gap,
           r.name, r.slug, r.country
    FROM races ra JOIN results x ON x.race_id = ra.id JOIN riders r ON r.id = x.rider_id
    WHERE ra.event_id = ?
    ORDER BY ra.class DESC, CASE ra.kind WHEN 'overall' THEN 0 WHEN 'main' THEN 1 WHEN 'moto' THEN 2 WHEN 'semi' THEN 3 WHEN 'lcq' THEN 4 WHEN 'heat' THEN 5 ELSE 6 END,
      ra.label, x.pos IS NULL, x.pos`, id);
  const races = [];
  for (const { race_id, class: cls, region, kind, label, race_laps, ...res } of rows) {
    let race = races.at(-1);
    if (!race || race.id !== race_id) races.push((race = { id: race_id, class: cls, region, kind, label, laps: race_laps, results: [] }));
    race.results.push(res);
  }
  const nav = await all(db, `
    SELECT id, name, venue, date FROM events WHERE discipline = ? AND season = ? AND id <> ? ORDER BY ABS(julianday(date) - julianday(?)) LIMIT 2`,
    e.discipline, e.season, id, e.date);
  return { event: e, races, nearby: nav };
}

async function compare(db, q) {
  const slugs = [text(q.get('a')), text(q.get('b'))];
  if (!slugs[0] || !slugs[1]) bad('Pick two riders');
  const riders = await Promise.all(slugs.map((s) => one(db, `SELECT * FROM riders WHERE slug = ?`, s)));
  if (!riders[0] || !riders[1]) notFound('Rider');
  const w = where(q, ['x.rider_id = ?']);
  const summaries = await Promise.all(riders.map((r) => one(db, `
    SELECT ${riderCols}, (SELECT COUNT(*) FROM standings s WHERE s.rider_id = ? AND s.pos = 1) AS titles
    ${FROM} WHERE ${w.sql}`, r.id, r.id, ...w.args)));
  const h = where(q, ['a.rider_id = ?', 'a.pos IS NOT NULL', 'b.pos IS NOT NULL']);
  const h2h = await all(db, `
    SELECT e.id AS event_id, e.date, e.season, e.discipline, e.name, e.venue, ra.class, ra.label, a.pos AS a_pos, b.pos AS b_pos
    FROM results a JOIN results b ON b.race_id = a.race_id AND b.rider_id = ?
    JOIN races ra ON ra.id = a.race_id JOIN events e ON e.id = ra.event_id
    JOIN riders r ON r.id = a.rider_id JOIN results x ON x.race_id = a.race_id AND x.rider_id = a.rider_id
    WHERE ${h.sql} ORDER BY e.date DESC`, riders[1].id, riders[0].id, ...h.args);
  const aAhead = h2h.filter((r) => r.a_pos < r.b_pos).length;
  return { riders, summaries, h2h: { races: h2h.length, a_ahead: aAhead, b_ahead: h2h.length - aAhead, list: h2h } };
}

async function route(request, env) {
  const url = new URL(request.url);
  const q = url.searchParams;
  const p = url.pathname.replace(/\/+$/, '');
  const db = env.DB;
  if (request.method !== 'GET') throw new HttpError(405, 'Read only');
  if (p === '/api/meta') return meta(db);
  if (p === '/api/search') return search(db, q);
  if (p === '/api/stats') return stats(db, q);
  if (p === '/api/records') return records(db, q);
  if (p === '/api/season') return season(db, q);
  if (p === '/api/compare') return compare(db, q);
  if (p === '/api/riders') return ridersByLetter(db, q);
  if (p === '/api/events') return events(db, q);
  if (p === '/api/lookup') return lookup(db, q);
  if (p === '/api/rider-stats') return riderSplit(db, q);
  if (p === '/api/streaks') {
    const s = STREAKS[q.get('kind') || 'win_streak'] || bad('Unknown streak');
    return { title: s[0], rows: await streaks(db, q, s[1], 50) };
  }
  let m;
  if ((m = p.match(/^\/api\/rider\/([\w-]+)$/))) return rider(db, m[1]);
  if ((m = p.match(/^\/api\/event\/(\d+)$/))) return event(db, Number(m[1]));
  throw new HttpError(404, 'No such endpoint');
}

const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; font-src 'self'; style-src 'self'; connect-src 'self'; manifest-src 'self'; frame-src https://www.youtube-nocookie.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};

// ---------- pages ----------
const SITE = 'The Moto Index';
const DEFAULT_DESC = 'Look up motocross and supercross results and rider stats, from 1972 to now: wins, podiums, laps led, holeshots, streaks and records.';
// Address segment for each discipline, used by /supercross/2026 and friends.
const DISC_PATH = { SX: 'supercross', MX: 'motocross', SMX: 'supermotocross', WMX: 'womens-motocross' };
const PATH_DISC = Object.fromEntries(Object.entries(DISC_PATH).map(([k, v]) => [v, k]));
const DISC_NAME = { SX: 'Supercross', MX: 'Pro Motocross', SMX: 'SuperMotocross', WMX: "Women's motocross" };
const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-');
const eventPath = (e) => `/results/${e.id}-${e.season}-${String(e.discipline).toLowerCase()}-${slugify(e.name || e.venue)}`;

const decoded = new Map();
function file(f) {
  if (!f.b64) return f.body;
  if (!decoded.has(f)) decoded.set(f, Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0)));
  return decoded.get(f);
}
const escHtml = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Work out the title and description for a page address, or null when it doesn't exist.
async function pageMeta(db, path) {
  let m;
  const T = (t) => `${t} | ${SITE}`;
  if (path === '/') return { title: `${SITE} | Motocross and supercross, by the numbers`, desc: DEFAULT_DESC };
  if (path === '/riders') return { title: T('Riders'), desc: 'Search every motocross and supercross rider from 1972 to now, or browse them A to Z.' };
  if (path === '/results') return { title: T('Results'), desc: 'Every supercross, motocross and SuperMotocross season and round, with winners and final standings.' };
  if (path === '/finder') return { title: T('Stat finder'), desc: 'Rank riders, brands, tracks and seasons by any stat: wins, podiums, laps led, holeshots, gate picks and more.' };
  if (path === '/records') return { title: T('Records'), desc: 'Streaks, droughts, the youngest and oldest winners, the closest finishes and the strangest records in motocross and supercross.' };
  if (path === '/compare') return { title: T('Head to head'), desc: 'Put two riders side by side: career numbers and every race they both finished.' };
  if (path === '/articles') return { title: T('Articles'), desc: 'Stories, features and number-crunching on motocross and supercross from The Moto Index.' };
  if ((m = path.match(/^\/articles\/([\w-]+)$/))) {
    const a = await articleMeta(db, m[1]).catch(() => null);
    if (!a) return null;
    return { title: T(a.title), desc: a.summary || DEFAULT_DESC, image: a.cover_key ? `/media/${a.cover_key}` : null, type: 'article' };
  }
  if (path === '/about') return { title: T('About'), desc: 'Where the numbers on The Moto Index come from, how they are counted and how to report an error.' };
  if ((m = path.match(/^\/([a-z-]+)$/)) && PATH_DISC[m[1]]) {
    const d = DISC_NAME[PATH_DISC[m[1]]];
    return { title: T(`${d} results and standings`), desc: `Every ${d} season: round by round winners, final standings and what happened each year.` };
  }
  if ((m = path.match(/^\/([a-z-]+)\/(\d{4})$/)) && PATH_DISC[m[1]]) {
    const d = DISC_NAME[PATH_DISC[m[1]]];
    return { title: T(`${m[2]} ${d} results and standings`), desc: `Every round of the ${m[2]} ${d} season, the winners in each class, final standings and the story of the year.` };
  }
  if ((m = path.match(/^\/riders\/([\w-]+)$/))) {
    const r = await db.prepare('SELECT name FROM riders WHERE slug = ?').bind(m[1]).first().catch(() => null);
    if (!r) return null;
    return { title: T(`${r.name} results and stats`), desc: `${r.name}'s motocross and supercross career: wins, podiums, championships, results by season and every race.` };
  }
  if ((m = path.match(/^\/results\/(\d+)(?:-[\w-]*)?$/))) {
    const e = await db.prepare('SELECT name, venue, season, discipline, date FROM events WHERE id = ?').bind(Number(m[1])).first().catch(() => null);
    if (!e) return null;
    const d = DISC_NAME[e.discipline] || e.discipline;
    return { title: T(`${e.season} ${e.name || e.venue} ${d} results`), desc: `Full results from ${e.name || e.venue}, ${e.season} ${d}: every class, heat and main, with lap-one positions, laps led and best laps where recorded.` };
  }
  return null;
}

// Old addresses from before the rebrand.
async function legacy(db, path) {
  let m;
  if ((m = path.match(/^\/rider\/([\w-]+)$/))) return `/riders/${m[1]}`;
  if ((m = path.match(/^\/season\/(\w+)\/(\d{4})$/)) && DISC_PATH[m[1]]) return `/${DISC_PATH[m[1]]}/${m[2]}`;
  if (path === '/seasons') return '/results';
  if (path === '/leaders') return '/finder';
  if ((m = path.match(/^\/event\/(\d+)$/))) {
    const e = await db.prepare('SELECT id, name, venue, season, discipline FROM events WHERE id = ?').bind(Number(m[1])).first().catch(() => null);
    return e ? eventPath(e) : null;
  }
  return null;
}

async function page(url, env) {
  if (url.pathname === '/admin' || url.pathname === '/admin/') {
    return new Response(STATIC['/admin.html'].body, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...SECURITY } });
  }
  const f = STATIC[url.pathname];
  if (f && url.pathname !== '/index.html' && url.pathname !== '/admin.html') {
    return new Response(file(f), { headers: { 'Content-Type': f.type, 'Cache-Control': f.b64 ? 'public, max-age=86400' : 'public, max-age=300', ...SECURITY } });
  }
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const to = await legacy(env.DB, path);
  if (to) return Response.redirect(new URL(to + url.search, url).toString(), 301);
  let meta = await pageMeta(env.DB, path);
  const status = meta ? 200 : 404;
  if (!meta) meta = { title: `Page not found | ${SITE}`, desc: DEFAULT_DESC };
  const canonical = new URL(path, url).toString();
  const html = STATIC['/index.html'].body
    .replaceAll('%TITLE%', escHtml(meta.title))
    .replaceAll('%DESC%', escHtml(meta.desc))
    .replaceAll('%URL%', escHtml(canonical))
    .replaceAll('%IMAGE%', escHtml(new URL(meta.image || '/icons/share-image.png', url).toString()))
    .replaceAll('%TYPE%', meta.type || 'website')
    .replaceAll('%ORIGIN%', escHtml(url.origin));
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...SECURITY } });
}

// Error reports from the About page, stored for a person to read.
async function report(request, env) {
  const body = await request.json().catch(() => ({}));
  const message = String(body.message || '').trim().slice(0, 4000);
  const where = String(body.page || '').trim().slice(0, 500);
  const contact = String(body.contact || '').trim().slice(0, 200);
  if (message.length < 5) return json({ error: 'Tell us what looks wrong.' }, 400, 0);
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, page TEXT, contact TEXT, message TEXT NOT NULL)').run();
  await env.DB.prepare("INSERT INTO reports (created_at, page, contact, message) VALUES (datetime('now'), ?, ?, ?)").bind(where, contact, message).run();
  return json({ ok: true }, 200, 0);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/media/')) return await media(request, env, decodeURIComponent(url.pathname.slice(7)));
      if (url.pathname.startsWith('/api/admin/')) return await admin(request, env);
      if (url.pathname === '/api/articles' || url.pathname.startsWith('/api/article/')) return await articlesApi(request, env);
    } catch (err) {
      console.error(err);
      return json({ error: 'Something went wrong' }, 500, 0);
    }
    if (!url.pathname.startsWith('/api/')) return page(url, env);
    if (url.pathname === '/api/report') {
      if (request.method !== 'POST') return json({ error: 'Use POST' }, 405, 0);
      return report(request, env);
    }
    // Results only change when the scraper runs, so cache answers at the edge.
    // The scraper bumps meta.updated_at, and the page adds it as ?v= so new data skips old cache.
    const cache = caches.default;
    const hit = await cache.match(request);
    if (hit) return hit;
    try {
      const res = json(await route(request, env));
      ctx.waitUntil(cache.put(request, res.clone()));
      return res;
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status, 0);
      console.error(err);
      return json({ error: 'Something went wrong' }, 500, 0);
    }
  },
};
