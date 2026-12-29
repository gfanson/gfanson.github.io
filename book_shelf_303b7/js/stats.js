// Stats from finished reads (dates come from each read's start and end), plus small hand-drawn SVG charts.
'use strict';

// A finished read counts toward the year and month of its end date.
function finishedReads(year) {
  return S.reads.filter(r => r.status === 'finished' && bookById(r.bookId) && (year == null || dYear(r.endDate) === year));
}
const readPages = r => r.format !== 'audio' ? (bookById(r.bookId).pages || 0) : 0;
const readMinutes_ = r => r.format === 'audio' ? (bookById(r.bookId).audioLength || 0) : 0;
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

function statYears() {
  const ys = new Set();
  for (const r of S.reads) { const y = dYear(r.endDate); if (y && (r.status === 'finished' || r.status === 'putdown')) ys.add(y); }
  return [...ys].sort((a, b) => b - a);
}
// Buckets: the 12 months of a year, or every year from the first to the last.
function buckets(year, reads) {
  if (year != null) return MONTHS.map((m, i) => ({key: i + 1, label: m, full: `${MONTHS_LONG[i]} ${year}`, reads: reads.filter(r => dMonth(r.endDate) === i + 1)}));
  const ys = reads.map(r => dYear(r.endDate)).filter(Boolean);
  if (!ys.length) return [];
  const out = [];
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) out.push({key: y, label: "'" + String(y).slice(2), full: String(y), reads: reads.filter(r => dYear(r.endDate) === y)});
  return out;
}
// Averages per month, using only the month each book was finished (start dates are often unknown).
// A past year counts all 12 months; this year counts the months so far; all time runs from the first
// finished month to now.
function monthlyAverages(year, fin) {
  const now = new Date(), dated = fin.filter(r => dMonth(r.endDate));
  let months;
  if (year != null) months = year < now.getFullYear() ? 12 : year === now.getFullYear() ? now.getMonth() + 1 : 0;
  else {
    const first = dated.map(r => dYear(r.endDate) * 12 + dMonth(r.endDate) - 1).sort((a, b) => a - b)[0];
    months = first == null ? 0 : now.getFullYear() * 12 + now.getMonth() - first + 1;
  }
  if (!months || !dated.length) return null;
  const byMonth = {};
  for (const r of dated) { const k = `${dYear(r.endDate)}-${pad(dMonth(r.endDate))}`; byMonth[k] = (byMonth[k] || 0) + 1; }
  const [bestKey, bestN] = Object.entries(byMonth).sort((a, b) => b[1] - a[1] || cmp(b[0], a[0]))[0];
  return {months, books: dated.length / months, pages: dated.reduce((s, r) => s + readPages(r), 0) / months,
    minutes: dated.reduce((s, r) => s + readMinutes_(r), 0) / months, undated: fin.length - dated.length,
    best: {label: `${MONTHS_LONG[+bestKey.slice(5) - 1]} ${bestKey.slice(0, 4)}`, n: bestN}};
}
function computeStats(year) {
  const fin = finishedReads(year), all = finishedReads(null);
  const fmt = {print: 0, ebook: 0, audio: 0}; fin.forEach(r => fmt[r.format] = (fmt[r.format] || 0) + 1);
  const genres = {};
  fin.forEach(r => bookById(r.bookId).genres.forEach(g => genres[g] = (genres[g] || 0) + 1));
  const rated = uniq(fin.map(r => r.bookId)).map(bookById).filter(b => b.rating)
    .sort((a, b) => b.rating - a.rating || cmp(finishedKey(b), finishedKey(a)));
  return {
    year, fin, books: fin.length, pages: fin.reduce((s, r) => s + readPages(r), 0), minutes: fin.reduce((s, r) => s + readMinutes_(r), 0),
    allBooks: all.length, allPages: all.reduce((s, r) => s + readPages(r), 0), allMinutes: all.reduce((s, r) => s + readMinutes_(r), 0),
    perMonth: monthlyAverages(year, fin),
    buckets: buckets(year, fin.filter(r => r.endDate)),
    fmt, genres: Object.entries(genres).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0])),
    top: rated.slice(0, 10),
    putDown: S.reads.filter(r => r.status === 'putdown' && bookById(r.bookId) && (year == null || dYear(r.endDate) === year)).length,
  };
}

/* ---------- charts ----------
   One-series bar chart: thin bars with rounded tops on a shared baseline, a recessive grid,
   the largest value labeled, and every bar readable on hover or tap (the caption updates). */
