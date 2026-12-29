// The screens.
'use strict';

/* ---------- home ---------- */
const hasData = () => S.transactions.length + S.wfEvents.length > 0;
function accountStatus() {
  return ['elan', 'capone', 'wf', 'venmo'].map(id => {
    const at = S.imports.filter(i => i.files.some(f => f.account === id)).map(i => i.at);
    const latest = (id === 'wf' ? S.wfEvents : S.transactions.filter(x => x.account === id)).reduce((m, x) => x.date > m ? x.date : m, '');
    return {id, days: at.length ? daysAgo(Math.max(...at)) : null, latest};
  });
}
function backupLine() { return S.settings.lastBackupAt ? `Last backup: ${agoText(daysAgo(S.settings.lastBackupAt))}` : 'No backup yet'; }
function backupDue() {
  if (!hasData() && !S.budgetPlans.length) return false;
  const since = S.settings.lastBackupAt || Math.min(...S.imports.map(i => i.at), ...S.budgetPlans.map(p => p.createdAt), Date.now());
  return daysAgo(since) >= S.settings.backupNudgeDays;
}
function homeNote() {
  if (S.settings.homeNoteSeen) return '';
  if (isPhone() && !isStandalone()) return `<div class="panel note"><h2>Add this to your Home Screen first</h2>
    <ol><li>Tap the Share button in Safari.</li><li>Choose <b>Add to Home Screen</b>.</li><li>Open Budget from its new icon and start there.</li></ol>
    <p>Safari tabs have separate data, so anything you import here won’t show up in the icon’s app.</p></div>`;
  return `<div class="panel note"><h2>Always open from the Home Screen icon</h2><p>Safari tabs have separate data.</p><button class="btn sec" data-act="noteSeen">Got it</button></div>`;
}
function taxBanner() {
  const t = taxReminder(today(), S.wfEvents, S.settings.taxClosedFor); if (!t) return '';
  const when = t.days === 0 ? 'today' : t.days === 1 ? 'tomorrow' : fmtDate(t.due).replace(/, \d+$/, '');
  return `<div class="panel note banner"><div><h2>Estimated taxes ${t.days < 0 ? 'were' : 'are'} due ${when}</h2><p>No payment imported yet: ${t.unpaid.join(' and ')}</p></div>
    <button type="button" class="tb" data-act="closeTax" data-due="${t.due}" aria-label="Close tax reminder">${ICONS.close}</button></div>`;
}
function viewHome() {
  setTop('Budget', {gear: true});
  const held = S.venmoPending.length, due = backupDue();
  const top = [taxBanner(), homeNote(), due ? `<div class="panel"><h2>Time for a backup</h2><p>${esc(backupLine())}. Your data exists only on this device.</p><button class="btn" data-act="backup">Back up now</button></div>` : ''];
  const rest = [totalCard('#/budget'), investCards(), doublesCard(), unsortedCard(), budgetCard(), ...(hasData() ? accountStatus().map(accountCard) : []),
    held ? `<div class="panel"><h2>${plural(held, 'pending Venmo payment')}</h2><ul class="lines">${S.venmoPending.map(x => `<li><span>${esc(x.description)}<br><span class="muted small">${fmtDate(x.date)}</span></span><span class="num">${fmtFlow(-x.amountCents)}</span></li>`).join('')}</ul>
      <p class="small">These aren’t counted until a later Venmo file shows them as complete.</p></div>` : ''];
  appEl().innerHTML = `<div class="home">${top.join('')}
    ${hasData() ? '' : `<div class="empty"><h2>Nothing imported yet</h2><p>Download CSVs from your banks and Venmo, then pick them all at once.</p></div>`}
    <div class="row">${S.budgetPlans.length ? '<button class="btn" data-act="gotPaid">I got paid</button>' : ''}<button class="btn" data-act="import">Import CSVs</button></div>
    ${foldersNow().length ? '<div class="row under"><button class="btn sec" data-act="addTx" data-id="">Add transaction</button><button class="btn sec" data-act="moveMoney" data-id="">Move money</button></div>' : ''}
    ${rest.join('')}
    ${hasData() && !due ? `<p class="small muted">${esc(backupLine())}</p>` : ''}</div>`;
  // The cards run through the same colors as the folders, top to bottom.
  const cards = $$('.home > .panel, .home > .fcard');
  cards.forEach((el, i) => { el.classList.remove('note', 't9'); el.classList.add('tinted', tintAt(i, cards.length)); });
}
function accountCard(a) {
  const old = a.days > S.settings.syncDueDays;
  const body = `<span class="b"><b>${esc(accountName(a.id))}</b><small>${a.latest ? `through ${fmtDate(a.latest)}` : 'no transactions yet'}</small></span><span class="used">${old ? '<b>Sync due</b>' : ''}<small>${a.days == null ? 'never imported' : `imported ${agoText(a.days)}`}</small></span>`;
  return a.latest ? `<button type="button" class="fcard" data-act="seeAccount" data-id="${a.id}">${body}${ICONS.next}</button>` : `<div class="fcard">${body}</div>`;
}

