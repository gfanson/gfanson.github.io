// One folder's page: its amount, money in from paychecks, money out through card bills, and recent purchases.
'use strict';

const foldersNow = () => byAmount(S.folders, (currentPlan(S.budgetPlans) || {lines: []}).lines);
// Every purchase in a folder, newest first. cents is your share of it.
function folderRows(id) {
  return allRows().filter(x => { const r = S.sorted.get(x.id); return r && r.folderId === id; }).map(x => ({x, date: x.date, cents: myShare(spentCents(x), S.sorted.get(x.id).share)}));
}
// Money moved to an outside account, such as an IRA.
function sentTo(f) {
  // Folders you combined into this one still count, by their names in Wealthfront.
  const names = S.folders.filter(g => g.id === f.id || (g.deleted && currentFolder(g.id, S.folders) === f.id)).flatMap(g => [g.name, ...(g.aliases || [])]).map(normDesc);
  return [...S.wfEvents, ...S.manual].filter(x => x.kind === 'contribution' && (x.manual ? currentFolder(x.investId, S.folders) === f.id : names.includes(normDesc(x.folderName)))).sort((a, b) => a.date < b.date ? 1 : -1).map(x => ({x, date: x.date, cents: -x.amountCents}));
}
const needsFolder = x => { const r = S.sorted.get(x.id); return !!r && !r.folderId && r.share !== 0; };
function inFolder(x) {
  if (!T.folder) return true;
  if (T.folder === '?') return needsFolder(x);
  const r = S.sorted.get(x.id); return !!r && (T.folder === '-' ? r.share === 0 : r.folderId === T.folder);
}
function folderLabel(x) {
  const r = S.sorted.get(x.id); if (!r || !S.folders.length) return '';
  return r.share === 0 ? 'Not counted' : r.folderId ? (S.folders.find(f => f.id === r.folderId) || {name: 'Deleted folder'}).name : 'Needs a folder';
}
// Only recent ones are worth asking about. Older ones are still in Transactions.
function unsortedCard() {
  if (!S.folders.length) return '';
  const from = addDays(today(), -60), n = allRows().filter(x => x.date >= from && needsFolder(x)).length;
  return n ? `<button type="button" class="fcard t9" data-act="seeFolder" data-id="?"><span class="b"><b>${plural(n, 'transaction').replace(/$/, n === 1 ? ' needs a folder' : ' need a folder')}</b><small>From the last 60 days</small></span>${ICONS.next}</button>` : '';
}

const rowsHTML = rows => rows.map(({x, cents}) => {
  const all = spentCents(x), sub = [fmtDate(x.date), x.manual && 'added by you', cents !== all && `half of ${fmtCents(all)}`, accountName(x.account), x.venmo && x.venmo.note].filter(Boolean).join(' · ');
  return `<button class="tx" data-tx="${esc(x.id)}"><span class="b"><span class="d">${esc(x.description || 'No description')}</span><span class="s">${esc(sub)}</span></span><span class="num${cents < 0 ? ' in' : ''}">${fmtFlow(-cents)}</span></button>`;
}).join('');
const sum = rows => rows.reduce((t, r) => t + r.cents, 0);

// Money out, newest first: one entry per card bill, plus one a month for each account that pays right away.
function moneyOut(id, rows) {
  const out = [], now = today(), billed = new Set();
  for (const b of S.bills) {
    const list = rows.filter(r => onBill(r.x, b)); list.forEach(r => billed.add(r)); if (!list.length) continue;
    const name = `${accountName(b.account)} bill`, when = b.payDate ? fmtDate(b.payDate) : '';
    out.push({date: b.payDate || b.close, list, title: name, sub: !b.payDate ? `closed around ${fmtDate(b.close)}` : b.paid ? `paid ${when}${b.exact ? '' : ', estimated'}` : b.payDate < now ? `due to be paid around ${when}` : `coming up around ${when}${now <= b.close ? ', so far' : ''}`, next: !b.paid});
  }
  const direct = new Map();   // also card purchases that aren't on a bill the app knows about yet
  for (const r of rows) if (!CARDS.includes(r.x.account) || (r.x.manual && !billed.has(r))) { const k = `${r.x.account}|${r.date.slice(0, 7)}`; if (!direct.has(k)) direct.set(k, []); direct.get(k).push(r); }
  for (const [k, list] of direct) out.push({date: list[0].date, list, title: accountName(list[0].x.account), sub: fmtMonth(k.split('|')[1])});
  return out.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
}

