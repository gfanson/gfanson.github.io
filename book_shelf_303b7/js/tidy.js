// Tidy up duplicates: books listed twice, and readings logged twice (once from Libby, once from another
// import such as Italic Type). Each case is shown with a suggestion; nothing changes until you choose.
'use strict';

/* ---------- finding them ---------- */
// A finish date shared by many reads is an import's placeholder (for example "the day I joined the app").
function placeholderDates() {
  const n = {};
  for (const r of S.reads) if (r.status === 'finished' && isFullDate(r.endDate)) n[r.endDate] = (n[r.endDate] || 0) + 1;
  return new Set(Object.keys(n).filter(d => n[d] >= 8));
}
// Libby imports make reads with a borrow date and only a finish month.
const isLibbyRead = r => !!r.startDate && /^\d{4}-\d{2}$/.test(r.endDate || '');
const roughDay = d => !d ? null : parseLocal(isFullDate(d) ? d : /^\d{4}-\d{2}$/.test(d) ? d + '-15' : /^\d{4}$/.test(d) ? d + '-07-01' : '');
const pairKey = (a, c) => [a.id, c.id].sort().join('|');

function findDuplicateReads() {
  const ph = placeholderDates(), out = [];
  for (const b of S.books) {
    const fin = readsOf(b.id).filter(r => r.status === 'finished');
    if (fin.length < 2) continue;
    const skip = new Set(b.tidyKeep || []), used = new Set();
    const libby = fin.filter(isLibbyRead), others = fin.filter(r => !isLibbyRead(r));
    // Pair each Libby read with the closest other read that could be the same reading.
    const pairs = [];
    for (const a of libby) for (const c of others) {
      if (skip.has(pairKey(a, c))) continue;
      const da = roughDay(a.endDate), dc = roughDay(c.endDate);
      const gap = da && dc ? Math.round((dc - da) / 864e5) : null;
      let kind = null;
      if (gap != null && gap >= -45 && gap <= 150 && !ph.has(c.endDate)) kind = 'likely';
      else if (!c.endDate || ph.has(c.endDate)) kind = 'unclear';
      if (kind) pairs.push({a, c, kind, dist: gap == null ? 1e9 : Math.abs(gap)});
    }
    pairs.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'likely' ? -1 : 1) || x.dist - y.dist);
    for (const p of pairs) {
      if (used.has(p.a.id) || used.has(p.c.id)) continue;
      used.add(p.a.id); used.add(p.c.id);
      out.push({book: b, libby: p.a, other: p.c, kind: p.kind, placeholder: ph.has(p.c.endDate), merged: combinedRead(p.a, p.c, ph)});
    }
  }
  return out.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'likely' ? -1 : 1) || cmp(x.book.title, y.book.title));
}
// The one read that replaces the pair: the earliest real start, the real finish date when there is one
// (otherwise Libby's month), and Libby's format.
function combinedRead(a, c, ph) {
  const real = d => d && !ph.has(d);
  const starts = [a.startDate, real(c.startDate) ? c.startDate : ''].filter(Boolean).sort((x, y) => cmp(roughDay(x), roughDay(y)));
  const start = starts[0] || '';
  const end = real(c.endDate) && isFullDate(c.endDate) && (!start || c.endDate >= start) ? c.endDate : a.endDate;
  return Object.assign({}, c, {startDate: start, endDate: end, format: a.format || c.format});
}