/* ---------- import ---------- */
let pendingPlan = null;
async function startImport() {
  const files = await pickFiles('#csvInput'); if (!files.length) return;
  try {
    const texts = await Promise.all(files.map(async f => ({name: f.name, text: await f.text()})));
    pendingPlan = planImport(texts, knownFingerprints(), {external: S.settings.externalAccounts});
  } catch (e) { console.error(e); toast('Those files couldn’t be opened. Try again.'); return; }
  if (location.hash === '#/import') viewImport(); else location.hash = '#/import';
}
function fileCard(f) {
  if (f.error) return `<div class="panel file"><h2>${esc(f.name)}</h2><p>${esc(f.error)}</p><p>This file won’t be imported.</p></div>`;
  const left = Object.entries(f.skipped), info = [];
  if (f.repeats) info.push(['Already imported', f.repeats]);
  if (f.pending) info.push(['Still pending, held for later', f.pending]);
  left.forEach(([why, n]) => info.push([`Left out: ${why}`, n]));
  return `<div class="panel file"><h2>${esc(accountName(f.format))}</h2><p>${esc(f.name)}<br>${f.range ? fmtRange(f.range) : 'No transactions in this file'}</p>
    <p class="big num">${plural(f.fresh, 'new row')}</p>
    ${info.length ? `<ul class="lines">${info.map(([a, n]) => `<li><span class="muted">${esc(a)}</span><span class="num">${n.toLocaleString('en-US')}</span></li>`).join('')}</ul>` : ''}
    ${f.problems.length ? `<div class="probs"><b>${plural(f.problems.length, 'row')} couldn’t be read and won’t be imported</b><ul>${f.problems.slice(0, 20).map(p => `<li>Line ${p.line}: ${esc(p.text)}</li>`).join('')}</ul>${f.problems.length > 20 ? `and ${f.problems.length - 20} more` : ''}</div>` : ''}</div>`;
}
function viewImport() {
  const p = pendingPlan; if (!p) { location.replace('#/'); return; }
  setTop('Check the import', {back: '#/'});
  const n = p.fresh, savable = n || p.pending.length || p.files.some(f => !f.error);
  appEl().innerHTML = `${p.files.map(fileCard).join('')}
    <div class="savebar"><div class="row"><button class="btn sec" data-act="cancelImport">Cancel</button>
      ${savable ? `<button class="btn" data-act="commit">${n ? `Import ${plural(n, 'row')}` : 'Mark as up to date'}</button>` : '<button class="btn" data-act="import">Choose other files</button>'}</div></div>`;
}
async function doCommit(btn) {
  const p = pendingPlan; if (!p) return;
  btn.disabled = true;
  let linked = 0;
  try { linked = await commitImport(p); }
  catch (e) { console.error(e); btn.disabled = false; toast('Nothing was imported. Your phone’s storage may be full.', 5000); return; }
  pendingPlan = null; T.limit = PAGE; T.q = T.account = T.month = T.folder = '';
  location.replace(p.fresh ? '#/activity' : '#/');
  toast(p.fresh ? `Imported ${plural(p.fresh, 'row')}${linked ? `. Matched ${linked} you added` : ''}` : 'Everything was already here');
}

