// Online lookup (Open Library first, Google Books as a fallback), cover downloads,
// and a small background queue that fetches missing covers and genres.
'use strict';

class OfflineError extends Error {}
async function getJSON(url, ms = 12000) {
  if (!navigator.onLine) throw new OfflineError('offline');
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, {signal: ctl.signal});
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally { clearTimeout(t); }
}

/* ---------- genres ----------
   Open Library subjects and Google categories are messy, so map them onto a short list. */
const GENRE_RULES = [
  ['Science fiction', /science[ -]?fiction|sci-?fi|space opera|cyberpunk/],
  ['Fantasy', /fantasy|magic|dragons|wizards/],
  ['Mystery', /mystery|detective|whodunit/],
  ['Thriller', /thriller|espionage|spy stories/],
  ['Crime', /\bcrime\b|crime fiction|police procedural/],
  ['Horror', /horror|ghost stories|supernatural fiction|vampires|zombies/],
  ['Romance', /romance|love stories/],
  ['Historical fiction', /historical fiction|fiction,? historical/],
  ['Literary fiction', /literary fiction|fiction,? literary|psychological fiction|domestic fiction/],
  ['Dystopian', /dystopia/],
  ['Young adult', /young adult|juvenile fiction|teen/],
  ['Children’s', /^juvenile literature|children'?s (books|stories|fiction|literature)|picture books/],
  ['Graphic novels', /graphic novels?|comic books?|comics|manga/],
  ['Short stories', /short stories/],
  ['Poetry', /poetry|poems/],
  ['Classics', /\bclassics?\b|classic literature/],
  ['Humor', /humou?r|comedy|satire/],
  ['Biography', /biography|autobiography/],
  ['Memoir', /memoir/],
  ['History', /^history|history,|\bhistory$|world war|civil war|ancient/],
  ['Science', /^science(?! fiction)|physics|biology|astronomy|chemistry|evolution|natural history|mathematics/],
  ['Nature', /nature|ecology|environment|climate/],
  ['Psychology', /psychology/],
  ['Philosophy', /philosophy/],
  ['Religion', /religion|spirituality|theology|christian|buddhis/],
  ['Politics', /politic|government|social science|sociology/],
  ['Business', /business|economics|management|finance/],
  ['Self-help', /self-help|self help|personal development|self-actualization/],
  ['True crime', /true crime/],
  ['Essays', /essays/],
  ['Travel', /travel/],
  ['Cooking', /cooking|cookbook|food/],
  ['Art', /^art\b|art history|photography|design/],
  ['Music', /music/],
  ['Adventure', /adventure/],
  ['Nonfiction', /nonfiction|non-fiction/],
];
function genresFrom(subjects) {
  // Subjects come roughly most-common first, so earlier ones win. One genre per subject.
  const out = [];
  for (const s of (subjects || []).slice(0, 40)) {
    const l = String(s).toLowerCase();
    const hit = GENRE_RULES.find(([, re]) => re.test(l));
    if (hit && !out.includes(hit[0])) out.push(hit[0]);
  }
  // A specific genre beats the generic "Nonfiction".
  return (out.length > 1 ? out.filter(g => g !== 'Nonfiction') : out).slice(0, 3);
}

/* ---------- Open Library ---------- */
const OL = 'https://openlibrary.org';
const olCover = id => id ? `https://covers.openlibrary.org/b/id/${id}-M.jpg?default=false` : '';
const OL_FIELDS = 'key,title,subtitle,author_name,first_publish_year,number_of_pages_median,cover_i,publisher,subject,edition_count,isbn';

function fromOLDoc(d, isbn) {
  const isbns = (d.isbn || []).map(cleanIsbn);
  const want = cleanIsbn(isbn);
  const hit = want && isbns.find(x => x === want || isbn10to13(x) === want || isbn10to13(want) === x);
  return {
    lookupSource: 'Open Library', title: d.title || '', subtitle: d.subtitle || '', authors: d.author_name || [],
    publishedYear: d.first_publish_year || null, pages: d.number_of_pages_median || null,
    isbn13: hit ? (hit.length === 13 ? hit : isbn10to13(hit)) : '', isbn10: hit && hit.length === 10 ? hit : '',
    coverUrl: olCover(d.cover_i), publisher: (d.publisher || [])[0] || '', genres: genresFrom(d.subject),
    openLibraryKey: d.key || '', editionCount: d.edition_count || 0
  };
}
async function searchOpenLibrary(q, author) {
  const p = new URLSearchParams({fields: OL_FIELDS, limit: '20'});
  if (looksLikeIsbn(q)) p.set('isbn', cleanIsbn(q));
  else if (author) { if (q) p.set('title', q); p.set('author', author); }
  else p.set('q', q);
  const j = await getJSON(`${OL}/search.json?${p}`);
  return (j.docs || []).map(d => fromOLDoc(d, looksLikeIsbn(q) ? q : ''));
}
// Editions of a work, for picking the right ISBN and page count.
async function olEditions(workKey) {
  const j = await getJSON(`${OL}${workKey}/editions.json?limit=60`);
  return (j.entries || []).map(e => ({
    title: e.title || '', isbn13: cleanIsbn((e.isbn_13 || [])[0]), isbn10: cleanIsbn((e.isbn_10 || [])[0]),
    pages: e.number_of_pages || null, publisher: (e.publishers || [])[0] || '', publishedYear: dYear(String(e.publish_date || '').match(/\d{4}/)?.[0] || ''),
    format: e.physical_format || '', coverUrl: e.covers && e.covers[0] > 0 ? olCover(e.covers[0]) : '', language: ((e.languages || [])[0]?.key || '').split('/').pop()
  })).filter(e => e.isbn13 || e.isbn10 || e.pages);
}
async function olWork(workKey) {
  const j = await getJSON(`${OL}${workKey}.json`);
  const d = j.description;
  // Open Library descriptions use Markdown and sometimes end with a "----" list of sources.
  const text = (typeof d === 'string' ? d : (d && d.value) || '').split(/\r?\n-{3,}/)[0]
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\[\d+\]:\s*\S+/g, '').replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, '$1').trim();
  return {description: text, genres: genresFrom(j.subjects)};
}

