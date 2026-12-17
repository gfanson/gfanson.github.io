// Backups (JSON export and import) and CSV imports (Goodreads, or any CSV through the column-mapping step).
'use strict';

const BACKUP_VERSION = 1;

/* ---------- export ---------- */
const blobToDataURL = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
async function dataURLToBlob(u) { try { return await (await fetch(u)).blob(); } catch (e) { return null; } }

async function buildBackup() {
  const covers = {};
  for (const c of await reqP(store('covers').getAll())) if (c.blob && bookById(c.bookId)) covers[c.bookId] = await blobToDataURL(c.blob);
  return {app: 'book-tracker', version: BACKUP_VERSION, exportedAt: new Date().toISOString(),
    books: S.books, reads: S.reads, loans: S.loans, covers, settings: {reminderDays: S.settings.reminderDays}};
}
async function exportBackup() {
  const data = await buildBackup();
  const name = `books-backup-${today()}.json`;
  const file = new File([JSON.stringify(data)], name, {type: 'application/json'});
  let done = false;
  if (navigator.canShare && navigator.canShare({files: [file]})) {
    try { await navigator.share({files: [file], title: name}); done = true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  if (!done) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  S.settings.lastExport = Date.now(); await saveSettings();
  return true;
}
function backupDue() {
  const days = S.settings.reminderDays;
  if (!days || !S.books.length) return false;
  const last = S.settings.lastExport || S.settings.firstRun || Date.now();
  return Date.now() - last > days * 864e5 && Date.now() - (S.settings.reminderSnoozed || 0) > 2 * 864e5;
}

/* ---------- import a backup ---------- */
function parseBackup(text) {
  let j; try { j = JSON.parse(text); } catch (e) { throw new Error('That file isn’t a backup from this app.'); }
  if (!j || j.app !== 'book-tracker' || !Array.isArray(j.books)) throw new Error('That file isn’t a backup from this app.');
  if (j.version > BACKUP_VERSION) throw new Error('This backup comes from a newer version of the app. Reload the app to update it, then try again.');
  // Version 1 is the only format so far. Future versions upgrade older backups here.
  return {books: j.books.map(normBook), reads: j.reads || [], loans: j.loans || [], covers: j.covers || {}, exportedAt: j.exportedAt};
}
// Plan a merge: match by id, then by ISBN.
function planBackupMerge(bk) {
  const plan = {add: [], update: [], same: [], isbn: [], idMap: {}};
  for (const b of bk.books) {
    const ex = bookById(b.id);
    if (ex) { (b.updatedAt > ex.updatedAt ? plan.update : plan.same).push(b); continue; }
    const k = isbnKeys(b), m = k.length ? S.books.find(x => isbnKeys(x).some(y => k.includes(y))) : null;
    if (m) { plan.isbn.push([b, m]); plan.idMap[b.id] = m.id; } else plan.add.push(b);
  }
  return plan;
}
const readSig = r => [r.bookId, r.status, r.format, r.startDate || '', r.endDate || ''].join('|');
async function applyBackup(bk, mode) {
  const covers = {};
  for (const [id, u] of Object.entries(bk.covers)) { const blob = await dataURLToBlob(u); if (blob) covers[id] = blob; }
  if (mode === 'replace') {
    await writeMany({books: bk.books, reads: bk.reads, loans: bk.loans, covers}, true);
    return bk.books.length;
  }
  const plan = planBackupMerge(bk), out = {books: [], reads: [], loans: [], covers: {}};
  out.books.push(...plan.add, ...plan.update);
  for (const [inc, ex] of plan.isbn) out.books.push(mergeInto(ex, inc));
  const remap = id => plan.idMap[id] || id;
  const have = new Set(S.reads.map(readSig));
  for (const r of bk.reads) {
    const ex = S.reads.find(x => x.id === r.id);
    const rr = Object.assign({}, r, {bookId: remap(r.bookId)});
    if (ex ? r.updatedAt > ex.updatedAt : !have.has(readSig(rr))) { out.reads.push(rr); have.add(readSig(rr)); }
  }
  for (const l of bk.loans) {
    const ex = S.loans.find(x => x.id === l.id);
    if (!ex || l.updatedAt > ex.updatedAt) out.loans.push(Object.assign({}, l, {bookId: remap(l.bookId)}));
  }
  for (const [id, blob] of Object.entries(covers)) {
    const target = remap(id), b = bookById(target) || out.books.find(x => x.id === target);
    if (b && (!bookById(target) || !bookById(target).coverStored || plan.update.some(u => u.id === target))) { out.covers[target] = blob; b.coverStored = true; }
  }
  await writeMany(out, false);
  return out.books.length;
}
// Fill a book's empty fields from another copy of it. Returns the updated existing book.
function mergeInto(ex, inc) {
  const b = Object.assign({}, ex);
  for (const k of ['subtitle', 'isbn10', 'isbn13', 'pages', 'audioLength', 'narrator', 'publisher', 'publishedYear', 'description', 'rating', 'source', 'sourceDetail', 'coverUrl', 'openLibraryKey', 'googleBooksId'])
    if ((b[k] == null || b[k] === '') && inc[k] != null && inc[k] !== '') b[k] = inc[k];
  if (!b.authors.length) b.authors = inc.authors;
  b.genres = uniq([...b.genres, ...(inc.genres || [])]);
  b.tags = uniq([...b.tags, ...(inc.tags || [])]);
  if (!b.series.name && inc.series && inc.series.name) b.series = inc.series;
  if (inc.notes && !b.notes.includes(inc.notes)) b.notes = b.notes ? b.notes + '\n\n' + inc.notes : inc.notes;
  b.updatedAt = Date.now();
  return b;
}

/* ---------- CSV ---------- */
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = ''; if (row.some(x => x !== '')) rows.push(row); row = [];
    } else f += c;
  }
  row.push(f); if (row.some(x => x !== '')) rows.push(row);
  return rows;
}

