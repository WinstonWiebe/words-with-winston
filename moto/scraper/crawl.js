// Download every page of the Racer X Vault that the stats need, into scraper/cache/.
// Safe to stop and re-run: pages already cached are skipped.
//   node scraper/crawl.js            all seasons
//   node scraper/crawl.js 2024 2025  only these seasons (re-fetching their index pages)
import { get } from './fetch.js';

const only = process.argv.slice(2).map(Number).filter(Boolean);
const home = await get('/', { fresh: true });
const seasons = [...new Set([...home.matchAll(/href="\/(\d{4})\/(mx|sx|smx|wmx)\/intro"/g)].map((m) => `${m[1]}/${m[2]}`))]
  .filter((s) => !only.length || only.includes(Number(s.slice(0, 4))));
console.log(`${seasons.length} seasons`);

let pages = 0;
for (const s of seasons) {
  const fresh = only.length > 0;
  const races = await get(`/${s}/races`, { fresh });
  await get(`/${s}/points`, { fresh });
  const links = [...new Set([...(races || '').matchAll(/href="(\/\d{4}-\d{2}-\d{2}\/[^"]+)"/g)].map((m) => m[1]))];
  for (const l of links) { await get(l, { fresh }); pages++; }
  console.log(`${s}: ${links.length} races (${pages} total)`);
}
