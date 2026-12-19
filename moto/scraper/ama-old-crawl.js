// Download the older AMA Supercross timing archive (2003–2012) from
// live.amaproracing.com/live/archives/sx/. Each round has a page listing PDFs
// named <class><session><kind>.pdf, e.g. sxm1ovr.pdf (450 main results),
// ltm1lap.pdf (250 main lap chart), sxh1lineup.pdf (heat 1 gate picks),
// sxm1ind.pdf (main event lap times), sxpcovr.pdf (combined qualifying).
// Cached as text under scraper/cache/amaold/<year>-<round>/.
import { mkdir, readFile, writeFile, access, unlink } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const BASE = 'https://live.amaproracing.com/live/archives/sx';
const DIR = join(dirname(fileURLToPath(import.meta.url)), 'cache', 'amaold');
const DELAY_MS = Number(process.env.SCRAPE_DELAY_MS || 700);
let last = 0;
const exists = (p) => access(p).then(() => true, () => false);

async function fetchRaw(url) {
  for (let attempt = 1; ; attempt++) {
    const wait = last + DELAY_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'moto-stats results indexer' } });
      if (res.status === 404 || res.status === 403) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt >= 4) { console.error(`${url}: ${err.message}`); return null; }
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

// Mains: results, lap chart, line-up, lap times. Heats/semis/LCQs/consolations: results and line-up.
const KEEP = /^[a-z0-9]+?(?:m\d(?:ovr|lap|lineup|ind)|(?:h\d|s\d|c\d|lcq)(?:ovr|lineup)|pcovr)\.pdf$/i;

const index = (await fetchRaw(`${BASE}/archives.html`)).toString();
const rounds = [...new Set([...index.matchAll(/href="\/(\d{4}\/[^"]+)\/index\.shtml"/g)].map((m) => m[1]))]
  .filter((r) => !process.argv[2] || r.startsWith(process.argv[2]));
console.log(`${rounds.length} rounds`);
let total = 0;
for (const r of rounds) {
  const dir = join(DIR, r.replace('/', '-'));
  await mkdir(dir, { recursive: true });
  const pageFile = join(dir, 'index.html');
  let page = await readFile(pageFile, 'utf8').catch(() => null);
  if (!page) {
    page = (await fetchRaw(`${BASE}/${r}/index.shtml`))?.toString() || '';
    await writeFile(pageFile, page);
  }
  let n = 0;
  for (const f of new Set([...page.matchAll(/href="([^"/]+\.pdf)"/gi)].map((m) => m[1]))) {
    if (!KEEP.test(f)) continue;
    const txt = join(dir, f.replace(/\.pdf$/i, '.txt'));
    if (await exists(txt)) continue;
    const buf = await fetchRaw(`${BASE}/${r}/${f}`);
    const pdf = txt.replace(/\.txt$/, '.pdf');
    if (!buf || buf.subarray(0, 4).toString() !== '%PDF') { await writeFile(txt, ''); continue; }
    await writeFile(pdf, buf);
    try { await run('pdftotext', ['-layout', pdf, txt]); } catch { await writeFile(txt, ''); }
    await unlink(pdf).catch(() => {});
    n++;
  }
  total += n;
  console.log(`${r}: ${n} files (${total} total)`);
}
console.log('done');
