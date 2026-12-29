// Book Tracker core: helpers, on-device storage (IndexedDB) and the data model.
// Everything stays on this device. Nothing is uploaded.
'use strict';

/* ---------- small helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const cmp = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), undefined, {sensitivity: 'base', numeric: true});
const pad = n => String(n).padStart(2, '0');
const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : (many || one + 's')}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
const int = v => { const n = num(v); return n == null ? null : Math.round(n); };
const uniq = list => [...new Set(list.filter(Boolean))];
const splitList = s => uniq(String(s || '').split(/[,;]\s*/).map(x => x.trim()));

/* ---------- dates ----------
   Dates are stored as text: "2024-03-09" (exact), "2024-03" (month only) or "2024" (year only),
   so a past read can have an approximate date. Empty means unknown. */
const localDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => localDate(new Date());
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dYear = s => (s && /^\d{4}/.test(s)) ? +s.slice(0, 4) : null;
const dMonth = s => (s && /^\d{4}-\d{2}/.test(s)) ? +s.slice(5, 7) : null;
const isFullDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
function fmtDate(s, short) {
  if (!s) return '';
  const y = dYear(s), m = dMonth(s);
  if (isFullDate(s)) { const d = +s.slice(8, 10); return short && y === new Date().getFullYear() ? `${MONTHS[m - 1]} ${d}` : `${MONTHS[m - 1]} ${d}, ${y}`; }
  if (m) return `${MONTHS[m - 1]} ${y}`;
  return String(y);
}
function parseLocal(s) { if (!isFullDate(s)) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function daysBetween(a, b) { const x = parseLocal(a), y = parseLocal(b); return x && y ? Math.round((y - x) / 864e5) : null; }
function fmtSpan(days) {
  if (days < 1) return 'today';
  if (days < 14) return plural(days, 'day');
  if (days < 61) return plural(Math.round(days / 7), 'week');
  if (days < 730) return plural(Math.round(days / 30.44), 'month');
  return plural(Math.round(days / 365.25 * 10) / 10, 'year');
}
function fmtMinutes(min) {
  if (min == null) return '';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}
const fmtNum = n => (n == null ? '' : Math.round(n).toLocaleString());

/* ---------- ISBNs ---------- */
const cleanIsbn = s => String(s || '').toUpperCase().replace(/[^0-9X]/g, '');
const looksLikeIsbn = s => { const c = cleanIsbn(s); return /^\d{9}[\dX]$/.test(c) || /^97[89]\d{10}$/.test(c); };
function isbn10to13(s) {
  const c = cleanIsbn(s); if (!/^\d{9}[\dX]$/.test(c)) return '';
  const core = '978' + c.slice(0, 9);
  let sum = 0; for (let i = 0; i < 12; i++) sum += +core[i] * (i % 2 ? 3 : 1);
  return core + ((10 - sum % 10) % 10);
}
function isbnKeys(b) {
  const out = [];
  const a = cleanIsbn(b.isbn13), t = cleanIsbn(b.isbn10);
  if (a.length === 13) out.push(a);
  if (t.length === 10) { out.push(isbn10to13(t)); }
  return uniq(out);
}

/* ---------- storage ---------- */
let db;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('book-tracker', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const s of ['books', 'reads', 'loans']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, {keyPath: 'id'});
      if (!d.objectStoreNames.contains('covers')) d.createObjectStore('covers', {keyPath: 'bookId'});
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('blocked'));
  });
}
const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const store = (name, mode = 'readonly') => db.transaction(name, mode).objectStore(name);
const kvGet = k => reqP(store('kv').get(k));
const kvSet = (k, v) => reqP(store('kv', 'readwrite').put(v, k));
function txDone(tx) { return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('aborted')); }); }

const S = {books: [], reads: [], loans: [], settings: {}, ready: false};
const bookById = id => S.books.find(b => b.id === id);

async function loadAll() {
  const [books, reads, loans] = await Promise.all(['books', 'reads', 'loans'].map(n => reqP(store(n).getAll())));
  S.books = books.map(normBook); S.reads = reads; S.loans = loans;
  S.settings = Object.assign({reminderDays: 14, view: 'grid', sort: 'added', shelf: 'all'}, await kvGet('settings') || {});
  indexReads();
}
const saveSettings = () => kvSet('settings', S.settings).catch(() => {});

function storageFail(e) { console.error(e); toast('Couldn’t save. Your phone’s storage may be full.'); throw e; }

