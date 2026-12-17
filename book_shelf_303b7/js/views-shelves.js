// Home screen: the shelves as a sunlit home library. A side table holds what you're reading; then one long
// walnut bookcase with a section per shelf, swiped sideways. Each section holds a spine per book (as many as
// fit) with a few plants and objects between them. Tapping a section opens that shelf's list.
'use strict';

const BAYS = [['want', 'Want to read'], ['read', 'Read'], ['putdown', 'Put down'], ['lent', 'Lent out']];
const BAY_ROWS = 5;
// Muted cloth and leather: navy, oxblood, tan, cream, sage, walnut, brick, slate, olive, deep teal.
const CLOTH = ['#2E3D55', '#6A2A2C', '#BFA37C', '#E0D4BA', '#5E7468', '#6B4A32', '#8A3F33', '#4A5563', '#6F6A3E', '#2F4F52'];
function seeded(s) { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; }

function shelfBooks(k) {
  if (k === 'lent') return activeLoans().map(l => bookById(l.bookId)).filter(Boolean);
  return S.books.filter(b => shelfOf(b) === k).sort((a, b) => b.createdAt - a.createdAt);
}
// A plain spine with faint gold tooling: bands near the top and foot, sometimes a darker label patch.
function spine(b) {
  const r = seeded(b.id), bg = CLOTH[Math.floor(r() * CLOTH.length)];
  const w = Math.round(10 + r() * 7 + Math.min(5, (b.pages || 300) / 200)), h = Math.round(80 + r() * 15);
  const style = r() < 0.4 ? 'lbl' : r() < 0.7 ? 'bands' : 'plain';
  return {w: w + 1, html: `<span class="sp ${style}" style="--w:${w}px;--h:${h}%;--c:${bg}" title="${esc(b.title)}"></span>`};
}
// Things that sit on the shelves between the books. Widths are in pixels.
const DECOR = {
  plant: [38, `<span class="dc plant" aria-hidden="true"><i class="leaves"></i><i class="pot"></i></span>`],
  vase: [26, `<span class="dc vase" aria-hidden="true"><i></i></span>`],
  bowl: [34, `<span class="dc bowl" aria-hidden="true"><i></i></span>`],
  frame: [34, `<span class="dc frame" aria-hidden="true"><i></i></span>`],
  globe: [32, `<span class="dc globe" aria-hidden="true"><i></i></span>`],
  basket: [86, `<span class="dc basket" aria-hidden="true"><i></i></span>`],        // wide, low woven box
  tote: [52, `<span class="dc tote" aria-hidden="true"><i></i></span>`],            // tall round basket with a handle
  crate: [64, `<span class="dc crate" aria-hidden="true"><i></i></span>`],          // small wooden box
  pile: [84, null],                                                                 // real books lying flat, built below
};
// Where the objects go in each section: [row, 'start'|'mid'|'end', item]. Sparse shelves get a little more.
const LAYOUT = {
  want: [[1, 'start', 'pile'], [2, 'end', 'plant'], [4, 'start', 'vase'], [5, 'end', 'tote']],
  read: [[1, 'end', 'pile'], [2, 'start', 'vase'], [3, 'mid', 'frame'], [4, 'end', 'globe'], [5, 'start', 'basket']],
  putdown: [[1, 'start', 'pile'], [1, 'end', 'bowl'], [3, 'end', 'plant'], [5, 'start', 'crate']],
  lent: [[2, 'start', 'vase'], [3, 'end', 'plant'], [5, 'start', 'tote']],
};
// A few of the shelf's own books lying flat in a stack, biggest at the bottom.
function pileHTML(books) {
  const flats = books.map(b => {
    const r = seeded(b.id), c = CLOTH[Math.floor(r() * CLOTH.length)];
    return {w: Math.round(64 + r() * 16), h: Math.round(9 + r() * 4 + Math.min(4, (b.pages || 300) / 200)), c, t: b.title};
  }).sort((x, y) => x.w - y.w);
  return `<span class="dc pile">${flats.map((f, i) => `<i style="--c:${f.c};width:${f.w}px;height:${f.h}px;margin-left:${(i % 2 ? 1 : -1) * 3}px" title="${esc(f.t)}"></i>`).join('')}</span>`;
}
function bayHTML([k, label], innerW) {
  const books = shelfBooks(k), rows = [];
  let i = 0;
  for (let row = 1; row <= BAY_ROWS; row++) {
    const html = {start: [], mid: [], end: []};
    let room = innerW;
    for (const [, where, item] of (LAYOUT[k] || []).filter(d => d[0] === row)) {
      if (item === 'pile') {
        const n = Math.min(4, books.length - i - 2);   // only when there are books to spare
        if (n < 2) continue;
        html[where].push(pileHTML(books.slice(i, i + n))); i += n;
      } else html[where].push(DECOR[item][1]);
      room -= DECOR[item][0] + 6;
    }
    const spines = [];
    while (i < books.length) { const s = spine(books[i]); if (s.w > room) break; spines.push(s.html); room -= s.w; i++; }
    // An object "in the middle" sits between two runs of books.
    const half = Math.ceil(spines.length / 2);
    const run = html.mid.length && spines.length
      ? `<span class="run">${spines.slice(0, half).join('')}</span>${html.mid.join('')}<span class="run">${spines.slice(half).join('')}</span>`
      : `<span class="run">${spines.join('')}</span>${html.mid.join('')}`;
    rows.push(`<div class="shelf">${html.start.join('')}${run}<span class="gap"></span>${html.end.join('')}</div>`);
  }
  return `<a class="bay" href="#/" data-case="${k}" aria-label="${esc(label)}: ${plural(books.length, 'book')}">
    <span class="plate"><b>${esc(label)}</b> · ${books.length.toLocaleString()}</span>
    <div class="bay-in">${rows.join('')}</div></a>`;
}
// The first spot in the room: a small side table with the books you're reading, stacked.
function readingSpotHTML() {
  const all = shelfBooks('reading'), books = all.slice(0, 6);
  const stack = books.map((b, i) => {
    const r = seeded(b.id), c = CLOTH[Math.floor(r() * CLOTH.length)];
    // Lying flat but turned a little on the table, so part of the spine and the page edges both show.
    // All turned the same way, each by a slightly different amount.
    const w = Math.round(64 + r() * 10), h = Math.round(11 + Math.min(6, (b.pages || 300) / 140)), dx = Math.round((r() - 0.5) * 8);
    const sp = Math.round(30 + r() * 10) + (i === books.length - 1 && i > 0 ? 10 : 0), side = 'l';   // the top book is turned a little more
    return `<i class="flat ${side}" style="--c:${c};--sp:${sp}%;width:${w}px;height:${h}px;margin-left:${dx}px" title="${esc(b.title)}"></i>`;
  }).reverse().join('');
  return `<div class="spot" data-spot="reading">
    <div class="print" aria-hidden="true"><i></i></div>
    <span class="plate"><b>Reading</b> · ${all.length}</span>
    <div class="scene">
      <span class="chair" aria-hidden="true"><i class="feet"></i><i class="cback"></i><i class="skirt"></i><i class="seat"></i><i class="arm l"></i><i class="arm r"></i></span>
      <div class="table">
        <div class="ontop">${books.length ? `<a class="tpile" href="#/" data-case="reading" aria-label="Reading: ${plural(all.length, 'book')}">${stack}</a>` : '<span class="idle">Nothing on the go</span>'}
          <button type="button" class="lamp" data-lamp aria-label="Lamp: switch between light and dark"><i class="beam"></i><i class="shade"></i><i class="chain"></i><i class="stem"></i><i class="base"></i></button></div>
        <a class="tabletop" href="#/" data-case="reading" aria-label="Reading: ${plural(all.length, 'book')}"></a>
        <i class="legs" aria-hidden="true"></i></div></div>
  </div>`;
}
function roomHTML(bayW) {
  const innerW = bayW - 18;
  return `<div class="room" style="--bay-w:${bayW}px">
      <div class="aisle">
        ${readingSpotHTML()}
        <div class="case">
          <i class="crown" aria-hidden="true"></i>
          <div class="bays">${BAYS.map(b => bayHTML(b, innerW)).join('<i class="stile" aria-hidden="true"></i>')}</div>
          <i class="plinth" aria-hidden="true"></i>
        </div>
        <span class="tree" aria-hidden="true"><i class="crownleaves"></i><i class="trunk"></i><i class="tpot"></i></span>
      </div>
      <div class="dots">${['Reading', ...BAYS.map(b => b[1])].map((l, i) => `<button aria-label="${esc(l)}" data-dot="${i}"></button>`).join('')}</div>
    </div>`;
}
const roomStops = aisle => [$('.spot', aisle), ...$$('.bay', aisle)];
function centerStop(aisle, i, smooth) {
  const c = roomStops(aisle)[i]; if (!c) return;
  const left = c.getBoundingClientRect().left - aisle.getBoundingClientRect().left + aisle.scrollLeft;
  aisle.scrollTo({left: left - (aisle.clientWidth - c.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'instant'});
}
const stopIndex = shelf => shelf === 'reading' ? 0 : Math.max(0, BAYS.findIndex(b => b[0] === shelf) + 1);
let roomStop = 0;   // which spot the room was last showing, so closing a list returns there

// The main page: the room, swiped sideways. Tapping a section opens its list over the room.
function viewShelves() {
  setTop('', 'Library', `<a class="tb" href="#/" data-allbooks>All books</a>`);
  $('#top [data-allbooks]').addEventListener('click', () => { S.settings.shelf = 'all'; L.limit = PAGE; saveSettings(); });
  const bayW = Math.min(270, Math.round(window.innerWidth * 0.7));
  appEl().innerHTML = roomHTML(bayW);
  const room = $('.room', appEl()), tabs = $('.tabs');
  room.style.height = Math.max(500, window.innerHeight - $('#top').offsetHeight - (tabs ? tabs.offsetHeight : 0)) + 'px';
  const aisle = $('.aisle', room), dots = $$('.dots button', room);
  const mark = () => {
    const mid = aisle.getBoundingClientRect().left + aisle.clientWidth / 2;
    let best = 0, bd = Infinity;
    roomStops(aisle).forEach((c, i) => { const r = c.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - mid); if (d < bd) { bd = d; best = i; } });
    dots.forEach((d, i) => d.classList.toggle('on', i === best));
    roomStop = best;
  };
  aisle.addEventListener('scroll', () => requestAnimationFrame(mark), {passive: true});
  dots.forEach((d, i) => d.addEventListener('click', () => centerStop(aisle, i, true)));
  aisle.addEventListener('click', e => {
    // The lamp is a light switch: tap it to change between light and dark.
    if (e.target.closest('[data-lamp]')) { e.preventDefault(); toggleTheme(); return; }
    const c = e.target.closest('[data-case]'); if (!c) return;
    S.settings.shelf = c.dataset.case; L.limit = PAGE; saveSettings();
  });
  centerStop(aisle, roomStop, false); mark();
}
// Behind an open list: the same room, dimmed, turned to the section that was opened. Tapping it closes the list.
function drawRoomBackdrop(show) {
  let bg = $('#roomBack');
  if (!show) { if (bg) bg.hidden = true; return; }
  if (!bg) {
    bg = document.createElement('div'); bg.id = 'roomBack'; bg.setAttribute('aria-hidden', 'true');
    bg.addEventListener('click', () => { location.hash = '#/shelves'; });
    document.body.prepend(bg);
  }
  bg.hidden = false;
  bg.innerHTML = roomHTML(Math.min(270, Math.round(window.innerWidth * 0.7)));
  $('.room', bg).style.height = window.innerHeight + 'px';
  const shelf = S.settings.shelf, i = shelf === 'all' ? roomStop : stopIndex(shelf);
  centerStop($('.aisle', bg), i, false);
  if (shelf !== 'all') roomStop = i;
}
