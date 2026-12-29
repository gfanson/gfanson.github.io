// Shared screen pieces: top bar, dialogs (sheets), short messages.
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const appEl = () => $('#app');
const ICONS = {
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  lock: '<svg viewBox="0 0 24 24" class="lock" role="img" aria-label="Protected"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/><circle cx="12" cy="12" r="6.6"/></svg>',
};
function setTop(title, {back, gear} = {}) {
  $('#top').innerHTML = `${back ? `<a class="tb" href="${back}" aria-label="Back">${ICONS.back}</a>` : ''}<h1>${esc(title)}</h1>${gear ? `<a class="tb" href="#/settings" aria-label="Settings">${ICONS.gear}</a>` : ''}`;
}

let toastTimer;
function toast(msg, ms = 2800) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// Shows a dialog. Resolves with the tapped button's value, or null when dismissed.
// With read(value, dialog), resolves with {v, data} instead; if read returns text, that's shown as an error and the dialog stays open.
function openSheet({title, body = '', buttons = [], stack = false, onOpen, read}) {
  return new Promise(resolve => {
    const back = document.createElement('div'), prev = document.activeElement;
    back.className = 'back';
    back.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1"><h2>${esc(title)}</h2>${body}
      <div class="${stack ? 'stack' : 'row'}">${buttons.map(b => `<button type="button" class="btn ${b.cls || ''}" data-v="${esc(b.v)}">${esc(b.label)}</button>`).join('')}</div></div>`;
    const behind = ['#top', '#app', '.tabs'].map(s => $(s));
    // iPhone's keyboard covers the page without resizing it, so keep the dialog in the part you can see.
    const vv = window.visualViewport, fit = () => { back.style.bottom = 'auto'; back.style.top = `${vv.offsetTop}px`; back.style.height = `${vv.height}px`; };
    if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
    const done = v => {
      if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); }
      back.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', onKey); window.removeEventListener('hashchange', close);
      behind.forEach(el => { el.inert = false; });
      if (prev && prev.isConnected) prev.focus({preventScroll: true});
      resolve(v);
    };
    const close = () => done(null), onKey = e => { if (e.key === 'Escape') close(); };
    back.addEventListener('click', e => {
      if (e.target === back) return close();
      const b = e.target.closest('[data-v]'); if (!b) return;
      const v = b.dataset.v; if (v === 'cancel') return close();
      if (!read) return done(v);
      const data = read(v, back); typeof data === 'string' ? toast(data, 4000) : done({v, data});
    });
    document.addEventListener('keydown', onKey); window.addEventListener('hashchange', close);
    behind.forEach(el => { el.inert = true; });
    document.body.style.overflow = 'hidden'; document.body.appendChild(back);
    if (vv) fit(); if (onOpen) onOpen(back);
    back.firstElementChild.focus({preventScroll: true});
  });
}
const confirmSheet = async (title, text, ok) => !!await openSheet({title, body: `<p>${esc(text)}</p>`, buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: ok, v: 'ok'}]});

function pickFiles(id) {
  return new Promise(res => { const i = $(id); i.value = ''; i.onchange = () => res([...i.files]); i.oncancel = () => res([]); i.click(); });
}
const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
