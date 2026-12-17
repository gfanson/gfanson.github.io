// Add a book: online search (title, author or ISBN) and manual entry.
'use strict';

const A = {q: '', author: '', showAuthor: false, results: null, error: '', loading: false, seq: 0};

function viewAdd() {
  setTop('', 'Add a book');
  appEl().innerHTML = `<form id="addForm" class="addform" role="search">
      <input type="search" name="q" id="addQ" value="${esc(A.q)}" placeholder="Title, author or ISBN" aria-label="Search for a book online" autocomplete="off" enterkeyhint="search">
      <div id="authorWrap"${A.showAuthor ? '' : ' hidden'}><input type="search" name="author" value="${esc(A.author)}" placeholder="Author (optional)" aria-label="Author" autocomplete="off" enterkeyhint="search"></div>
      <button class="btn" type="submit">Search</button>
    </form>
    <div style="display:flex;justify-content:space-between;gap:8px;margin-top:4px">
      <button class="linkbtn" data-act="toggleAuthor"${A.showAuthor ? ' hidden' : ''}>+ Narrow by author</button>
      <button class="linkbtn" data-act="manual" style="margin-left:auto">Add by hand</button></div>
    <div id="addResults"></div>`;
  $('#addForm').addEventListener('submit', e => { e.preventDefault(); runSearch(); });
  drawAddResults();
  if (!A.results && !A.q) setTimeout(() => $('#addQ') && $('#addQ').focus(), 60);
}
async function runSearch() {
  const form = $('#addForm'); if (!form) return;
  A.q = val(form, 'q'); A.author = A.showAuthor ? val(form, 'author') : '';
  if (!A.q && !A.author) return;
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
  if (!navigator.onLine) { A.results = null; A.error = 'offline'; drawAddResults(); return; }
  const seq = ++A.seq;
  A.loading = true; A.error = ''; drawAddResults();
  try {
    const res = await lookupBooks(A.q, A.author);
    if (seq !== A.seq) return;
    A.results = res;
  } catch (e) {
    if (seq !== A.seq) return;
    A.results = null; A.error = e instanceof OfflineError || !navigator.onLine ? 'offline' : 'failed';
  }
  A.loading = false; drawAddResults();
}
function drawAddResults() {
  const el = $('#addResults'); if (!el) return;
  if (A.loading) { el.innerHTML = `<p class="muted" style="margin-top:16px"><span class="spin"></span>Searching…</p>`; return; }
  if (A.error === 'offline') { el.innerHTML = `<div class="notice"><b>You’re offline.</b><br>Online search needs an internet connection. You can still <button class="linkbtn" data-act="manual">add the book by hand</button>.</div>`; return; }
  if (A.error) { el.innerHTML = `<div class="notice"><b>Couldn’t reach Open Library or Google Books.</b><br>Try again in a moment, or <button class="linkbtn" data-act="manual">add the book by hand</button>.</div>`; return; }
  if (!A.results) { el.innerHTML = `<p class="hint" style="margin-top:14px">Searches Open Library, then Google Books. An ISBN is recognized automatically.</p>`; return; }
  if (!A.results.length) { el.innerHTML = `<div class="notice">No books found. Check the spelling, try fewer words, or <button class="linkbtn" data-act="manual">add it by hand</button>.</div>`; return; }
  el.innerHTML = `<p class="small muted" style="margin:14px 0 0">${plural(A.results.length, 'result')} from ${esc(A.results[0].lookupSource)}</p>` + A.results.map((r, i) => {
    const have = findDuplicate(r);
    const tmp = normBook(Object.assign({}, r, {id: 'r' + i}));
    return `<button class="res" data-result="${i}">${coverHTML(tmp, 'sm')}<span class="body">
      <span class="ltitle" style="display:block">${esc(r.title)}</span>
      <span class="lsub" style="display:block">${esc(r.authors.slice(0, 3).join(', ') || 'Unknown author')}</span>
      <span class="lsub" style="display:block">${esc([r.publishedYear, r.pages && r.pages + ' pages', r.editionCount > 1 && r.editionCount + ' editions'].filter(Boolean).join(' · '))}</span>
      ${have ? `<span class="have">In your library · ${SHELVES[shelfOf(have)]}</span>` : ''}</span></button>`;
  }).join('');
}
async function pickResult(i) {
  const r = A.results && A.results[i]; if (!r) return;
  const have = findDuplicate(r);
  if (have) {
    const ans = await openSheet({title: 'Already in your library', body: `<p><b>${esc(have.title)}</b> is on your <b>${SHELVES[shelfOf(have)]}</b> shelf.</p>`,
      buttons: [{label: 'Open it', v: 'open', cls: 'sec'}, {label: 'Add another copy', v: 'add'}]});
    if (!ans) return;
    if (ans.action === 'open') { location.hash = '#/book/' + have.id; return; }
  }
  S.draft = Object.assign({}, r);
  location.hash = '#/new';
}
function startManual() {
  S.draft = looksLikeIsbn(A.q) ? {isbn13: cleanIsbn(A.q).length === 13 ? cleanIsbn(A.q) : '', isbn10: cleanIsbn(A.q).length === 10 ? cleanIsbn(A.q) : ''}
    : {title: A.q, authors: A.author ? [A.author] : []};
  location.hash = '#/new';
}