async function putRecord(kind, rec, list) {
  rec.updatedAt = Date.now();
  const i = list.findIndex(x => x.id === rec.id);
  if (i >= 0) list[i] = rec; else list.push(rec);
  if (kind === 'reads') indexReads();
  try { await reqP(store(kind, 'readwrite').put(rec)); } catch (e) { storageFail(e); }
  return rec;
}
const saveBook = b => putRecord('books', b, S.books);
const saveRead = r => putRecord('reads', r, S.reads);
const saveLoan = l => putRecord('loans', l, S.loans);

async function deleteRead(id) { S.reads = S.reads.filter(r => r.id !== id); indexReads(); await reqP(store('reads', 'readwrite').delete(id)); }
async function deleteLoan(id) { S.loans = S.loans.filter(l => l.id !== id); await reqP(store('loans', 'readwrite').delete(id)); }
async function deleteBook(id) {
  const tx = db.transaction(['books', 'reads', 'loans', 'covers'], 'readwrite');
  tx.objectStore('books').delete(id); tx.objectStore('covers').delete(id);
  S.reads.filter(r => r.bookId === id).forEach(r => tx.objectStore('reads').delete(r.id));
  S.loans.filter(l => l.bookId === id).forEach(l => tx.objectStore('loans').delete(l.id));
  await txDone(tx);
  S.books = S.books.filter(b => b.id !== id); S.reads = S.reads.filter(r => r.bookId !== id); S.loans = S.loans.filter(l => l.bookId !== id);
  dropCoverURL(id); indexReads();
}
// Write many records at once (imports, restores). Covers are {bookId: Blob}.
async function writeMany({books = [], reads = [], loans = [], covers = {}}, clearFirst) {
  const tx = db.transaction(['books', 'reads', 'loans', 'covers'], 'readwrite');
  if (clearFirst) for (const n of ['books', 'reads', 'loans', 'covers']) tx.objectStore(n).clear();
  books.forEach(b => tx.objectStore('books').put(b));
  reads.forEach(r => tx.objectStore('reads').put(r));
  loans.forEach(l => tx.objectStore('loans').put(l));
  for (const [bookId, blob] of Object.entries(covers)) if (blob) tx.objectStore('covers').put({bookId, blob});
  await txDone(tx);
  if (clearFirst) { coverURLs.forEach(u => URL.revokeObjectURL(u)); coverURLs.clear(); }
  Object.keys(covers).forEach(dropCoverURL);
  await loadAll();
}

/* ---------- covers ---------- */
const coverURLs = new Map();
function dropCoverURL(id) { const u = coverURLs.get(id); if (u) { URL.revokeObjectURL(u); coverURLs.delete(id); } }
async function coverBlob(id) { const r = await reqP(store('covers').get(id)); return r ? r.blob : null; }
async function coverURL(id) {
  if (coverURLs.has(id)) return coverURLs.get(id);
  const blob = await coverBlob(id).catch(() => null);
  if (!blob) return null;
  const u = URL.createObjectURL(blob); coverURLs.set(id, u); return u;
}
async function setCover(book, blob) {
  await reqP(store('covers', 'readwrite').put({bookId: book.id, blob}));
  dropCoverURL(book.id);
  book.coverStored = true; book.coverFailed = 0;
  await saveBook(book);
}
async function removeCover(book) {
  await reqP(store('covers', 'readwrite').delete(book.id));
  dropCoverURL(book.id);
  book.coverStored = false; book.coverUrl = ''; await saveBook(book);
}

/* ---------- the data model ---------- */
const FORMATS = {print: 'Print', ebook: 'Ebook', audio: 'Audio'};
const STATUSES = {reading: 'In progress', finished: 'Finished', putdown: 'Put down'};
const SOURCES = {owned: 'Owned', library: 'Library', borrowed: 'Borrowed', gift: 'Gift', other: 'Other'};
const SHELVES = {want: 'Want to read', reading: 'Reading', read: 'Read', putdown: 'Put down'};

