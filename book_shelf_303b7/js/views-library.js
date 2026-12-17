// Library (home): shelves, search, filters, sort, grid or list, and the Lent out shelf.
'use strict';

const L = {q: '', f: {format: '', genre: '', tag: '', source: '', rating: ''}, limit: 60, lentBy: 'date', lentQ: '', y: 0};
const PAGE = 60;
const SHELF_TABS = [['all', 'All'], ['want', 'Want to read'], ['reading', 'Reading'], ['read', 'Read'], ['putdown', 'Put down'], ['lent', 'Lent out']];

function matchesQuery(b, q) {
  if (!q) return true;
  const ql = q.toLowerCase(), isbn = cleanIsbn(q);
  if (isbn.length >= 6 && /^\d/.test(isbn) && isbnKeys(b).concat([cleanIsbn(b.isbn10)]).some(k => k && k.includes(isbn))) return true;
  const hay = [b.title, b.subtitle, ...b.authors, b.series.name, ...b.tags, b.narrator].join(' ').toLowerCase();
  return ql.split(/\s+/).every(w => hay.includes(w));
}
function passFilters(b) {
  const f = L.f;
  if (f.format && !readsOf(b.id).some(r => r.format === f.format)) return false;
  if (f.genre && !b.genres.includes(f.genre)) return false;
  if (f.tag && !b.tags.includes(f.tag)) return false;
  if (f.source && b.source !== f.source) return false;
  if (f.rating === 'none' ? b.rating : f.rating && (b.rating || 0) < +f.rating) return false;
  return true;
}
const finishedKey = b => { const r = lastFinished(b.id); return r ? (r.endDate || '0') : ''; };
const SORTS = {
  added: ['Date added', (a, b) => b.createdAt - a.createdAt],
  finished: ['Date finished', (a, b) => cmp(finishedKey(b), finishedKey(a)) || b.createdAt - a.createdAt],
  title: ['Title', (a, b) => cmp(normTitle(a.title), normTitle(b.title))],
  author: ['Author', (a, b) => cmp(lastName(a.authors[0]), lastName(b.authors[0])) || cmp(a.series.name, b.series.name) || (a.series.number || 0) - (b.series.number || 0) || cmp(a.title, b.title)],
  rating: ['Rating', (a, b) => (b.rating || 0) - (a.rating || 0) || cmp(a.title, b.title)],
};
function libraryBooks() {
  const shelf = S.settings.shelf;
  const list = S.books.filter(b => (shelf === 'all' || shelfOf(b) === shelf) && matchesQuery(b, L.q) && passFilters(b));
  return list.sort((SORTS[S.settings.sort] || SORTS.added)[1]);
}
const activeFilterCount = () => Object.values(L.f).filter(Boolean).length;