function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p; return 10 * p; }
function barChart(id, data, fmtV, unit, intOnly) {
  if (!data.length || data.every(d => !d.value)) return `<p class="muted small" style="margin:4px 0 0">Nothing to show yet.</p>`;
  const W = 340, H = 150, padL = 30, padB = 20, padT = 16, n = data.length;
  const max = niceMax(Math.max(...data.map(d => d.value))), step = (W - padL) / n, bw = Math.max(3, Math.min(22, step * 0.62));
  const y = v => padT + (H - padT - padB) * (1 - v / max);
  const ticks = [0, max / 2, max].filter(t => !intOnly || Number.isInteger(t));
  const every = Math.ceil(n / 12);
  const top = data.reduce((a, d, i) => d.value > data[a].value ? i : a, 0);
  let s = `<svg class="chart" id="${id}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(data.map(d => `${d.full}: ${fmtV(d.value)}`).join(', '))}">`;
  s += `<g class="grid">${ticks.map(t => `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}"/>`).join('')}</g>`;
  s += ticks.map(t => `<text x="${padL - 6}" y="${y(t) + 4}" text-anchor="end">${fmtV(t, true)}</text>`).join('');
  data.forEach((d, i) => {
    const cx = padL + step * i + step / 2, x = cx - bw / 2, top_ = y(d.value), h = H - padB - top_;
    if (d.value > 0) {
      const r = Math.min(4, bw / 2, h);
      s += `<path class="barp" d="M${x},${H - padB} V${top_ + r} Q${x},${top_} ${x + r},${top_} H${x + bw - r} Q${x + bw},${top_} ${x + bw},${top_ + r} V${H - padB} Z" fill="var(--bar)"/>`;
    }
    if (i % every === 0 || i === n - 1) s += `<text x="${cx}" y="${H - 5}" text-anchor="middle">${esc(d.label)}</text>`;
    if (i === top && d.value > 0) s += `<text class="val" x="${cx}" y="${top_ - 4}" text-anchor="middle">${fmtV(d.value)}</text>`;
    s += `<rect class="hit" data-i="${i}" x="${padL + step * i}" y="${padT - 10}" width="${step}" height="${H - padT + 10}" fill="transparent" data-tip="${esc(`${d.full}: ${fmtV(d.value)} ${unit}`)}"><title>${esc(`${d.full}: ${fmtV(d.value)} ${unit}`)}</title></rect>`;
  });
  return s + `</svg><p class="small muted chartcap" data-for="${id}" style="margin:2px 0 0;min-height:1.4em">Tap a bar to see its books.</p>`;
}
// The books behind a number: one row per finished read, newest first. Tapping a row opens the book.
async function statListSheet(title, reads, metric) {
  reads = reads.slice().sort((a, b) => cmp(b.endDate || '', a.endDate || ''));
  const meta = r => {
    const b = bookById(r.bookId);
    const amount = metric === 'pages' ? (readPages(r) ? `${fmtNum(readPages(r))} pages` : 'no page count')
      : metric === 'hours' ? (readMinutes_(r) ? fmtMinutes(readMinutes_(r)) : 'no length') : FORMATS[r.format] || 'Print';
    return [r.endDate && fmtDate(r.endDate), amount].filter(Boolean).join(' · ');
  };
  const total = metric === 'pages' ? `${fmtNum(reads.reduce((s, r) => s + readPages(r), 0))} pages`
    : metric === 'hours' ? `${Math.round(reads.reduce((s, r) => s + readMinutes_(r), 0) / 6) / 10} hours` : '';
  const r = await openSheet({title, label: title,
    body: `<p class="muted small" style="margin:0 0 4px">${plural(reads.length, 'book')}${total ? ` · ${total}` : ''}</p>
      <div class="statlist">${reads.length ? reads.map(r => { const b = bookById(r.bookId); return `<button type="button" class="res" data-v="${b.id}">${coverHTML(b, 'sm')}<span class="body"><b class="ltitle">${esc(b.title)}</b><span class="lsub">${esc(b.authors[0] || '')}</span><span class="lsub">${esc(meta(r))}</span></span></button>`; }).join('')
        : '<p class="muted small">No books here.</p>'}</div>`,
    buttons: [{label: 'Close', v: 'cancel', cls: 'sec'}]});
  if (r && bookById(r.action)) location.hash = '#/book/' + r.action;
}
function wireCharts(root) {
  const show = e => {
    const h = e.target.closest('rect.hit'); if (!h) return;
    const svg = h.closest('svg'), cap = root.querySelector(`.chartcap[data-for="${svg.id}"]`);
    if (cap) cap.textContent = h.dataset.tip;
    $$('path.barp', svg).forEach(p => p.style.opacity = '');
  };
  root.addEventListener('pointerover', show); root.addEventListener('click', show);
}
function hbars(list, max, kind) {
  max = max || Math.max(...list.map(x => x[1]), 1);
  return `<ul class="hbars">${list.map(([l, v]) => `<li>${kind ? `<button class="hbtn" data-list="${kind}" data-key="${esc(l)}" aria-label="${esc(l)}: ${v}, show books">` : ''}<span class="lbl">${esc(l)}</span><span class="trk"><i style="width:${Math.max(2, v / max * 100)}%"></i></span><span class="n">${v}</span>${kind ? '</button>' : ''}</li>`).join('')}</ul>`;
}
const FMT_COLORS = {print: 'var(--fmt-1)', ebook: 'var(--fmt-2)', audio: 'var(--fmt-3)'};
function formatSplit(fmt) {
  const total = Object.values(fmt).reduce((a, b) => a + b, 0);
  if (!total) return `<p class="muted small" style="margin:0">Nothing to show yet.</p>`;
  const keys = Object.keys(FORMATS).filter(k => fmt[k]);
  return `<div class="split" role="img" aria-label="${keys.map(k => `${FORMATS[k]} ${fmt[k]}`).join(', ')}">${keys.map(k => `<i style="flex:${fmt[k]};background:${FMT_COLORS[k]}" title="${FORMATS[k]}: ${fmt[k]}"></i>`).join('')}</div>
    <div class="legend">${Object.keys(FORMATS).map(k => `<button class="lgbtn" data-list="format" data-key="${k}"${fmt[k] ? '' : ' disabled'}><i style="background:${FMT_COLORS[k]}"></i>${FORMATS[k]} <b>${fmt[k] || 0}</b> <span class="muted">${Math.round((fmt[k] || 0) / total * 100)}%</span></button>`).join('')}</div>`;
}
