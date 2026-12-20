// Turns an article's text into safe HTML. Used by the public pages and the editor preview,
// so what you see while writing is exactly what readers get.
//
// The format is plain text with a few marks:
//   ## Heading            ### Smaller heading
//   **bold**  *italic*    [link text](https://example.com)
//   - list item           1. numbered item
//   > quote               ---  (a dividing line)
//   ![description](/media/img/...)              a picture (uploaded with the editor)
//   ![description](/media/img/... "Caption")    a picture with a caption
//   A YouTube link on a line by itself becomes an embedded video.
//
// Everything is escaped first, so no HTML typed into an article ever reaches the page.

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The 11-character video id from any common YouTube link, plus an optional start time in seconds.
export function youtube(line) {
  const t = line.trim();
  let m = t.match(/^\{youtube:([\w-]{11})\}$/);
  if (m) return { id: m[1], start: 0 };
  m = t.match(/^(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?(?:[^ ]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/|youtube-nocookie\.com\/embed\/)([\w-]{11})([^\s]*)$/i);
  if (!m) return null;
  const tm = m[2].match(/[?&#](?:t|start)=(?:(\d+)h)?(?:(\d+)m)?(\d+)?s?/);
  const start = tm ? (+(tm[1] || 0)) * 3600 + (+(tm[2] || 0)) * 60 + (+(tm[3] || 0)) : 0;
  return { id: m[1], start };
}
const videoHtml = ({ id, start }) => `<figure class="video"><iframe src="https://www.youtube-nocookie.com/embed/${id}${start ? `?start=${start}` : ''}" title="YouTube video" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></figure>`;

const IMG = /^!\[([^\]]*)\]\((\/media\/[\w./-]+)(?:\s+"([^"]*)")?\)$/;
const safeUrl = (u) => (/^(https?:\/\/|\/(?!\/)|#|mailto:)/i.test(u) ? u : null);

// Bold, italic and links inside a line. The text is escaped before any mark is turned into a tag.
function inline(raw) {
  const links = [];
  let s = String(raw).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, label, url) => {
    const ok = safeUrl(url);
    if (!ok) return all;
    links.push({ label, url: ok });
    return `\u0000${links.length - 1}\u0000`;
  });
  s = esc(s)
    .replace(/\*\*(?=\S)(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?=\S)([^*]+?)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_(?=\S)([^_]+?)_(?!\w)/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (all, i) => {
    const { label, url } = links[+i];
    const outside = /^https?:/i.test(url) && !/^https?:\/\/moto\.wordswithwinston\.com/i.test(url);
    return `<a href="${esc(url)}"${outside ? ' rel="noopener" target="_blank"' : ' data-link'}>${inline(label)}</a>`;
  });
}

const BLOCK = /^(#{1,3}\s|>|[-*]\s|\d+[.)]\s|-{3,}$|\*{3,}$|!\[)/;

export function renderArticle(src) {
  const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const t = lines[i].trim();
    let m;
    if (!t) { i++; continue; }
    if ((m = t.match(/^(#{1,3})\s+(.+)$/))) {
      const lv = m[1].length === 3 ? 3 : 2;
      out.push(`<h${lv}>${inline(m[2])}</h${lv}>`); i++; continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(t)) { out.push('<hr>'); i++; continue; }
    if ((m = youtube(t))) { out.push(videoHtml(m)); i++; continue; }
    if ((m = t.match(IMG))) {
      const [, alt, src2, cap] = m;
      out.push(`<figure><img src="${esc(src2)}" alt="${esc(alt)}" loading="lazy">${cap ? `<figcaption>${inline(cap)}</figcaption>` : ''}</figure>`);
      i++; continue;
    }
    if (t.startsWith('>')) {
      const q = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) q.push(lines[i++].trim().replace(/^>\s?/, ''));
      out.push(`<blockquote>${q.join('\n').split(/\n\s*\n/).map((p) => `<p>${p.split('\n').map(inline).join('<br>')}</p>`).join('')}</blockquote>`);
      continue;
    }
    if (/^[-*]\s+/.test(t) || /^\d+[.)]\s+/.test(t)) {
      const ordered = /^\d/.test(t);
      const re = ordered ? /^\d+[.)]\s+/ : /^[-*]\s+/;
      const items = [];
      while (i < lines.length && re.test(lines[i].trim())) items.push(lines[i++].trim().replace(re, ''));
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && (para.length === 0 || !BLOCK.test(lines[i].trim())) && !youtube(lines[i])) para.push(lines[i++].trim());
    out.push(`<p>${para.map(inline).join('<br>')}</p>`);
  }
  return out.join('\n');
}

// A rough reading time for the article header.
export function readingTime(src) {
  const words = String(src || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 230));
}

export const TOPICS = { news: 'News', sx: 'Supercross', mx: 'Motocross', stats: 'By the numbers' };