// Books listed twice: same title (ignoring "the", "&"/"and" and accents) and the same author surname,
// allowing for spelling variants like Kuang / Kuangová. Different subtitles mean different books.
function findDuplicateBooks() {
  const key = b => {
    const t = normTitle(b.title).replace(/\b(a|an|the|and)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const s = (b.authors[0] || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').trim().split(/\s+/).pop() || '';
    return t + '|' + s.slice(0, 4);
  };
  const groups = {};
  for (const b of S.books) (groups[key(b)] = groups[key(b)] || []).push(b);
  const out = [];
  for (const g of Object.values(groups)) {
    if (g.length < 2) continue;
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      const x = g[i], y = g[j];
      if (x.subtitle && y.subtitle && normTitle(x.subtitle) !== normTitle(y.subtitle)) continue;
      if ((x.tidyDifferent || []).includes(y.id) || (y.tidyDifferent || []).includes(x.id)) continue;
      // keep the one with more history (or a saved cover)
      const score = b => readsOf(b.id).length * 2 + (b.coverStored ? 1 : 0);
      const [keep, drop] = score(x) >= score(y) ? [x, y] : [y, x];
      out.push({keep, drop});
    }
  }
  return out;
}

/* ---------- fixing them ---------- */
async function combineReads(item) {
  await saveRead(item.merged);
  await deleteRead(item.libby.id);
}
async function keepBothReads(item) {
  const b = bookById(item.book.id);
  b.tidyKeep = uniq([...(b.tidyKeep || []), pairKey(item.libby, item.other)]);
  await saveBook(b);
}
async function mergeBooks(keep, drop) {
  keep = bookById(keep.id); drop = bookById(drop.id);
  const merged = mergeInto(keep, drop);
  const reads = readsOf(drop.id).map(r => Object.assign({}, r, {bookId: keep.id}));
  const loans = S.loans.filter(l => l.bookId === drop.id).map(l => Object.assign({}, l, {bookId: keep.id}));
  let covers = {};
  if (!keep.coverStored && drop.coverStored) {   // keep the cover we have
    const blob = await new Promise(res => { const q = store('covers').get(drop.id); q.onsuccess = () => res(q.result && q.result.blob); q.onerror = () => res(null); });
    if (blob) { covers = {[keep.id]: blob}; merged.coverStored = true; merged.coverUrl = merged.coverUrl || drop.coverUrl; }
  }
  await writeMany({books: [merged], reads, loans, covers}, false);
  await deleteBook(drop.id);
}
async function markDifferentBooks(keep, drop) {
  const b = bookById(keep.id);
  b.tidyDifferent = uniq([...(b.tidyDifferent || []), drop.id]);
  await saveBook(b);
}

/* ---------- the page ---------- */
const tidyCount = () => findDuplicateReads().length + findDuplicateBooks().length;
function tidyReadLine(label, r) {
  const dates = [r.startDate && fmtDate(r.startDate), r.endDate && fmtDate(r.endDate)].filter(Boolean).join(' – ') || 'no dates';
  return `<div class="tline"><b>${label}</b><span>${esc(dates)} · ${esc(fmtLabel(r))}</span></div>`;
}
function viewTidy() {
  setTop(backBtn('#/settings', 'Settings'), 'Tidy up');
  const reads = findDuplicateReads(), books = findDuplicateBooks();
  const likely = reads.filter(x => x.kind === 'likely');
  if (!reads.length && !books.length) {
    appEl().innerHTML = `<div class="empty"><h2>All tidy</h2><p>No duplicate books or reads found.</p><a class="btn sec" href="#/settings">Back to Settings</a></div>`;
    return;
  }
  appEl().innerHTML = `
    <p class="small" style="margin:6px 0 4px">These look like the same book listed twice, or the same reading logged twice (once from Libby and once from another import). Nothing changes until you choose.</p>
    <p class="small muted" style="margin:0 0 12px">${S.settings.lastExport ? `Last backup: ${fmtDate(localDate(new Date(S.settings.lastExport)))}.` : 'No backup yet.'} <button class="linkbtn small" data-act="backupNow">Back up now</button></p>
    ${books.length ? `<h2 class="sec">Same book twice <span class="muted small">${books.length}</span></h2>
      ${books.map((x, i) => `<div class="card tcard"><div class="tbooks">${[x.keep, x.drop].map(b => `<div>${coverHTML(b, 'sm')}<b>${esc(b.title)}</b><span class="muted small">${esc(b.authors[0] || '')} · ${plural(readsOf(b.id).length, 'read')}</span></div>`).join('')}</div>
        <p class="small muted" style="margin:8px 0 0">Merging keeps one book with all the reads, notes and loans from both.</p>
        <div class="row"><button class="btn" data-tidy="merge" data-i="${i}">Merge</button><button class="btn sec" data-tidy="different" data-i="${i}">Different books</button></div></div>`).join('')}` : ''}
    ${reads.length ? `<h2 class="sec">Same reading twice <span class="muted small">${reads.length}</span></h2>
      ${likely.length ? `<button class="btn" data-tidy="combineLikely" style="margin-bottom:12px">Combine all ${likely.length} likely ones</button>` : ''}
      ${reads.map((x, i) => `<div class="card tcard">
        <div class="thead">${coverHTML(x.book, 'sm')}<div><b>${esc(x.book.title)}</b><span class="muted small">${esc(x.book.authors[0] || '')}</span>
          <span class="tkind ${x.kind}">${x.kind === 'likely' ? 'Likely the same' : 'Can’t tell from the dates'}</span></div></div>
        ${tidyReadLine('Libby', x.libby)}${tidyReadLine(x.placeholder ? 'Other import (placeholder date)' : 'Other import', x.other)}
        <div class="tline result"><b>Combined</b><span>${esc([x.merged.startDate && fmtDate(x.merged.startDate), x.merged.endDate && fmtDate(x.merged.endDate)].filter(Boolean).join(' – '))} · ${esc(fmtLabel(x.merged))}</span></div>
        <div class="row"><button class="btn" data-tidy="combine" data-i="${i}">Same read</button><button class="btn sec" data-tidy="keep" data-i="${i}">Reread, keep both</button></div></div>`).join('')}` : ''}`;
  hydrateCovers(appEl());
  appEl().onclick = async e => {
    const t = e.target.closest('[data-tidy]'); if (!t) return;
    t.disabled = true;
    const i = +t.dataset.i;
    if (t.dataset.tidy === 'combineLikely') {
      if (!await confirmSheet(`Combine ${likely.length} reads?`, 'Each pair becomes one read with the borrow date, the real finish date and Libby’s format.', 'Combine')) { t.disabled = false; return; }
      for (const x of likely) await combineReads(x);
      toast(`Combined ${plural(likely.length, 'read')}`);
    } else if (t.dataset.tidy === 'combine') { await combineReads(reads[i]); toast('Combined'); }
    else if (t.dataset.tidy === 'keep') { await keepBothReads(reads[i]); toast('Kept both'); }
    else if (t.dataset.tidy === 'merge') { await mergeBooks(books[i].keep, books[i].drop); toast('Merged'); }
    else if (t.dataset.tidy === 'different') { await markDifferentBooks(books[i].keep, books[i].drop); }
    const y = window.scrollY; viewTidy(); window.scrollTo(0, y);
  };
}
