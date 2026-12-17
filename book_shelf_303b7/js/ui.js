// Shared UI pieces: top bar, covers, in-app dialogs (sheets), form helpers.
'use strict';

const appEl = () => $('#app');
// Appearance: 'auto' follows the phone; 'light' or 'dark' overrides it. Kept on this device only.
function getTheme() { try { return localStorage.getItem('books-theme') || 'auto'; } catch (e) { return 'auto'; } }
const isDark = () => document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
function toggleTheme() { setTheme(isDark() ? 'light' : 'dark'); }
function setTheme(t) {
  try { t === 'auto' ? localStorage.removeItem('books-theme') : localStorage.setItem('books-theme', t); } catch (e) {}
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  for (const m of $$('meta[name="theme-color"]')) {
    const own = /dark/.test(m.media) ? '#1B1113' : '#F5EEE2';
    m.content = t === 'auto' ? own : (t === 'dark' ? '#1B1113' : '#F5EEE2');
  }
}
const BACK = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const ICON = {
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="4" width="6.5" height="7" rx="1"/><rect x="13.5" y="4" width="6.5" height="7" rx="1"/><rect x="4" y="14" width="6.5" height="7" rx="1"/><rect x="13.5" y="14" width="6.5" height="7" rx="1"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="4" y="5" width="4" height="5" rx="1"/><rect x="4" y="14" width="4" height="5" rx="1"/><path d="M11 7h9M11 16h9"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
};
function setTop(left, title, right) {
  $('#top').innerHTML = `${left || '<span style="width:6px"></span>'}<h1>${esc(title || '')}</h1>${right || ''}`;
  document.title = title ? `${title} · Books` : 'Books';
}
const backBtn = (href, label = 'Back') => `<a class="tb" href="${href}" data-back aria-label="${esc(label)}">${BACK}${esc(label)}</a>`;

/* ---------- covers ---------- */
function hashHue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) % 360; }
function coverHTML(b, cls = '') {
  if (!b) return `<div class="cov ${cls}"></div>`;
  const hue = hashHue(b.title + b.authors[0]);
  const ph = `<div class="ph" style="background:hsl(${(345 + hue % 50) % 360} 38% 27%)" aria-hidden="true"><b>${esc(b.title)}</b><i>${esc(b.authors[0] || '')}</i></div>`;
  let img = '';
  if (b.coverStored) {
    const u = coverURLs.get(b.id);
    img = u ? `<img alt="" src="${u}">` : `<img alt="" data-cid="${b.id}" hidden>`;
  } else if (b.coverUrl && navigator.onLine) img = `<img alt="" src="${esc(b.coverUrl)}" loading="lazy" onerror="this.remove()">`;
  return `<div class="cov ${cls}" data-book="${b.id}">${ph}${img}</div>`;
}
function hydrateCovers(root = document) {
  for (const img of $$('img[data-cid]', root)) {
    const id = img.dataset.cid; img.removeAttribute('data-cid');
    coverURL(id).then(u => { if (u) { img.src = u; img.hidden = false; } else img.remove(); });
  }
}
function refreshCoverEls(id) {
  const b = bookById(id); if (!b) return;
  for (const el of $$(`.cov[data-book="${id}"]`)) {
    const cls = [...el.classList].filter(c => c !== 'cov').join(' ');
    el.outerHTML = coverHTML(b, cls);
  }
  hydrateCovers();
}
const starsText = n => n ? '★'.repeat(n) + '<span style="opacity:.3">' + '★'.repeat(5 - n) + '</span>' : '';

/* ---------- sheets (in-app dialogs) ----------
   openSheet resolves with {action, el} when a button with data-v is tapped, or null when dismissed. */
