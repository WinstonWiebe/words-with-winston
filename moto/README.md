# The Moto Index · moto.wordswithwinston.com

Every AMA Supercross, Pro Motocross, SuperMotocross and WMX rider, race and season, with a
stat finder that can rank almost anything. A Cloudflare Worker (`src/worker.js`) serves a
read-only API from a D1 database (`moto-stats`); the pages are in `public/`.

## Where the data comes from

- **Racer X Vault** (vault.racerxonline.com): every result back to 1972: overall finishes,
  individual motos, hometowns, bike brand and model, and final championship standings.
- **AMA Pro Racing timing archive** (live.amaproracing.com), 2013 on: race numbers, teams, laps,
  gaps, best laps, gate picks, lap charts (lap-1 positions, laps led), box scores (holeshots),
  weather, plus heats, semis, LCQs and combined qualifying.
- **AMA Supercross timing archive, 2003–2012** (live.amaproracing.com/live/archives/sx/): race
  numbers, gaps, gate picks, lap charts (lap-1 positions, laps led), best laps from the lap-time
  sheets, heats, semis, LCQs and combined qualifying. No holeshots before 2013. Pro Motocross has
  no timing archive before 2013.

Error reports from the About page go into the `reports` table:
`npx wrangler d1 execute moto-stats --remote --command "SELECT * FROM reports ORDER BY id DESC"`.

The look follows The Moto Index brand guide: `public/tokens.css`, `public/fonts/`, `public/logo/`, `public/icons/`.

## Refreshing the data

```bash
cd moto
npm install
export NODE_USE_ENV_PROXY=1            # only needed behind a proxy
node scraper/crawl.js                  # Vault pages → scraper/cache/ (add years, e.g. 2026, to refresh them)
node scraper/ama-crawl.js              # AMA timing PDFs → scraper/cache/ama/ (needs pdftotext)
node scraper/ama-old-crawl.js          # 2003–2012 supercross timing PDFs → scraper/cache/amaold/
node scraper/parse.js                  # → scraper/out/data.sql
npx wrangler d1 execute moto-stats --remote --file src/schema.sql
npx wrangler d1 execute moto-stats --remote --file scraper/out/data.sql
npx wrangler deploy                     # bundles public/ into the Worker first (scripts/bundle.js)
```

Both crawlers wait between requests and cache every page, so re-runs only fetch what's new.

## What counts as what

- **Wins, podiums, averages** count main events (supercross) and overalls (motocross) unless the
  Stat Finder's "Races" picker says otherwise. Moto wins, heat wins, LCQ wins and qualifying poles
  are separate.
- **Class** is stored as a tier so eras line up: *450 class* is the premier class (250cc
  two-strokes before the four-stroke era, 500cc outdoors early on), *250 class* is the support
  class (the 125s before 2006), and *250 (500cc era)* is the middle outdoor class before 1994.
- Laps led, holeshots, gate picks, lap times and margins exist only where the timing archive does
  (2013 on); stats without data are hidden.

## Articles and the writer desk

Writers log in at `/admin` to write, add pictures (stored in the R2 bucket `moto-index-media`,
served from `/media/`), embed YouTube videos and publish. Published articles appear at `/articles`,
and the newest leads the home page.

Make a one-time link to create a login, or to reset a password (links expire after 7 days):

    node scripts/admin-code.js            # new login
    node scripts/admin-code.js winston    # new password for the login "winston"

Article tables (`articles`, `writers`, `media` …) are created by the Worker and are never touched
by data loads.