/* ---------- transactions ---------- */
const PAGE = 150, T = {q: '', account: '', month: '', folder: '', limit: PAGE};
const KIND = {purchase: '', fee: 'Fee', refund: 'Refund', reward: 'Reward', transfer: 'Transfer', received: 'Received', 'atm withdrawal': 'ATM withdrawal', 'atm fee reimbursement': 'ATM fee refund',
  'folder transfer': 'Folder transfer', 'folder interest': 'Folder interest', 'interest to main': 'Interest to main', 'other withdrawal': 'Unrecognized withdrawal', 'other deposit': 'Unrecognized deposit'};
const kindText = k => KIND[k] ?? k.charAt(0).toUpperCase() + k.slice(1);
// "+" is money in and "−" is money out, for every account.
const flowOf = x => x.account === 'wf' ? x.amountCents : -x.amountCents;
function allRows() { return [...S.transactions, ...S.wfEvents, ...S.manual].sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? -1 : 1); }
function rowsShown() {
  const q = T.q.toLowerCase().trim();
  return allRows().filter(x => (!T.account || x.account === T.account) && (!T.month || x.date.startsWith(T.month)) && inFolder(x)
    && (!q || `${x.description} ${x.venmo ? x.venmo.note : ''} ${kindText(x.kind)} ${x.card || ''} ${fmtCents(Math.abs(x.amountCents))}`.toLowerCase().includes(q)));
}
function viewActivity() {
  setTop('Transactions', {gear: true});
  if (!hasData() && !S.manual.length) { appEl().innerHTML = '<div class="empty"><h2>No transactions yet</h2><p>Import your CSVs to see them here.</p></div><button class="btn" data-act="import">Import CSVs</button>'; return; }
  const rows = allRows(), months = [...new Set(rows.map(x => x.date.slice(0, 7)))], accts = [...Object.keys(FORMATS), 'cash'].filter(k => rows.some(x => x.account === k));
  const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`;
  appEl().innerHTML = `<div class="filters"><input type="search" id="txQ" placeholder="Search" aria-label="Search transactions" value="${esc(T.q)}" autocomplete="off">
      <select id="txAcct" aria-label="Account">${opt('', 'All accounts', T.account)}${accts.map(a => opt(a, accountName(a), T.account)).join('')}</select>
      <select id="txFolder" aria-label="Folder">${opt('', 'All folders', T.folder)}${opt('?', 'Needs a folder', T.folder)}${foldersNow().map(f => opt(f.id, f.name, T.folder)).join('')}${opt('-', 'Not counted', T.folder)}</select>
      <select id="txMonth" aria-label="Month">${opt('', 'All months', T.month)}${months.map(m => opt(m, fmtMonth(m), T.month)).join('')}</select></div><div id="txList"></div>`;
  drawList();
}
function drawList() {
  const rows = rowsShown(); let day = '', html = `<p class="count">${plural(rows.length, 'transaction')}</p>`;
  for (const x of rows.slice(0, T.limit)) {
    if (x.date !== day) { day = x.date; html += `<h2 class="day">${fmtDate(day)}</h2>`; }
    const f = flowOf(x), r = S.sorted.get(x.id), tag = r && r.share !== 0 ? folderTag(r.folderId) : '', sub = [tag ? '' : folderLabel(x), accountName(x.account), x.card && `card ${x.card}`, x.manual ? 'added by you' : kindText(x.kind), x.venmo && !x.manual && x.venmo.note].filter(Boolean).join(' · ');
    html += `<button class="tx" data-tx="${esc(x.id)}"><span class="b"><span class="d">${esc(x.description || 'No description')}</span><span class="s">${tag}${esc(sub)}</span></span><span class="num${f > 0 ? ' in' : ''}">${fmtFlow(f)}</span></button>`;
  }
  if (rows.length > T.limit) html += '<div class="row"><button class="btn sec" data-act="more">Show more</button></div>';
  $('#txList').innerHTML = html;
}
// The ways a choice can apply to more than one transaction. A person only decides when no note rule fits.
function sameWays(x) {
  const rule = (k, order, match) => ({id: `mine|${k}`, order: order - k.length, ...match});
  if (x.account !== 'venmo') { const k = merchantKey(x.description); return [{label: `Everything from ${k}`, rule: rule(k, 0, {any: [k]})}]; }
  const who = venmoPerson(x), note = x.venmo.note.replace(/\s+/g, ' ').trim(), out = [], got = x.kind === 'received';
  if (note) out.push({label: `Every Venmo note with “${note.length > 32 ? `${note.slice(0, 31)}…` : note}”`, rule: rule(`note|${note.toLowerCase()}`, -1000, {account: 'venmo', note: [note.replace(/^\/|\/$/g, ' ').trim() || note]})});
  if (who !== 'someone') out.push({label: `${got ? 'From' : 'To'} ${who}, unless the note fits a folder`, rule: rule(`${got ? 'from' : 'to'}|${who.toLowerCase()}`, 1e6, {account: 'venmo', kind: x.kind, person: who})});
  return out;
}
async function showTx(id) {
  if (S.manual.some(m => m.id === id)) { const q = S.quickAdds.find(q => q.id === id); return q.invest ? invested(currentFolder(q.pick.folderId, S.folders), q) : addTx(q); }
  const x = [...S.transactions, ...S.wfEvents].find(r => r.id === id); if (!x) return;
  const kv = [['Amount', fmtFlow(flowOf(x))], ['Date', fmtDate(x.date)], ['Posted', fmtDate(x.postedDate)], ['Account', accountName(x.account)], ['Card', x.card], ['Kind', kindText(x.kind) || 'Purchase'], ['Folder', x.folderName],
    ['Bank category', x.bankCategory], ['Note', x.venmo && x.venmo.note], ['From', x.venmo && x.venmo.from], ['To', x.venmo && x.venmo.to], ['Paid with', x.venmo && x.venmo.fundingSource], ['Venmo fee', x.feeCents ? fmtCents(x.feeCents) : '']];
  const facts = `<dl class="kv">${kv.filter(r => r[1]).map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`;
  const now = S.sorted.get(x.id), can = foldersNow().length && now;
  if (!can) return openSheet({title: x.description || 'Transaction', body: facts, buttons: [{label: 'Close', v: 'cancel', cls: 'sec'}]});
  const usual = S.settings.shares[x.account] ?? 100, cur = now || {folderId: null, share: 100}, ways = sameWays(x);
  const names = {...(cur.folderId || cur.share === 0 ? {} : {'': 'Choose a folder'}), ...Object.fromEntries(foldersNow().map(f => [f.id, f.name])), '-': 'Don’t count this'};
  const r = await openSheet({title: x.description || 'Transaction', body: `<label class="f" for="s_folder">Folder</label><select id="s_folder" name="folder">${options(names, cur.share === 0 ? '-' : cur.folderId || '')}</select>
      <label class="f" for="s_share">Your share</label><select id="s_share" name="share">${options({100: 'All of it', 50: 'Half'}, String(cur.share || usual))}</select>
      <label class="f" for="s_same">Use this for</label><select id="s_same" name="same">${options({'': 'Only this one', ...Object.fromEntries(ways.map((w, i) => [`w${i}`, w.label]))}, x.account === 'elan' || x.account === 'capone' ? (cur.folderId && !(S.rules.find(r => r.id === cur.ruleId) || {}).catchAll ? '' : 'w0') : '')}</select>
      ${cur.by === 'half' ? '<p class="small muted">This matches half of a bill or purchase on a card you share. Only your half of that card is counted, so this isn’t counted again.</p>' : ''}${x.loggedAt ? '<p class="small muted">Matched to one you added. <button type="button" class="link" data-v="unlink">These are different</button></p>' : ''}${facts}`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Save', v: 'ok'}],
    read: (v, el) => { if (v === 'unlink') return {unlink: true}; const f = $('[name=folder]', el).value; if (!f) return 'Choose a folder'; return {pick: f === '-' ? {folderId: null, share: 0} : {folderId: f, share: +$('[name=share]', el).value}, same: $('[name=same]', el).value}; }});
  if (!r) return;
  if (r.data.unlink) { await unlink(x); refreshPage(); toast('Both will be counted'); return; }
  await saveChoice(x, r.data.pick, r.data.same === '' ? null : ways[+r.data.same.slice(1)].rule);
  const y = scrollY; if ($('#txList')) drawList(); else render(); scrollTo(0, y);
  toast(r.data.pick.folderId ? `Moved to ${names[r.data.pick.folderId]}` : 'This won’t be counted');
}

/* ---------- settings ---------- */
const ruleName = r => r.any ? r.any[0] : r.note ? `Venmo note “${r.note[0]}”` : `${r.kind === 'received' ? 'From' : 'To'} ${r.person} on Venmo`;
function viewSettings() {
  setTop('Settings', {back: '#/'});
  const mine = S.rules.filter(r => r.id.startsWith('mine|')).sort((a, b) => ruleName(a) < ruleName(b) ? -1 : 1);
  const go = (href, name, what) => `<li><a class="golink" href="${href}"><span>${name}<br><span class="muted small">${what}</span></span>${ICONS.next}</a></li>`;
  appEl().innerHTML = `${S.budgetPlans.length ? `<div class="panel"><h2>Budget</h2><ul class="lines">${foldersNow().length ? go('#/amounts', 'Current totals', 'What each folder holds now') + go('#/paychecks', 'Paychecks and moves', 'See or remove ones you’ve added') : ''}${go('#/budget-history', 'Budget history', 'Amounts you’ve saved before')}</ul></div>` : ''}
    <div class="panel"><h2>Backup</h2><p>${esc(backupLine())}. A backup is one file with everything in it. It isn’t encrypted, so save it somewhere private.</p>
      <button class="btn" data-act="backup">Back up now</button><div class="row"><button class="btn sec" data-act="restore">Restore a backup</button></div></div>
    <div class="panel"><h2>Cards</h2><p>Used to work out which bill a purchase lands on. Days are days of the month.</p>
      ${['elan', 'capone'].map(a => { const d = S.settings.cardDays[a] || DEFAULT_CARD_DAYS, n = esc(accountName(a)); return `<h3>${n}</h3><div class="three"><label class="f">Closes<input id="close_${a}" inputmode="numeric" value="${d.closeDay}"></label><label class="f">Paid<input id="pay_${a}" inputmode="numeric" value="${d.payDay}"></label><label class="f">Your share<select id="share_${a}">${options({100: 'All', 50: 'Half'}, String(S.settings.shares[a] ?? 100))}</select></label></div>`; }).join('')}
      <div class="row"><button class="btn sec" data-act="saveCards">Save</button></div></div>
    <div class="panel"><h2>Remembered choices</h2>${mine.length ? `<ul class="lines">${mine.map(r => `<li><span>${esc(ruleName(r))}<br>${(r.share !== 0 && folderTag(currentFolder(r.folderId, S.folders))) || `<span class="muted small">${esc(r.share === 0 ? 'Not counted' : (S.folders.find(f => f.id === currentFolder(r.folderId, S.folders)) || {name: 'Deleted folder'}).name)}</span>`}</span><button class="link" data-act="forget" data-id="${esc(r.id)}">Forget</button></li>`).join('')}</ul>` : '<p>When you choose a folder for a store, a person or a Venmo note, it’s listed here.</p>'}</div>
    <div class="panel"><h2>Setup file</h2><p>Loads your folders, amounts and sorting rules.</p><button class="btn sec" data-act="loadSetup">Load setup file</button></div>
    <div class="panel"><h2>Outside accounts in Wealthfront</h2><p>Transfers to these names count as investing, not as moves to a folder. Separate them with commas.</p>
      <input id="extAccts" aria-label="Outside account names" value="${esc(S.settings.externalAccounts.join(', '))}" autocomplete="off"><div class="row"><button class="btn sec" data-act="saveExt">Save</button></div></div>
    <div class="panel"><h2>Storage</h2><p id="persist">Checking…</p></div>
    <div class="panel"><h2>Delete all data</h2><p>Removes everything from this device. Make a backup first if you might want it back.</p><button class="btn plain" data-act="wipe">Delete all data</button></div>`;
  (async () => {
    let ok = false; try { ok = await navigator.storage.persisted(); } catch (e) {}
    const el = $('#persist'); if (el) el.textContent = ok ? 'Protected: this device won’t clear the app’s data on its own.' : 'This device hasn’t promised to keep the app’s data. Use the Home Screen icon and back up regularly.';
  })();
}
async function restoreFlow() {
  const [f] = await pickFiles('#backupInput'); if (!f) return;
  let b; try { b = readBackup(await f.text()); } catch (e) { toast(e.message, 5000); return; }
  const s = backupSummary(b), n = s.counts, empty = !hasData() && !S.budgetPlans.length;
  const mode = await openSheet({title: 'Restore this backup?', stack: true, body: `<ul class="lines"><li><span class="muted">Made</span><span>${fmtDate(localDate(new Date(b.exportedAt)))}</span></li>
      <li><span class="muted">Dates covered</span><span>${fmtRange(s.range) || 'none'}</span></li><li><span class="muted">Card and Venmo transactions</span><span class="num">${n.transactions.toLocaleString('en-US')}</span></li>
      <li><span class="muted">Wealthfront rows</span><span class="num">${n.wfEvents.toLocaleString('en-US')}</span></li>${n.other ? `<li><span class="muted">Other records</span><span class="num">${n.other}</span></li>` : ''}</ul>
      ${empty ? '' : '<p>Merge adds what’s missing and keeps the newest version of anything in both. Replace deletes what’s on this device first.</p>'}`,
    buttons: empty ? [{label: 'Restore', v: 'replace'}, {label: 'Cancel', v: 'cancel', cls: 'sec'}] : [{label: 'Merge', v: 'merge'}, {label: 'Replace everything', v: 'replace', cls: 'plain'}, {label: 'Cancel', v: 'cancel', cls: 'sec'}]});
  if (!mode) return;
  if (mode === 'replace' && !empty && !await confirmSheet('Replace everything?', `The ${plural(S.transactions.length + S.wfEvents.length, 'row')} and ${plural(S.budgetPlans.length, 'saved budget')} on this device will be deleted and replaced by the backup. This can’t be undone.`, 'Replace')) return;
  try { await restoreBackup(b, mode); } catch (e) { console.error(e); toast('Nothing was restored. Your phone’s storage may be full.', 5000); return; }
  D = null; render(); toast('Backup restored');
}
async function saveCards() {
  const shares = {}, cardDays = {};
  for (const a of ['elan', 'capone']) { shares[a] = +$(`#share_${a}`).value; cardDays[a] = {closeDay: Number($(`#close_${a}`).value), payDay: Number($(`#pay_${a}`).value)}; }
  if (badCardSettings({shares, cardDays})) { toast('Enter days from 1 to 31'); return; }
  Object.assign(S.settings, {shares, cardDays}); await saveSettings(); sortAll(); toast('Saved');
}
async function saveExternal() {
  const list = [...new Set($('#extAccts').value.split(',').map(x => x.trim()).filter(Boolean))];
  S.settings.externalAccounts = list; await saveSettings(); await reclassifyWf(); viewSettings(); toast('Saved');
}
async function wipeFlow() {
  if (!await confirmSheet('Delete all data?', `Everything in this app will be deleted from this device. ${backupLine()}. This can’t be undone.`, 'Delete all')) return;
  await wipeAll(); D = null; location.hash = '#/'; toast('All data deleted');
}
