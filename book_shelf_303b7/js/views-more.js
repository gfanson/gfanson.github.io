// Stats, the yearly recap, Settings (backup, restore, imports) and the CSV import flow.
'use strict';

/* ---------- stats ---------- */
function viewStats() {
  const years = statYears();
  if (S.statYear === undefined) S.statYear = years.includes(new Date().getFullYear()) ? new Date().getFullYear() : null;
  const year = S.statYear, st = computeStats(year);
  setTop('', 'Stats', year != null ? `<a class="tb" href="#/recap/${year}">Year in review</a>` : '');
  if (!S.reads.length) { appEl().innerHTML = `<div class="empty"><h2>No reads yet</h2><p>Finish a book and your stats will show up here.</p></div>`; return; }
  const when = year != null ? `in ${year}` : 'all time';
  const hours = m => Math.round(m / 60 * 10) / 10;
  const fmtH = (v, axis) => axis ? (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10) : hours(v * 60).toLocaleString();
  const bk = st.buckets;
  appEl().innerHTML = `<div class="chips" role="tablist" aria-label="Year">
      <button class="chip${year == null ? ' on' : ''}" data-year="">All time</button>${years.map(y => `<button class="chip${y === year ? ' on' : ''}" data-year="${y}">${y}</button>`).join('')}</div>
    <div class="tiles">
      <div class="tile"><div class="v">${fmtNum(st.books)}</div><div class="l">books finished ${when}</div>${year != null ? `<div class="s">${fmtNum(st.allBooks)} all time</div>` : ''}</div>
      <div class="tile"><div class="v">${fmtNum(st.pages)}</div><div class="l">pages read</div>${year != null ? `<div class="s">${fmtNum(st.allPages)} all time</div>` : ''}</div>
      <div class="tile"><div class="v">${hours(st.minutes).toLocaleString()}</div><div class="l">hours listened</div>${year != null ? `<div class="s">${hours(st.allMinutes).toLocaleString()} all time</div>` : ''}</div>
      <div class="tile"><div class="v">${fmtNum(st.putDown)}</div><div class="l">put down</div></div>
    </div>
    <div class="card"><h2>Books finished</h2>${barChart('cBooks', bk.map(b => ({label: b.label, full: b.full, value: b.reads.length})), v => fmtNum(v), 'books', true)}
      ${st.books ? `<button class="linkbtn" data-list="all" style="margin-top:6px">See all ${fmtNum(st.books)} books finished ${when}</button>` : ''}</div>
    <div class="card"><h2>Pages read</h2>${barChart('cPages', bk.map(b => ({label: b.label, full: b.full, value: b.reads.reduce((s, r) => s + readPages(r), 0)})), (v, ax) => ax && v >= 1000 ? Math.round(v / 100) / 10 + 'k' : fmtNum(v), 'pages')}
      ${year != null ? '' : `<p class="small muted" style="margin:8px 0 0">Running total: <b>${fmtNum(st.allPages)}</b> pages</p>`}</div>
    <div class="card"><h2>Hours listened</h2>${barChart('cHours', bk.map(b => ({label: b.label, full: b.full, value: b.reads.reduce((s, r) => s + readMinutes_(r), 0) / 60})), fmtH, 'hours')}
      ${year != null ? '' : `<p class="small muted" style="margin:8px 0 0">Running total: <b>${hours(st.allMinutes).toLocaleString()}</b> hours</p>`}</div>
    <div class="card"><h2>Per month</h2>${(pm => pm ? `
      <div class="tiles three" style="margin:4px 0 8px">
        <div class="tile"><div class="v">${(Math.round(pm.books * 10) / 10).toLocaleString()}</div><div class="l">books</div></div>
        <div class="tile"><div class="v">${fmtNum(Math.round(pm.pages))}</div><div class="l">pages</div></div>
        <div class="tile"><div class="v">${(Math.round(pm.minutes / 6) / 10).toLocaleString()}</div><div class="l">hours listened</div></div></div>
      <p class="small" style="margin:0">Busiest month: <b>${esc(pm.best.label)}</b>, ${plural(pm.best.n, 'book')}</p>
      <p class="hint">Averaged over ${plural(pm.months, 'month')}${year == null ? ' since your first finished book' : ''}, by the month each book was finished${pm.undated ? `. ${plural(pm.undated, 'read')} with no finish month ${pm.undated === 1 ? 'isn’t' : 'aren’t'} counted` : ''}.</p>`
      : '<p class="muted small" style="margin:0">Finish a book to see this.</p>')(st.perMonth)}</div>
    <div class="card"><h2>Formats</h2>${formatSplit(st.fmt)}</div>
    <div class="card"><h2>Favorite genres</h2>${st.genres.length ? hbars(st.genres.slice(0, 8), null, 'genre') : '<p class="muted small" style="margin:0">Add genres to your finished books to see this.</p>'}</div>
    <div class="card"><h2>Top books</h2>${st.top.length ? `<ol class="top5">${st.top.map(b => `<li><a href="#/book/${b.id}">${coverHTML(b, 'sm')}<span><b>${esc(b.title)}</b><br><span class="stars" aria-label="${b.rating} stars">${starsText(b.rating)}</span> <span class="small muted">${esc(b.authors[0] || '')}</span></span></a></li>`).join('')}</ol>` : '<p class="muted small" style="margin:0">Rate the books you finish to see them here.</p>'}</div>
    ${year != null ? `<a class="btn sec" href="#/recap/${year}" style="margin-top:8px">See ${year} in review</a>` : ''}`;
  hydrateCovers(appEl()); wireCharts(appEl());
  statsCtx = {bk, st, when, span: year != null ? String(year) : 'All time'};
  if (!statsWired) { statsWired = true; appEl().addEventListener('click', onStatsTap); }
}
// Tapping a bar, a genre or a format opens the books behind it. Wired once; reads the latest stats.
let statsCtx = null, statsWired = false;
function onStatsTap(e) {
  if (route().v !== 'stats' || !statsCtx) return;
  const {bk, st, when, span} = statsCtx;
  const metricOf = {cBooks: 'books', cPages: 'pages', cHours: 'hours'}, nameOf = {books: 'Books finished', pages: 'Pages read', hours: 'Hours listened'};
  const hit = e.target.closest('svg.chart rect.hit');
  if (hit) {
    const m = metricOf[hit.closest('svg').id]; if (!m) return;
    const bucket = bk[+hit.dataset.i]; if (!bucket) return;
    const reads = m === 'pages' ? bucket.reads.filter(r => r.format !== 'audio') : m === 'hours' ? bucket.reads.filter(r => r.format === 'audio') : bucket.reads;
    return statListSheet(`${nameOf[m]} · ${bucket.full}`, reads, m);
  }
  const t = e.target.closest('[data-list]'); if (!t) return;
  if (t.dataset.list === 'genre') return statListSheet(`${t.dataset.key} · ${span}`, st.fin.filter(r => bookById(r.bookId).genres.includes(t.dataset.key)));
  if (t.dataset.list === 'format') return statListSheet(`${FORMATS[t.dataset.key]} · ${span}`, st.fin.filter(r => (r.format || 'print') === t.dataset.key));
  if (t.dataset.list === 'all') return statListSheet(`Books finished ${when}`, st.fin);
}