function normBook(b) {
  return Object.assign({
    id: uid(), title: '', subtitle: '', authors: [], isbn10: '', isbn13: '', pages: null, audioLength: null, narrator: '',
    publisher: '', publishedYear: null, genres: [], tags: [], series: {name: '', number: null}, coverUrl: '', coverStored: false,
    description: '', rating: null, notes: '', source: '', sourceDetail: '', wantToReread: false,
    openLibraryKey: '', googleBooksId: '', createdAt: Date.now(), updatedAt: Date.now()
  }, b, {
    authors: Array.isArray(b.authors) ? b.authors.filter(Boolean) : splitList(b.authors),
    genres: Array.isArray(b.genres) ? b.genres.filter(Boolean) : splitList(b.genres),
    tags: Array.isArray(b.tags) ? b.tags.filter(Boolean) : splitList(b.tags),
    series: b.series && typeof b.series === 'object' ? {name: b.series.name || '', number: num(b.series.number)} : {name: '', number: null}
  });
}
function newRead(bookId, o = {}) {
  return Object.assign({id: uid(), bookId, format: 'print', startDate: '', endDate: '', status: 'reading',
    progressPage: null, progressMinutes: null, stoppedAtPage: null, stoppedAtMinutes: null, reason: '',
    createdAt: Date.now(), updatedAt: Date.now()}, o);
}
function newLoan(bookId, o = {}) {
  return Object.assign({id: uid(), bookId, borrower: '', lentDate: today(), returnedDate: '', notes: '', createdAt: Date.now(), updatedAt: Date.now()}, o);
}

// Reads per book, oldest first. Undated reads count as the oldest.
let readsIdx = new Map();
const readKey = r => (r.status === 'reading' ? '9999' : (r.endDate || r.startDate || '0000'));
function indexReads() {
  readsIdx = new Map();
  for (const r of S.reads) { if (!readsIdx.has(r.bookId)) readsIdx.set(r.bookId, []); readsIdx.get(r.bookId).push(r); }
  for (const list of readsIdx.values()) list.sort((a, b) => cmp(readKey(a), readKey(b)) || (a.createdAt - b.createdAt));
}
const readsOf = id => readsIdx.get(id) || [];
const currentRead = id => readsOf(id).filter(r => r.status === 'reading').pop() || null;
const lastFinished = id => readsOf(id).filter(r => r.status === 'finished').pop() || null;

// The shelf comes from the reads: none → Want to read; one in progress → Reading;
// otherwise the most recent read decides. "Want to reread" moves a book back to Want to read.
function shelfOf(b) {
  const rs = readsOf(b.id);
  if (rs.some(r => r.status === 'reading')) return 'reading';
  if (!rs.length || b.wantToReread) return 'want';
  return rs[rs.length - 1].status === 'putdown' ? 'putdown' : 'read';
}
const activeLoan = id => S.loans.find(l => l.bookId === id && !l.returnedDate) || null;
const activeLoans = () => S.loans.filter(l => !l.returnedDate && bookById(l.bookId));

function progressOf(b, r) {
  r = r || currentRead(b.id); if (!r) return null;
  if (r.format === 'audio') return b.audioLength && r.progressMinutes != null ? Math.min(1, r.progressMinutes / b.audioLength) : null;
  return b.pages && r.progressPage != null ? Math.min(1, r.progressPage / b.pages) : null;
}
const authorText = b => (b.authors || []).join(', ');
const lastName = a => { const p = String(a || '').trim().split(/\s+/); return (p[p.length - 1] || '') + ' ' + p.slice(0, -1).join(' '); };

/* ---------- duplicates ---------- */
const normTitle = t => String(t || '').toLowerCase().replace(/&/g, ' and ').split(/[:(]/)[0].normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/^(the|a|an)\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const normAuthor = a => String(a || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z ]/g, ' ').trim().split(/\s+/).pop() || '';
function findDuplicate(c, list = S.books, excludeId) {
  const keys = isbnKeys(c), t = normTitle(c.title), a = normAuthor((c.authors || [])[0]);
  for (const b of list) {
    if (b.id === excludeId) continue;
    if (keys.length && isbnKeys(b).some(k => keys.includes(k))) return b;
  }
  if (!t) return null;
  // Same title but different subtitles ("Mistborn: The Final Empire", "Mistborn: Secret History") are different books.
  const sub = normTitle(c.subtitle);
  return list.find(b => b.id !== excludeId && normTitle(b.title) === t && (!a || !b.authors.length || normAuthor(b.authors[0]) === a)
    && !(sub && b.subtitle && normTitle(b.subtitle) !== sub)) || null;
}

/* ---------- toast ---------- */
let toastTimer;
function toast(msg, ms = 2600) {
  const el = $('#toast'); if (!el) return;
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
