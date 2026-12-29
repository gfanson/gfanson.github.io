// On-device storage (IndexedDB), backups and restores. Nothing here ever leaves the phone
// unless you save or share a backup yourself.
'use strict';

const DB_NAME = 'pocket-folders';
// Every store in the data model exists from version 1, so later phases only add to them.
const RECORD_STORES = ['transactions', 'wfEvents', 'venmoPending', 'imports', 'folders', 'budgetPlans', 'rules', 'sessions', 'statements',
  'scheduled', 'advances', 'reimbursements', 'trips', 'quickAdds', 'corrections'];
// MIGRATIONS[n] upgrades version n to n + 1. Add to the end; never edit one that has shipped.
const MIGRATIONS = [
  d => {
    for (const s of RECORD_STORES) d.createObjectStore(s, {keyPath: 'id'});
    d.createObjectStore('settings');
  },
];
const SCHEMA_VERSION = MIGRATIONS.length;

let db;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, SCHEMA_VERSION);
    r.onupgradeneeded = e => { for (let v = e.oldVersion; v < SCHEMA_VERSION; v++) MIGRATIONS[v](r.result, r.transaction); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); location.reload(); }; res(r.result); };
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('Another copy of the app is open. Close it and try again.'));
  });
}
const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const txDone = tx => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = e => rej(tx.error || e.target.error); tx.onabort = () => rej(tx.error || new Error('aborted')); });

const DEFAULT_SETTINGS = {externalAccounts: DEFAULT_EXTERNAL, backupNudgeDays: 30, syncDueDays: 7, firstRunAt: null, homeNoteSeen: false, lastBackupAt: null, taxClosedFor: null, shares: {}, cardDays: {}, starts: {}};
const S = {ready: false, settings: {...DEFAULT_SETTINGS}, transactions: [], wfEvents: [], venmoPending: [], imports: [], folders: [], budgetPlans: [], rules: [], sessions: [], quickAdds: [], manual: [], ask: [], sorted: new Map(), bills: []};

async function loadAll() {
  const names = ['transactions', 'wfEvents', 'venmoPending', 'imports', 'folders', 'budgetPlans', 'rules', 'sessions', 'quickAdds'];
  const tx = db.transaction([...names, 'settings']);
  const [saved, ...lists] = await Promise.all([reqP(tx.objectStore('settings').get('app')), ...names.map(n => reqP(tx.objectStore(n).getAll()))]);
  names.forEach((n, i) => { S[n] = lists[i]; });
  S.settings = {...DEFAULT_SETTINGS, ...saved};
  sortAll();
}
// Works out which folder each purchase belongs to, and what's on each card bill. Nothing here is saved, so a changed rule applies everywhere at once.
function sortAll() {
  const sorter = makeSorter(S.rules, S.folders, S.settings.shares, S.wfEvents, S.transactions);
  const real = [...S.transactions, ...S.wfEvents], ids = new Set(real.map(x => x.id));
  S.manual = S.quickAdds.filter(q => !ids.has(q.matchedId)).map(manualRow);
  S.ask = matchManual(S.quickAdds, real).ask;
  S.sorted = new Map([...real, ...S.manual].map(x => [x.id, sorter(x)]));
  S.bills = ['elan', 'capone'].flatMap(a => cardBills(S.transactions, S.wfEvents, a, S.settings.cardDays[a]));
}
async function saveSettings() { const tx = db.transaction('settings', 'readwrite'); tx.objectStore('settings').put(S.settings, 'app'); await txDone(tx); }

