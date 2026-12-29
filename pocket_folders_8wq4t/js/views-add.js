// Adding a transaction yourself, moving money between folders, and checking for doubles after an upload.
'use strict';

const ADD_ACCOUNTS = ['venmo', 'elan', 'capone', 'wf', 'cash'];
async function addTx(old, folderId = '') {
  const now = today(), last = S.quickAdds.filter(q => !q.invest).sort((a, b) => b.at - a.at)[0], q = old || {date: now, account: last ? last.account : 'venmo', cents: 0, description: '', pick: {folderId, share: null}};
  const usual = a => S.settings.shares[a] ?? 100, folders = foldersNow();
  const pick = folders.some(f => f.id === q.pick.folderId) ? q.pick.folderId : '';
  const r = await openSheet({title: old ? 'Edit transaction' : 'Add a transaction', stack: !!old, body: `<div class="two"><label class="f">Amount<input name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${q.cents ? inputCents(Math.abs(q.cents)) : ''}"></label>
        <label class="f">Type<select name="way">${options({out: 'Money out', in: 'Money in'}, q.cents < 0 ? 'in' : 'out')}</select></label></div>
      <label class="f">What it’s for<input name="what" autocomplete="off" maxlength="120" value="${esc(q.description)}"></label>
      <label class="f">Folder<select name="folder">${options({...(pick ? {} : {'': 'Choose a folder'}), ...Object.fromEntries(folders.map(f => [f.id, f.name]))}, pick)}</select></label>
      <div class="two"><label class="f">Paid with<select name="account">${options(Object.fromEntries(ADD_ACCOUNTS.map(a => [a, accountName(a)])), q.account)}</select></label>
        <label class="f">Your share<select name="share">${options({100: 'All of it', 50: 'Half'}, String(q.pick.share || usual(q.account)))}</select></label></div>
      <label class="f">Date<input name="date" type="date" max="${now}" value="${q.date}"></label>
      <p class="small muted">When you upload the real one, the app will match it to this so it only counts once.</p>`,
    buttons: old ? [{label: 'Save', v: 'ok'}, {label: 'Delete', v: 'delete', cls: 'plain'}, {label: 'Cancel', v: 'cancel', cls: 'sec'}] : [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Add', v: 'ok'}],
    onOpen: el => $('[name=account]', el).addEventListener('change', e => { $('[name=share]', el).value = String(usual(e.target.value)); }),
    read: (v, el) => {
      if (v === 'delete') return {remove: true};
      const get = n => $(`[name=${n}]`, el).value.trim(), cents = parseCents(get('amount')), date = parseISO(get('date'));
      if (cents == null || cents <= 0) return 'Enter an amount like 12 or 12.50'; if (!get('what')) return 'Say what it’s for'; if (!get('folder')) return 'Choose a folder'; if (!date || date > now) return 'Choose today or an earlier date';
      return {cents: get('way') === 'in' ? -cents : cents, date, account: get('account'), description: get('what'), pick: {folderId: get('folder'), share: +get('share')}};
    }});
  if (!r) return;
  if (r.data.remove) { await deleteManual(old.id); refreshPage(); toast('Deleted'); return; }
  await saveManual(old ? {...old, ...r.data} : {id: newId('quick'), at: Date.now(), matchedId: null, ...r.data}); refreshPage();
  toast(old ? 'Saved' : 'Added');
}
function refreshPage() { const y = scrollY; if ($('#txList')) drawList(); else render(); scrollTo(0, y); }

async function moveMoney(fromId = '') {
  const list = foldersNow(), name = f => { const b = balanceOf(f); return b ? `${f.name} (${fmtCents(b.left)})` : f.name; };
  const all = first => ({'': first, ...Object.fromEntries(list.map(f => [f.id, name(f)]))});
  const r = await openSheet({title: 'Move money', body: `<label class="f">From<select name="from">${options(all('Choose a folder'), fromId)}</select></label><label class="f">To<select name="to">${options(all('Choose a folder'), '')}</select></label>
      ${field('amount', 'Amount', '')}`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Move', v: 'ok'}],
    read: (v, el) => {
      const from = $('[name=from]', el).value, to = $('[name=to]', el).value, cents = parseCents($('[name=amount]', el).value.trim());
      if (!from || !to) return 'Choose both folders'; if (from === to) return 'Choose two different folders'; if (cents == null || cents <= 0) return 'Enter an amount like 25 or 25.50';
      return {fromId: from, toId: to, cents};
    }});
  if (!r) return;
  const at = Date.now(); await saveSession({id: newId('move'), type: 'move', date: today(), at, updatedAt: at, ...r.data});
  refreshPage(); toast(`Moved ${fmtCents(r.data.cents)}`);
}
// Logging money you put into an investing folder, or editing one you logged.
async function invested(folderId, old) {
  const now = today(), f = S.folders.find(x => x.id === folderId), due = investOf(f).due;
  const r = await openSheet({title: old ? 'Edit investment' : 'You invested', stack: !!old, body: `${field('amount', 'Amount', old ? inputCents(old.cents) : due > 0 ? inputCents(due) : '')}${field('date', 'Date', old ? old.date : now, `type="date" max="${now}"`)}
      <p class="small muted">When you upload the real transfer, the app will match it to this so it only counts once.</p>`,
    buttons: old ? [{label: 'Save', v: 'ok'}, {label: 'Delete', v: 'delete', cls: 'plain'}, {label: 'Cancel', v: 'cancel', cls: 'sec'}] : [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Log it', v: 'ok'}],
    read: (v, el) => {
      if (v === 'delete') return {remove: true};
      const cents = parseCents($('[name=amount]', el).value.trim()), date = parseISO($('[name=date]', el).value);
      if (cents == null || cents <= 0) return 'Enter an amount like 250 or 250.50'; if (!date || date > now) return 'Choose today or an earlier date';
      return {cents, date};
    }});
  if (!r) return;
  if (r.data.remove) { await deleteManual(old.id); refreshPage(); toast('Deleted'); return; }
  await saveManual(old ? {...old, ...r.data} : {id: newId('quick'), at: Date.now(), matchedId: null, invest: true, account: 'wf', description: 'Invested', pick: {folderId, share: 100}, ...r.data});
  refreshPage(); toast(old ? 'Saved' : `Logged ${fmtCents(r.data.cents)}`);
}
const folderName = id => (S.folders.find(f => f.id === id) || {name: 'Deleted folder'}).name;
async function removeMove(id) {
  const m = moves().find(x => x.id === id); if (!m) return;
  if ([m.fromId, m.toId].some(i => (S.folders.find(f => f.id === i) || {archived: true}).archived)) { toast('One of these folders was deleted since. Update your current totals instead.', 5000); return; }
  if (!await confirmSheet('Remove this move?', `${fmtCents(m.cents)} will go back from ${folderName(m.toId)} to ${folderName(m.fromId)}. A folder whose current total you’ve updated since then won’t change.`, 'Remove')) return;
  await deleteSession(id); render(); toast('Move removed');
}

/* ---------- possible doubles ---------- */
const doublesCard = () => S.ask.length ? `<button type="button" class="fcard" data-act="checkDoubles"><span class="b"><b>${plural(S.ask.length, 'transaction')} might be counted twice</b><small>Check ${S.ask.length === 1 ? 'it' : 'them'} against your upload</small></span>${ICONS.next}</button>` : '';
const describe = x => `${x.description || 'No description'}, ${fmtFlow(flowOf(x))}, ${fmtDate(x.date)}, ${accountName(x.account)}`;
async function checkDoubles() {
  while (S.ask.length) {
    const {q, list} = S.ask[0];
    const r = await openSheet({title: 'Is this the same one?', body: `<p class="muted small">You added</p><p><b>${esc(describe(manualRow(q)))}</b></p><p class="muted small">From your upload</p>
        ${list.map((x, i) => `<label class="check"><input type="radio" name="same" value="${i}"${i ? '' : ' checked'}><span>${esc(describe(x))}</span></label>`).join('')}`,
      stack: true, buttons: [{label: 'Same one', v: 'same'}, {label: list.length > 1 ? 'None of these' : 'Not the same', v: 'none', cls: 'sec'}, {label: 'Decide later', v: 'cancel', cls: 'plain'}],
      read: (v, el) => ({x: v === 'same' ? list[+$('[name=same]:checked', el).value] : null})});
    if (!r) break;
    if (r.data.x) await writeLinks([{q, x: r.data.x}]); else await notMatch(q, list.map(x => x.id));
  }
  render(); if (!S.ask.length) toast('All checked');
}
const ADD_ACTIONS = {invested: t => invested(t.dataset.id), addTx: t => addTx(null, t.dataset.id), moveMoney: t => moveMoney(t.dataset.id), removeMove: t => removeMove(t.dataset.id), checkDoubles};