/* ---------- Google Books ---------- */
function fromGoogle(v) {
  const i = v.volumeInfo || {}, ids = i.industryIdentifiers || [];
  const id = t => (ids.find(x => x.type === t) || {}).identifier || '';
  let cover = (i.imageLinks && (i.imageLinks.thumbnail || i.imageLinks.smallThumbnail)) || '';
  cover = cover.replace(/^http:/, 'https:').replace('&edge=curl', '');
  return {
    lookupSource: 'Google Books', title: i.title || '', subtitle: i.subtitle || '', authors: i.authors || [],
    publishedYear: dYear(i.publishedDate || ''), pages: i.pageCount || null, isbn13: id('ISBN_13'), isbn10: id('ISBN_10'),
    coverUrl: cover, publisher: i.publisher || '', genres: genresFrom(i.categories), description: (i.description || '').replace(/<[^>]+>/g, ''),
    googleBooksId: v.id || ''
  };
}
async function searchGoogle(q, author) {
  let query;
  if (looksLikeIsbn(q)) query = 'isbn:' + cleanIsbn(q);
  else query = [q && (author ? `intitle:${q}` : q), author && `inauthor:${author}`].filter(Boolean).join(' ');
  const j = await getJSON(`https://www.googleapis.com/books/v1/volumes?${new URLSearchParams({q: query, maxResults: '20', printType: 'books'})}`);
  return (j.items || []).map(fromGoogle);
}

// Search Open Library; fall back to Google Books when it fails or finds nothing.
async function lookupBooks(q, author) {
  q = (q || '').trim(); author = (author || '').trim();
  let results = [], olFailed = false;
  try { results = await searchOpenLibrary(q, author); } catch (e) { if (e instanceof OfflineError) throw e; olFailed = true; }
  if (!results.length) {
    try { results = await searchGoogle(q, author); } catch (e) { if (e instanceof OfflineError || olFailed) throw e; }
  }
  return results;
}