// Saves a confirmed import. All of it is saved, or none of it.
async function commitImport(plan) {
  const tx = db.transaction(['transactions', 'wfEvents', 'venmoPending', 'imports'], 'readwrite');
  plan.transactions.forEach(x => tx.objectStore('transactions').add(x));
  plan.wfEvents.forEach(x => tx.objectStore('wfEvents').add(x));
  // A held payment that has now gone through leaves the holding list.
  const done = new Set(plan.transactions.map(x => x.id));
  S.venmoPending.filter(x => done.has(x.id)).forEach(x => tx.objectStore('venmoPending').delete(x.id));
  plan.pending.forEach(x => tx.objectStore('venmoPending').put(x));
  const files = plan.files.filter(f => !f.error).map(f => ({name: f.name, account: f.format, range: f.range, fresh: f.fresh, repeats: f.repeats}));
  tx.objectStore('imports').put({id: `import|${plan.now}`, at: plan.now, updatedAt: plan.now, files});
  await txDone(tx);
  await loadAll();
  return linkManual();
}
/* ---------- transactions you add yourself ---------- */
const realRows = () => [...S.transactions, ...S.wfEvents];
async function saveManual(q) {
  if (q.invest) q = {...q, notIds: S.quickAdds.some(x => x.id === q.id) ? q.notIds : S.wfEvents.filter(x => x.kind === 'contribution' && x.date !== q.date).map(x => x.id)};
  else if (!S.quickAdds.some(x => x.id === q.id)) {
    // Similar ones that are already here are probably different. One from the same day is worth asking about.
    const now = matchManual([q], realRows()), near = [...now.links.map(l => l.x), ...now.ask.flatMap(a => a.list)], same = near.filter(x => x.date === q.date && x.account === q.account && spentCents(x) === q.cents);
    q = {...q, askIds: same.map(x => x.id), notIds: near.filter(x => !same.includes(x)).map(x => x.id)};
  }
  const tx = db.transaction('quickAdds', 'readwrite'); tx.objectStore('quickAdds').put({...q, updatedAt: Date.now()}); await txDone(tx); await loadAll(); await linkManual();
}
async function deleteManual(id) { const tx = db.transaction('quickAdds', 'readwrite'); tx.objectStore('quickAdds').delete(id); await txDone(tx); await loadAll(); }
// The real one takes over your folder choice, and the day you logged it.
async function writeLinks(links) {
  const tx = db.transaction(['transactions', 'wfEvents', 'quickAdds'], 'readwrite'), at = Date.now();
  for (const {q, x, also = []} of links) {
    tx.objectStore('quickAdds').put({...q, matchedId: x.id, alsoIds: also.map(y => y.id), updatedAt: at});
    for (const y of [x, ...also]) tx.objectStore(y.account === 'wf' ? 'wfEvents' : 'transactions').put({...y, ...(!q.invest && {pick: y.pick || q.pick}), loggedAt: q.at, loggedOn: q.date, updatedAt: at});
  }
  await txDone(tx); await loadAll();
}
async function linkManual() { const {links} = matchManual(S.quickAdds, realRows()); if (links.length) await writeLinks(links); return links.length; }
const notMatch = (q, ids) => saveManual({...q, notIds: [...(q.notIds || []), ...ids]});
async function unlink(x) {
  const q = S.quickAdds.find(q => q.matchedId === x.id), rec = {...x, updatedAt: Date.now()}, tx = db.transaction(['transactions', 'wfEvents', 'quickAdds'], 'readwrite');
  delete rec.loggedAt; delete rec.loggedOn; if (JSON.stringify(rec.pick) === JSON.stringify(q.pick)) delete rec.pick;
  tx.objectStore(x.account === 'wf' ? 'wfEvents' : 'transactions').put(rec);
  tx.objectStore('quickAdds').put({...q, matchedId: null, notIds: [...(q.notIds || []), x.id], updatedAt: Date.now()});
  await txDone(tx); await loadAll();
}
// Saves folders and, when given, one new budget version. Older versions are never touched.
async function writeBudget(folders, plan) {
  const tx = db.transaction(['folders', 'budgetPlans', 'settings'], 'readwrite'), at = Date.now();
  const old = new Map(S.folders.map(f => [f.id, JSON.stringify(f)])), was = new Set(S.folders.filter(f => f.deleted).map(f => f.id));
  // What a deleted folder holds moves to the folder that takes over.
  const merge = {}, starts = {...S.settings.starts};
  for (const f of folders) if (f.deleted && !was.has(f.id)) { const to = currentFolder(f.id, folders); if (to) merge[f.id] = to; else delete starts[f.id]; f.deletedOn = today(); }
  if (JSON.stringify(starts) !== JSON.stringify(S.settings.starts) || Object.keys(merge).length) tx.objectStore('settings').put({...S.settings, starts: combineStarts(starts, merge)}, 'app');
  folders.filter(f => old.get(f.id) !== JSON.stringify(f)).forEach(f => tx.objectStore('folders').put({...f, updatedAt: at}));
  if (plan) tx.objectStore('budgetPlans').add(plan);
  await txDone(tx); await loadAll();
}
function combineStarts(starts, merge) {
  const f = id => S.folders.find(x => x.id === id), out = {...starts}, plain = {}, into = {};
  for (const [from, to] of Object.entries(knownMerges(merge, S.folders))) {
    if (f(to) && f(to).mode === 'external') { (into[to] ??= []).push(f(from)); delete out[from]; }
    else if (f(from).mode === 'external') delete out[from];
    else plain[from] = to;
  }
  // Going into an investing folder: totals are added, and a normal folder's money becomes money to invest.
  for (const [to, list] of Object.entries(into)) {
    const all = [investOf(f(to)), ...list.map(x => x.mode === 'external' ? investOf(x) : {total: 0, due: (balanceOf(x) || {left: 0}).left})], owed = all.reduce((t, x) => t + x.due, 0);
    if (owed || starts[to] || list.some(x => starts[x.id])) out[to] = {cents: all.reduce((t, x) => t + x.total, 0), owed, date: today(), at: Date.now()};
  }
  return mergeStarts(out, plain, id => balanceOf(f(id)).left, id => { const b = balanceOf(f(id)); return b.paychecks + b.moved; }, today(), paidThrough(S.bills, today()), Date.now());
}
const moves = () => S.sessions.filter(p => p.type === 'move').sort((a, b) => b.at - a.at);
const paychecks = () => S.sessions.filter(p => p.type === 'paycheck').sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : b.at - a.at);   // newest first
async function saveSession(p) { const tx = db.transaction('sessions', 'readwrite'); tx.objectStore('sessions').add(p); await txDone(tx); await loadAll(); }
async function deleteSession(id) { const tx = db.transaction('sessions', 'readwrite'); tx.objectStore('sessions').delete(id); await txDone(tx); await loadAll(); }
// Loads a setup file: folders, first plan, sorting rules and card settings. Folders that aren't in it are archived; your remembered merchants stay.
async function writeSetup(s, plan) {   // without a plan, only the rules and card settings
  const tx = db.transaction(['folders', 'budgetPlans', 'rules', 'settings', 'transactions', 'wfEvents', 'quickAdds'], 'readwrite'), at = Date.now(), ids = new Set(s.folders.map(f => f.id));
  try {
    const merge = plan ? knownMerges(s.merge, S.folders) : {}, settings = {...S.settings, ...s.settings};
    if (Object.keys(merge).length) {
      // Purchases and remembered choices move to the folder that takes over.
      for (const x of [...S.transactions, ...S.wfEvents]) if (x.pick && merge[x.pick.folderId]) tx.objectStore(x.account === 'wf' ? 'wfEvents' : 'transactions').put({...x, pick: {...x.pick, folderId: merge[x.pick.folderId]}, updatedAt: at});
      for (const q of S.quickAdds) if (merge[q.pick.folderId]) tx.objectStore('quickAdds').put({...q, pick: {...q.pick, folderId: merge[q.pick.folderId]}, updatedAt: at});
      for (const r of S.rules) if (r.id.startsWith('mine|') && merge[r.folderId]) tx.objectStore('rules').put({...r, folderId: merge[r.folderId], updatedAt: at});
      settings.starts = combineStarts(S.settings.starts, merge);
    }
    if (plan) s.folders.forEach(f => tx.objectStore('folders').put({...f, updatedAt: at}));
    if (plan) S.folders.filter(f => !ids.has(f.id) && !f.archived).forEach(f => tx.objectStore('folders').put({...f, archived: true, ...(merge[f.id] && {deleted: true, into: merge[f.id], deletedOn: today()}), updatedAt: at}));
    if (plan) tx.objectStore('budgetPlans').add(plan);
    if (s.rules.length) S.rules.filter(r => r.id.startsWith('setup|')).forEach(r => tx.objectStore('rules').delete(r.id));
    s.rules.forEach(r => tx.objectStore('rules').put({...r, updatedAt: at}));
    tx.objectStore('settings').put(settings, 'app');
  } catch (e) { tx.abort(); throw e; }   // all of it is saved, or none of it
  await txDone(tx); await loadAll();
}
// Your choice for one transaction, or for everything from that merchant.
// same is null, or {id, order, ...what the rule matches}.
async function saveChoice(x, pick, same) {
  const store = x.account === 'wf' ? 'wfEvents' : 'transactions', tx = db.transaction([store, 'rules'], 'readwrite'), at = Date.now(), rec = {...x, updatedAt: at};
  if (same) {
    if (same.person) rec.pick = pick; else delete rec.pick;   // this one's note may fit another folder, but you chose this
    const rule = {...same, folderId: pick.folderId, updatedAt: at};
    if (pick.share !== (S.settings.shares[x.account] ?? 100)) rule.share = pick.share;
    tx.objectStore('rules').put(rule);
  } else rec.pick = pick;
  tx.objectStore(store).put(rec);
  await txDone(tx); await loadAll();
}
async function deleteRule(id) { const tx = db.transaction('rules', 'readwrite'); tx.objectStore('rules').delete(id); await txDone(tx); await loadAll(); }
const knownFingerprints = () => [...S.transactions, ...S.wfEvents].map(x => x.fingerprint);