// Fields a CSV column can map to. `aliases` are lowercase header names matched automatically.
const IMPORT_FIELDS = [
  ['title', 'Title', ['title', 'book title', 'name']],
  ['author', 'Author', ['author', 'authors', 'author name', 'author l-f', 'writer', 'by']],
  ['authors2', 'Authors, comma-separated', ['additional authors', 'co-authors', 'other authors']],
  ['isbn', 'ISBN', ['isbn', 'isbn10', 'isbn-10', 'isbn 10']],
  ['isbn13', 'ISBN-13', ['isbn13', 'isbn-13', 'isbn 13', 'ean']],
  ['shelf', 'Shelf / status', ['exclusive shelf', 'shelf', 'status', 'read status', 'reading status']],
  ['dateStarted', 'Date started', ['date started', 'started', 'start date', 'started on', 'date started reading']],
  ['dateRead', 'Date finished', ['date read', 'date finished', 'finished', 'end date', 'finished on', 'read date', 'last date read']],
  ['datePaused', 'Date paused or stopped', ['date paused', 'date stopped', 'date abandoned', 'date dnf']],
  ['dateRestarted', 'Date restarted', ['date restarted', 'restarted']],
  ['dateAdded', 'Date added', ['date added', 'added', 'created', 'added on']],
  ['rating', 'My rating', ['my rating', 'rating', 'stars', 'star rating']],
  ['format', 'Format / binding', ['binding', 'format', 'edition format', 'type']],
  ['pages', 'Pages', ['number of pages', 'pages', 'page count', 'num pages', 'length']],
  ['publisher', 'Publisher', ['publisher']],
  ['year', 'Year published', ['year published', 'publication year', 'published', 'year', 'original publication year']],
  ['series', 'Series', ['series', 'series name']],
  ['seriesNumber', 'Series number', ['series number', 'series #', 'number in series', 'series index']],
  ['tags', 'Tags', ['bookshelves', 'tags', 'labels', 'label', 'shelves', 'collections']],
  ['genres', 'Genres', ['genres', 'genre', 'categories', 'category']],
  ['notes', 'Notes', ['private notes', 'notes', 'note', 'comments']],
  ['review', 'Review (added to notes)', ['my review', 'review']],
  ['readCount', 'Times read', ['read count', 'times read', 'reads']],
  ['owned', 'Owned copies', ['owned copies', 'owned', 'own']],
  ['narrator', 'Narrator', ['narrator', 'narrated by']],
];
const fieldLabel = k => (IMPORT_FIELDS.find(f => f[0] === k) || [, k])[1];
const PRESETS = [
  {name: 'Goodreads', detect: h => h.includes('exclusive shelf') && h.includes('bookshelves'),
    // Goodreads has both years; use the edition's year when the original is missing.
    map: {'year published': 'year', 'original publication year': ''}},
  // Italic Type lists every author in one "Authors" column, comma-separated, with roles like "(Illustrator)".
  {name: 'Italic Type', detect: h => h.includes('shelf position') && h.includes('date paused'),
    map: {'authors': 'authors2', 'shelf position': ''}},
];
function autoMap(headers) {
  const low = headers.map(h => h.trim().toLowerCase());
  const preset = PRESETS.find(p => p.detect(low));
  const used = new Set(), mapping = {};
  low.forEach((h, i) => {
    if (preset && h in preset.map) { mapping[i] = preset.map[h]; if (preset.map[h]) used.add(preset.map[h]); return; }
    const f = IMPORT_FIELDS.find(([k, , al]) => !used.has(k) && al.includes(h));
    mapping[i] = f ? f[0] : ''; if (f) used.add(f[0]);
  });
  return {preset: preset ? preset.name : '', mapping};
}