function viewLibrary() {
  const isGrid = S.settings.view !== 'list';
  const shelf = S.settings.shelf, title = shelf === 'all' ? 'All books' : (SHELF_TABS.find(t => t[0] === shelf) || [, 'Library'])[1];
  setTop(`<a class="tb close" href="#/shelves" aria-label="Close and go back to the library">${ICON.close}</a>`, title,
    `<button class="tb" data-act="toggleView" aria-label="${isGrid ? 'Show as list' : 'Show as grid'}">${isGrid ? ICON.list : ICON.grid}</button>`);
  const counts = {all: S.books.length, lent: activeLoans().length};
  for (const b of S.books) { const s = shelfOf(b); counts[s] = (counts[s] || 0) + 1; }
  appEl().innerHTML = `${tipsHTML()}<div id="libBody"></div>`;
  if (shelf === 'lent') drawLent(); else drawLibBody();
}
function drawLibBody() {
  const body = $('#libBody'); if (!body) return;
  if (!S.books.length) {
    body.innerHTML = `<div class="empty"><h2>No books yet</h2><p>Search for a book online, add one by hand, or import from Goodreads or a backup.</p>
      <div class="stack"><a class="btn" href="#/add">Add a book</a><a class="btn sec" href="#/settings">Import or restore</a></div></div>`;
    return;
  }
  const fc = activeFilterCount();
  body.innerHTML = `<div class="searchrow" style="margin-top:10px">
      <input type="search" id="libQ" placeholder="Title, author, ISBN, series or tag" value="${esc(L.q)}" aria-label="Search my library" autocomplete="off">
      <button class="iconbtn" data-act="filters" aria-label="Filter${fc ? ` (${fc} on)` : ''}">${ICON.filter}${fc ? '<span class="dot"></span>' : ''}</button></div>
    ${fc ? `<div class="chips">${Object.entries(L.f).filter(([, v]) => v).map(([k, v]) => `<button class="chip x" data-clear="${k}" aria-label="Remove filter">${esc(filterLabel(k, v))} ✕</button>`).join('')}</div>` : ''}
    <div class="listbar"><span id="libCount"></span>
      <label><span class="muted small">Sort </span><select id="libSort" aria-label="Sort by">${Object.entries(SORTS).map(([k, [l]]) => `<option value="${k}"${S.settings.sort === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div id="libResults"></div>`;
  drawResults();
}
function filterLabel(k, v) {
  if (k === 'format') return FORMATS[v];
  if (k === 'source') return SOURCES[v];
  if (k === 'rating') return v === 'none' ? 'Unrated' : `${v}+ stars`;
  return v;
}
let moreObs;
function drawResults() {
  const el = $('#libResults'); if (!el) return;
  const list = libraryBooks(), shown = list.slice(0, L.limit);
  $('#libCount').textContent = plural(list.length, 'book');
  if (!list.length) { el.innerHTML = `<div class="empty"><p>${L.q || activeFilterCount() ? 'No books match.' : 'Nothing on this shelf yet.'}</p></div>`; return; }
  el.innerHTML = (S.settings.view === 'list' ? `<ul class="list">${shown.map(listItemHTML).join('')}</ul>` : `<div class="grid">${shown.map(gridItemHTML).join('')}</div>`)
    + (list.length > shown.length ? `<button class="btn sec small more" data-act="more">Show more (${list.length - shown.length})</button>` : '');
  hydrateCovers(el);
  if (moreObs) moreObs.disconnect();
  const more = $('[data-act="more"]', el);
  if (more && 'IntersectionObserver' in window) {
    moreObs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { L.limit += PAGE; drawResults(); } }, {rootMargin: '600px'});
    moreObs.observe(more);
  }
}
function gridItemHTML(b) {
  const sh = shelfOf(b), p = sh === 'reading' ? progressOf(b) : null, lent = activeLoan(b.id);
  return `<a class="gcell" href="#/book/${b.id}">
    <div style="position:relative">${coverHTML(b)}${lent ? '<span class="pill">Lent</span>' : ''}</div>
    ${sh === 'reading' ? `<div class="prog" aria-label="${p == null ? 'Reading' : Math.round(p * 100) + '% read'}"><i style="width:${p == null ? 4 : Math.max(4, p * 100)}%"></i></div>` : ''}
    <div class="t">${esc(b.title)}</div><div class="a">${esc(b.authors[0] || '')}</div></a>`;
}
function listItemHTML(b) {
  const sh = shelfOf(b), lent = activeLoan(b.id), p = sh === 'reading' ? progressOf(b) : null;
  const bits = [S.settings.shelf === 'all' ? SHELVES[sh] : '', b.series.name ? `${b.series.name}${b.series.number != null ? ' #' + b.series.number : ''}` : '', lent ? `Lent to ${lent.borrower}` : ''].filter(Boolean);
  return `<li><a class="litem" href="#/book/${b.id}">${coverHTML(b, 'sm')}<div class="body">
    <div class="ltitle">${esc(b.title)}</div><div class="lsub">${esc(authorText(b))}</div>
    ${bits.length || b.rating ? `<div class="lsub">${b.rating ? `<span class="stars" aria-label="${b.rating} stars">${starsText(b.rating)}</span> ` : ''}${esc(bits.join(' · '))}</div>` : ''}
    ${sh === 'reading' && p != null ? `<div class="prog"><i style="width:${Math.max(3, p * 100)}%"></i></div>` : ''}</div></a></li>`;
}
async function filterSheet() {
  const all = k => uniq(S.books.flatMap(b => b[k])).sort(cmp);
  const opt = (k, list, lbl = x => x) => `<option value="">Any</option>` + list.map(x => `<option value="${esc(x)}"${L.f[k] === x ? ' selected' : ''}>${esc(lbl(x))}</option>`).join('');
  const r = await openSheet({title: 'Filter', label: 'Filter books', body: `
    <label class="f">Format</label><select name="format">${opt('format', Object.keys(FORMATS), x => FORMATS[x])}</select>
    <label class="f">Genre</label><select name="genre">${opt('genre', all('genres'))}</select>
    <label class="f">Tag</label><select name="tag">${opt('tag', all('tags'))}</select>
    <label class="f">Source</label><select name="source">${opt('source', Object.keys(SOURCES), x => SOURCES[x])}</select>
    <label class="f">Rating</label><select name="rating">${opt('rating', ['5', '4', '3', '2', '1', 'none'], x => filterLabel('rating', x))}</select>`,
    buttons: [{label: 'Clear all', v: 'clear', cls: 'sec'}, {label: 'Show books', v: 'ok', submit: true}]});
  if (!r) return;
  for (const k of Object.keys(L.f)) L.f[k] = r.action === 'clear' ? '' : val(r.el, k);
  L.limit = PAGE; drawLibBody();
}

/* ---------- Lent out ---------- */
function drawLent() {
  const body = $('#libBody'); if (!body) return;
  const now = today();
  const out = activeLoans().sort((a, b) => cmp(a.lentDate, b.lentDate));
  const rowHTML = l => {
    const b = bookById(l.bookId), days = daysBetween(l.lentDate, now), old = days != null && days > 60;
    return `<div class="loan${old ? ' overdue' : ''}"><a class="body" href="#/book/${b.id}" style="display:flex;gap:12px;align-items:center">${coverHTML(b, 'sm')}
      <span style="min-width:0"><span class="ltitle" style="display:block">${esc(b.title)}</span>
      <span class="lsub" style="display:block">${esc(l.borrower)} · ${esc(fmtDate(l.lentDate, true) || 'date unknown')}</span>
      ${days != null ? `<span class="lsub ${old ? 'old' : ''}" style="display:block">Out ${fmtSpan(days)}</span>` : ''}</span></a>
      <button class="btn small sec" data-returned="${l.id}">Returned</button></div>`;
  };
  let current;
  if (!out.length) current = `<div class="empty" style="padding:28px 8px"><p>No books are lent out right now.</p></div>`;
  else if (L.lentBy === 'person') {
    const groups = {};
    for (const l of out) (groups[l.borrower.trim() || 'Unknown'] ||= []).push(l);
    current = Object.keys(groups).sort(cmp).map(p => `<div class="person"><h3>${esc(p)} <span>${plural(groups[p].length, 'book')}</span></h3>${groups[p].map(rowHTML).join('')}</div>`).join('');
  } else current = out.map(rowHTML).join('');
  body.innerHTML = `<div class="row" style="margin-top:14px"><button class="btn" data-act="lendPick">Lend a book</button></div>
    ${out.length ? `<div class="seg" style="margin-top:14px" role="group" aria-label="Group loans"><button data-lentby="date" class="${L.lentBy === 'date' ? 'on' : ''}">By date</button><button data-lentby="person" class="${L.lentBy === 'person' ? 'on' : ''}">By person</button></div>` : ''}
    <h2 class="sec">Out now</h2>${current}
    <h2 class="sec">History</h2>
    <input type="search" id="lentQ" placeholder="Search by borrower or book" value="${esc(L.lentQ)}" aria-label="Search loan history">
    <div id="lentHist"></div>`;
  hydrateCovers(body);
  drawLentHistory();
}
function drawLentHistory() {
  const el = $('#lentHist'); if (!el) return;
  const q = L.lentQ.toLowerCase();
  const list = S.loans.filter(l => l.returnedDate && bookById(l.bookId))
    .filter(l => !q || (l.borrower + ' ' + bookById(l.bookId).title + ' ' + authorText(bookById(l.bookId))).toLowerCase().includes(q))
    .sort((a, b) => cmp(b.returnedDate, a.returnedDate));
  el.innerHTML = list.length ? `<ul class="rlist">${list.slice(0, 200).map(l => {
    const b = bookById(l.bookId), d = daysBetween(l.lentDate, l.returnedDate);
    return `<li><button class="r" data-loan="${l.id}"><b>${esc(b.title)}</b><span>${esc(l.borrower)} · ${esc(fmtDate(l.lentDate))} – ${esc(fmtDate(l.returnedDate))}${d != null ? ` (${fmtSpan(d)})` : ''}</span></button></li>`;
  }).join('')}</ul>` : `<p class="muted small">${q ? 'No returned loans match.' : 'Returned loans will show here.'}</p>`;
}
const pastBorrowers = () => uniq(S.loans.slice().sort((a, b) => b.updatedAt - a.updatedAt).map(l => l.borrower.trim()));
function borrowerInput(value = '') {
  return `<input name="borrower" list="borrowers" value="${esc(value)}" placeholder="Name" autocomplete="off" autocapitalize="words" required>
    <datalist id="borrowers">${pastBorrowers().map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
}
// Lend a book from the Lent out shelf: pick a book, then type a name.
async function lendPickSheet() {
  const avail = S.books.filter(b => !activeLoan(b.id));
  if (!avail.length) { toast('Add a book to your library first.'); return; }
  let picked = null;
  const r = await openSheet({title: 'Lend a book', body: `
    <label class="f" for="lendQ">Book</label>
    <input type="search" id="lendQ" placeholder="Search my library" autocomplete="off" autofocus>
    <div id="lendList" style="max-height:38vh;overflow-y:auto;margin-top:6px"></div>
    <label class="f">Lent to</label>${borrowerInput()}
    <label class="f" for="d_lentDate">Date lent</label><input type="date" id="d_lentDate" name="lentDate" value="${today()}">`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Lend', v: 'ok', submit: true}],
    validate: el => !picked ? 'Pick a book first.' : !val(el, 'borrower') ? 'Type who is borrowing it.' : '',
    onOpen: el => {
      const draw = () => {
        const q = $('#lendQ', el).value.trim();
        const list = (q ? avail.filter(b => matchesQuery(b, q)) : avail.slice().sort((a, b) => b.updatedAt - a.updatedAt)).slice(0, 30);
        $('#lendList', el).innerHTML = list.map(b => `<button type="button" class="res" data-pick="${b.id}" style="padding:8px 0${picked === b.id ? ';background:var(--soft)' : ''}">${coverHTML(b, 'sm')}<span class="body"><b class="ltitle" style="font-size:15px">${esc(b.title)}</b><span class="lsub" style="display:block">${esc(authorText(b))}</span></span>${picked === b.id ? '<b style="color:var(--accent)">✓</b>' : ''}</button>`).join('') || '<p class="muted small">No books match.</p>';
        $$('.res .cov', el).forEach(c => c.style.width = '34px');
        hydrateCovers(el);
      };
      $('#lendQ', el).addEventListener('input', draw);
      el.addEventListener('click', e => { const b = e.target.closest('[data-pick]'); if (b) { picked = b.dataset.pick; draw(); } });
      draw();
    }});
  if (!r) return;
  await saveLoan(newLoan(picked, {borrower: val(r.el, 'borrower'), lentDate: val(r.el, 'lentDate')}));
  toast(`Lent to ${val(r.el, 'borrower')}`);
  render();
}
async function lendSheet(bookId) {
  const r = await openSheet({title: 'Lend this book', body: `
    <label class="f">Lent to</label>${borrowerInput()}
    <label class="f" for="d_lentDate">Date lent</label><input type="date" id="d_lentDate" name="lentDate" value="${today()}">
    <label class="f">Notes <span class="opt">(optional)</span></label><input name="notes">`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Lend', v: 'ok', submit: true}],
    validate: el => !val(el, 'borrower') ? 'Type who is borrowing it.' : '',
    onOpen: el => setTimeout(() => el.querySelector('[name=borrower]').focus(), 40)});
  if (!r) return;
  await saveLoan(newLoan(bookId, {borrower: val(r.el, 'borrower'), lentDate: val(r.el, 'lentDate'), notes: val(r.el, 'notes')}));
  render();
}
async function markReturned(loanId) {
  const l = S.loans.find(x => x.id === loanId); if (!l) return;
  l.returnedDate = today(); await saveLoan(l);
  toast(`${bookById(l.bookId).title} is back`);
  render();
}
async function editLoanSheet(loanId) {
  const l = S.loans.find(x => x.id === loanId); if (!l) return;
  const b = bookById(l.bookId);
  const r = await openSheet({title: 'Edit loan', body: `<p class="muted">${esc(b.title)}</p>
    <label class="f">Lent to</label>${borrowerInput(l.borrower)}
    <div class="two"><div><label class="f" for="d_lent">Date lent</label><input type="date" id="d_lent" name="lentDate" value="${esc(l.lentDate)}"></div>
    <div><label class="f" for="d_ret">Returned <span class="opt">(empty if still out)</span></label><input type="date" id="d_ret" name="returnedDate" value="${esc(l.returnedDate)}"></div></div>
    <label class="f">Notes</label><input name="notes" value="${esc(l.notes)}">`,
    buttons: [{label: 'Delete', v: 'delete', cls: 'danger'}, {label: 'Save', v: 'ok', submit: true}],
    validate: el => !val(el, 'borrower') ? 'Type who borrowed it.' : ''});
  if (!r) return;
  if (r.action === 'delete') {
    if (await confirmSheet('Delete this loan?', `The record of lending <b>${esc(b.title)}</b> to ${esc(l.borrower)} will be removed.`, 'Delete', true)) { await deleteLoan(l.id); render(); }
    return;
  }
  const returned = val(r.el, 'returnedDate');
  if (!returned && S.loans.some(x => x.id !== l.id && x.bookId === l.bookId && !x.returnedDate)) { toast('This book is already lent out on another loan.'); return; }
  Object.assign(l, {borrower: val(r.el, 'borrower'), lentDate: val(r.el, 'lentDate'), returnedDate: returned, notes: val(r.el, 'notes')});
  await saveLoan(l); render();
}

/* ---------- tips: add to home screen, backup reminder ---------- */
const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function tipsHTML() {
  let h = '';
  if (backupDue()) {
    const last = S.settings.lastExport;
    h += `<div class="tip warn" role="note"><b>Time for a backup</b>${last ? `Your last backup was ${fmtSpan(Math.round((Date.now() - last) / 864e5))} ago.` : 'You haven’t made a backup yet.'} A backup is the only copy of your books outside this phone.
      <div class="row"><button class="linkbtn" data-act="backupNow">Back up now</button><button class="linkbtn" data-act="snooze" style="color:var(--muted)">Later</button></div></div>`;
  }
  if (!isStandalone() && isIOS() && Date.now() - (S.settings.installTipHidden || 0) > 30 * 864e5) {
    h += `<div class="tip" role="note"><b>Add this app to your Home Screen</b>Safari can clear a website’s saved data if you don’t visit for a while. Home Screen apps are kept. Tap the Share button, then <b style="display:inline">Add to Home Screen</b>.
      <div class="row"><button class="linkbtn" data-act="hideInstall">Got it</button></div></div>`;
  }
  return h;
}
