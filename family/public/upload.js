// Uploading: small preview images are made right here in the browser (so the archive loads fast
// without paying for an image service), then the original goes to storage untouched,
// whole if it's under 90 MB or in 50 MB pieces if it's bigger (long home videos).

const THUMB = 600;    // grid tiles
const DISPLAY = 2400; // the big view; originals stay full size for download

function canvasJpeg(source, w, h, max, quality) {
  const scale = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', quality));
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), ms))]);

async function photoPreviews(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await withTimeout(img.decode(), 30000);
    const w = img.naturalWidth, h = img.naturalHeight;
    const thumb = await canvasJpeg(img, w, h, THUMB, 0.82);
    // Small JPEG/PNG/WebP files can be shown as-is; anything bigger or unusual gets a display copy.
    const showable = /^image\/(jpeg|png|webp|gif)$/.test(file.type) && Math.max(w, h) <= DISPLAY && file.size < 3 * 1024 * 1024;
    const display = showable ? null : await canvasJpeg(img, w, h, DISPLAY, 0.88);
    return { thumb, display, width: w, height: h };
  } finally { URL.revokeObjectURL(url); }
}

async function videoPreviews(file) {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  try {
    const once = (ev) => new Promise((res, rej) => {
      v.addEventListener(ev, res, { once: true });
      v.addEventListener('error', () => rej(new Error('cannot play')), { once: true });
    });
    v.src = url;
    await withTimeout(once('loadeddata'), 20000);
    const duration = Number.isFinite(v.duration) ? v.duration : null;
    const w = v.videoWidth, h = v.videoHeight;
    if (duration) {
      // A frame a little way in: the first frame of a tape transfer is usually black.
      v.currentTime = Math.min(duration * 0.1, 8);
      await withTimeout(once('seeked'), 15000);
    }
    if (!w || !h) return { duration };
    const thumb = await canvasJpeg(v, w, h, THUMB, 0.82);
    const display = await canvasJpeg(v, w, h, 1600, 0.85); // poster shown before the video plays
    return { thumb, display, width: w, height: h, duration };
  } finally {
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(url);
  }
}

// Previews are a nicety: if the browser can't read the file (TIFF, HEIC outside Safari, old AVI codecs),
// the original still uploads and the archive shows an icon for it.
export async function makePreviews(file) {
  const isVideo = file.type.startsWith('video/') || /\.(mp4|m4v|mov|webm|avi|mkv|mpe?g|3gp|wmv)$/i.test(file.name);
  try { return await (isVideo ? videoPreviews(file) : photoPreviews(file)); } catch { return {}; }
}

// PUT with progress (fetch can't report upload progress). Retries network hiccups.
function put(url, blob, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('X-Requested-With', 'fetch');
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => onProgress?.(e.loaded);
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(Object.assign(new Error(data.error || `Upload failed (${xhr.status}).`), { status: xhr.status }));
    };
    xhr.onerror = () => reject(new Error('Connection lost during upload.'));
    xhr.send(blob);
  });
}

async function putRetry(url, blob, onProgress, tries = 4) {
  for (let i = 1; ; i++) {
    try { return await put(url, blob, onProgress); } catch (e) {
      if (i >= tries || (e.status && e.status < 500 && e.status !== 429)) throw e;
      onProgress?.(0);
      await new Promise((r) => setTimeout(r, 1500 * i));
    }
  }
}

export async function uploadFile(api, q, previews, onProgress) {
  const { file } = q;
  const rec = await api('POST', '/api/media', {
    filename: file.name, contentType: file.type, size: file.size, album_id: q.album_id, taken: q.taken, caption: q.caption,
  });
  try {
    if (rec.mode === 'whole') {
      await putRetry(`/api/media/${rec.id}/file`, file, (n) => onProgress(n / file.size * 0.97));
    } else {
      const parts = [];
      let sent = 0;
      for (let n = 1, off = 0; off < file.size; n++, off += rec.partSize) {
        const chunk = file.slice(off, off + rec.partSize);
        parts.push(await putRetry(`/api/media/${rec.id}/part/${n}`, chunk, (b) => onProgress((sent + b) / file.size * 0.97)));
        sent += chunk.size;
      }
      await api('POST', `/api/media/${rec.id}/complete`, { parts });
    }
    for (const variant of ['thumb', 'display']) {
      if (previews[variant]) {
        try { await putRetry(`/api/media/${rec.id}/preview/${variant}`, previews[variant]); } catch { /* preview is optional */ }
      }
    }
    await api('POST', `/api/media/${rec.id}/finish`, { width: previews.width, height: previews.height, duration: previews.duration });
    onProgress(1);
  } catch (e) {
    // Don't leave a half-finished record behind; the daily cleanup would catch it anyway.
    api('DELETE', `/api/media/${rec.id}`).catch(() => {});
    throw e;
  }
}