/* ---------- yearly recap ---------- */
function viewRecap(year) {
  year = +year;
  setTop(backBtn('#/stats', 'Stats'), `${year} in review`);
  const fin = finishedReads(year).sort((a, b) => cmp(a.endDate, b.endDate));
  if (!fin.length) { appEl().innerHTML = `<div class="empty"><p>No finished books with an end date in ${year}.</p></div>`; return; }
  const st = computeStats(year);
  const books = fin.map(r => bookById(r.bookId));
  const uBooks = uniq(fin.map(r => r.bookId)).map(bookById);
  const withPages = uBooks.filter(b => b.pages).sort((a, b) => b.pages - a.pages);
  const count = arr => { const m = {}; arr.forEach(x => m[x] = (m[x] || 0) + 1); return Object.entries(m).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0])); };
  const genre = count(books.flatMap(b => b.genres))[0], author = count(books.flatMap(b => b.authors.slice(0, 1)))[0];
  const rereads = fin.filter(r => readsOf(r.bookId).filter(x => x.status === 'finished').indexOf(r) > 0);
  const months = count(fin.map(r => dMonth(r.endDate)).filter(Boolean).map(String))[0];
  const top = uBooks.filter(b => b.rating).sort((a, b) => b.rating - a.rating).slice(0, 5);
  const bookFact = (label, b, sub) => b ? `<div class="fact"><div class="l">${label}</div><a href="#/book/${b.id}"><div class="v">${esc(b.title)}</div></a><div class="s">${sub}</div></div>` : '';
  appEl().innerHTML = `<div class="recap"><h1>${year}</h1><p class="lead">A year of reading</p>
    <div class="tiles"><div class="tile"><div class="v">${fmtNum(st.books)}</div><div class="l">books</div></div>
      <div class="tile"><div class="v">${fmtNum(st.pages)}</div><div class="l">pages</div></div>
      <div class="tile"><div class="v">${(Math.round(st.minutes / 6) / 10).toLocaleString()}</div><div class="l">hours listened</div></div></div>
    <div class="collage" aria-label="Covers of the books finished in ${year}">${fin.map((r, i) => `<button type="button" data-peek="${i}" aria-label="${esc(bookById(r.bookId).title)}">${coverHTML(bookById(r.bookId), 'sm')}</button>`).join('')}</div>
    ${top.length ? `<div class="card"><h2>Top rated</h2><ol class="top5">${top.map(b => `<li><a href="#/book/${b.id}">${coverHTML(b, 'sm')}<span><b>${esc(b.title)}</b><br><span class="stars">${starsText(b.rating)}</span></span></a></li>`).join('')}</ol></div>` : ''}
    <div class="facts">
      ${bookFact('Longest', withPages[0], withPages[0] ? `${fmtNum(withPages[0].pages)} pages` : '')}
      ${withPages.length > 1 ? bookFact('Shortest', withPages[withPages.length - 1], `${fmtNum(withPages[withPages.length - 1].pages)} pages`) : ''}
      ${genre ? `<div class="fact"><div class="l">Top genre</div><div class="v">${esc(genre[0])}</div><div class="s">${plural(genre[1], 'book')}</div></div>` : ''}
      ${author ? `<div class="fact"><div class="l">Top author</div><div class="v">${esc(author[0])}</div><div class="s">${plural(author[1], 'book')}</div></div>` : ''}
      ${months ? `<div class="fact"><div class="l">Biggest month</div><div class="v">${MONTHS_LONG[+months[0] - 1]}</div><div class="s">${plural(months[1], 'book')}</div></div>` : ''}
      <div class="fact"><div class="l">Rereads</div><div class="v">${rereads.length}</div><div class="s">${rereads.slice(0, 3).map(r => esc(bookById(r.bookId).title)).join(', ')}</div></div>
    </div></div>`;
  hydrateCovers(appEl());
  $$('[data-peek]', appEl()).forEach(el => el.addEventListener('click', () => { S.ybStart = +el.dataset.peek; location.hash = `#/yearbooks/${year}`; }));
}


