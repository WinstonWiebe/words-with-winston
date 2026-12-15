# Words With Winston — The Study

A private landing page for research and Bible notes, in the Field Notes brand
(Pine, Rust, Kraft, Canvas, Charcoal · Bitter + Work Sans).

- **Password gate:** temporary password is `fieldnotes`. To change it, see the top of `public/study.js`.
  This is a light lock, not real security: the page's files are public, so anyone determined can read them.
  Notes themselves never leave your browser.
- **Notebooks and notes:** saved in this browser. Use **More → Export** to back up or move to another device.
- **Writing:** `## heading`, `**bold**`, `*italic*`, `- list`, `> Key point — callout`.
  References like `Romans 5:1` link to Bible Gateway.
- Press `/` to search.

Deployed by Cloudflare Workers from this repo (`wrangler.jsonc` → `public/`). To preview locally, serve `public/`; the password check needs https or localhost.

Live at https://wordswithwinston.com