// Small parsers for the values in a row.
const unwrapIsbn = s => cleanIsbn(String(s || '').replace(/^="?|"$/g, ''));
function parseAnyDate(s) {
  s = String(s || '').trim(); if (!s) return '';
  let m;
  if ((m = s.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})/))) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return `${m[3]}-${pad(m[1])}-${pad(m[2])}`;
  if ((m = s.match(/^(\d{4})[\/-](\d{1,2})$/))) return `${m[1]}-${pad(m[2])}`;
  if ((m = s.match(/^(\d{4})$/))) return m[1];
  const d = new Date(s); return isNaN(d) ? '' : localDate(d);
}
function shelfFromValue(v) {
  const s = String(v || '').trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (!s) return 'want';
  if (/^(read|finished|completed|done)$/.test(s)) return 'read';
  if (/^(currently-reading|reading|in-progress|current|started)$/.test(s)) return 'reading';
  if (/^(to-read|want-to-read|tbr|to-be-read|wishlist|want|unread|not-started|planned)$/.test(s)) return 'want';
  if (/dnf|did-not-finish|didn.?t-finish|abandon|put-down|gave-up|stopped|paused|on-hold/.test(s)) return 'putdown';
  return null;
}
function formatFrom(v) {
  const s = String(v || '').toLowerCase();
  if (/audio/.test(s)) return 'audio';
  if (/kindle|ebook|e-book|nook|digital|epub/.test(s)) return 'ebook';
  return 'print';
}
// Store-listing extras in titles: "(Deluxe Edition)", "(Movie Tie-In Edition)", "(National Book Award Finalist)".
const TITLE_EXTRAS = /\s*\([^()]*\b(edition|tie-in|finalist|award|prize|now a|bestseller|book club|slipcase)\b[^()]*\)/gi;
// Names with a role in parentheses (illustrator, translator…) are dropped when an author without one is listed.
function cleanAuthors(list) {
  list = list.map(a => a.trim()).filter(Boolean);
  const role = /\s*\([^()]*\)\s*$/, plain = list.filter(a => !role.test(a));
  return uniq(plain.length ? plain : list.map(a => a.replace(role, '').trim()));
}
// Subtitle parts that are advertising: "The Sunday Times Bestseller", "now a smash-hit TV show".
const SUBTITLE_ADS = /bestseller|book club|now a |tv show|hbo|netflix|major motion picture|soon to be/i;
const SERIES_IN_TITLE = /\s*\(([^()]+?),?\s*#(\d+(?:\.\d+)?)[^()]*\)\s*$/;

// Turn mapped CSV rows into books with reads. Returns {records, unknownShelves}.
function rowsToRecords(headers, rows, mapping) {
  const col = k => { const i = Object.keys(mapping).find(i => mapping[i] === k); return i == null ? -1 : +i; };
  const idx = Object.fromEntries(IMPORT_FIELDS.map(([k]) => [k, col(k)]));
  const get = (r, k) => idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '';
  const records = [], unknown = {};
  for (const r of rows) {
    let title = get(r, 'title'); if (!title) continue;
    let series = {name: get(r, 'series'), number: num(get(r, 'seriesNumber'))};
    title = title.replace(TITLE_EXTRAS, '').trim();
    const sm = title.match(SERIES_IN_TITLE);
    if (sm) { title = title.replace(SERIES_IN_TITLE, '').trim(); if (!series.name) series = {name: sm[1].trim(), number: num(sm[2])}; }
    let [main, ...sub] = title.split(/:\s*/);
    if (main.trim().length <= 4) { main = title; sub = []; }   // "2001: A Space Odyssey" stays whole
    sub = sub.filter(p => !/^an? novel$/i.test(p.trim()) && !SUBTITLE_ADS.test(p));
    const shelfRaw = get(r, 'shelf'), shelf = shelfFromValue(shelfRaw);
    if (shelf === null) unknown[shelfRaw] = (unknown[shelfRaw] || 0) + 1;
    const exclusive = shelfRaw.toLowerCase();
    const tags = splitList(get(r, 'tags')).filter(t => t.toLowerCase() !== exclusive && shelfFromValue(t) === null);
    const rating = num(get(r, 'rating'));
    const review = get(r, 'review').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
    const notes = [get(r, 'notes'), review].filter(Boolean).join('\n\n');
    const added = parseAnyDate(get(r, 'dateAdded'));
    const isbn = unwrapIsbn(get(r, 'isbn')), isbn13 = unwrapIsbn(get(r, 'isbn13'));
    const book = normBook({
      title: main.trim(), subtitle: sub.join(': ').trim(),
      authors: cleanAuthors([get(r, 'author'), ...splitList(get(r, 'authors2'))]),
      isbn10: isbn.length === 10 ? isbn : '', isbn13: isbn13.length === 13 ? isbn13 : (isbn.length === 13 ? isbn : ''),
      pages: int(get(r, 'pages')), publisher: get(r, 'publisher'), publishedYear: int(get(r, 'year')),
      genres: splitList(get(r, 'genres')), tags, series, rating: rating > 0 ? Math.min(5, Math.round(rating)) : null, notes,
      narrator: get(r, 'narrator'), source: int(get(r, 'owned')) > 0 ? 'owned' : /^library$/i.test(get(r, 'format')) ? 'library' : '',
      createdAt: added ? (parseLocal(added) || new Date()).getTime() : Date.now()
    });
    records.push({book, shelfRaw, shelf, format: formatFrom(get(r, 'format')),
      dateStarted: parseAnyDate(get(r, 'dateRestarted')) || parseAnyDate(get(r, 'dateStarted')), dateRead: parseAnyDate(get(r, 'dateRead')),
      datePaused: parseAnyDate(get(r, 'datePaused')), readCount: int(get(r, 'readCount')) || 0});
  }
  return {records, unknown};
}
function readsForRecord(rec, shelf) {
  const id = rec.book.id, base = {format: rec.format};
  const out = [];
  if (shelf === 'read') {
    for (let i = 1; i < Math.max(1, rec.readCount); i++) out.push(newRead(id, Object.assign({status: 'finished', createdAt: Date.now() - 1000 - i}, base)));
    out.push(newRead(id, Object.assign({status: 'finished', startDate: rec.dateStarted, endDate: rec.dateRead}, base)));
  } else if (shelf === 'reading') out.push(newRead(id, Object.assign({status: 'reading', startDate: rec.dateStarted}, base)));
  else if (shelf === 'putdown') out.push(newRead(id, Object.assign({status: 'putdown', startDate: rec.dateStarted, endDate: rec.dateRead || rec.datePaused,
    reason: /paus|hold/i.test(rec.shelfRaw) ? 'Paused' : ''}, base)));
  return out;
}
// Write the import. Each duplicate has an action: skip, merge or add.
async function commitImport(imp) {
  const out = {books: [], reads: [], loans: []}, touched = [];
  const sigs = new Set(S.reads.map(r => [r.bookId, r.status, r.endDate || ''].join('|')));
  const recOf = new Map(imp.records.map(r => [r.book.id, r]));
  // The book an earlier row of this file ended up as: itself, the book it merged into, or none if skipped.
  const target = b => { const r = recOf.get(b.id); if (!r) return b; if (!r.dupe || r.action === 'add') return b; return r.action === 'merge' ? target(r.dupe) : null; };
  for (const rec of imp.records) {
    const shelf = rec.shelf || imp.shelfMap[rec.shelfRaw] || 'want';
    let action = rec.dupe ? rec.action : 'add', ex = rec.dupe && action === 'merge' ? target(rec.dupe) : null;
    if (action === 'merge' && !ex) action = 'add';
    if (action === 'skip') continue;
    if (action === 'merge') {
      const merged = mergeInto(out.books.find(b => b.id === ex.id) || ex, rec.book);
      out.books = out.books.filter(b => b.id !== ex.id); out.books.push(merged);
      for (const r of readsForRecord(rec, shelf)) {
        r.bookId = ex.id; const s = [r.bookId, r.status, r.endDate || ''].join('|');
        if (!sigs.has(s)) { sigs.add(s); out.reads.push(r); }
      }
      touched.push(ex.id);
    } else {
      const rs = readsForRecord(rec, shelf); rs.forEach(r => sigs.add([r.bookId, r.status, r.endDate || ''].join('|')));
      out.books.push(rec.book); out.reads.push(...rs); touched.push(rec.book.id);
    }
  }
  await writeMany(out, false);
  return touched;
}

/* ---------- Libby ----------
   The Libby timeline export has one row per borrow: title, author, publisher, isbn, timestamp, details ("14 days"), library.
   Borrows of a book less than LIBBY_GAP_DAYS after the previous loan ran out are one read (renewals and holds). */
const LIBBY_GAP_DAYS = 90;
const isLibby = h => { const l = h.map(x => x.toLowerCase()); return l.includes('activity') && l.includes('library') && l.includes('timestamp'); };
const AUDIO_PUBLISHERS = /audio|tape|blackstone|recorded books|tantor|highbridge|dreamscape|brilliance|bbc|theatre works|spotify|podium|audible|listening library|naxos/i;
const addDays = (d, n) => { const x = parseLocal(d); x.setDate(x.getDate() + n); return localDate(x); };
function libbyBook(t, author, isbn) {
  const c = {title: t, authors: splitList(author), isbn13: isbn.length === 13 ? isbn : '', isbn10: isbn.length === 10 ? isbn : ''};
  const a = normAuthor(splitList(author)[0]), nt = normTitle(t);
  return findDuplicate(c) || S.books.find(b => b.subtitle && normTitle(b.subtitle) === nt && (!a || normAuthor(b.authors[0]) === a)) || null;
}
function planLibby(headers, rows) {
  const ix = Object.fromEntries(headers.map((h, i) => [h.toLowerCase(), i]));
  const get = (r, k) => String(r[ix[k]] ?? '').trim();
  const byBook = new Map();
  let borrows = 0;
  for (const r of rows) {
    if (!/borrow/i.test(get(r, 'activity'))) continue;
    const title = get(r, 'title'), date = parseAnyDate(get(r, 'timestamp'));
    if (!title || !isFullDate(date)) continue;
    borrows++;
    const author = cleanAuthors(splitList(get(r, 'author')).filter(a => !/^(md|phd|dr)\.?$/i.test(a))).join(', '), isbn = cleanIsbn(get(r, 'isbn'));
    const key = normTitle(title) + '|' + normAuthor(author);
    if (!byBook.has(key)) byBook.set(key, {title, author, isbn, publisher: get(r, 'publisher'), library: get(r, 'library'), loans: []});
    byBook.get(key).loans.push({date, days: int(get(r, 'details')) || 21, library: get(r, 'library'), audio: AUDIO_PUBLISHERS.test(get(r, 'publisher'))});
  }
  const sessions = [];
  let newBooks = 0;
  for (const g of byBook.values()) {
    g.loans.sort((a, b) => cmp(a.date, b.date));
    g.book = libbyBook(g.title, g.author, g.isbn);
    if (!g.book) {
      newBooks++;
      g.book = normBook({title: g.title, authors: splitList(g.author), isbn13: g.isbn.length === 13 ? g.isbn : '', publisher: g.publisher,
        source: 'library', sourceDetail: g.library, createdAt: parseLocal(g.loans[0].date).getTime()});
      g.isNew = true;
    }
    let cur = null;
    for (const l of g.loans) {
      const due = addDays(l.date, l.days);
      if (cur && daysBetween(cur.due, l.date) <= LIBBY_GAP_DAYS) { cur.due = due > cur.due ? due : cur.due; continue; }
      cur = {g, start: l.date, due, format: l.audio ? 'audio' : 'ebook'};
      sessions.push(cur);
    }
  }
  // Pair each session with a read: one that ended (finished or put down) inside it, then a finished read with no dates.
  // Otherwise it's a new read, or Reading if the loan hasn't run out. Borrowing a Want to read book doesn't count as reading it.
  const used = new Set(), now = today();
  for (const s of sessions) {
    const reads = s.g.isNew ? [] : readsOf(s.g.book.id).filter(r => r.status !== 'reading' && !used.has(r.id));
    const late = addDays(s.due, 30);
    const within = d => isFullDate(d) && d >= s.start && d <= late;
    // Same start date: already imported from Libby (keeps a second import from adding reads twice).
    let r = (s.g.isNew ? [] : readsOf(s.g.book.id)).find(r => r.startDate === s.start && !used.has(r.id)) || reads.find(r => within(r.endDate)) || reads.find(r => r.status === 'putdown' && r.startDate >= addDays(s.start, -7) && r.startDate <= s.due);
    if (r) s.kind = 'match';
    else if ((r = reads.find(r => r.status === 'finished' && !r.endDate && !r.startDate))) s.kind = 'fill';
    else if (!s.g.isNew && shelfOf(s.g.book) === 'want' && !readsOf(s.g.book.id).length) s.kind = 'want';
    else if (s.due >= now) s.kind = 'reading';
    else s.kind = 'new';
    s.read = r || null; if (r) used.add(r.id);
  }
  return {borrows, books: byBook.size, newBooks, sessions};
}
async function commitLibby(plan) {
  const books = new Map(), reads = [];
  for (const s of plan.sessions) {
    const g = s.g;
    if (s.kind === 'want') continue;
    if (!books.has(g.book.id)) {
      const b = Object.assign({}, g.book);
      if (!g.isNew && !b.source) { b.source = 'library'; b.sourceDetail = b.sourceDetail || g.library; }
      if (!b.publisher && g.publisher && b.isbn13 === g.isbn) b.publisher = g.publisher;
      books.set(b.id, b);
    }
    const endMonth = s.due.slice(0, 7);
    if (s.kind === 'match') reads.push(Object.assign({}, s.read, {startDate: s.start, format: s.format}));
    else if (s.kind === 'fill') reads.push(Object.assign({}, s.read, {startDate: s.start, endDate: endMonth, format: s.format}));
    else if (s.kind === 'reading') reads.push(newRead(g.book.id, {status: 'reading', startDate: s.start, format: s.format}));
    else reads.push(newRead(g.book.id, {status: 'finished', startDate: s.start, endDate: endMonth, format: s.format}));
  }
  await writeMany({books: [...books.values()], reads, loans: []}, false);
  return [...books.keys()];
}