/* ---------- covers ---------- */
// Download a cover and shrink it to about 300 px tall. Returns null if the image can't be read
// (network error, or the server doesn't allow it: CORS).
async function fetchCover(url) {
  if (!url || !navigator.onLine) return null;
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
    const res = await fetch(url, {mode: 'cors', signal: ctl.signal}); clearTimeout(t);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!/^image\//.test(blob.type) || blob.size < 200) return null;
    return await shrinkImage(blob, 300);
  } catch (e) { return null; }
}
function shrinkImage(blob, maxH = 300) {
  return new Promise((res) => {
    const u = URL.createObjectURL(blob), img = new Image();
    img.onload = () => {
      const w = img.naturalWidth, h = img.naturalHeight;
      if (w < 4 || h < 4) { URL.revokeObjectURL(u); return res(null); }
      const s = Math.min(1, maxH / h), c = document.createElement('canvas');
      c.width = Math.round(w * s); c.height = Math.round(h * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(u);
      c.toBlob(b => res(b), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(u); res(null); };
    img.src = u;
  });
}
// Try to store a book's cover; on failure keep the URL so it can be retried later.
async function cacheCover(book) {
  if (!book.coverUrl || book.coverStored) return false;
  const blob = await fetchCover(book.coverUrl);
  if (blob) { await setCover(book, blob); return true; }
  book.coverFailed = (book.coverFailed || 0) + 1; await saveBook(book);
  return false;
}

/* ---------- background jobs ----------
   One queue, one book at a time, gently paced so Open Library isn't hammered. */
const Jobs = {queue: [], running: false, done: 0, total: 0, label: ''};
function queueJobs(bookIds, kind) {
  for (const id of bookIds) if (!Jobs.queue.some(j => j.id === id && j.kind === kind)) Jobs.queue.push({id, kind});
  Jobs.total = Jobs.done + Jobs.queue.length;
  runJobs();
}
async function runJobs() {
  if (Jobs.running) return;
  Jobs.running = true; drawJobs();
  while (Jobs.queue.length) {
    if (!navigator.onLine) break;
    const job = Jobs.queue.shift(), b = bookById(job.id);
    if (b) { try { await (job.kind === 'enrich' ? enrichBook(b) : cacheCover(b)); } catch (e) { console.warn(e); } }
    Jobs.done++; drawJobs();
    if (b && b.coverStored) refreshCoverEls(b.id);
    await sleep(job.kind === 'enrich' ? 900 : 250);
  }
  Jobs.running = false;
  if (!Jobs.queue.length) { Jobs.done = 0; Jobs.total = 0; }
  drawJobs();
}
// For imported books: find a cover and genres on Open Library by ISBN, then by title and author.
/* ---------- audiobook lengths ----------
   Libby's catalog (OverDrive "thunder" API) is public and allows calls from any site. It's unofficial, so a failure
   just leaves the length blank. Searches the libraries in the user's Libby history, ISBN first, then title and author. */
const LIBBY_LIBRARIES = ['bpl', 'wplc', 'gatech', 'minuteman'];
const hmsToMinutes = s => { const p = String(s || '').split(':').map(Number); return p.length === 3 && p.every(n => !isNaN(n)) ? Math.round(p[0] * 60 + p[1] + p[2] / 60) : null; };
async function libbyAudio(b) {
  const isbns = isbnKeys(b), queries = [...isbns, `${b.title} ${b.subtitle || ''} ${b.authors[0] || ''}`.replace(/\s+/g, ' ').trim()];
  const ts = [b.title, b.subtitle].filter(Boolean).map(normTitle), a = normAuthor(b.authors[0]);
  for (const q of queries) for (const lib of LIBBY_LIBRARIES) {
    let d;
    try { d = await getJSON(`https://thunder.api.overdrive.com/v2/libraries/${lib}/media?query=${encodeURIComponent(q)}&format=audiobook-overdrive,audiobook-mp3&perPage=10`); }
    catch (e) { if (e instanceof OfflineError) throw e; continue; }
    for (const it of (d && d.items) || []) {
      if (!it.type || it.type.id !== 'audiobook') continue;
      const byIsbn = isbns.length && it.formats.some(f => (f.identifiers || []).some(i => isbns.includes(cleanIsbn(i.value))));
      if (!byIsbn && !(ts.includes(normTitle(it.title)) && (!a || normAuthor(it.firstCreatorName) === a))) continue;
      const f = it.formats.find(f => f.duration) || {}, minutes = hmsToMinutes(f.duration);
      if (!minutes) continue;
      const narr = (it.creators || []).filter(c => /narrator/i.test(c.role)).map(c => c.name);
      return {minutes, narrator: narr.join(', ')};
    }
  }
  return null;
}
// A cover from Libby's catalog, for books Open Library and Google Books have no cover for.
async function libbyCover(b) {
  const isbns = isbnKeys(b), ts = [b.title, b.subtitle].filter(Boolean).map(normTitle), a = normAuthor(b.authors[0]);
  const queries = [...isbns, `${b.title} ${b.authors[0] || ''}`.trim()];
  for (const q of queries) for (const lib of LIBBY_LIBRARIES) {
    let d;
    try { d = await getJSON(`https://thunder.api.overdrive.com/v2/libraries/${lib}/media?query=${encodeURIComponent(q)}&perPage=10`); }
    catch (e) { if (e instanceof OfflineError) throw e; continue; }
    for (const it of (d && d.items) || []) {
      const byIsbn = isbns.length && (it.formats || []).some(f => (f.identifiers || []).some(i => isbns.includes(cleanIsbn(i.value))));
      if (!byIsbn && !(ts.includes(normTitle(it.title)) && (!a || normAuthor(it.firstCreatorName) === a))) continue;
      const c = it.covers && (it.covers.cover300Wide || it.covers.cover510Wide || it.covers.cover150Wide);
      if (c && c.href && !c.isPlaceholderImage) return c.href;
    }
  }
  return '';
}
// Every cover we can find for a book, for the cover picker: each Libby edition (newest first, labeled with
// year, format and publisher), then Google Books, then Open Library.
async function coverCandidates(b) {
  const out = [], seen = new Set();
  // The same image can come from several libraries (img1/img2/img3 hosts), so compare by the image's own id.
  const key = url => (url.match(/\{[0-9A-F-]+\}/i) || [url.replace(/^https?:\/\/[^/]+/, '')])[0].toUpperCase();
  const add = (url, label, year) => { if (url && !seen.has(key(url))) { seen.add(key(url)); out.push({url, label, year: year || 0}); } };
  const ts = [b.title, b.subtitle].filter(Boolean).map(normTitle), a = normAuthor(b.authors[0]), isbns = isbnKeys(b);
  const sameBook = (title, author) => ts.includes(normTitle(title)) && (!a || !author || normAuthor(author) === a);
  // Libby
  const libby = [];
  for (const q of [`${b.title} ${b.authors[0] || ''}`.trim(), ...isbns]) for (const lib of LIBBY_LIBRARIES) {
    let d; try { d = await getJSON(`https://thunder.api.overdrive.com/v2/libraries/${lib}/media?query=${encodeURIComponent(q)}&perPage=24`); }
    catch (e) { if (e instanceof OfflineError) throw e; continue; }
    for (const it of (d && d.items) || []) {
      const byIsbn = isbns.length && (it.formats || []).some(f => (f.identifiers || []).some(i => isbns.includes(cleanIsbn(i.value))));
      if (!byIsbn && !sameBook(it.title, it.firstCreatorName)) continue;
      const c = it.covers && (it.covers.cover300Wide || it.covers.cover510Wide || it.covers.cover150Wide);
      if (!c || !c.href || c.isPlaceholderImage) continue;
      const year = int(String(it.publishDate || '').slice(0, 4));
      libby.push({url: c.href, year, label: [year, it.type && it.type.id === 'audiobook' ? 'Audiobook' : 'Ebook', it.publisher && it.publisher.name].filter(Boolean).join(' · ')});
    }
    if (libby.length >= 12) break;
  }
  libby.sort((x, y) => y.year - x.year).forEach(c => add(c.url, c.label, c.year));
  // Google Books
  try {
    for (const g of (await searchGoogle(b.title, b.authors[0] || '')).filter(g => g.coverUrl && sameBook(g.title, g.authors && g.authors[0])).slice(0, 6))
      add(g.coverUrl.replace('zoom=1', 'zoom=2'), ['Google Books', g.publishedYear].filter(Boolean).join(' · '), g.publishedYear);
  } catch (e) { if (e instanceof OfflineError) throw e; }
  // Open Library
  try {
    const hits = isbns.length ? await searchOpenLibrary(isbns[0]) : [];
    const more = await searchOpenLibrary(b.title.split(':')[0], b.authors[0] || '');
    for (const h of [...hits, ...more].filter(h => h.coverUrl && sameBook(h.title, h.authors && h.authors[0])).slice(0, 6))
      add(h.coverUrl, ['Open Library', h.publishedYear].filter(Boolean).join(' · '), h.publishedYear);
  } catch (e) { if (e instanceof OfflineError) throw e; }
  return out;
}
// Books the app should look up on its own (once): no cover or genres yet, or an audiobook with no length.
const isOpenLibraryCover = b => /openlibrary\.org/.test(b.coverUrl || '');
const needsCoverCheck = b => !b.coverChecked && !b.coverChosen && isOpenLibraryCover(b);
const needsAutoLookup = b => (!b.lookedUp && (!b.genres.length || (!b.coverStored && !b.coverUrl))) || needsAudioLength(b) || needsCoverCheck(b);
const needsLookup = b => !b.genres.length || (!b.coverStored && !b.coverUrl) || needsAudioLength(b);
const needsAudioLength = b => !b.audioLength && !b.audioLookedUp && readsOf(b.id).some(r => r.format === 'audio');

async function enrichBook(b) {
  const needCover = !b.coverStored && !b.coverUrl, needGenres = !b.genres.length;
  if (needCover || needGenres || !b.openLibraryKey) {
    let hits = [];
    const isbn = b.isbn13 || b.isbn10;
    try {
      if (isbn) hits = await searchOpenLibrary(isbn);
      if (!hits.length && b.title) hits = await searchOpenLibrary(b.title.split(':')[0], (b.authors[0] || ''));
    } catch (e) { if (e instanceof OfflineError) throw e; }
    const h = hits.find(x => normTitle(x.title) === normTitle(b.title)) || (isbn ? hits[0] : null);
    if (h) {
      if (needGenres && h.genres.length) b.genres = h.genres;
      if (!b.openLibraryKey) b.openLibraryKey = h.openLibraryKey;
      if (!b.pages && h.pages) b.pages = h.pages;
      if (!b.publishedYear && h.publishedYear) b.publishedYear = h.publishedYear;
    }
    // Covers: publisher artwork first (Libby, then Google Books); Open Library last, since some of its
    // covers are readers' photos of their own copies.
    if (needCover && !b.coverUrl) {
      try {
        b.coverUrl = await libbyCover(b);
        if (!b.coverUrl && isbn) { const g = (await searchGoogle(isbn)).find(x => x.coverUrl); if (g) b.coverUrl = g.coverUrl; }
      } catch (e) { if (e instanceof OfflineError) throw e; }
      if (!b.coverUrl && h && h.coverUrl) b.coverUrl = h.coverUrl;
    }
    b.coverChecked = true;
    b.lookedUp = true;   // tried once; Settings can ask again
    await saveBook(b);
  }
  if (needsAudioLength(b)) {
    const hit = await libbyAudio(b);
    b = bookById(b.id) || b;
    if (hit) { b.audioLength = hit.minutes; if (!b.narrator && hit.narrator) b.narrator = hit.narrator; }
    else b.audioLookedUp = true;   // not found: don't search again on every launch
    await saveBook(b);
  }
  if (needsCoverCheck(b)) {
    const url = await libbyCover(b);
    b = bookById(b.id) || b;
    if (url) { b.coverUrl = url; b.coverStored = false; b.coverFailed = 0; }
    b.coverChecked = true;
    await saveBook(b);
  }
  if (!b.coverStored && b.coverUrl) await cacheCover(b);
}
// On launch, quietly retry covers that couldn't be saved before.
function retryMissingCovers(all) {
  const ids = S.books.filter(b => b.coverUrl && !b.coverStored && (all || (b.coverFailed || 0) < 4)).map(b => b.id);
  if (ids.length) queueJobs(ids, 'cover');
  return ids.length;
}
