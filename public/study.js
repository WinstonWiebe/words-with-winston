/* Words With Winston — The Study
   A private landing page for research and Bible notes.
   Notes are saved in this browser (localStorage). Use More → Export to back them up
   or move them to another device. */

(() => {
  // ---------------------------------------------------------------------------
  // Password
  // SHA-256 of the password. To change it, run this in any browser console:
  //   crypto.subtle.digest('SHA-256', new TextEncoder().encode('your new password'))
  //     .then(b => console.log([...new Uint8Array(b)].map(x => x.toString(16).padStart(2,'0')).join('')))
  // and paste the result below. Current password: fieldnotes
  // ---------------------------------------------------------------------------
  const PASSWORD_HASH = 'f0328d62995a88966d983a1f85e436f82c775b434c6b2038186a10ebc1cb5cf5';
  const UNLOCK_KEY = 'www-study-unlock';
  const DATA_KEY = 'www-study-data-v1';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);

  async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function isUnlocked() {
    return sessionStorage.getItem(UNLOCK_KEY) === PASSWORD_HASH || localStorage.getItem(UNLOCK_KEY) === PASSWORD_HASH;
  }

  $('gateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const hash = await sha256($('pw').value);
    if (hash === PASSWORD_HASH) {
      sessionStorage.setItem(UNLOCK_KEY, hash);
      if ($('remember').checked) localStorage.setItem(UNLOCK_KEY, hash);
      $('pw').value = '';
      $('gateMsg').textContent = '';
      showApp();
    } else {
      $('gateMsg').textContent = 'That is not the password. Try again.';
      const card = $('gateForm');
      card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
      $('pw').select();
    }
  });

  function lock() {
    sessionStorage.removeItem(UNLOCK_KEY);
    localStorage.removeItem(UNLOCK_KEY);
    $('app').hidden = true;
    $('gate').hidden = false;
    $('pw').focus();
  }

  // ---------------------------------------------------------------------------
  // Data
  // ---------------------------------------------------------------------------
  const now = () => new Date().toISOString();
  function starterData() {
    const romans = uid(), words = uid(), owen = uid(), sermons = uid();
    const t = (daysAgo) => new Date(Date.now() - daysAgo * 864e5).toISOString();
    return {
      shelves: [
        { id: romans, name: 'Romans', kind: 'Book study', desc: 'Paul’s letter to the church in Rome.', created: t(30) },
        { id: words, name: 'Word studies', kind: 'Word study', desc: 'Greek and Hebrew words, one at a time.', created: t(29) },
        { id: owen, name: 'Owen reading', kind: 'Reading notes', desc: 'Notes from John Owen’s works.', created: t(28) },
        { id: sermons, name: 'Sermon notes', kind: 'Sermon notes', desc: 'Sunday notes and follow-up questions.', created: t(27) },
      ],
      notes: [
        { id: uid(), shelf: romans, title: 'Romans — Historical Context', tags: ['romans', 'context'], updated: t(0), created: t(6),
          body: '## Where and when\nPaul writes from Corinth, around AD 57, to house churches of Jewish and Gentile believers across Rome.\n\n> Key point — Read chapters 14–15 with the Jew–Gentile tension in mind.\n\n## Things to follow up\n- Claudius expels the Jews from Rome (Acts 18:2)\n- Who was Phoebe? (Romans 16:1)' },
        { id: uid(), shelf: romans, title: 'Outline', tags: ['romans', 'outline'], updated: t(2), created: t(5),
          body: '## The big movements\n- 1–4 · The righteousness of God revealed\n- 5–8 · Life in Christ\n- 9–11 · God’s faithfulness to Israel\n- 12–16 · The life of the church\n\n> Key point — Romans 1:16–17 is the thesis of the whole letter.' },
        { id: uid(), shelf: romans, title: 'Chapter notes — Romans 3', tags: ['romans', 'justification'], updated: t(3), created: t(3),
          body: '## 3:21–26\n**But now** — the hinge of the letter. Righteousness *apart from the law*, witnessed by the Law and the Prophets.\n\n- propitiation (hilastērion) — see word study\n- “just and the justifier” (Romans 3:26)' },
        { id: uid(), shelf: words, title: 'dikaiosynē — righteousness', tags: ['greek', 'justification'], updated: t(4), created: t(4),
          body: '## Meaning\nRight standing; conformity to God’s standard.\n\n## Key uses\n- Romans 1:17\n- Philippians 3:9\n\n> Key point — Ask: is this God’s own righteousness, or a righteousness from God given to us?' },
        { id: uid(), shelf: owen, title: 'The Mortification of Sin — ch. 1', tags: ['owen', 'sanctification'], updated: t(9), created: t(9),
          body: '## Text\nRomans 8:13 — “if ye through the Spirit do mortify the deeds of the body, ye shall live.”\n\n> Key point — “Be killing sin or it will be killing you.”' },
      ],
      links: [
        { label: 'Blue Letter Bible', url: 'https://www.blueletterbible.org/' },
        { label: 'Bible Gateway', url: 'https://www.biblegateway.com/' },
        { label: 'STEP Bible', url: 'https://www.stepbible.org/' },
        { label: 'Christian Classics Ethereal Library', url: 'https://ccel.org/' },
      ],
      lastOpened: null,
    };
  }

  let data;
  try { data = JSON.parse(localStorage.getItem(DATA_KEY)) || starterData(); }
  catch { data = starterData(); }
  const save = () => localStorage.setItem(DATA_KEY, JSON.stringify(data));

  const shelfById = (id) => data.shelves.find((s) => s.id === id);
  const noteById = (id) => data.notes.find((n) => n.id === id);
  const notesIn = (id) => data.notes.filter((n) => n.shelf === id).sort((a, b) => a.created.localeCompare(b.created));
  const byRecent = (a, b) => b.updated.localeCompare(a.updated);
  const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  // ---------------------------------------------------------------------------
  // Mini markdown + Bible references
  // ---------------------------------------------------------------------------
  const BOOKS = ['Genesis','Exodus','Leviticus','Numbers','Deuteronomy','Joshua','Judges','Ruth','1 Samuel','2 Samuel','1 Kings','2 Kings','1 Chronicles','2 Chronicles','Ezra','Nehemiah','Esther','Job','Psalms?','Proverbs','Ecclesiastes','Song of Solomon','Song of Songs','Isaiah','Jeremiah','Lamentations','Ezekiel','Daniel','Hosea','Joel','Amos','Obadiah','Jonah','Micah','Nahum','Habakkuk','Zephaniah','Haggai','Zechariah','Malachi','Matthew','Mark','Luke','John','Acts','Romans','1 Corinthians','2 Corinthians','Galatians','Ephesians','Philippians','Colossians','1 Thessalonians','2 Thessalonians','1 Timothy','2 Timothy','Titus','Philemon','Hebrews','James','1 Peter','2 Peter','1 John','2 John','3 John','Jude','Revelation'];
  const REF_RE = new RegExp(`\\b((?:${BOOKS.join('|')})\\s+\\d+(?::\\d+(?:[–-]\\d+)?)?)`, 'g');
  const refLink = (ref) => `<a class="ref" target="_blank" rel="noopener" href="https://www.biblegateway.com/passage/?search=${encodeURIComponent(ref.replace('–', '-'))}&version=ESV">${ref}</a>`;

  function inline(s) {
    return esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>')
      .replace(REF_RE, (m) => refLink(m));
  }

  function render(md) {
    const out = [];
    let list = null;
    const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
    for (const raw of String(md || '').split('\n')) {
      const line = raw.trimEnd();
      let m;
      if (!line.trim()) { close(); continue; }
      if ((m = line.match(/^###\s+(.*)/))) { close(); out.push(`<h3>${inline(m[1])}</h3>`); }
      else if ((m = line.match(/^##?\s+(.*)/))) { close(); out.push(`<h2>${inline(m[1])}</h2>`); }
      else if (/^---+$/.test(line)) { close(); out.push('<hr>'); }
      else if ((m = line.match(/^>\s?(.*)/))) {
        close();
        const parts = m[1].match(/^([^—–-]{1,30})\s+[—–-]\s+(.*)$/);
        out.push(`<div class="callout">${parts ? `<b>${esc(parts[1])}</b> — ${inline(parts[2])}` : inline(m[1])}</div>`);
      }
      else if ((m = line.match(/^\s*[-*]\s+(.*)/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
      else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
      else { close(); out.push(`<p>${inline(line)}</p>`); }
    }
    close();
    return out.join('');
  }

  const plain = (md) => String(md || '').replace(/[#>*_-]+/g, ' ').replace(/\s+/g, ' ').trim();

  // ---------------------------------------------------------------------------
  // Home
  // ---------------------------------------------------------------------------
  const VERSES = [
    ['Thy word is a lamp unto my feet, and a light unto my path.', 'Psalm 119:105'],
    ['Study to shew thyself approved unto God, a workman that needeth not to be ashamed, rightly dividing the word of truth.', '2 Timothy 2:15'],
    ['For I am not ashamed of the gospel of Christ: for it is the power of God unto salvation to every one that believeth.', 'Romans 1:16'],
    ['The grass withereth, the flower fadeth: but the word of our God shall stand for ever.', 'Isaiah 40:8'],
    ['Search the scriptures; for in them ye think ye have eternal life: and they are they which testify of me.', 'John 5:39'],
    ['All scripture is given by inspiration of God, and is profitable for doctrine, for reproof, for correction, for instruction in righteousness.', '2 Timothy 3:16'],
    ['These were more noble than those in Thessalonica, in that they received the word with all readiness of mind, and searched the scriptures daily.', 'Acts 17:11'],
    ['Open thou mine eyes, that I may behold wondrous things out of thy law.', 'Psalm 119:18'],
    ['For the word of God is quick, and powerful, and sharper than any twoedged sword.', 'Hebrews 4:12'],
    ['Thy words were found, and I did eat them; and thy word was unto me the joy and rejoicing of mine heart.', 'Jeremiah 15:16'],
  ];
  const SPINES = ['#2F4A3A', '#A5532E', '#8C7A55', '#22261F', '#4E6B58', '#7C3F24'];

  function renderHome() {
    const d = new Date();
    const h = d.getHours();
    $('greeting').textContent = `${h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}, Winston.`;
    $('greetDate').textContent = d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
    const dayOfYear = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
    const [vt, vr] = VERSES[dayOfYear % VERSES.length];
    $('verseText').textContent = `“${vt}”`;
    $('verseRef').textContent = `${vr} · KJV`;

    const last = data.lastOpened && noteById(data.lastOpened);
    $('continueBtn').hidden = !last;
    if (last) $('continueBtn').textContent = `Continue: ${last.title.length > 34 ? last.title.slice(0, 34) + '…' : last.title}`;

    const tags = tagCounts();
    const words = data.notes.reduce((n, x) => n + (x.body.match(/\S+/g) || []).length, 0);
    $('stats').innerHTML = [
      [data.shelves.length, 'Notebooks'], [data.notes.length, 'Notes'], [tags.length, 'Tags'], [words.toLocaleString(), 'Words written'],
    ].map(([n, l]) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`).join('');

    $('shelves').innerHTML = data.shelves.map((s, i) => {
      const n = notesIn(s.id).length;
      return `<button class="shelf ${i === 0 ? 'cover' : ''}" style="--spine:${SPINES[i % SPINES.length]}" data-shelf="${s.id}">
        <span class="kind">${esc(s.kind)}</span>
        <span class="name">${esc(s.name)}</span>
        <span class="desc">${esc(s.desc || '')}</span>
        <span class="count">${n} note${n === 1 ? '' : 's'}</span>
      </button>`;
    }).join('') || '<p class="empty-line">No notebooks yet.</p>';

    renderRecentList([...data.notes].sort(byRecent).slice(0, 7));

    $('tagcloud').innerHTML = tags.length
      ? tags.map(([t, n]) => `<button class="chip" data-tag="${esc(t)}">#${esc(t)}<small>${n}</small></button>`).join('')
      : '<p class="empty-line">Tags you add to notes show up here.</p>';

    $('links').innerHTML = data.links.map((l, i) =>
      `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a><button class="x" data-dellink="${i}" title="Remove link">×</button></li>`).join('');
  }

  function renderRecentList(list, query) {
    const hl = (s) => {
      const e = esc(s);
      if (!query) return e;
      const q = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return e.replace(new RegExp(`(${q})`, 'gi'), '<mark>$1</mark>');
    };
    $('recent').innerHTML = list.length ? list.map((n) => {
      const shelf = shelfById(n.shelf);
      let snip = plain(n.body);
      if (query) { const i = snip.toLowerCase().indexOf(query.toLowerCase()); if (i > 40) snip = '…' + snip.slice(i - 30); }
      return `<li><button data-note="${n.id}">
        <span class="r-title">${hl(n.title || 'Untitled')}</span>
        <span class="r-date">${fmtDate(n.updated)}</span>
        <span class="r-meta">${esc(shelf ? shelf.name : '')}${n.tags.length ? ' · ' + n.tags.map((t) => '#' + esc(t)).join(' ') : ''}</span>
        <span class="r-snip">${hl(snip.slice(0, 160))}</span>
      </button></li>`;
    }).join('') : `<li class="empty-line">${query ? 'Nothing matches that yet.' : 'No notes yet — start one above.'}</li>`;
  }

  function tagCounts() {
    const m = new Map();
    data.notes.forEach((n) => n.tags.forEach((t) => m.set(t, (m.get(t) || 0) + 1)));
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }

  // Search
  function runSearch(q) {
    q = q.trim();
    const head = $('recent').closest('div').querySelector('h2');
    if (!q) { head.textContent = 'Recently written'; renderRecentList([...data.notes].sort(byRecent).slice(0, 7)); return; }
    const ql = q.toLowerCase().replace(/^#/, '');
    const hits = data.notes.filter((n) => {
      const shelf = shelfById(n.shelf);
      return (n.title + ' ' + n.body + ' ' + n.tags.join(' ') + ' ' + (shelf ? shelf.name : '')).toLowerCase().includes(ql);
    }).sort(byRecent);
    head.textContent = `${hits.length} result${hits.length === 1 ? '' : 's'} for “${q}”`;
    renderRecentList(hits, ql);
  }

  // ---------------------------------------------------------------------------
  // Notebook view
  // ---------------------------------------------------------------------------
  let curShelf = null, curNote = null;

  function go(view) {
    $('home').hidden = view !== 'home';
    $('study').hidden = view !== 'study';
    window.scrollTo(0, 0);
    if (view === 'home') { curShelf = curNote = null; renderHome(); runSearch($('search').value); history.replaceState(null, '', '#'); }
  }

  function openShelf(id, noteId) {
    curShelf = shelfById(id);
    if (!curShelf) return go('home');
    go('study');
    $('sideTitle').textContent = curShelf.name;
    $('sideKind').textContent = curShelf.kind;
    renderSide();
    const list = notesIn(id);
    if (noteId) openNote(noteId);
    else if (list.length) openNote(list[0].id);
    else { curNote = null; $('noteWrap').hidden = true; $('emptyPage').hidden = false; }
  }

  function renderSide() {
    $('sideList').innerHTML = notesIn(curShelf.id).map((n) =>
      `<li><button data-note="${n.id}" class="${curNote && curNote.id === n.id ? 'on' : ''}">${esc(n.title || 'Untitled')}</button></li>`).join('');
  }

  function openNote(id, edit = false) {
    curNote = noteById(id);
    if (!curNote) return;
    if (!curShelf || curShelf.id !== curNote.shelf) return openShelf(curNote.shelf, id);
    data.lastOpened = id; save();
    history.replaceState(null, '', '#note/' + id);
    $('emptyPage').hidden = true;
    $('noteWrap').hidden = false;
    renderSide();
    fillRead();
    $('eTitle').value = curNote.title;
    $('eTags').value = curNote.tags.join(', ');
    $('eBody').value = curNote.body;
    $('saved').textContent = 'Last edited ' + new Date(curNote.updated).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    setMode(edit);
  }

  function fillRead() {
    $('rTitle').textContent = curNote.title || 'Untitled';
    $('rTags').innerHTML = curNote.tags.map((t) => `<button class="chip" data-tag="${esc(t)}">#${esc(t)}</button>`).join('');
    $('rBody').innerHTML = render(curNote.body) || '<p class="empty-line">This note is empty. Switch to Write to start.</p>';
  }

  function setMode(edit) {
    $('modeEdit').classList.toggle('on', edit);
    $('modeRead').classList.toggle('on', !edit);
    $('editView').hidden = !edit;
    $('readView').hidden = edit;
    if (edit) (curNote.title ? $('eBody') : $('eTitle')).focus();
    else fillRead();
  }

  let saveTimer;
  function onEdit() {
    if (!curNote) return;
    curNote.title = $('eTitle').value;
    curNote.tags = $('eTags').value.split(',').map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean);
    curNote.body = $('eBody').value;
    curNote.updated = now();
    $('saved').textContent = 'Saving…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { save(); $('saved').textContent = 'Saved'; renderSide(); }, 400);
  }

  function newNote(shelfId) {
    if (!shelfId) shelfId = (curShelf && curShelf.id) || (data.shelves[0] && data.shelves[0].id);
    if (!shelfId) { $('shelfDlg').showModal(); return; }
    const n = { id: uid(), shelf: shelfId, title: '', tags: [], body: '', created: now(), updated: now() };
    data.notes.push(n); save();
    curShelf = null;
    openShelf(shelfId, n.id);
    setMode(true);
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-go],[data-shelf],[data-note],[data-tag],[data-dellink]');
    if (!t) return;
    if (t.dataset.go) { e.preventDefault(); go(t.dataset.go); }
    else if (t.dataset.shelf) openShelf(t.dataset.shelf);
    else if (t.dataset.note) openNote(t.dataset.note);
    else if (t.dataset.tag) { go('home'); $('search').value = '#' + t.dataset.tag; runSearch($('search').value); $('recent').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    else if (t.dataset.dellink) { data.links.splice(+t.dataset.dellink, 1); save(); renderHome(); }
  });

  $('search').addEventListener('input', (e) => { if ($('home').hidden) go('home'); runSearch(e.target.value); });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $('search').focus(); }
    if (e.key === 'Escape' && document.activeElement === $('search')) { $('search').value = ''; runSearch(''); }
  });

  $('newNoteTop').onclick = () => newNote();
  $('newNoteHero').onclick = () => newNote();
  $('sideNew').onclick = () => newNote(curShelf.id);
  $('continueBtn').onclick = () => data.lastOpened && openNote(data.lastOpened);
  $('modeRead').onclick = () => setMode(false);
  $('modeEdit').onclick = () => setMode(true);
  ['eTitle', 'eTags', 'eBody'].forEach((id) => $(id).addEventListener('input', onEdit));
  $('eBody').addEventListener('keydown', (e) => { if (e.key === 'Escape') setMode(false); });

  $('delNote').onclick = () => {
    if (!curNote || !confirm(`Delete “${curNote.title || 'Untitled'}”? This cannot be undone.`)) return;
    data.notes = data.notes.filter((n) => n.id !== curNote.id);
    if (data.lastOpened === curNote.id) data.lastOpened = null;
    save();
    const id = curShelf.id; curShelf = null; openShelf(id);
  };
  $('delShelf').onclick = () => {
    const n = notesIn(curShelf.id).length;
    if (!confirm(`Delete the notebook “${curShelf.name}”${n ? ` and its ${n} note${n === 1 ? '' : 's'}` : ''}? This cannot be undone.`)) return;
    data.notes = data.notes.filter((x) => x.shelf !== curShelf.id);
    data.shelves = data.shelves.filter((s) => s.id !== curShelf.id);
    save(); go('home');
  };

  $('newShelfBtn').onclick = () => { $('shelfName').value = ''; $('shelfDesc').value = ''; $('shelfDlg').showModal(); $('shelfName').focus(); };
  $('shelfDlg').addEventListener('close', () => {
    if ($('shelfDlg').returnValue !== 'ok' || !$('shelfName').value.trim()) return;
    const s = { id: uid(), name: $('shelfName').value.trim(), kind: $('shelfKind').value, desc: $('shelfDesc').value.trim(), created: now() };
    data.shelves.push(s); save(); openShelf(s.id);
  });

  const closeMenu = () => document.querySelector('.menu').removeAttribute('open');
  $('lockBtn').onclick = () => { closeMenu(); lock(); };
  $('addLinkBtn').onclick = () => {
    closeMenu();
    const label = prompt('Link name (e.g. Logos, Monergism):'); if (!label) return;
    let url = prompt('Web address:', 'https://'); if (!url || url === 'https://') return;
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    data.links.push({ label, url }); save(); go('home');
  };
  $('exportBtn').onclick = () => {
    closeMenu();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `words-with-winston-notes-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('importFile').onchange = async (e) => {
    closeMenu();
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      const incoming = JSON.parse(await file.text());
      if (!Array.isArray(incoming.shelves) || !Array.isArray(incoming.notes)) throw new Error('not a notes file');
      if (!confirm(`Replace what’s here with ${incoming.notes.length} notes in ${incoming.shelves.length} notebooks from “${file.name}”?`)) return;
      data = { links: [], lastOpened: null, ...incoming }; save(); go('home');
    } catch (err) { alert('That file could not be read as a Words With Winston export.'); }
  };

  // ---------------------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------------------
  function showApp() {
    $('gate').hidden = true;
    $('app').hidden = false;
    const m = location.hash.match(/^#note\/(\w+)/);
    if (m && noteById(m[1])) openNote(m[1]); else go('home');
  }

  save();
  if (isUnlocked()) showApp(); else { $('gate').hidden = false; $('pw').focus(); }
})();