/* ---------- settings ---------- */
function viewSettings() {
  setTop('', 'Settings');
  const last = S.settings.lastExport, nCov = S.books.filter(b => b.coverStored).length, missing = S.books.filter(b => b.coverUrl && !b.coverStored).length;
  const theme = getTheme();
  appEl().innerHTML = `${backupDue() ? tipsHTML() : ''}
    <div class="panel"><h2>Appearance</h2>
      <div class="seg" role="group" aria-label="Appearance">${[['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) =>
        `<button data-theme-pick="${k}" class="${theme === k ? 'on' : ''}" aria-pressed="${theme === k}">${l}</button>`).join('')}</div>
      <p class="hint" style="margin-top:8px">Automatic follows your phone’s setting.</p></div>
    <div class="panel"><h2>Back up</h2><p>Saves all your books, reads, loans and covers in one file. On iPhone, choose <b>Save to Files</b> and pick iCloud Drive.</p>
      <button class="btn" data-act="backupNow">Export backup</button>
      <p class="hint" style="margin-top:10px">${last ? `Last backup: ${fmtDate(localDate(new Date(last)))}` : 'No backup yet.'}</p>
      <label class="f" for="remind">Remind me to back up</label>
      <select id="remind">${[[7, 'Every week'], [14, 'Every two weeks'], [30, 'Every month'], [0, 'Never']].map(([d, l]) => `<option value="${d}"${S.settings.reminderDays === d ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="panel"><h2>Restore a backup</h2><p>Open a backup file from this app. You can merge it with what’s here or replace everything.</p>
      <button class="btn sec" data-act="importBackup">Choose backup file</button></div>
    <div class="panel"><h2>Import from Goodreads or a spreadsheet</h2><p>On Goodreads, go to My Books, then Import and export, then Export library. Any other CSV file works too: you match its columns to the app’s fields before importing.</p>
      <button class="btn sec" data-act="importCSV">Choose CSV file</button></div>
    <div class="panel"><h2>On this device</h2><p>${plural(S.books.length, 'book')}, ${plural(S.reads.length, 'read')}, ${plural(S.loans.length, 'loan')} and ${plural(nCov, 'saved cover')}. Nothing is uploaded.</p>
      <p id="persist" class="small" style="margin:0"></p>
      ${missing ? `<button class="linkbtn" data-act="retryCovers">Try again to save ${plural(missing, 'missing cover')}</button>` : ''}
      ${S.books.some(needsLookup) ? `<br><button class="linkbtn" data-act="enrichAll">Look up missing covers, genres and audiobook lengths online</button>` : ''}</div>
    ${(n => n ? `<div class="panel"><h2>Tidy up duplicates</h2><p>${plural(n, 'possible duplicate')}: the same book listed twice, or the same reading logged by two imports. They can inflate your stats.</p>
      <a class="btn sec" href="#/tidy">Review duplicates</a></div>` : '')(tidyCount())}
    <div class="panel"><h2>Start over</h2><p>Deletes every book, read, loan and cover on this device. Make a backup first.</p>
      <button class="btn danger" data-act="wipe">Delete all data</button></div>`;
  drawPersist();
  $('#remind').addEventListener('change', e => { S.settings.reminderDays = +e.target.value; saveSettings(); });
}
async function drawPersist() {
  const el = $('#persist'); if (!el || !navigator.storage || !navigator.storage.persisted) return;
  try {
    const p = await navigator.storage.persisted();
    el.innerHTML = p ? '✓ Your browser has agreed to keep this data.' : `Your browser may clear this data if storage runs low${isStandalone() ? '' : ' or you don’t visit for a while'}. Back up regularly. ${navigator.storage.persist ? '<button class="linkbtn small" data-act="persist">Ask to keep it</button>' : ''}`;
  } catch (e) {}
}
async function importBackupFlow() {
  const f = await pickFile('application/json,.json'); if (!f) return;
  let bk; try { bk = parseBackup(await f.text()); } catch (e) { toast(e.message, 4000); return; }
  const plan = planBackupMerge(bk);
  const r = await openSheet({title: 'Restore backup', body: `
    <p>${plural(bk.books.length, 'book')}, ${plural(bk.reads.length, 'read')}, ${plural(bk.loans.length, 'loan')} and ${plural(Object.keys(bk.covers).length, 'cover')}${bk.exportedAt ? `, saved ${fmtDate(localDate(new Date(bk.exportedAt)))}` : ''}.</p>
    ${S.books.length ? `<p class="muted small">Merging adds ${plural(plan.add.length, 'new book')}, updates ${plan.update.length} with newer copies, fills in ${plan.isbn.length} matched by ISBN, and leaves ${plan.same.length} unchanged.</p>` : ''}`,
    buttons: S.books.length ? [{label: 'Replace all', v: 'replace', cls: 'danger'}, {label: 'Merge', v: 'merge'}] : [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Restore', v: 'merge'}]});
  if (!r) return;
  if (r.action === 'replace' && !await confirmSheet('Replace everything?', `All ${plural(S.books.length, 'book')} on this phone and their reads, loans and covers will be deleted and replaced by the backup. This can’t be undone.`, 'Replace all', true)) return;
  try { const n = await applyBackup(bk, r.action); toast(r.action === 'replace' ? `Restored ${plural(n, 'book')}` : `Merged ${plural(n, 'book')}`); }
  catch (e) { console.error(e); toast('Couldn’t restore. Your phone’s storage may be full.', 4000); }
  location.hash = '#/';
  render();
}
async function wipeFlow() {
  if (!await confirmSheet('Delete all data?', `All ${plural(S.books.length, 'book')}, their reads, loans and covers will be deleted from this device. This can’t be undone.`, 'Delete everything', true)) return;
  await writeMany({}, true);
  toast('All data deleted'); location.hash = '#/'; render();
}

/* ---------- CSV import: map columns → preview → import ---------- */
async function importCSVFlow() {
  const f = await pickFile('.csv,text/csv,text/plain'); if (!f) return;
  const rows = parseCSV(await f.text());
  if (rows.length < 2) { toast('That file has no rows to import.'); return; }
  const headers = rows[0].map(h => h.trim());
  if (isLibby(headers)) return libbyFlow(headers, rows.slice(1));
  const {preset, mapping} = autoMap(headers);
  S.imp = {fileName: f.name, headers, rows: rows.slice(1), mapping, preset, step: 'map'};
  location.hash = '#/import'; render();
}
function viewImport() {
  const imp = S.imp;
  if (!imp) { location.hash = '#/settings'; return; }
  if (imp.step === 'preview') return viewImportPreview();
  setTop(`<a class="tb" href="#/settings">Cancel</a>`, 'Match columns');
  const sample = i => imp.rows.slice(0, 4).map(r => r[i]).find(v => v && v.trim()) || '';
  appEl().innerHTML = `<p class="small muted">${esc(imp.fileName)} · ${plural(imp.rows.length, 'row')}${imp.preset ? ` · looks like a <b>${esc(imp.preset)}</b> export` : ''}</p>
    <p class="small">Each column of the file is matched to a field. Change any that are wrong, or choose <b>Skip</b>.</p>
    <form id="mapForm">${imp.headers.map((h, i) => `<div class="maprow"><div class="c"><b>${esc(h || `Column ${i + 1}`)}</b><span>${esc(sample(i).slice(0, 60))}</span></div>
      <select name="m${i}" aria-label="Field for ${esc(h)}"><option value="">Skip</option>${IMPORT_FIELDS.map(([k, l]) => `<option value="${k}"${imp.mapping[i] === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`).join('')}
    <div class="row" style="margin-top:18px"><button class="btn" type="submit">Continue</button></div></form>`;
  $('#mapForm').addEventListener('submit', e => {
    e.preventDefault();
    const m = {}; imp.headers.forEach((h, i) => m[i] = val(e.target, 'm' + i));
    const vals = Object.values(m).filter(Boolean);
    if (!vals.includes('title')) { toast('Match one column to Title.'); return; }
    const twice = vals.find((v, i) => vals.indexOf(v) !== i);
    if (twice) { toast(`Two columns are matched to ${fieldLabel(twice)}.`); return; }
    imp.mapping = m;
    const {records, unknown} = rowsToRecords(imp.headers, imp.rows, m);
    imp.records = records; imp.shelfMap = {};
    for (const k of Object.keys(unknown)) imp.shelfMap[k] = 'want';
    // Duplicates against the library, and repeated rows within the file.
    const seen = [];
    for (const rec of records) {
      rec.dupe = findDuplicate(rec.book); rec.action = 'skip';
      if (!rec.dupe && findDuplicate(rec.book, seen)) { rec.dupe = findDuplicate(rec.book, seen); rec.action = 'merge'; rec.inFile = true; }
      seen.push(rec.book);
    }
    imp.unknown = unknown; imp.step = 'preview'; render(); window.scrollTo(0, 0);
  });
}
function viewImportPreview() {
  const imp = S.imp, dupes = imp.records.filter(r => r.dupe), unknown = Object.entries(imp.unknown);
  setTop(`<button class="tb" data-act="impBack">${BACK}Back</button>`, 'Import preview');
  const shelfCounts = {};
  imp.records.forEach(r => { const s = r.shelf || 'ask'; shelfCounts[s] = (shelfCounts[s] || 0) + 1; });
  appEl().innerHTML = `<div class="sum"><div><b>${fmtNum(imp.records.length)}</b><span>books</span></div>
      <div><b>${dupes.length}</b><span>possible duplicate${dupes.length === 1 ? '' : 's'}</span></div>
      <div><b>${unknown.length}</b><span>unknown shelf${unknown.length === 1 ? '' : 's'}</span></div></div>
    <p class="small muted">${Object.entries(SHELVES).map(([k, l]) => shelfCounts[k] ? `${l}: ${shelfCounts[k]}` : '').filter(Boolean).join(' · ')}</p>
    ${unknown.length ? `<div class="card"><h2>Unknown shelves</h2><p class="small muted" style="margin:0 0 6px">Choose where the books on each of these shelves go.</p>
      ${unknown.map(([k, n]) => `<div class="maprow"><div class="c"><b>${esc(k)}</b><span>${plural(n, 'book')}</span></div>
      <select data-shelfmap="${esc(k)}">${Object.entries(SHELVES).map(([s, l]) => `<option value="${s}"${imp.shelfMap[k] === s ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`).join('')}</div>` : ''}
    ${dupes.length ? `<div class="card"><div class="sechead"><h2>Possible duplicates</h2></div>
      <div class="row" style="margin:0 0 6px"><button class="linkbtn small" data-dupall="skip">Skip all</button><button class="linkbtn small" data-dupall="merge" style="margin-left:12px">Merge all</button></div>
      ${dupes.map(r => { const i = imp.records.indexOf(r); return `<div class="dupe"><b>${esc(r.book.title)}</b> <span class="small muted">${esc(r.book.authors[0] || '')}</span>
        <div class="small muted">${r.inFile ? 'Appears more than once in this file. Merge keeps one book with all its reads.' : `Matches <b>${esc(r.dupe.title)}</b> on your ${SHELVES[shelfOf(r.dupe)]} shelf`}</div>
        <div class="seg" role="group" aria-label="What to do">${[['skip', 'Skip'], ['merge', 'Merge'], ['add', 'Add anyway']].map(([a, l]) => `<button data-dupe="${i}" data-a="${a}" class="${r.action === a ? 'on' : ''}">${l}</button>`).join('')}</div></div>`; }).join('')}</div>` : ''}
    <p class="hint">Merge fills in missing details on the book you already have and adds the imported reads. After importing, covers and genres are looked up online in the background.</p>
    <div class="row" style="margin-top:14px"><button class="btn" data-act="doImport">Import ${plural(imp.records.length - dupes.filter(r => r.action === 'skip').length, 'book')}</button></div>`;
}
async function doImport() {
  const imp = S.imp; if (!imp) return;
  const btn = $('[data-act=doImport]'); if (btn) { btn.disabled = true; btn.textContent = 'Importing…'; }
  try {
    const ids = await commitImport(imp);
    S.imp = null;
    toast(`Imported ${plural(ids.length, 'book')}`);
    const need = ids.filter(id => { const b = bookById(id); return b && (!b.genres.length || !b.coverStored || needsAudioLength(b)); });
    if (need.length && navigator.onLine) queueJobs(need, 'enrich');
    location.hash = '#/';
  } catch (e) { console.error(e); toast('Import failed. Your phone’s storage may be full.', 4000); if (btn) { btn.disabled = false; btn.textContent = 'Try again'; } }
}

// Libby lists borrows, not books, so it skips the column step: one summary, then import.
async function libbyFlow(headers, rows) {
  const plan = planLibby(headers, rows);
  if (!plan.sessions.length) { toast('No borrows found in that file.'); return; }
  const c = k => plan.sessions.filter(s => s.kind === k).length;
  const r = await openSheet({title: 'Import Libby history',
    body: `<p>${plural(plan.borrows, 'borrow')} of ${plural(plan.books, 'book')}, grouped into ${plural(plan.sessions.length, 'read')}. Borrows less than ${LIBBY_GAP_DAYS} days apart count as one read.</p>
      <ul class="small" style="padding-left:18px;margin:8px 0">
        ${c('match') ? `<li><b>${c('match')}</b> match a read you already have, which gets Libby's start date and format</li>` : ''}
        ${c('fill') ? `<li><b>${c('fill')}</b> add dates to a read with no dates</li>` : ''}
        ${c('new') ? `<li><b>${c('new')}</b> are new finished reads${plan.newBooks ? `, including <b>${plan.newBooks}</b> book${plan.newBooks === 1 ? '' : 's'} not in your library yet` : ''}</li>` : ''}
        ${c('reading') ? `<li><b>${c('reading')}</b> still on loan: added to Reading</li>` : ''}
        ${c('want') ? `<li><b>${c('want')}</b> of books on your Want to read shelf: left alone</li>` : ''}</ul>
      <p class="small muted">Libby doesn't record when you finished, so a new read's end is set to the month its last loan was due. Audiobook or ebook is guessed from the publisher. You can edit any read afterward.</p>
      ${S.books.length ? '' : '<p class="small"><b>Tip:</b> import your Italic Type or Goodreads file first, so Libby borrows can match the books and reads already there.</p>'}`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Import', v: 'ok', submit: true}]});
  if (!r) return;
  try {
    const ids = await commitLibby(plan);
    toast(`Updated ${plural(ids.length, 'book')} from Libby`);
    const need = ids.filter(id => { const b = bookById(id); return b && (!b.genres.length || !b.coverStored || needsAudioLength(b)); });
    if (need.length && navigator.onLine) queueJobs(need, 'enrich');
    location.hash = '#/'; render();
  } catch (e) { console.error(e); toast('Import failed. Your phone’s storage may be full.', 4000); }
}

/* ---------- a year's books, one big cover each ----------
   Scroll down the year; Edit opens the book's page, and Back returns to the same place here. */
function viewYearBooks(year) {
  year = +year;
  setTop(backBtn(`#/recap/${year}`, `${year} in review`), `${year} books`);
  const fin = finishedReads(year).sort((a, b) => cmp(a.endDate, b.endDate));
  appEl().innerHTML = fin.length ? `<div class="ybooks">${fin.map((r, i) => { const b = bookById(r.bookId); return `<div class="ybook" id="yb${i}">
      ${coverHTML(b, 'lg')}
      <a class="info" href="#/book/${b.id}" aria-label="Details for ${esc(b.title)}"><span aria-hidden="true">i</span></a></div>`; }).join('')}</div>`
    : `<div class="empty"><p>No finished books in ${year}.</p></div>`;
  hydrateCovers(appEl());
  // Opened from a cover: start at that book (after the router has set the scroll position).
  if (S.ybStart != null) { const i = S.ybStart; S.ybStart = null; requestAnimationFrame(() => { const el = $('#yb' + i); if (el) el.scrollIntoView({block: "start"}); }); }
}
