// Moving between screens, taps, start-up and updates.
'use strict';

const VIEWS = {folder: viewFolder, amounts: viewAmounts, paychecks: viewPaychecks, '': viewHome, activity: viewActivity, import: viewImport, settings: viewSettings, budget: viewBudget, 'budget-history': viewHistory};
function render() {
  if (!S.ready) return;
  const [v, arg] = location.hash.replace(/^#\/?/, '').split('/'), view = VIEWS[v] || viewHome;
  if (v !== 'import') pendingPlan = null;
  $$('.tabs a').forEach(a => {
    const on = a.dataset.tab === (v === 'activity' ? 'activity' : v === 'budget' || v === 'folder' ? 'budget' : 'home');
    a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
  view(arg && decodeURIComponent(arg)); window.scrollTo(0, 0);
}

const ACTIONS = {
  ...BUDGET_ACTIONS,
  ...ADD_ACTIONS,
  import: startImport,
  cancelImport: () => { location.replace('#/'); },
  commit: doCommit,
  more: () => { T.limit += PAGE; drawList(); },
  backup: async () => { if (await exportBackup()) { render(); toast('Backup ready'); } },
  restore: restoreFlow,
  saveExt: saveExternal,
  saveCards,
  saveAmounts,
  gotPaid,
  removePaycheck: t => removePaycheck(t.dataset.id),
  setStart: t => setStart(t.dataset.id),
  forget: async t => { await deleteRule(t.dataset.id); const y = scrollY; viewSettings(); scrollTo(0, y); toast('Forgotten'); },
  seeFolder: t => { Object.assign(T, {q: '', account: '', month: '', folder: t.dataset.id, limit: PAGE}); location.hash = '#/activity'; },
  wipe: wipeFlow,
  noteSeen: async () => { S.settings.homeNoteSeen = true; await saveSettings(); render(); },
  closeTax: async t => { S.settings.taxClosedFor = t.dataset.due; await saveSettings(); render(); },
  update: async () => { if (D && D.dirty && !await confirmSheet('Reload now?', 'Your unsaved budget changes will be lost.', 'Reload')) return; if (waitingWorker) waitingWorker.postMessage('update'); },
};
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act],[data-tx]'); if (!t) return;
  if (t.dataset.tx) return showTx(t.dataset.tx);
  try { await ACTIONS[t.dataset.act](t); } catch (err) { console.error(err); toast('Something went wrong. Nothing was changed.', 4000); }
});
document.addEventListener('input', e => { if (e.target.id === 'txQ') { T.q = e.target.value; T.limit = PAGE; drawList(); } });
document.addEventListener('change', e => {
  if (e.target.id === 'txAcct') T.account = e.target.value; else if (e.target.id === 'txMonth') T.month = e.target.value; else if (e.target.id === 'txFolder') T.folder = e.target.value; else return;
  T.limit = PAGE; drawList();
});
window.addEventListener('hashchange', render);

/* ---------- updates ---------- */
let waitingWorker = null;
async function setupUpdates() {
  if (!('serviceWorker' in navigator)) return;
  const hadWorker = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadWorker && !reloading) { reloading = true; location.reload(); } });
  const reg = await navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'});
  const offer = w => { if (w && navigator.serviceWorker.controller) { waitingWorker = w; $('#update').hidden = false; } };
  offer(reg.waiting);
  reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); }); });
  // Home Screen apps stay open for days, so look for an update each time you come back.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    reg.update().catch(() => {});
    if (S.ready && ['', '#/', '#'].includes(location.hash) && !$('.back')) render();
  });
}

/* ---------- start ---------- */
(async function init() {
  try { db = await openDB(); await loadAll(); }
  catch (e) {
    console.error(e); setTop('Budget');
    appEl().innerHTML = '<div class="empty"><h2>Can’t open your data</h2><p>This browser isn’t allowing on-device storage, or another copy of the app is open. Private Browsing can cause this.</p></div>';
    return;
  }
  if (!S.settings.firstRunAt) { S.settings.firstRunAt = Date.now(); await saveSettings(); }
  try { if (navigator.storage && !await navigator.storage.persisted()) navigator.storage.persist(); } catch (e) {}
  S.ready = true; render();
})();
setupUpdates().catch(() => {});