const SHOWN = 6;
function viewFolder(id) {
  if (!D && S.budgetPlans.length) startDraft(currentPlan(S.budgetPlans));
  const f = D && folderIn(id); if (!f || f.archived) { location.replace('#/budget'); return; }
  const now = today(), ext = f.mode === 'external', rows = folderRows(id), sent = ext ? investedIn(f) : [];
  const past = folderIncome(paychecks(), id).reverse(), out = moneyOut(id, rows), shifted = folderMoves(moves(), id);
  const line = (title, sub, cents, cls = '') => `<li class="${cls}"><span>${title}<br><span class="muted small">${sub}</span></span><span class="num${cents > 0 ? ' in' : ''}">${fmtFlow(cents)}</span></li>`;
  setTop(f.name, {back: '#/budget'});
  const bal = balanceOf(f), saved = S.folders.some(x => x.id === id), inv = ext && saved ? investOf(f) : null;
  appEl().innerHTML = `<div class="hero ${tint(f)}">${bal ? `<p class="left"><b class="num">${fmtCents(bal.left)}</b></p>` : inv ? `<p class="left"><b class="num">${fmtCents(inv.total)}</b></p>` : ''}${amountHTML(f, compute())}</div>
    <div class="sumbar" id="sumbar" hidden></div>
    ${!saved ? '' : ext ? `${f.auto ? '' : investNow(f, inv)}${investPanel(f, inv)}` : balancePanel(f, bal)}
    <div class="panel"><h2>Money in</h2><ul class="lines">${past.slice(0, SHOWN).map(p => line('Paycheck', fmtDate(p.date), p.cents)).join('')}</ul>
      ${past.length ? '' : '<p>Paychecks show up here after you tap “I got paid” on Home.</p>'}</div>
    ${ext ? `<div class="panel"><h2>Invested</h2>${sent.length ? `<ul class="lines">${sent.slice(0, SHOWN).map(r => line(r.x.auto ? 'Automatic deposit' : esc(r.x.manual ? r.x.description : r.x.folderName), `${fmtDate(r.date)}${r.x.auto ? ' · not in an upload yet' : r.x.manual ? ' · added by you' : ''}`, -r.cents)).join('')}</ul>` : '<p>Transfers show up here when you upload your Wealthfront file or log one yourself.</p>'}</div>` : ''}
    ${ext && !out.length ? '' : `<div class="panel"><h2>Money out</h2>${out.length ? out.slice(0, SHOWN).map(o => `<details class="bill${o.next ? ' next' : ''}"><summary><span class="b">${esc(o.title)}<br><span class="muted small">${esc(o.sub)}</span></span><span class="num${sum(o.list) < 0 ? ' in' : ''}">${fmtFlow(-sum(o.list))}</span>${ICONS.next}</summary>${rowsHTML(o.list)}</details>`).join('') : `<p>${hasData() ? 'Nothing has been sorted into this folder yet.' : 'Import your card files to see this folder’s part of each bill.'}</p>`}</div>`}
    ${rows.length ? `<div class="panel"><h2>Recent purchases</h2>${rowsHTML(rows.slice(0, SHOWN))}${rows.length > SHOWN ? `<div class="row"><button class="btn sec" data-act="seeFolder" data-id="${esc(id)}">See all ${rows.length}</button></div>` : ''}</div>` : ''}
    ${shifted.length ? `<div class="panel"><h2>Moved</h2><ul class="lines">${shifted.slice(0, SHOWN).map(s => line(s.cents > 0 ? `From ${esc(folderName(s.m.fromId))}` : `To ${esc(folderName(s.m.toId))}`, fmtDate(s.date), s.cents)).join('')}</ul></div>` : ''}
    ${saved ? `<div class="row above"><button class="btn sec" data-act="addTx" data-id="${esc(id)}">Add transaction</button><button class="btn sec" data-act="moveMoney" data-id="${esc(id)}">Move money</button></div>` : ''}
    <button class="btn sec" data-act="editFolder" data-id="${esc(id)}">Folder settings</button><div class="row"><button class="btn plain" data-act="deleteFolder" data-id="${esc(id)}">Delete folder</button></div>${DRAFTBAR}`;
  refreshBudget();
}

