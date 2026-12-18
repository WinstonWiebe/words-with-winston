# The Wiebes · Family Archive

Old family photos and home videos at **https://family.wordswithwinston.com**, for family only.

It's a separate Cloudflare Worker from the budget site, with its own logins, its own
database (`wiebe-family`) and its own storage bucket (`wiebe-family-media`). Family members
never get any access to the household ledger.

## What it does

- **Albums** ("Christmas 1985") with a date, a story, and a cover photo.
- **Timeline** of everything by year, with photo/video filters and search over captions.
- **Lightbox** with arrow keys or swiping, captions, dates, and **Download original**.
- **Videos** play right in the page and can skip around (the original MP4 streams from storage).
- **Uploads:** drag in hundreds of files at once. Big videos go up in 50 MB pieces and retry on a bad
  connection; keep the page open until the list says done. Previews are made in your browser, so
  the original is stored untouched at full quality.
- **People** (admin only): make invite links to text or email, choose what each person can do,
  make a password-reset link, remove someone.

| Role | Can |
|---|---|
| Viewer | Look at and download everything |
| Uploader | Also upload, make albums, and edit or delete what they added |
| Admin | Everything, including inviting and removing people |

## Putting it online (one time)

The database and storage bucket already exist in the Cloudflare account. From this folder:

```bash
cd family
npx wrangler login       # if this computer isn't signed in to Cloudflare yet
npx wrangler deploy
```

That publishes the site and sets up `family.wordswithwinston.com` (DNS and certificate) automatically.
Then **right away** open https://family.wordswithwinston.com and create your account. The first
account becomes the admin, and after that, nobody can join without an invite link.

Optional extra safety: set a setup code first, and the first sign-up will ask for it:

```bash
npx wrangler secret put SETUP_CODE
```

## Inviting the family

Open **People** → **Invite someone** → pick what they can do → **Make invite link**, then copy,
email or text the link. Each link works once and expires in 14 days. If someone forgets their password,
use **Password link** next to their name and send them that.

## Scanning tips

- **Photos:** save scans as **JPEG** at high quality (600 dpi for prints, 1200+ for slides and negatives).
  TIFF and HEIC files upload fine but most browsers can't show them, so they appear as an icon
  (they can still be downloaded).
- **Videos:** save as **MP4 (H.264)**. Other formats (AVI, MOV from old cameras, WMV) may not
  play in every browser.
- Put the date in when you upload a batch. A year (`1987`) or year and month (`1987-06`) is fine.

## What it costs

Cloudflare R2 storage: the first 10 GB is free, then about $0.015 per GB per month, and
viewing and downloading is free. Roughly 500 photo scans (~5 GB) plus 50 hours of home video
(~75 GB) is about **$1 a month**. Admins can see the current total at the bottom of their
Account page.

## Layout

- `src/worker.js`: API routes, uploads and serving the files. `src/auth.js`: logins and sessions.
  Tables are created automatically on the first request.
- `public/app.js`: the site. `public/upload.js`: previews and chunked uploads. The files in `public/`
  are bundled into the Worker by `src/static.js` (so deploying needs only an API token), which also sets the security headers.
- Files in the bucket: `originals/<id>/<file name>` and `previews/<id>/thumb.jpg`, `display.jpg`.

## Run locally

```bash
cd family
npx wrangler dev
```
