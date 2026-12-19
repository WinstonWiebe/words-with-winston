// Download the official AMA timing archive (live.amaproracing.com), 2013 onward:
// each event's session index (SchedRes.xml), then for every race session the
// results, lap chart and starting line-up PDFs, plus combined qualifying.
// PDFs are converted to text with pdftotext -layout. Everything is cached under
// scraper/cache/ama/<EventID>/, so a re-run only fetches what's missing.
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const HOST = 'https://live.amaproracing.com';
const DIR = join(dirname(fileURLToPath(import.meta.url)), 'cache', 'ama');
const DELAY_MS = Number(process.env.SCRAPE_DELAY_MS || 700);
let last = 0;
const exists = (p) => access(p).then(() => true, () => false);

async function fetchRaw(path) {
  for (let attempt = 1; ; attempt++) {
    const wait = last + DELAY_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    try {
      const res = await fetch(HOST + path, { headers: { 'User-Agent': 'moto-stats results indexer' } });
      if (res.status === 404 || res.status === 403) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt >= 4) { console.error(`${path}: ${err.message}`); return null; }
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

// Which sessions we keep: heats (H), semis (S), LCQs (L), mains/motos (F), and combined qualifying.
const KEEP_TYPES = new Set(['H', 'S', 'L', 'F', 'M']);
const KEEP_FILES = /(RES|LAP|LINEUP|PRESS|QCOVR)\.pdf$/i;

async function event(series, eid) {
  const dir = join(DIR, eid);
  await mkdir(dir, { recursive: true });
  const xmlFile = join(dir, 'SchedRes.xml');
  let xml = await readFile(xmlFile, 'utf8').catch(() => null);
  if (!xml) {
    const buf = await fetchRaw(`/xml/${series}/events/${eid}SchedRes.xml`);
    if (!buf) return 0;
    xml = buf.toString('utf8');
    await writeFile(xmlFile, xml);
  }
  let n = 0;
  for (const f of xml.matchAll(/<F ([^>]*)>([\s\S]*?)<\/F>/g)) {
    const type = (f[1].match(/TYPE="([^"]*)"/) || [])[1];
    for (const r of f[2].matchAll(/L="([^"]+\.pdf)"/gi)) {
      const path = r[1];
      if (!KEEP_FILES.test(path)) continue;
      if (!KEEP_TYPES.has(type) && !/QCOVR/i.test(path)) continue;
      const txt = join(dir, path.split('/').pop().replace(/\.pdf$/i, '.txt'));
      if (await exists(txt)) continue;
      const buf = await fetchRaw(path);
      if (!buf) { await writeFile(txt, ''); continue; }
      const pdf = txt.replace(/\.txt$/, '.pdf');
      await writeFile(pdf, buf);
      try { await run('pdftotext', ['-layout', pdf, txt]); } catch { await writeFile(txt, ''); }
      n++;
    }
  }
  return n;
}

const only = process.argv.slice(2);
let total = 0;
for (const series of ['SX', 'MX']) {
  const page = (await fetchRaw(`/live/archives/${series.toLowerCase()}/events.html`))?.toString() || '';
  const ids = [...new Set([...page.matchAll(/EventID=([SM]\d{4})/g)].map((m) => m[1]))]
    .filter((id) => !only.length || only.some((y) => id.slice(1, 3) === String(y).slice(2)));
  console.log(`${series}: ${ids.length} events`);
  for (const id of ids) { const n = await event(series, id); total += n; console.log(`${id}: ${n} files (${total} total)`); }
}
