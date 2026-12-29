// Book detail, reads (start, progress, finish, put down, past reads) and the full edit form.
'use strict';

function viewBook(id) {
  const b = bookById(id);
  if (!b) { setTop(backBtn(bookFrom.hash, bookFrom.label), ''); appEl().innerHTML = '<div class="empty"><p>This book isn’t in your library.</p></div>'; return; }
  setTop(backBtn(bookFrom.hash, bookFrom.label), '', `<a class="tb strong" href="#/edit/${b.id}">Edit</a>`);
  const sh = shelfOf(b), cur = currentRead(b.id), loan = activeLoan(b.id), reads = readsOf(b.id);
  const hasFinished = reads.some(r => r.status === 'finished');
  let readCard;
  if (cur) {
    const p = progressOf(b, cur), audio = cur.format === 'audio';
    const where = audio ? (cur.progressMinutes != null ? `${fmtMinutes(cur.progressMinutes)}${b.audioLength ? ` of ${fmtMinutes(b.audioLength)}` : ''}` : 'No progress yet')
      : (cur.progressPage != null ? `Page ${fmtNum(cur.progressPage)}${b.pages ? ` of ${fmtNum(b.pages)}` : ''}` : 'No progress yet');
    readCard = `<div class="card"><div class="sechead"><h2>Reading</h2><span class="muted small">${fmtLabel(cur)}${cur.startDate ? ` · since ${fmtDate(cur.startDate, true)}` : ''}</span></div>
      ${p != null ? `<div class="prog lg" role="progressbar" aria-valuenow="${Math.round(p * 100)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.max(2, p * 100)}%"></i></div>` : ''}
      <p class="small" style="margin:6px 0 0">${where}${p != null ? ` · ${Math.round(p * 100)}%` : ''}</p>
      <div class="row"><button class="btn sec" data-act="progress">Update progress</button></div>
      <div class="row"><button class="btn" data-act="finish">Finish</button><button class="btn ghost" data-act="putdown">Put down</button></div></div>`;
  } else {
    readCard = `<div class="row" style="margin-top:16px"><button class="btn" data-act="start">${hasFinished ? 'Start a reread' : 'Start reading'}</button></div>
      ${b.wantToReread && reads.length ? `<p class="small muted" style="text-align:center;margin:8px 0 0">On Want to read for a reread. <button class="linkbtn small" data-act="unwant">Undo</button></p>` : ''}`;
  }
  const loanCard = `<div class="card"><div class="sechead"><h2>Loan</h2>${loan ? `<button class="linkbtn" data-loan="${loan.id}">Edit</button>` : ''}</div>
    ${loan ? `<p style="margin:0">Lent to <b>${esc(loan.borrower)}</b>${loan.lentDate ? ` since ${fmtDate(loan.lentDate)}` : ''}${daysBetween(loan.lentDate, today()) != null ? ` <span class="muted">(${fmtSpan(daysBetween(loan.lentDate, today()))})</span>` : ''}</p>
      ${loan.notes ? `<p class="small muted" style="margin:4px 0 0">${esc(loan.notes)}</p>` : ''}<div class="row"><button class="btn sec" data-returned="${loan.id}">Mark returned</button></div>`
      : `<p class="muted small" style="margin:0 0 4px">On your shelf.</p><div class="row"><button class="btn sec" data-act="lend">Lend</button></div>`}
    ${loanHistoryHTML(b)}</div>`;
  const hist = `<div class="card"><div class="sechead"><h2>Read history</h2></div>
    ${reads.length ? `<ul class="rlist">${reads.slice().reverse().map(r => { const s = readSummary(r, b); return `<li><button class="r" data-read="${r.id}"><b>${esc(s.title)}</b><span>${esc(s.sub)}</span></button><span class="muted" aria-hidden="true">›</span></li>`; }).join('')}</ul>`
      : '<p class="muted small" style="margin:0">Not read yet.</p>'}
    <button class="linkbtn" data-act="pastRead">+ Add a past read</button></div>`;
  const series = seriesHTML(b);
  const details = [
    ['Pages', b.pages && fmtNum(b.pages)], ['Audio length', b.audioLength && fmtMinutes(b.audioLength)], ['Narrator', b.narrator],
    ['Publisher', b.publisher], ['Published', b.publishedYear], ['ISBN-13', b.isbn13], ['ISBN-10', b.isbn10],
    ['Source', b.source && [SOURCES[b.source], b.sourceDetail].filter(Boolean).join(' · ')], ['Added', fmtDate(localDate(new Date(b.createdAt)))]
  ].filter(([, v]) => v);
  appEl().innerHTML = `<div class="dhead">${coverHTML(b, 'lg')}<div class="info">
      <h2 class="d-title">${esc(b.title)}</h2>${b.subtitle ? `<p class="d-sub">${esc(b.subtitle)}</p>` : ''}
      <p class="d-auth">${b.authors.map(a => `<a href="#/" data-search="${esc(a)}">${esc(a)}</a>`).join(', ') || '<span class="muted">Unknown author</span>'}</p>
      ${b.series.name ? `<p class="small muted" style="margin:4px 0 0">${esc(b.series.name)}${b.series.number != null ? ` #${b.series.number}` : ''}</p>` : ''}
      <button class="d-shelf" data-act="moveShelf" aria-label="On ${SHELVES[sh]}. Move to another shelf">${SHELVES[sh]}${loan ? ' · Lent out' : ''} <span aria-hidden="true">▾</span></button>
      <div class="rate" role="group" aria-label="Rating">${[1, 2, 3, 4, 5].map(n => `<button data-rate="${n}" class="${(b.rating || 0) >= n ? 'on' : ''}" aria-label="${n} star${n > 1 ? 's' : ''}" aria-pressed="${b.rating === n}">★</button>`).join('')}</div>
    </div></div>
    ${readCard}${hist}${loanCard}
    <div class="card"><div class="sechead"><h2>Notes</h2><button class="linkbtn" data-act="notes">${b.notes ? 'Edit' : 'Add'}</button></div>
      ${b.notes ? `<p class="notes">${esc(b.notes)}</p>` : '<p class="muted small" style="margin:0">No notes.</p>'}</div>
    ${series}
    <div class="card"><h2>Details</h2>${details.length ? `<dl class="kv">${details.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
      ${b.genres.length ? `<p class="small muted" style="margin:12px 0 0">Genres</p><div class="tagline">${b.genres.map(g => `<span class="tag">${esc(g)}</span>`).join('')}</div>` : ''}
      ${b.tags.length ? `<p class="small muted" style="margin:12px 0 0">Tags</p><div class="tagline">${b.tags.map(t => `<a class="tag" href="#/" data-search="${esc(t)}">${esc(t)}</a>`).join('')}</div>` : ''}</div>
    ${b.description ? `<div class="card"><h2>Description</h2><p class="desc clamp" id="desc">${esc(b.description)}</p><button class="linkbtn" data-act="moreDesc" id="moreDesc">More</button></div>` : ''}
    <div class="row" style="margin-top:20px"><button class="btn danger" data-act="deleteBook">Delete book</button></div>`;
  hydrateCovers(appEl());
  const d = $('#desc'); if (d && d.scrollHeight <= d.clientHeight + 2) $('#moreDesc').hidden = true;
}
function loanHistoryHTML(b) {
  const past = S.loans.filter(l => l.bookId === b.id && l.returnedDate).sort((x, y) => cmp(y.returnedDate, x.returnedDate));
  if (!past.length) return '';
  return `<p class="small muted" style="margin:14px 0 2px">Past loans</p><ul class="rlist">${past.map(l => `<li><button class="r" data-loan="${l.id}"><b>${esc(l.borrower)}</b><span>${esc(fmtDate(l.lentDate))} – ${esc(fmtDate(l.returnedDate))}</span></button></li>`).join('')}</ul>`;
}
function seriesHTML(b) {
  if (!b.series.name) return '';
  const key = b.series.name.trim().toLowerCase();
  const list = S.books.filter(x => x.series.name && x.series.name.trim().toLowerCase() === key)
    .sort((x, y) => (x.series.number ?? 999) - (y.series.number ?? 999) || cmp(x.title, y.title));
  if (list.length < 2) return '';
  return `<div class="card series"><h2>${esc(b.series.name)}</h2>${list.map(x => `<a href="#/book/${x.id}" class="${x.id === b.id ? 'on' : ''}">${coverHTML(x, 'sm')}
    <span>${x.series.number != null ? `<span class="muted">#${x.series.number}</span> ` : ''}${esc(x.title)} <span class="muted small">· ${SHELVES[shelfOf(x)]}</span></span></a>`).join('')}</div>`;
}

/* ---------- reads ---------- */
const lastFormat = bookId => { const rs = readsOf(bookId); return rs.length ? rs[rs.length - 1].format : 'print'; };
// Move a book to any shelf. Shelves come from reads, so each move adds, ends or removes a read:
// Want to read drops a read in progress (for an accidental start) and keeps past reads for a reread.
async function moveShelfSheet(b) {
  const sh = shelfOf(b), cur = currentRead(b.id);
  const note = {
    want: cur ? `Removes the read you started${cur.startDate ? ` ${fmtDate(cur.startDate)}` : ''}.` : readsOf(b.id).length ? 'Past reads stay in the history.' : '',
    reading: 'Asks for the format and start date.',
    read: cur ? 'Finishes the current read.' : sh === 'putdown' ? 'Changes your last read to finished.' : 'Adds a finished read; you can set the dates.',
    putdown: cur ? 'Ends the current read.' : sh === 'read' ? 'Changes your last read to put down.' : 'Adds a put-down read; you can set the dates.',
  };
  const r = await openSheet({title: 'Move to shelf', label: 'Move to shelf',
    body: `<div class="moveto">${Object.entries(SHELVES).map(([k, l]) => `<button type="button" data-v="${k}" class="${k === sh ? 'on' : ''}"${k === sh ? ' aria-current="true"' : ''}>
      <b>${l}</b>${k === sh ? '<span class="cur">Current</span>' : `<span>${esc(note[k])}</span>`}</button>`).join('')}</div>`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}]});
  if (!r || r.action === sh) return;
  const to = r.action;
  if (to === 'want') {
    if (cur) {
      const progress = cur.progressPage != null || cur.progressMinutes != null;
      if (progress && !await confirmSheet('Remove this read?', 'The read in progress and its progress will be removed.', 'Remove', true)) return;
      await deleteRead(cur.id);
    }
    b = bookById(b.id); b.wantToReread = readsOf(b.id).length > 0; await saveBook(b);
    toast('Moved to Want to read'); render(); return;
  }
  if (to === 'reading') return startReadingSheet(b);
  if (cur) return to === 'read' ? finishSheet(b) : putDownSheet(b);
  // Not reading now. Back from a planned reread: just undo the flag when the last read already matches.
  const last = readsOf(b.id).filter(x => x.status !== 'reading').pop();
  if (b.wantToReread && last && (last.status === 'putdown' ? 'putdown' : 'read') === to) {
    b.wantToReread = false; await saveBook(b); toast(`Moved to ${SHELVES[to]}`); render(); return;
  }
  // A correction between Read and Put down changes the last read; anything else adds a read.
  if (last && (sh === 'read' || sh === 'putdown')) return editReadSheet(b, last.id, to === 'putdown' ? 'putdown' : 'finished');
  return editReadSheet(b, null, to === 'putdown' ? 'putdown' : 'finished');
}
async function startReadingSheet(b) {
  const r = await openSheet({title: readsOf(b.id).some(x => x.status === 'finished') ? 'Start a reread' : 'Start reading', body: `
    <label class="f">Format</label>${choiceHTML('format', FORMATS, lastFormat(b.id))}
    <label class="f" for="d_start">Start date</label><input type="date" id="d_start" name="startDate" value="${today()}">`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Start', v: 'ok', submit: true}]});
  if (!r) return;
  b.wantToReread = false; await saveBook(b);
  await saveRead(newRead(b.id, {format: val(r.el, 'format') || 'print', startDate: val(r.el, 'startDate'), status: 'reading'}));
  render();
}
function positionFields(b, rd, prefix, label) {
  if (rd.format === 'audio') return minutesField(prefix + 'Minutes', `${label}${b.audioLength ? ` <span class="opt">(of ${fmtMinutes(b.audioLength)})</span>` : ''}`, rd[prefix + 'Minutes']);
  return `<label class="f" for="pf">${label}${b.pages ? ` <span class="opt">(of ${fmtNum(b.pages)})</span>` : ''}</label>
    <input type="number" inputmode="numeric" min="0" id="pf" name="${prefix}Page" value="${rd[prefix + 'Page'] ?? ''}" placeholder="Page">`;
}
function readPosition(el, rd, prefix) {
  if (rd.format === 'audio') rd[prefix + 'Minutes'] = readMinutes(el, prefix + 'Minutes');
  else rd[prefix + 'Page'] = int(val(el, prefix + 'Page'));
}
async function progressSheet(b) {
  const rd = currentRead(b.id); if (!rd) return;
  const r = await openSheet({title: 'Update progress', body: positionFields(b, rd, 'progress', rd.format === 'audio' ? 'Time listened' : 'Current page')
    + (rd.format !== 'audio' && !b.pages ? `<p class="hint">Add the page count in Edit to see a progress bar.</p>` : '')
    + (rd.format === 'audio' && !b.audioLength ? `<p class="hint">Add the audio length in Edit to see a progress bar.</p>` : ''),
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Save', v: 'ok', submit: true}],
    onOpen: el => setTimeout(() => { const f = el.querySelector('input'); f.focus(); f.select(); }, 40)});
  if (!r) return;
  readPosition(r.el, rd, 'progress'); await saveRead(rd); render();
}
async function finishSheet(b) {
  const rd = currentRead(b.id); if (!rd) return;
  const r = await openSheet({title: 'Finished!', body: `
    <label class="f" for="d_end">Finished on</label><input type="date" id="d_end" name="endDate" value="${today()}">
    <label class="f">Rating <span class="opt">(optional)</span></label>
    ${choiceHTML('rating', {'': '–', 1: '1★', 2: '2★', 3: '3★', 4: '4★', 5: '5★'}, String(b.rating || ''))}`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Finish', v: 'ok', submit: true}]});
  if (!r) return;
  Object.assign(rd, {status: 'finished', endDate: val(r.el, 'endDate')});
  if (rd.format === 'audio') rd.progressMinutes = b.audioLength || rd.progressMinutes; else rd.progressPage = b.pages || rd.progressPage;
  await saveRead(rd);
  const rating = int(val(r.el, 'rating')); if (rating !== (b.rating || null)) { b.rating = rating; await saveBook(b); }
  toast(`Finished ${b.title}`); render();
}
async function putDownSheet(b) {
  const rd = currentRead(b.id); if (!rd) return;
  const tmp = Object.assign({}, rd, {stoppedAtPage: rd.progressPage, stoppedAtMinutes: rd.progressMinutes});
  const r = await openSheet({title: 'Put down', body: `
    <label class="f" for="d_end">Date</label><input type="date" id="d_end" name="endDate" value="${today()}">
    ${positionFields(b, tmp, 'stoppedAt', 'Stopped at')}
    <label class="f">Reason <span class="opt">(optional)</span></label><input name="reason" placeholder="Not for me right now">`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Put down', v: 'ok', submit: true}]});
  if (!r) return;
  readPosition(r.el, tmp, 'stoppedAt');
  Object.assign(rd, {status: 'putdown', endDate: val(r.el, 'endDate'), reason: val(r.el, 'reason'), stoppedAtPage: tmp.stoppedAtPage, stoppedAtMinutes: tmp.stoppedAtMinutes});
  await saveRead(rd); render();
}
// Edit any read, or add a past one (readId empty).
// moveTo ('finished' or 'putdown') comes from Move to shelf: a new read ending today that moves the book there.
async function editReadSheet(b, readId, moveTo) {
  const isNew = !readId;
  const rd = isNew ? newRead(b.id, {status: moveTo || 'finished', format: lastFormat(b.id), endDate: moveTo ? today() : ''}) : Object.assign({}, S.reads.find(x => x.id === readId), moveTo ? {status: moveTo} : {});
  if (!rd.bookId) return;
  const body = () => `
    <label class="f">Format</label>${choiceHTML('format', FORMATS, rd.format)}
    <label class="f">Status</label>${choiceHTML('status', STATUSES, rd.status)}
    <div class="two"><div>${dateField('startDate', 'Started', rd.startDate)}</div><div class="endwrap"${rd.status === 'reading' ? ' hidden' : ''}>${dateField('endDate', 'Ended', rd.endDate)}</div></div>
    <div id="posWrap"></div>
    <div class="reasonwrap"${rd.status === 'putdown' ? '' : ' hidden'}><label class="f">Reason <span class="opt">(optional)</span></label><input name="reason" value="${esc(rd.reason)}"></div>`;
  const r = await openSheet({title: moveTo ? `Move to ${moveTo === 'putdown' ? 'Put down' : 'Read'}` : isNew ? 'Add a past read' : 'Edit read', body: body(),
    buttons: isNew ? [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: moveTo ? 'Move' : 'Add read', v: 'ok', submit: true}]
      : moveTo ? [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Move', v: 'ok', submit: true}] : [{label: 'Delete', v: 'delete', cls: 'danger'}, {label: 'Save', v: 'ok', submit: true}],
    validate: el => {
      const st = val(el, 'status');
      if (st === 'reading' && S.reads.some(x => x.bookId === b.id && x.status === 'reading' && x.id !== rd.id)) return 'This book already has a read in progress.';
      const s = readDate(el, 'startDate'), e = readDate(el, 'endDate');
      if (st !== 'reading' && isFullDate(s) && isFullDate(e) && e < s) return 'The end date is before the start date.';
      return '';
    },
    onOpen: el => {
      wireDateFields(el);
      const drawPos = () => {
        const st = val(el, 'status'), fmt = val(el, 'format'), tmp = Object.assign({}, rd, {format: fmt});
        el.querySelector('.endwrap').hidden = st === 'reading';
        el.querySelector('.reasonwrap').hidden = st !== 'putdown';
        $('#posWrap', el).innerHTML = st === 'reading' ? positionFields(b, tmp, 'progress', fmt === 'audio' ? 'Time listened' : 'Current page')
          : st === 'putdown' ? positionFields(b, tmp, 'stoppedAt', 'Stopped at') : '';
      };
      el.addEventListener('change', e => { if (e.target.name === 'status' || e.target.name === 'format') drawPos(); });
      drawPos();
    }});
  if (!r) return;
  if (r.action === 'delete') {
    if (await confirmSheet('Delete this read?', 'Its dates and progress will be removed. The book stays in your library.', 'Delete', true)) { await deleteRead(rd.id); render(); }
    return;
  }
  rd.format = val(r.el, 'format'); rd.status = val(r.el, 'status');
  rd.startDate = readDate(r.el, 'startDate'); rd.endDate = rd.status === 'reading' ? '' : readDate(r.el, 'endDate');
  rd.reason = rd.status === 'putdown' ? val(r.el, 'reason') : '';
  if (rd.status === 'reading') readPosition(r.el, rd, 'progress');
  if (rd.status === 'putdown') readPosition(r.el, rd, 'stoppedAt');
  if ((rd.status === 'reading' || moveTo) && b.wantToReread) { b.wantToReread = false; await saveBook(b); }
  await saveRead(rd); render();
}
async function notesSheet(b) {
  const r = await openSheet({title: 'Notes', body: `<textarea name="notes" rows="8" aria-label="Notes" autofocus>${esc(b.notes)}</textarea>`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Save', v: 'ok', submit: false}]});
  if (!r) return;
  b.notes = r.el.querySelector('[name=notes]').value.trim(); await saveBook(b); render();
}
function showCover(b) {
  const u = coverURLs.get(b.id) || (b.coverUrl && navigator.onLine ? b.coverUrl : '');
  if (!u) return;
  const v = document.createElement('div'); v.className = 'viewer'; v.innerHTML = `<img src="${esc(u)}" alt="Cover of ${esc(b.title)}">`;
  v.addEventListener('click', () => v.remove()); document.body.appendChild(v);
}

/* ---------- edit form (also used for new books) ---------- */
let editCover = null; // {blob, url} for a newly picked photo, or 'remove'
function viewEdit(id) {
  const isNew = !id;
  const b = isNew ? normBook(S.draft || {}) : bookById(id);
  if (!b) { location.hash = '#/'; return; }
  editCover = null;
  S.editing = b;
  const hrs = b.audioLength;
  setTop(`<a class="tb" href="${isNew ? '#/add' : '#/book/' + b.id}">Cancel</a>`, isNew ? 'New book' : 'Edit book', `<button class="tb strong" data-act="saveBook">Save</button>`);
  const allTags = uniq(S.books.flatMap(x => x.tags)).sort(cmp);
  appEl().innerHTML = `<form id="bookForm" novalidate autocomplete="off">
    <div style="display:flex;gap:14px;align-items:flex-end">
      <div id="editCov" style="width:92px">${coverHTML(b)}</div>
      <div class="covbtns"><button type="button" class="btn sec small" data-act="findCovers">Find covers</button><button type="button" class="btn sec small" data-act="pickCover">Choose photo</button>
        <button type="button" class="linkbtn small" data-act="removeCover"${b.coverStored || b.coverUrl ? '' : ' hidden'}>Remove cover</button></div>
    </div>
    ${isNew && b.openLibraryKey ? `<button type="button" class="btn ghost" style="margin-top:14px" data-act="editions">Choose a specific edition${b.editionCount ? ` (${b.editionCount})` : ''}</button>` : ''}
    <label class="f" for="e_title">Title</label><input id="e_title" name="title" value="${esc(b.title)}" required autocapitalize="words">
    <label class="f" for="e_sub">Subtitle <span class="opt">(optional)</span></label><input id="e_sub" name="subtitle" value="${esc(b.subtitle)}">
    <label class="f" for="e_auth">Authors</label><input id="e_auth" name="authors" value="${esc(b.authors.join(', '))}" autocapitalize="words">
    <p class="hint">Separate several authors with commas.</p>
    <div class="two"><div><label class="f" for="e_sn">Series</label><input id="e_sn" name="seriesName" value="${esc(b.series.name)}" list="seriesList"></div>
      <div><label class="f" for="e_snum">Number</label><input id="e_snum" name="seriesNumber" type="number" step="any" inputmode="decimal" value="${b.series.number ?? ''}"></div></div>
    <datalist id="seriesList">${uniq(S.books.map(x => x.series.name)).sort(cmp).map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    ${isNew ? `<label class="f">Shelf</label>${choiceHTML('shelf', {want: 'Want to read', reading: 'Reading', read: 'Read'}, 'want')}
      <div id="newRead" hidden><label class="f">Format</label>${choiceHTML('format', FORMATS, 'print')}
      <div class="two"><div><label class="f" for="n_s">Started <span class="opt">(optional)</span></label><input type="date" id="n_s" name="startDate"></div>
      <div class="nend"><label class="f" for="n_e">Finished <span class="opt">(optional)</span></label><input type="date" id="n_e" name="endDate"></div></div></div>` : ''}
    <div class="two"><div><label class="f" for="e_pages">Pages</label><input id="e_pages" name="pages" type="number" inputmode="numeric" min="0" value="${b.pages ?? ''}"></div>
      <div><label class="f" for="e_year">Year published</label><input id="e_year" name="publishedYear" type="number" inputmode="numeric" value="${b.publishedYear ?? ''}"></div></div>
    ${minutesField('audio', 'Audiobook length <span class="opt">(optional)</span>', hrs)}
    <label class="f" for="e_narr">Narrator <span class="opt">(optional)</span></label><input id="e_narr" name="narrator" value="${esc(b.narrator)}">
    <label class="f" for="e_pub">Publisher</label><input id="e_pub" name="publisher" value="${esc(b.publisher)}">
    <div class="two"><div><label class="f" for="e_i13">ISBN-13</label><input id="e_i13" name="isbn13" inputmode="numeric" value="${esc(b.isbn13)}"></div>
      <div><label class="f" for="e_i10">ISBN-10</label><input id="e_i10" name="isbn10" value="${esc(b.isbn10)}"></div></div>
    <label class="f" for="e_gen">Genres</label><input id="e_gen" name="genres" value="${esc(b.genres.join(', '))}">
    <label class="f" for="e_tags">Tags <span class="opt">(your own labels, like “book club”)</span></label><input id="e_tags" name="tags" value="${esc(b.tags.join(', '))}">
    ${allTags.length ? `<div class="tagline" id="tagSugg">${allTags.slice(0, 20).map(t => `<button type="button" class="tag" data-addtag="${esc(t)}" style="border:0">+ ${esc(t)}</button>`).join('')}</div>` : ''}
    <div class="two"><div><label class="f" for="e_src">Source</label><select id="e_src" name="source"><option value="">—</option>${Object.entries(SOURCES).map(([k, l]) => `<option value="${k}"${b.source === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      <div><label class="f" for="e_srcd">Detail</label><input id="e_srcd" name="sourceDetail" value="${esc(b.sourceDetail)}" placeholder="Borrowed from Sam"></div></div>
    <label class="f">Rating</label>${choiceHTML('rating', {'': '–', 1: '1★', 2: '2★', 3: '3★', 4: '4★', 5: '5★'}, String(b.rating || ''))}
    <label class="f" for="e_desc">Description</label><textarea id="e_desc" name="description" rows="5">${esc(b.description)}</textarea>
    <label class="f" for="e_notes">Notes</label><textarea id="e_notes" name="notes" rows="4">${esc(b.notes)}</textarea>
    ${!isNew && readsOf(b.id).length ? `<label style="display:flex;gap:10px;align-items:center;margin-top:16px"><input type="checkbox" name="wantToReread" style="width:22px;height:22px;min-height:0"${b.wantToReread ? ' checked' : ''}> Want to reread (puts it on Want to read)</label>` : ''}
    <div class="row" style="margin-top:22px"><button class="btn" type="submit">Save</button></div>
  </form>`;
  hydrateCovers(appEl());
  const form = $('#bookForm');
  form.addEventListener('submit', e => { e.preventDefault(); saveEdit(); });
  form.addEventListener('change', e => {
    if (e.target.name === 'shelf') { const s = val(form, 'shelf'); $('#newRead').hidden = s === 'want'; form.querySelector('.nend').hidden = s !== 'read'; }
  });
  if (isNew && S.draft && S.draft.openLibraryKey && !S.draft.description && !S.draft.detailsFetched) fillWorkDetails(S.draft);
}
async function fillWorkDetails(draft) {
  draft.detailsFetched = true;
  try {
    const w = await olWork(draft.openLibraryKey), form = $('#bookForm'); if (!form || S.draft !== draft) return;
    const desc = form.querySelector('[name=description]'), gen = form.querySelector('[name=genres]');
    if (w.description && !desc.value) { desc.value = w.description; draft.description = w.description; }
    if (w.genres.length && !gen.value) { gen.value = w.genres.join(', '); draft.genres = w.genres; }
  } catch (e) { /* the form works without it */ }
}
// Pick from every cover the app can find (all editions). The choice is kept and never replaced automatically.
async function findCoversSheet() {
  const b = S.editing; if (!b) return;
  if (!navigator.onLine) { toast('You’re offline.'); return; }
  const title = val($('#bookForm'), 'title') || b.title, authors = splitList(val($('#bookForm'), 'authors'));
  const probe = Object.assign({}, b, {title, authors: authors.length ? authors : b.authors});
  let list = [];
  const r = await openSheet({title: 'Choose a cover', label: 'Choose a cover',
    body: `<div id="covGrid" class="covgrid"><p class="muted small" style="grid-column:1/-1;margin:8px 0">Looking for covers…</p></div>`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}],
    onOpen: async el => {
      try { list = await coverCandidates(probe); } catch (e) { list = []; }
      const grid = $('#covGrid', el); if (!grid) return;
      grid.innerHTML = list.length ? list.map((c, i) => `<button type="button" class="covpick" data-v="${i}"><img alt="" src="${esc(c.url)}" loading="lazy" onerror="this.closest('button').remove()"><span>${esc(c.label)}</span></button>`).join('')
        : '<p class="muted small" style="grid-column:1/-1;margin:8px 0">No covers found. You can choose a photo instead.</p>';
    }});
  if (!r || r.action === 'cancel' || !list[+r.action]) return;
  const c = list[+r.action];
  toast('Saving cover…');
  const blob = await fetchCover(c.url);
  if (!blob) { toast('Couldn’t download that cover. Try another.'); return; }
  editCover = {blob, url: URL.createObjectURL(blob), remote: c.url};
  $('#editCov').innerHTML = `<div class="cov"><img alt="" src="${editCover.url}"></div>`;
  $('[data-act=removeCover]').hidden = false;
}
async function pickEditCover() {
  const f = await pickFile('image/*'); if (!f) return;
  const blob = await shrinkImage(f, 600);
  if (!blob) { toast('Couldn’t read that image.'); return; }
  editCover = {blob, url: URL.createObjectURL(blob)};
  $('#editCov').innerHTML = `<div class="cov"><img alt="" src="${editCover.url}"></div>`;
  $('[data-act=removeCover]').hidden = false;
}
function removeEditCover() {
  editCover = 'remove';
  const b = S.editing, tmp = Object.assign({}, b, {coverStored: false, coverUrl: ''});
  $('#editCov').innerHTML = coverHTML(tmp); $('[data-act=removeCover]').hidden = true;
}
async function editionsSheet() {
  const b = S.editing; if (!b || !b.openLibraryKey) return;
  let list;
  const r = await openSheet({title: 'Choose an edition', body: `<div id="edList"><p><span class="spin"></span>Loading editions…</p></div>`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}],
    onOpen: async (el, done) => {
      try { list = await olEditions(b.openLibraryKey); } catch (e) { $('#edList', el).innerHTML = `<p class="notice">${e instanceof OfflineError ? 'You’re offline.' : 'Couldn’t load editions.'} You can still type the ISBN and page count.</p>`; return; }
      list.sort((x, y) => (y.language === 'eng') - (x.language === 'eng') || (y.publishedYear || 0) - (x.publishedYear || 0));
      $('#edList', el).innerHTML = list.length ? list.map((e, i) => `<button type="button" class="res" data-ed="${i}">
        <div class="cov sm" style="width:40px">${e.coverUrl ? `<img alt="" src="${esc(e.coverUrl)}" loading="lazy" onerror="this.remove()">` : ''}</div>
        <span class="body"><b style="font-size:15px">${esc([e.publisher, e.publishedYear].filter(Boolean).join(', ') || e.title)}</b>
        <span class="lsub" style="display:block">${esc([e.format, e.pages && e.pages + ' pages', e.isbn13 || e.isbn10, e.language && e.language.toUpperCase()].filter(Boolean).join(' · '))}</span></span></button>`).join('')
        : '<p class="muted">No editions with an ISBN or page count were found.</p>';
      el.addEventListener('click', ev => { const x = ev.target.closest('[data-ed]'); if (x) done({action: 'pick', ed: list[+x.dataset.ed]}); });
    }});
  if (!r || !r.ed) return;
  const e = r.ed, form = $('#bookForm'); if (!form) return;
  const set = (n, v) => { if (v) form.querySelector(`[name=${n}]`).value = v; };
  form.querySelector('[name=isbn13]').value = e.isbn13 || ''; form.querySelector('[name=isbn10]').value = e.isbn10 || '';
  set('pages', e.pages); set('publisher', e.publisher); set('publishedYear', e.publishedYear);
  if (e.coverUrl && !editCover) { b.coverUrl = e.coverUrl; $('#editCov').innerHTML = coverHTML(Object.assign({}, b, {coverStored: false})); }
  if (/audio/i.test(e.format)) { const fr = form.querySelector('[name=format][value=audio]'); if (fr) fr.checked = true; }
  toast('Edition details filled in');
}
async function saveEdit() {
  const form = $('#bookForm'), base = S.editing; if (!form || !base) return;
  const isNew = !bookById(base.id);
  const title = val(form, 'title'); if (!title) { toast('Add a title.'); form.querySelector('[name=title]').focus(); return; }
  const b = normBook(Object.assign({}, base, {
    title, subtitle: val(form, 'subtitle'), authors: splitList(val(form, 'authors')),
    series: {name: val(form, 'seriesName'), number: num(val(form, 'seriesNumber'))},
    pages: int(val(form, 'pages')), publishedYear: int(val(form, 'publishedYear')), audioLength: readMinutes(form, 'audio'),
    narrator: val(form, 'narrator'), publisher: val(form, 'publisher'), isbn13: cleanIsbn(val(form, 'isbn13')), isbn10: cleanIsbn(val(form, 'isbn10')),
    genres: splitList(val(form, 'genres')), tags: splitList(val(form, 'tags')), source: val(form, 'source'), sourceDetail: val(form, 'sourceDetail'),
    rating: int(val(form, 'rating')), description: form.querySelector('[name=description]').value.trim(), notes: form.querySelector('[name=notes]').value.trim(),
    wantToReread: form.querySelector('[name=wantToReread]') ? val(form, 'wantToReread') : base.wantToReread
  }));
  delete b.editionCount; delete b.detailsFetched; delete b.lookupSource;
  if (isNew) {
    const dupe = findDuplicate(b);
    if (dupe) {
      const r = await openSheet({title: 'Already in your library?', body: `<p><b>${esc(dupe.title)}</b>${dupe.authors.length ? ` by ${esc(authorText(dupe))}` : ''} is already on your <b>${SHELVES[shelfOf(dupe)]}</b> shelf.</p>`,
        buttons: [{label: 'Open it', v: 'open', cls: 'sec'}, {label: 'Add anyway', v: 'add'}]});
      if (!r) return;
      if (r.action === 'open') { S.draft = null; location.hash = '#/book/' + dupe.id; return; }
    }
    b.createdAt = Date.now();
  }
  if (editCover === 'remove') { b.coverStored = false; b.coverUrl = ''; }
  if (editCover && editCover.blob) { b.coverUrl = editCover.remote || b.coverUrl || ''; b.coverChosen = true; }
  await saveBook(b);
  if (editCover === 'remove') await removeCover(b);
  else if (editCover && editCover.blob) await setCover(b, editCover.blob);
  else if (b.coverUrl && !b.coverStored) cacheCover(b).then(ok => ok && refreshCoverEls(b.id));
  if (isNew) {
    const shelf = val(form, 'shelf');
    if (shelf === 'reading' || shelf === 'read') {
      await saveRead(newRead(b.id, {format: val(form, 'format') || 'print', status: shelf === 'read' ? 'finished' : 'reading',
        startDate: val(form, 'startDate') || (shelf === 'reading' ? today() : ''), endDate: shelf === 'read' ? val(form, 'endDate') : ''}));
    }
    S.draft = null;
    toast('Added to your library');
  }
  if (editCover && editCover.url) URL.revokeObjectURL(editCover.url);
  editCover = null;
  history.replaceState(null, '', '#/book/' + b.id); render();
}
async function deleteBookFlow(b) {
  const n = readsOf(b.id).length, l = S.loans.filter(x => x.bookId === b.id).length;
  const extra = [n && plural(n, 'read'), l && plural(l, 'loan')].filter(Boolean).join(' and ');
  if (!await confirmSheet('Delete this book?', `<b>${esc(b.title)}</b>${extra ? ` and its ${extra}` : ''} will be removed from this phone. This can’t be undone.`, 'Delete', true)) return;
  await deleteBook(b.id); toast('Book deleted'); location.hash = bookFrom.hash || '#/';   // back where the book was opened
}