/* ---------- what each folder holds ---------- */
const START = f => S.settings.starts[f.id];
function balanceOf(f) {
  return START(f) && f.mode !== 'external' ? folderLeft(START(f), folderRows(f.id), folderIncome(paychecks(), f.id), folderMoves(moves(), f.id)) : null;
}
// Real transfers, plus automatic deposits that aren't in an upload yet.
function investedIn(f) {
  const sent = sentTo(f); if (!f.auto) return sent;
  const newest = l => l.reduce((m, x) => x.date > m ? x.date : m, '');
  return [...autoDeposits(f.auto, newest(sent.filter(r => r.cents > 0)), newest(S.wfEvents), START(f) && START(f).date, today()), ...sent];
}
// Nothing is waiting to be invested by hand when the account's deposits are automatic.
function investOf(f) {
  const b = investState(START(f), investedIn(f), [...folderIncome(paychecks(), f.id), ...folderMoves(moves(), f.id)]);
  return f.auto ? {...b, due: 0} : b;
}
const ordinal = n => n + (n > 10 && n < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
function autoNote(f) {
  if (!f.auto) return '';
  const l = ((currentPlan(S.budgetPlans) || {}).lines || []).find(x => x.folderId === f.id), gap = l ? l.perPaycheckCents * 2 - f.auto.cents * f.auto.days.length : 0;
  return `<p>Wealthfront deposits ${fmtCents(f.auto.cents)} on the ${f.auto.days.map(ordinal).join(' and ')}. The app counts it for you.</p>${gap ? `<p class="small">Your budget sets aside ${fmtCents(l.perPaycheckCents)} each paycheck, which is ${fmtCents(Math.abs(gap))} a month ${gap > 0 ? 'more' : 'less'} than Wealthfront deposits.</p>` : ''}`;
}
const investFolders = () => foldersNow().filter(f => f.mode === 'external');
// What to invest right now: paychecks and moves into the folder, minus what you've already invested.
const investNow = (f, b) => `<div class="panel"><h2>Invest now</h2><p class="left"><b class="num">${fmtCents(Math.max(0, b.due))}</b></p>
    <p class="small">${b.due > 0 ? 'From your paychecks and anything you moved here, minus what you’ve invested since.' : b.due < 0 ? `You’ve invested ${fmtCents(-b.due)} more than planned, so that comes off the next paycheck.` : 'You’re all caught up. This goes up when you tap “I got paid” on Home.'}</p>
    <button class="btn" data-act="invested" data-id="${esc(f.id)}">I invested some</button></div>`;
function investPanel(f, b) {
  const row = (name, cents) => `<li><span class="muted">${name}</span><span class="num">${fmtCents(cents)}</span></li>`;
  return `<div class="panel"><h2>Total invested</h2><ul class="lines">${START(f) ? row(`By ${fmtDate(START(f).date)}`, b.before) + row('Since then', b.put) : ''}<li><b>Total</b><span class="num"><b>${fmtCents(b.total)}</b></span></li></ul>${autoNote(f)}
    <p class="small">This is the money you’ve put in, not what it’s worth now.${START(f) ? '' : ' It only includes transfers in your uploads and ones you’ve logged. Set the total to include earlier ones.'}</p>
    <button class="btn sec" data-act="setStart" data-id="${esc(f.id)}">Set the total</button></div>`;
}
const investCards = () => investFolders().map(f => ({f, b: investOf(f)})).filter(x => x.b.due > 0).map(({f, b}) => `<button type="button" class="fcard" data-act="invested" data-id="${esc(f.id)}"><span class="b"><b>Invest ${fmtCents(b.due)} now</b><small>Tap here once you’ve invested it</small></span>${ICONS.next}</button>`).join('');
const leftHTML = c => `<span class="used"><b class="num">${fmtCents(c)}</b></span>`;
// Your share of card purchases on bills you haven't paid yet.
function unpaidCards() {
  const cuts = paidThrough(S.bills, today());
  return S.transactions.filter(x => CARDS.includes(x.account) && x.postedDate > (cuts[x.account] || '')).reduce((t, x) => t + myShare(spentCents(x), (S.sorted.get(x.id) || {}).share), 0);
}
// Everything in your folders right now. Investing accounts aren't part of it, but money waiting to be invested is mentioned.
function totalCard(href) {
  const has = startable().map(balanceOf).filter(Boolean); if (!has.length) return '';
  const wait = investFolders().reduce((t, f) => t + Math.max(0, investOf(f).due), 0), skip = startable().length - has.length;
  const sub = [wait && `Plus ${fmtCents(wait)} waiting to be invested`, skip && `${plural(skip, 'folder')} not entered yet`].filter(Boolean).join('. ');
  return `<a class="fcard t9 lone" href="${href}"><span class="b"><b>In your folders</b>${sub ? `<small>${sub}</small>` : ''}</span>${leftHTML(has.reduce((t, b) => t + b.left, 0))}${ICONS.next}</a>`;
}
function balancePanel(f, b) {
  if (!b) return `<div class="panel"><h2>In this folder</h2><p>Enter how much is in this folder now, and it will keep count from there.</p><button class="btn sec" data-act="setStart" data-id="${esc(f.id)}">Enter current total</button></div>`;
  const row = (name, cents) => `<li><span class="muted">${name}</span><span class="num">${fmtFlow(cents)}</span></li>`, day = fmtDate(START(f).date);
  return `<div class="panel"><h2>In this folder</h2><ul class="lines"><li><span class="muted">In the folder on ${day}</span><span class="num">${fmtCents(b.start)}</span></li>
    ${row('Paychecks since', b.paychecks)}${b.moved ? row(b.moved > 0 ? 'Moved in since' : 'Moved out since', b.moved) : ''}${row('Purchases since', -b.spent)}
    <li><b>Now</b><span class="num"><b>${fmtCents(b.left)}</b></span></li></ul><button class="btn sec" data-act="setStart" data-id="${esc(f.id)}">Update current total</button></div>`;
}
const startable = () => foldersNow().filter(f => f.mode !== 'external');
function startCard() {
  if (!startable().length || startable().some(START)) return '';
  return `<a class="fcard t9 lone" href="#/amounts"><span class="b"><b>See how much is in each folder</b><small>Enter what each one holds now</small></span>${ICONS.next}</a>`;
}
const countingNote = () => 'Next time you’re paid, tap “I got paid” on Home to add it to your folders.';
const makeStart = (cents, at = Date.now()) => ({cents, date: today(), at});
const makeInvestStart = (f, cents, at = Date.now()) => ({cents, owed: investOf(f).due, date: today(), at});   // what's waiting to be invested stays the same
async function saveStarts(list) { S.settings.starts = {...S.settings.starts, ...list}; await saveSettings(); }
async function setStart(id) {
  const f = S.folders.find(x => x.id === id), inv = f.mode === 'external';
  const r = await openSheet({title: f.name, body: inv ? `${field('now', 'Total you’ve put in, up to now', '')}<p class="small muted">Count only money you’ve added, not gains or losses. New transfers are added to this.</p>` : `${field('now', 'In this folder now', '')}<p class="small muted">${esc(countingNote())}</p>`, buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Save', v: 'ok'}],
    read: (v, el) => { const t = $('[name=now]', el).value.trim(), c = parseCents(t); return c == null || c < 0 ? 'Enter an amount like 125 or 125.50' : {cents: c}; }});
  if (!r) return;
  await saveStarts({[id]: inv ? makeInvestStart(f, r.data.cents) : makeStart(r.data.cents)}); const y = scrollY; render(); scrollTo(0, y); toast('Saved');
}
function viewAmounts() {
  setTop('Current totals', {back: '#/settings'});
  if (!foldersNow().length) { location.replace('#/budget'); return; }
  const owed = unpaidCards();
  appEl().innerHTML = `<div class="panel"><p>Enter what each folder holds right now. Only new purchases, paychecks and moves will change it. Leave a folder blank to skip it or keep its current count.</p><p>${esc(countingNote())}</p>
      ${owed ? `<p>You haven’t paid for ${fmtCents(owed)} of card purchases yet. Those won’t come out of these folders, so leave that much out of your totals if you want it set aside.</p>` : ''}</div>
    <div class="panel"><ul class="lines">${startable().map(f => { const b = balanceOf(f); return `<li class="startrow"><label for="st_${esc(f.id)}">${folderTag(f.id)}${b ? `<br><span class="muted small">${fmtCents(b.left)} now</span>` : ''}</label><input id="st_${esc(f.id)}" data-start="${esc(f.id)}" inputmode="decimal" autocomplete="off" placeholder="0.00"></li>`; }).join('')}<li><b>Total</b><b class="num" id="startSum"></b></li></ul></div>
    ${investFolders().length ? `<div class="panel"><p>For investing, enter the total you’ve put in so far, not what it’s worth.</p><ul class="lines">${investFolders().map(f => `<li class="startrow"><label for="st_${esc(f.id)}">${folderTag(f.id)}<br><span class="muted small">${fmtCents(investOf(f).total)} counted now</span></label><input id="st_${esc(f.id)}" data-start="${esc(f.id)}" inputmode="decimal" autocomplete="off" placeholder="0.00"></li>`).join('')}</ul></div>` : ''}
    <div class="savebar"><button class="btn" data-act="saveAmounts">Save</button></div>`;
  sumStarts();
}
// Adds up what you've typed, using a folder's current amount where you've left it blank.
function sumStarts() {
  $('#startSum').textContent = fmtCents(startable().reduce((t, f) => { const i = $(`[data-start="${CSS.escape(f.id)}"]`), c = i.value.trim() ? parseCents(i.value) : (balanceOf(f) || {left: 0}).left; return t + (c || 0); }, 0));
}
document.addEventListener('input', e => { if (e.target.dataset.start && $('#startSum')) sumStarts(); });
async function saveAmounts() {
  const list = {}, at = Date.now(); let bad = null;
  for (const i of $$('[data-start]')) {
    const c = i.value.trim() ? parseCents(i.value) : undefined, wrong = c === null || c < 0;
    i.setAttribute('aria-invalid', String(wrong)); if (wrong) bad ??= i; else if (c !== undefined) { const f = S.folders.find(x => x.id === i.dataset.start); list[f.id] = f.mode === 'external' ? makeInvestStart(f, c, at) : makeStart(c, at); }
  }
  if (bad) { bad.focus(); toast('Enter amounts like 125 or 125.50'); return; }
  const n = Object.keys(list).length; if (!n) { toast('Enter at least one amount'); return; }
  await saveStarts(list); location.hash = '#/budget'; toast(`Saved ${plural(n, 'folder')}`);
}

/* ---------- I got paid ---------- */
async function gotPaid() {
  const now = today(), plan = currentPlan(S.budgetPlans), usual = plan.expectedPaycheckCents;
  const first = await openSheet({title: 'You got paid', body: `${field('date', 'Date', now, `type="date" max="${now}"`)}${field('amount', 'Amount', inputCents(usual))}
      <label class="check" data-for="usual" hidden><input type="checkbox" name="usual"><span>This is my usual amount from now on</span></label>`,
    onOpen: el => { const a = $('[name=amount]', el), show = () => { const c = parseCents(a.value.trim()); $('[data-for=usual]', el).hidden = !(c > 0 && c !== usual); }; a.addEventListener('input', show); show(); },
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Next', v: 'ok'}],
    read: (v, el) => {
      const date = parseISO($('[name=date]', el).value), cents = parseCents($('[name=amount]', el).value.trim());
      if (!date || date > now) return 'Choose today or an earlier date'; if (cents == null || cents <= 0) return 'Enter an amount like 1250 or 1250.50';
      const keep = cents !== usual && $('[name=usual]', el).checked, next = keep ? computePlan({...plan, expectedPaycheckCents: cents}, S.folders) : null;
      if (next && next.over) return `That’s ${fmtCents(next.over)} less than your folders need. Lower some amounts on the Budget tab first.`;
      const use = next && next.canSave ? {...plan, expectedPaycheckCents: cents, lines: next.lines} : plan, r = splitPaycheck(use, S.folders, date, cents);
      if (r.short) return `That’s ${fmtCents(r.short)} less than your folders need. Lower some amounts on the Budget tab first.`;
      return r.lines ? {date, cents, lines: r.lines, use} : 'Save your budget first, so the app knows where the money goes';
    }});
  if (!first) return;
  const {date, cents, lines} = first.data, near = paychecks().find(p => Math.abs(dayNumber(p.date) - dayNumber(date)) <= 7);
  const ok = await openSheet({title: `Add ${fmtCents(cents)} to your folders?`, body: `${near ? `<p class="probs"><b>You already added ${fmtCents(near.cents)} for ${fmtDate(near.date)}.</b> Only continue if this is a different paycheck.</p>` : ''}
      <ul class="lines">${foldersNow().flatMap(f => lines.filter(l => l.folderId === f.id)).map(l => `<li>${folderTag(l.folderId)}<span class="num">+${fmtCents(l.cents)}</span></li>`).join('')}</ul>`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Add paycheck', v: 'ok'}]});
  if (!ok) return;
  const at = Date.now(), use = first.data.use;
  if (use !== plan) {
    await writeBudget(S.folders, {...use, id: newId('plan'), effectiveFrom: nextPayday(now), note: 'New usual paycheck', createdAt: at, updatedAt: at});
    if (D && D.dirty) { D.plan.expectedPaycheckCents = cents; D.base = currentPlan(S.budgetPlans); } else D = null;
  }
  await saveSession({id: newId('pay'), type: 'paycheck', date, at, updatedAt: at, cents, lines});
  render(); toast('Paycheck added');
}
function viewPaychecks() {
  setTop('Paychecks and moves', {back: '#/settings'});
  const list = paychecks(), moved = moves();
  appEl().innerHTML = `${list.length ? `<div class="panel"><h2>Paychecks</h2><ul class="lines">${list.map(p => `<li><span><span class="num">${fmtCents(p.cents)}</span><br><span class="muted small">${fmtDate(p.date)}</span></span><button class="link" data-act="removePaycheck" data-id="${esc(p.id)}">Remove</button></li>`).join('')}</ul></div>`
    : '<div class="empty"><h2>No paychecks yet</h2><p>Tap “I got paid” on Home when one arrives.</p></div>'}
    ${moved.length ? `<div class="panel"><h2>Moves</h2><ul class="lines">${moved.map(m => `<li><span>${esc(folderName(m.fromId))} to ${esc(folderName(m.toId))}<br><span class="muted small">${fmtCents(m.cents)} on ${fmtDate(m.date)}</span></span><button class="link" data-act="removeMove" data-id="${esc(m.id)}">Remove</button></li>`).join('')}</ul></div>` : ''}`;
}
async function removePaycheck(id) {
  const p = paychecks().find(x => x.id === id); if (!p) return;
  // A deleted folder's money already moved, so it can't be taken back out.
  if (p.lines.some(l => (S.folders.find(f => f.id === l.folderId) || {archived: true}).archived)) { toast('A folder in this paycheck was deleted since. Update your current totals instead.', 5000); return; }
  if (!await confirmSheet('Remove this paycheck?', `${fmtCents(p.cents)} from ${fmtDate(p.date)} will come back out of your folders. Folders whose current total you’ve updated since then won’t change.`, 'Remove')) return;
  await deleteSession(id); render(); toast('Paycheck removed');
}
