// Router, tap handling and start-up.
'use strict';

let lastView = '', lastHash = '', listY = 0;
// Where a book page was opened from, so Back returns there (and to the same scroll position).
let bookFrom = {hash: '#/', label: 'Library', y: 0};
function backLabel(v, id) {
  if (v === 'recap') return `${id} in review`;
  if (v === 'yearbooks') return `${id} books`;
  if (v === 'library') { const s = S.settings.shelf; return s === 'all' ? 'All books' : (SHELF_TABS.find(t => t[0] === s) || [, 'Library'])[1]; }
  return {stats: 'Stats', settings: 'Settings', add: 'Add', shelves: 'Library'}[v] || 'Back';
}
function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  return {v: parts[0] || 'library', id: parts[1] || ''};
}
function render() {
  if (!S.ready) return;
  $$('.viewer').forEach(v => v.remove());
  const {v, id} = route(), here = location.hash || '#/';
  if (lastView === 'library') listY = window.scrollY;
  if (v === 'book' && lastView && lastView !== 'book' && lastView !== 'edit') {
    const prev = lastHash.replace(/^#\/?/, '').split('/');
    bookFrom = {hash: lastHash || '#/', label: backLabel(prev[0] || 'library', prev[1]), y: window.scrollY};
  }
  const tab = {shelves: 'library', library: 'library', book: 'library', edit: 'library', add: 'add', new: 'add', stats: 'stats', recap: 'stats', yearbooks: 'stats', settings: 'settings', import: 'settings', tidy: 'settings'}[v] || 'library';
  $$('.tabs a').forEach(a => { const on = a.dataset.tab === tab; a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  const views = {library: viewLibrary, book: () => viewBook(id), edit: () => viewEdit(id), new: () => viewEdit(null), add: viewAdd,
    stats: viewStats, recap: () => viewRecap(id), yearbooks: () => viewYearBooks(id), tidy: viewTidy, settings: viewSettings, import: viewImport, shelves: viewShelves};
  appEl().classList.toggle('bleed', v === 'shelves');
  // A shelf's list opens as a panel over the room.
  const panel = v === 'library' || (!views[v] && v !== 'shelves');
  document.body.classList.toggle('overlay', panel);
  if (panel && lastView !== 'library' && lastView !== 'book') { document.body.classList.add('rising'); setTimeout(() => document.body.classList.toggle('rising', false), 320); }
  drawRoomBackdrop(panel);
  appEl().onclick = null;   // a view's own tap handler doesn't follow you to the next page
  (views[v] || viewLibrary)();
  const same = v === lastView && v !== 'book';
  if (!same) window.scrollTo(0, lastView === 'book' && here === bookFrom.hash ? bookFrom.y : v === 'library' && lastView === 'book' ? listY : 0);
  lastView = v; lastHash = here;
}

/* ---------- taps ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-theme-pick],[data-act],[data-shelf],[data-clear],[data-returned],[data-loan],[data-read],[data-rate],[data-result],[data-year],[data-search],[data-lentby],[data-dupe],[data-dupall],[data-addtag],.dhead .cov');
  if (!t || t.closest('.sheet')) return;
  const d = t.dataset, {v, id} = route(), b = v === 'book' ? bookById(id) : null;
  if (t.matches('.dhead .cov')) { if (b) showCover(b); return; }
  if (d.shelf) { S.settings.shelf = d.shelf; L.limit = PAGE; saveSettings(); viewLibrary(); return; }
  if (d.clear) { L.f[d.clear] = ''; drawLibBody(); return; }
  if (d.returned) { markReturned(d.returned); return; }
  if (d.loan) { editLoanSheet(d.loan); return; }
  if (d.read && b) { editReadSheet(b, d.read); return; }
  if (d.rate && b) { const n = +d.rate; b.rating = b.rating === n ? null : n; await saveBook(b); viewBook(b.id); return; }
  if (d.result) { pickResult(+d.result); return; }
  if (d.year !== undefined) { S.statYear = d.year ? +d.year : null; viewStats(); return; }
  if (t.dataset.themePick) { setTheme(t.dataset.themePick); viewSettings(); return; }
  if (d.search) { e.preventDefault(); L.q = d.search; S.settings.shelf = 'all'; L.f = {format: '', genre: '', tag: '', source: '', rating: ''}; location.hash = '#/'; render(); return; }
  if (d.lentby) { L.lentBy = d.lentby; drawLent(); return; }
  if (d.dupe) { S.imp.records[+d.dupe].action = d.a; viewImportPreview(); return; }
  if (d.dupall) { S.imp.records.forEach(r => { if (r.dupe) r.action = d.dupall; }); viewImportPreview(); return; }
  if (d.addtag) { const f = $('[name=tags]'); const list = splitList(f.value); if (!list.includes(d.addtag)) f.value = [...list, d.addtag].join(', '); return; }
  switch (d.act) {
    case 'toggleView': S.settings.view = S.settings.view === 'list' ? 'grid' : 'list'; saveSettings(); viewLibrary(); break;
    case 'filters': filterSheet(); break;
    case 'more': L.limit += PAGE; drawResults(); break;
    case 'lendPick': lendPickSheet(); break;
    case 'lend': if (b) lendSheet(b.id); break;
    case 'start': if (b) startReadingSheet(b); break;
    case 'progress': if (b) progressSheet(b); break;
    case 'finish': if (b) finishSheet(b); break;
    case 'putdown': if (b) putDownSheet(b); break;
    case 'pastRead': if (b) editReadSheet(b, null); break;
    case 'moveShelf': if (b) moveShelfSheet(b); break;
    case 'wantReread': if (b) { b.wantToReread = true; await saveBook(b); toast('Moved to Want to read'); viewBook(b.id); } break;
    case 'unwant': if (b) { b.wantToReread = false; await saveBook(b); viewBook(b.id); } break;
    case 'notes': if (b) notesSheet(b); break;
    case 'moreDesc': $('#desc').classList.remove('clamp'); t.hidden = true; break;
    case 'deleteBook': if (b) deleteBookFlow(b); break;
    case 'saveBook': saveEdit(); break;
    case 'pickCover': pickEditCover(); break;
    case 'findCovers': findCoversSheet(); break;
    case 'removeCover': removeEditCover(); break;
    case 'editions': editionsSheet(); break;
    case 'toggleAuthor': A.showAuthor = true; $('#authorWrap').hidden = false; t.hidden = true; $('[name=author]').focus(); break;
    case 'manual': startManual(); break;
    case 'backupNow': if (await exportBackup()) { toast('Backup saved'); render(); } break;
    case 'snooze': S.settings.reminderSnoozed = Date.now(); saveSettings(); render(); break;
    case 'hideInstall': S.settings.installTipHidden = Date.now(); saveSettings(); render(); break;
    case 'importBackup': importBackupFlow(); break;
    case 'importCSV': importCSVFlow(); break;
    case 'impBack': S.imp.step = 'map'; render(); break;
    case 'doImport': doImport(); break;
    case 'retryCovers': toast(`Trying ${plural(retryMissingCovers(true), 'cover')}…`); break;
    case 'enrichAll': {
      if (!navigator.onLine) { toast('You’re offline.'); break; }
      const ids = S.books.filter(x => { if (x.audioLookedUp && !x.audioLength) x.audioLookedUp = false; x.lookedUp = false; return needsLookup(x); }).map(x => x.id);
      queueJobs(ids, 'enrich'); toast(`Looking up ${plural(ids.length, 'book')}…`); break;
    }
    case 'persist': try { await navigator.storage.persist(); } catch (err) {} drawPersist(); break;
    case 'wipe': wipeFlow(); break;
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'libQ') { L.q = e.target.value; L.limit = PAGE; drawResults(); }
  if (e.target.id === 'lentQ') { L.lentQ = e.target.value; drawLentHistory(); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'libSort') { S.settings.sort = e.target.value; saveSettings(); L.limit = PAGE; drawResults(); }
  if (e.target.dataset.shelfmap && S.imp) S.imp.shelfMap[e.target.dataset.shelfmap] = e.target.value;
});
window.addEventListener('hashchange', render);
window.addEventListener('online', () => { retryMissingCovers(); if (route().v === 'add') viewAdd(); });
window.addEventListener('offline', () => { if (route().v === 'add' && A.loading) { A.loading = false; A.error = 'offline'; drawAddResults(); } });

/* ---------- start ---------- */
(async function init() {
  setTheme(getTheme());   // status bar color for a chosen theme
  try { db = await openDB(); await loadAll(); }
  catch (e) {
    console.error(e);
    appEl().innerHTML = `<div class="empty"><h2>Can’t open your library</h2><p>This browser isn’t allowing on-device storage. Private Browsing can cause this.</p></div>`;
    return;
  }
  if (!S.settings.firstRun) {
    S.settings.firstRun = Date.now(); saveSettings();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  }
  S.ready = true;
  // The app opens on the shelves; #/ is the full list.
  if (!location.hash || location.hash === '#') history.replaceState(null, '', '#/shelves');
  render();
  if (navigator.onLine) setTimeout(() => {
    retryMissingCovers();
    const ids = S.books.filter(needsAutoLookup).map(b => b.id);
    if (ids.length) queueJobs(ids, 'enrich');
  }, 2500);
})();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
