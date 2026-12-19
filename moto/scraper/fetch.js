// Polite, cached fetching from the Racer X Vault: one request at a time with a pause
// between them, and every page saved under scraper/cache/ so re-runs don't hit the site.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BASE = 'https://vault.racerxonline.com';
const CACHE = join(dirname(fileURLToPath(import.meta.url)), 'cache');
const DELAY_MS = Number(process.env.SCRAPE_DELAY_MS || 1000);
let last = 0;

const fileFor = (path) => join(CACHE, path.replace(/^\/+/, '').replace(/[?&=]/g, '_') || 'index') + '.html';

export async function get(path, { fresh = false } = {}) {
  const file = fileFor(path);
  if (!fresh) { try { return await readFile(file, 'utf8'); } catch {} }
  for (let attempt = 1; ; attempt++) {
    const wait = last + DELAY_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    try {
      const res = await fetch(BASE + path, { headers: { 'User-Agent': 'moto-stats results indexer' } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, html);
      return html;
    } catch (err) {
      if (attempt >= 4) throw new Error(`${path}: ${err.message}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const p of process.argv.slice(2)) console.log(p, (await get(p))?.length ?? 'missing');
}
