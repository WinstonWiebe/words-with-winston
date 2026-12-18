// The site's own pages, bundled into the Worker (rather than uploaded as separate static assets)
// so the whole thing deploys with a single API token.
import indexHtml from '../public/index.html';
import appJs from '../public/app.js';
import uploadJs from '../public/upload.js';
import appCss from '../public/app.css';
import favicon from '../public/favicon.svg';
import touchIcon from '../public/apple-touch-icon.png';

const SECURITY = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};

const FILES = {
  '/index.html': [indexHtml, 'text/html; charset=utf-8'],
  '/app.js': [appJs, 'text/javascript; charset=utf-8'],
  '/upload.js': [uploadJs, 'text/javascript; charset=utf-8'],
  '/app.css': [appCss, 'text/css; charset=utf-8'],
  '/favicon.svg': [favicon, 'image/svg+xml'],
  '/apple-touch-icon.png': [touchIcon, 'image/png'],
};

export function serveStatic(request) {
  const { pathname } = new URL(request.url);
  // Any other path is the single-page app itself (links like /#/album/3 all load index.html).
  const [body, type] = FILES[pathname] || FILES['/index.html'];
  return new Response(request.method === 'HEAD' ? null : body, {
    headers: { 'Content-Type': type, 'Cache-Control': 'no-cache', ...SECURITY },
  });
}