// Wealthfront rows are sorted again when the list of outside accounts changes.
async function reclassifyWf() {
  const tx = db.transaction('wfEvents', 'readwrite');
  for (const x of S.wfEvents) {
    delete x.folderName; delete x.cardAccount;
    Object.assign(x, classifyWf(x.wfType, x.description, x.amountCents, S.settings.externalAccounts), {updatedAt: Date.now()});
    tx.objectStore('wfEvents').put(x);
  }
  await txDone(tx);
}

/* ---------- backup ---------- */
const BACKUP_APP = 'pocket-folders';
async function buildBackup() {
  const tx = db.transaction([...RECORD_STORES, 'settings']), stores = {};
  const lists = await Promise.all(RECORD_STORES.map(n => reqP(tx.objectStore(n).getAll())));
  RECORD_STORES.forEach((n, i) => { stores[n] = lists[i]; });
  return {app: BACKUP_APP, schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), settings: S.settings, stores};
}
async function exportBackup() {
  const name = `budget-backup-${today()}.json`;
  const file = new File([JSON.stringify(await buildBackup())], name, {type: 'application/json'});
  let shared = false;
  if (navigator.canShare && navigator.canShare({files: [file]})) {
    try { await navigator.share({files: [file]}); shared = true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  if (!shared) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  S.settings.lastBackupAt = Date.now(); await saveSettings();
  return true;
}

/* ---------- restore ---------- */
function readBackup(text) {
  const bad = new Error('That file isn’t a backup from this app.');
  let j; try { j = JSON.parse(text); } catch (e) { throw bad; }
  if (!j || j.app !== BACKUP_APP || !j.stores || typeof j.stores !== 'object' || !Number.isInteger(j.schemaVersion)) throw bad;
  if (j.schemaVersion > SCHEMA_VERSION) throw new Error('This backup comes from a newer version of the app. Update the app, then try again.');
  for (const n of RECORD_STORES) {
    const list = j.stores[n] ?? (j.stores[n] = []);
    if (!Array.isArray(list) || list.some(x => !x || typeof x.id !== 'string')) throw new Error('This backup is damaged, so nothing was changed.');
  }
  for (const n of ['transactions', 'wfEvents', 'venmoPending']) {
    if (j.stores[n].some(x => !Number.isSafeInteger(x.amountCents) || !parseISO(x.date))) throw new Error('This backup is damaged, so nothing was changed.');
  }
  if (badBudget(j.stores.folders, j.stores.budgetPlans) || badRules(j.stores.rules) || badPaychecks(j.stores.sessions) || badMoves(j.stores.sessions) || badManual(j.stores.quickAdds) || badCardSettings(j.settings || {}) || badStarts((j.settings || {}).starts || {})) throw new Error('This backup is damaged, so nothing was changed.');
  return j;
}
const backupSummary = b => ({
  counts: {transactions: b.stores.transactions.length, wfEvents: b.stores.wfEvents.length, other: RECORD_STORES.filter(n => !['transactions', 'wfEvents', 'imports'].includes(n)).reduce((t, n) => t + b.stores[n].length, 0)},
  range: dateRange([...b.stores.transactions, ...b.stores.wfEvents].map(x => x.date)),
});
// Merge adds what's missing. When both have a record, the one changed most recently wins.
const mergeWins = (mine, theirs) => !mine || (theirs.updatedAt || 0) > (mine.updatedAt || 0);
async function restoreBackup(b, mode) {
  const tx = db.transaction([...RECORD_STORES, 'settings'], 'readwrite');
  const finished = txDone(tx);
  for (const n of RECORD_STORES) {
    const os = tx.objectStore(n);
    if (mode === 'replace') { os.clear(); b.stores[n].forEach(x => os.put(x)); }
    else {
      const mine = new Map((await reqP(os.getAll())).map(x => [x.id, x]));
      b.stores[n].filter(x => mergeWins(mine.get(x.id), x)).forEach(x => os.put(x));
    }
  }
  if (mode === 'replace') {
    tx.objectStore('settings').put({...DEFAULT_SETTINGS, ...b.settings, homeNoteSeen: S.settings.homeNoteSeen, firstRunAt: S.settings.firstRunAt, lastBackupAt: Date.parse(b.exportedAt) || null}, 'app');
  } else {
    // A payment held as pending on one side may already have gone through on the other.
    const done = new Set((await reqP(tx.objectStore('transactions').getAllKeys())));
    (await reqP(tx.objectStore('venmoPending').getAllKeys())).filter(k => done.has(k)).forEach(k => tx.objectStore('venmoPending').delete(k));
  }
  await finished;
  await loadAll();
  if (mode === 'merge') {
    // Keep the most recent starting amount for each folder.
    for (const [id, s] of Object.entries((b.settings || {}).starts || {})) if (!S.settings.starts[id] || s.date > S.settings.starts[id].date || (s.date === S.settings.starts[id].date && (s.at || 0) > (S.settings.starts[id].at || 0))) S.settings.starts = {...S.settings.starts, [id]: s};
    await saveSettings(); await reclassifyWf(); await linkManual();
  }
}
async function wipeAll() {
  const tx = db.transaction([...RECORD_STORES, 'settings'], 'readwrite');
  for (const n of [...RECORD_STORES, 'settings']) tx.objectStore(n).clear();
  tx.objectStore('settings').put({...DEFAULT_SETTINGS, firstRunAt: Date.now(), homeNoteSeen: true}, 'app');
  await txDone(tx); await loadAll();
}