function openSheet({title = '', body = '', buttons = [], onOpen, validate, label}) {
  return new Promise(resolve => {
    const back = document.createElement('div');
    back.className = 'back';
    back.innerHTML = `<form class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label || title)}" novalidate>
      ${title ? `<h2>${esc(title)}</h2>` : ''}${body}
      ${buttons.length ? `<div class="row">${buttons.map(b => `<button type="${b.submit ? 'submit' : 'button'}" class="btn ${b.cls || ''}" data-v="${esc(b.v)}"${b.focus ? ' autofocus' : ''}>${esc(b.label)}</button>`).join('')}</div>` : ''}
    </form>`;
    const prevFocus = document.activeElement;
    document.body.appendChild(back);
    document.body.style.overflow = 'hidden';
    // The page behind can't be tapped or focused while a sheet is open.
    const behind = ['#top', '#app', '.tabs'].map(s => $(s)).filter(Boolean);
    const wasInert = behind.map(el => el.inert);
    behind.forEach(el => el.inert = true);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    const form = back.firstElementChild;
    // iPhone's keyboard covers the bottom of the screen without resizing the page, so keep the dialog
    // inside the part that's still visible, and bring the field you're typing in into view.
    const vv = window.visualViewport;
    const fit = () => { if (!vv) return; back.style.bottom = 'auto'; back.style.top = vv.offsetTop + 'px'; back.style.height = vv.height + 'px'; };
    if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit(); }
    form.addEventListener('focusin', e => { if (e.target.matches('input,textarea,select')) setTimeout(() => e.target.scrollIntoView({block: 'nearest'}), 350); });
    const done = v => {
      if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); }
      back.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', onKey);
      behind.forEach((el, i) => el.inert = wasInert[i]);
      if (prevFocus && prevFocus.focus) try { prevFocus.focus({preventScroll: true}); } catch (e) {}
      resolve(v);
    };
    const act = v => {
      if (v == null || v === 'cancel') return done(null);
      if (validate && v !== 'delete') { const err = validate(form, v); if (err) { toast(err); return; } }
      done({action: v, el: form});
    };
    const onKey = e => { if (e.key === 'Escape') done(null); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', e => { if (e.target === back) done(null); });
    form.addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b && b.type !== 'submit') { e.preventDefault(); act(b.dataset.v); } });
    form.addEventListener('submit', e => { e.preventDefault(); const b = form.querySelector('button[type=submit]'); act(b ? b.dataset.v : 'ok'); });
    if (onOpen) onOpen(form, done);
    hydrateCovers(form);
    const first = form.querySelector('[autofocus]') || form.querySelector('button[type=submit]') || [...form.querySelectorAll('button[data-v]')].pop();
    if (first) first.focus({preventScroll: true});
  });
}
async function confirmSheet(title, text, okLabel = 'OK', danger = false) {
  const r = await openSheet({title, body: text ? `<p>${text}</p>` : '', buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec', focus: danger}, {label: okLabel, v: 'ok', cls: danger ? 'danger' : ''}]});
  return !!r;
}

/* ---------- form helpers ---------- */
const val = (el, name) => { const f = el.querySelector(`[name="${name}"]`); return f ? (f.type === 'checkbox' ? f.checked : f.type === 'radio' ? (el.querySelector(`[name="${name}"]:checked`) || {}).value || '' : f.value.trim()) : ''; };
function choiceHTML(name, opts, cur) {
  return `<div class="choice" role="radiogroup">${Object.entries(opts).map(([k, l]) =>
    `<label><input type="radio" name="${name}" value="${k}"${k === cur ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
}
// A date field that also accepts "only the year" or "year and month", for approximate past reads.
function dateField(name, label, value) {
  const exact = !value || isFullDate(value);
  const y = dYear(value) || '', m = dMonth(value) || '';
  return `<div class="datef" data-name="${name}">
    <label class="f" for="d_${name}">${label}</label>
    <div class="exact"${exact ? '' : ' hidden'}><input type="date" id="d_${name}" name="${name}" value="${exact ? esc(value || '') : ''}"></div>
    <div class="approx two"${exact ? ' hidden' : ''}>
      <div><input type="number" inputmode="numeric" name="${name}_y" placeholder="Year" min="1900" max="2100" value="${y}" aria-label="${esc(label)} year"></div>
      <div><select name="${name}_m" aria-label="${esc(label)} month"><option value="">Month unknown</option>${MONTHS_LONG.map((mm, i) => `<option value="${i + 1}"${m === i + 1 ? ' selected' : ''}>${mm}</option>`).join('')}</select></div>
    </div>
    <button type="button" class="linkbtn small" data-approx>${exact ? 'Only know the year?' : 'Use an exact date'}</button>
  </div>`;
}
function wireDateFields(root) {
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-approx]'); if (!b) return;
    e.preventDefault();
    const w = b.closest('.datef'), ex = w.querySelector('.exact'), ap = w.querySelector('.approx');
    const toApprox = !ex.hidden;
    ex.hidden = toApprox; ap.hidden = !toApprox;
    b.textContent = toApprox ? 'Use an exact date' : 'Only know the year?';
    if (toApprox) { const d = ex.querySelector('input').value; if (d) { w.querySelector(`[name$="_y"]`).value = dYear(d); w.querySelector(`[name$="_m"]`).value = dMonth(d); } }
  });
}
function readDate(root, name) {
  const w = root.querySelector(`.datef[data-name="${name}"]`); if (!w) return '';
  if (!w.querySelector('.exact').hidden) return w.querySelector('input[type=date]').value || '';
  const y = int(w.querySelector(`[name="${name}_y"]`).value), m = int(w.querySelector(`[name="${name}_m"]`).value);
  if (!y || y < 1000 || y > 2999) return '';
  return m ? `${y}-${pad(m)}` : String(y);
}
// Hours and minutes inputs for audio lengths.
function minutesField(name, label, minutes) {
  const h = minutes != null ? Math.floor(minutes / 60) : '', m = minutes != null ? Math.round(minutes % 60) : '';
  return `<label class="f">${label}</label><div class="two">
    <div><input type="number" inputmode="numeric" min="0" name="${name}_h" value="${h}" placeholder="Hours" aria-label="${esc(label)} hours"></div>
    <div><input type="number" inputmode="numeric" min="0" max="59" name="${name}_m" value="${m}" placeholder="Minutes" aria-label="${esc(label)} minutes"></div></div>`;
}
function readMinutes(root, name) {
  const h = num(val(root, name + '_h')), m = num(val(root, name + '_m'));
  return h == null && m == null ? null : Math.round((h || 0) * 60 + (m || 0));
}
function pickFile(accept) {
  return new Promise(res => {
    const inp = $('#fileInput'); inp.value = ''; inp.accept = accept;
    inp.onchange = () => res(inp.files[0] || null);
    inp.click();
  });
}
function drawJobs() {
  const el = $('#jobs'); if (!el) return;
  if (!Jobs.running || !Jobs.total) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<span class="spin" aria-hidden="true"></span>Fetching covers and details ${Jobs.done} of ${Jobs.total}<div class="prog"><i style="width:${Math.round(Jobs.done / Jobs.total * 100)}%"></i></div>`;
}
const fmtLabel = r => FORMATS[r.format] || 'Print';
function readSummary(r, b) {
  const d = r.status === 'reading' ? (r.startDate ? `since ${fmtDate(r.startDate)}` : 'in progress')
    : [r.startDate && fmtDate(r.startDate), r.endDate && fmtDate(r.endDate)].filter(Boolean).join(' – ') || 'dates unknown';
  let extra = '';
  if (r.status === 'putdown') {
    const at = r.format === 'audio' ? (r.stoppedAtMinutes != null ? `at ${fmtMinutes(r.stoppedAtMinutes)}` : '') : (r.stoppedAtPage != null ? `at p. ${r.stoppedAtPage}` : '');
    extra = [at, r.reason].filter(Boolean).join(' · ');
  }
  return {title: `${STATUSES[r.status]} · ${fmtLabel(r)}`, sub: [d, extra].filter(Boolean).join(' · ')};
}
