// The Budget tab: change your paycheck and folder amounts, save them as a new version, and look back at old ones.
// You always edit a draft. Nothing changes until you tap Save.
'use strict';

let D = null;   // the draft: {plan, folders, base, dirty}
const inputCents = c => `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)}.${pad(Math.abs(c) % 100)}`;
const newId = p => `${p}|${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const copy = x => JSON.parse(JSON.stringify(x));
const folderIn = id => D.folders.find(f => f.id === id);
const lineOf = id => D.plan.lines.find(l => l.folderId === id);

function startDraft(from, dirty = false) {
  const now = today(), folders = copy(S.folders), p = copy(from), active = folders.filter(f => !f.archived);
  const next = nextPayday(now), start = from.effectiveFrom > now && !dirty ? from.effectiveFrom : next;
  if (!active.some(f => f.id === p.remainderFolderId)) p.remainderFolderId = (currentPlan(S.budgetPlans) || {}).remainderFolderId;
  for (const f of active) if (!p.lines.some(l => l.folderId === f.id)) p.lines.push(zeroLine(f.id));
  D = {plan: {...p, effectiveFrom: start > next || from.effectiveFrom > now ? start : next, note: ''}, folders, base: currentPlan(S.budgetPlans), dirty};
}
const zeroLine = id => ({folderId: id, inputMode: 'paycheck', inputValue: 0, perPaycheckCents: 0, abSplit: null});
const compute = () => computePlan(D.plan, D.folders);

/* ---------- the editor ---------- */
function viewBudget() {
  setTop('Budget plan', {gear: true});
  if (!S.budgetPlans.length && !D) {
    appEl().innerHTML = `<div class="empty"><h2>No budget yet</h2><p>Load your setup file to fill in your folders and amounts, or start with a basic list and enter your own.</p></div>
      <button class="btn" data-act="loadSetup">Load setup file</button><div class="row"><button class="btn sec" data-act="startEmpty">Start with a basic list</button></div>`;
    return;
  }
  if (!D) startDraft(currentPlan(S.budgetPlans));
  const archived = D.folders.filter(f => f.archived && !f.deleted);
  appEl().innerHTML = `${startCard()}${totalCard('#/amounts')}${S.budgetPlans.length ? '' : `<div class="panel pay"><label class="f" for="pay">Each paycheck</label><input id="pay" inputmode="decimal" autocomplete="off" value="${inputCents(D.plan.expectedPaycheckCents)}"></div>`}
    <div class="sumbar" id="sumbar" hidden></div>
    <div class="fcards">${sortedFolders().map(cardHTML).join('')}</div>
    <div class="row"><button class="btn sec" data-act="addFolder">Add a folder</button></div>
    ${archived.length ? `<div class="panel"><h2>Archived</h2><ul class="lines">${archived.map(f => `<li><span>${esc(f.name)}</span><button class="link" data-act="unarchive" data-id="${esc(f.id)}">Bring back</button></li>`).join('')}</ul></div>` : ''}
    ${DRAFTBAR}`;
  refreshBudget();
}
const DRAFTBAR = '<div class="savebar" id="draftbar" hidden><div class="row"><button class="btn sec" data-act="discardDraft">Discard</button><button class="btn" id="saveDraft" data-act="saveDraft">Save…</button></div></div>';
const sortedFolders = () => byAmount(D.folders, compute().lines);
// Spreads the 16 card colors, in order, over however many folders there are.
const tintAt = (i, n) => `t${Math.round(i * 15 / Math.max(1, n - 1))}`, tintIn = (l, f) => tintAt(l.indexOf(f), l.length), tint = f => tintIn(sortedFolders(), f);
// A folder's name on its card color, for the other screens.
function folderTag(id) { const l = foldersNow(), f = l.find(x => x.id === id); return f ? `<span class="tag ${tintIn(l, f)}">${esc(f.name)}</span>` : ''; }
function cardHTML(f) {
  const id = esc(f.id), bal = balanceOf(f);
  return `<a class="fcard ${tint(f)}" href="#/folder/${encodeURIComponent(f.id)}"><span class="b"><b>${esc(f.name)}</b><small><span class="num" data-amt="${id}"></span> each paycheck</small><small class="bwarn" data-warn="${id}" hidden></small></span>
    ${bal ? leftHTML(bal.left) : f.mode === 'external' && S.folders.some(x => x.id === f.id) ? leftHTML(investOf(f).total) : ''}${ICONS.next}</a>`;
}
function amountHTML(f, c) {
  const l = c.lines.find(x => x.folderId === f.id), id = esc(f.id), rem = f.id === D.plan.remainderFolderId;
  const amount = rem || l.inputMode === 'target' ? `<span><span class="fixed num" data-amt="${id}"></span> each paycheck</span>`
    : `<span class="stepper"><button type="button" data-step="-1" data-id="${id}" aria-label="Less">−</button><input inputmode="decimal" autocomplete="off" data-in="${id}" aria-label="Amount ${INPUT_MODES[l.inputMode]}" value="${inputCents(l.inputValue)}"><button type="button" data-step="1" data-id="${id}" aria-label="More">+</button></span>`;
  return `<div class="amtrow">${amount}${rem ? '' : `<button type="button" class="chip" data-act="editAmount" data-id="${id}">${INPUT_MODES[l.inputMode]}</button>`}</div>${rem ? '<p class="small">Whatever your other folders don’t use</p>' : ''}<p class="beq num" data-eq="${id}"></p><p class="bwarn" data-warn="${id}" hidden></p>`;
}
const short = c => c % 100 ? fmtCents(c) : fmtCents(c).slice(0, -3);   // "$1,280" when there are no cents
function eqText(l) {
  const p = l.perPaycheckCents, parts = [`${short(p * 2)}/mo`, `${short(p * PAYCHECKS_PER_YEAR)}/yr`];
  if (!['paycheck', 'target', 'remainder'].includes(l.inputMode)) parts.unshift(`${short(p)}/paycheck`);
  if (l.abSplit) parts.unshift(`${short(l.abSplit.aCents)} mid-month, ${short(l.abSplit.bCents)} end of month`);
  if (l.inputMode === 'target') parts.unshift(`${short(l.inputValue.targetCents)} by ${fmtDate(l.inputValue.date)}`);
  const drift = yearlyDrift(l); if (drift) parts.push(`rounding ${drift > 0 ? 'adds' : 'drops'} ${fmtCents(Math.abs(drift))}/yr`);
  return parts.map(x => `<span>${esc(x)}</span>`).join(' ');
}
// Updates the numbers in place, so the keyboard stays open while you type.
function refreshBudget() {
  const c = compute(), warn = planWarnings(c, D.folders, D.plan.effectiveFrom);
  for (const l of c.lines) {
    const id = CSS.escape(l.folderId), eq = $(`[data-eq="${id}"]`), am = $(`[data-amt="${id}"]`), w = $(`[data-warn="${id}"]`);
    if (eq) eq.innerHTML = eqText(l);
    if (am) am.textContent = fmtCents(l.perPaycheckCents);
    if (w) { w.hidden = !warn[l.folderId]; w.textContent = (warn[l.folderId] || []).join('. '); }
  }
  const take = whereToTake(c, D.folders), uneven = c.restA !== c.restB;
  $('#sumbar').innerHTML = c.over ? `<p class="over">Over-assigned by <b class="num">${fmtCents(c.over)}</b>${uneven ? ` on the ${c.restA < c.restB ? 'mid-month' : 'end-of-month'} paycheck` : ''}</p>
      ${take.length ? `<div class="takes">${take.map(l => `<button type="button" class="chip" data-act="takeFrom" data-id="${esc(l.folderId)}">Take it from ${esc(folderIn(l.folderId).name)}</button>`).join('')}</div>` : '<p class="small">Lower some amounts to fit your paycheck.</p>'}`
    : c.errors.length ? `<p class="small">${esc(c.errors[0].text)}.</p>` : '';
  $('#sumbar').hidden = !c.over && !c.errors.length;   // only there when something needs fixing
  $('#draftbar').hidden = !D.dirty; $('#saveDraft').disabled = !c.canSave;
}
function changed(redraw) { D.dirty = true; if (redraw) { const y = scrollY; render(); scrollTo(0, y); } else refreshBudget(); }

// Sets a typed value. A split between paychecks moves by the same amount on both.
function setValue(l, value) {
  const before = perPaycheck(l.inputMode, l.inputValue, {payCents: D.plan.expectedPaycheckCents});
  l.inputValue = Math.max(0, value);
  const d = perPaycheck(l.inputMode, l.inputValue, {payCents: D.plan.expectedPaycheckCents}) - before;
  if (l.abSplit) { const a = l.abSplit.aCents + d, b = l.abSplit.bCents + d; l.abSplit = a >= 0 && b >= 0 ? {aCents: a, bCents: b} : null; }
}
document.addEventListener('input', e => {
  const t = e.target; if (!D || !(t.id === 'pay' || t.dataset.in)) return;
  const v = parseCents(t.value || '0'), ok = v != null && v >= 0;
  t.setAttribute('aria-invalid', String(!ok));
  if (!ok) return;
  if (t.id === 'pay') { for (const l of D.plan.lines) if (l.inputMode === 'percent') l.abSplit = null; D.plan.expectedPaycheckCents = v; } else setValue(lineOf(t.dataset.in), v);
  changed();
});
document.addEventListener('focusin', e => { if (e.target.id === 'pay' || e.target.dataset.in) setTimeout(() => e.target.select && e.target.select(), 0); });
// Leaving a field shows the amount that's really in the draft.
document.addEventListener('focusout', e => {
  const t = e.target; if (!D || !(t.id === 'pay' || t.dataset.in)) return;
  t.value = inputCents(t.id === 'pay' ? D.plan.expectedPaycheckCents : lineOf(t.dataset.in).inputValue); t.setAttribute('aria-invalid', 'false');
});
// The + and − buttons: $5 a tap (1% for percentages), $25 at a time while held.
let hold = null;
function step(btn, big) {
  const l = lineOf(btn.dataset.id), unit = l.inputMode === 'percent' ? (big ? 500 : 100) : (big ? 2500 : 500);
  setValue(l, l.inputValue + unit * Number(btn.dataset.step));
  $(`[data-in="${CSS.escape(l.folderId)}"]`).value = inputCents(l.inputValue); changed();
}
const stopHold = () => { if (hold) { clearTimeout(hold.t); clearInterval(hold.i); setTimeout(() => { hold = null; }, 0); } };
document.addEventListener('pointerdown', e => {
  const b = e.target.closest('[data-step]'); if (!b) return;
  hold = {used: false}; const h = hold;
  h.t = setTimeout(() => { h.used = true; step(b, true); h.i = setInterval(() => step(b, true), 350); }, 500);
});
for (const ev of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(ev, stopHold);
document.addEventListener('scroll', stopHold, {passive: true});
document.addEventListener('click', e => { const b = e.target.closest('[data-step]'); if (b && !(hold && hold.used)) step(b, false); });
document.addEventListener('contextmenu', e => { if (e.target.closest('[data-step]')) e.preventDefault(); });

/* ---------- how an amount is entered ---------- */
const field = (name, label, value = '', attrs = 'inputmode="decimal"') => `<label class="f" for="s_${name}">${label}</label><input id="s_${name}" name="${name}" autocomplete="off" ${attrs} value="${esc(value)}">`;
const options = (o, cur) => Object.entries(o).map(([k, v]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(v)}</option>`).join('');
const readMoney = (el, name) => { const v = parseCents(($(`[name=${name}]`, el) || {}).value || '0'); return v != null && v >= 0 ? v : null; };
function putInThisYear(f) {
  const y = D.plan.effectiveFrom.slice(0, 4), names = [f.name, ...(f.aliases || [])].map(normDesc);
  return Math.max(0, -S.wfEvents.filter(x => x.kind === 'contribution' && x.date.startsWith(y) && names.includes(normDesc(x.folderName))).reduce((t, x) => t + x.amountCents, 0));
}
async function editAmount(id) {
  const f = folderIn(id), l = lineOf(id), rem = id === D.plan.remainderFolderId, cur = compute().lines.find(x => x.folderId === id);
  if (rem) return;
  const t = l.inputMode === 'target' ? l.inputValue : {targetCents: f.targetCents || 0, savedCents: 0, date: ''};
  const done = f.yearLimitCents ? putInThisYear(f) : 0, max = f.yearLimitCents ? maxForYear(f.yearLimitCents, done, D.plan.effectiveFrom) : 0;
  const r = await openSheet({title: f.name, body: `<label class="f" for="s_mode">Enter it as</label><select id="s_mode" name="mode">${options(INPUT_MODES, l.inputMode)}</select>
      <div data-for="amount">${field('amount', 'Amount', l.inputMode === 'target' ? inputCents(cur.perPaycheckCents) : inputCents(l.inputValue))}</div>
      <div data-for="target">${field('target', 'Amount you need', inputCents(t.targetCents))}${field('saved', 'Already saved', inputCents(t.savedCents))}${field('date', 'By', t.date, 'type="date"')}</div>
      <p data-for="remainder">This folder will get the rest of each paycheck, after your other folders. ${esc(folderIn(D.plan.remainderFolderId).name)} will keep its current amount instead.</p>
      <div data-for="split"><label class="check"><input type="checkbox" name="split"${l.abSplit ? ' checked' : ''}><span>Different amounts on each paycheck</span></label>
        <div data-for="ab">${field('a', 'Mid-month paycheck', inputCents(cur.abSplit ? cur.abSplit.aCents : cur.perPaycheckCents))}${field('b', 'End-of-month paycheck', inputCents(cur.abSplit ? cur.abSplit.bCents : cur.perPaycheckCents))}</div></div>
      ${max ? `<p class="small muted">To reach the ${fmtCents(f.yearLimitCents)} limit in ${D.plan.effectiveFrom.slice(0, 4)}: ${fmtCents(max)} per paycheck${done ? `, after the ${fmtCents(done)} you’ve already put in` : ''}. <button type="button" class="link" data-max>Use this</button></p>` : ''}`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Done', v: 'ok'}],
    onOpen: el => {
      const mode = $('[name=mode]', el), split = $('[name=split]', el);
      const show = () => { const m = mode.value; for (const [k, on] of Object.entries({amount: !['target', 'remainder'].includes(m) && !split.checked, target: m === 'target', remainder: m === 'remainder', split: m === 'paycheck', ab: split.checked})) $(`[data-for=${k}]`, el).hidden = !on; $('label[for=s_amount]', el).textContent = m === 'percent' ? 'Percent' : 'Amount'; };
      mode.addEventListener('change', () => { if (mode.value !== 'paycheck') split.checked = false; show(); }); split.addEventListener('change', show); show();
      const mx = $('[data-max]', el); if (mx) mx.addEventListener('click', () => { mode.value = 'paycheck'; split.checked = false; $('[name=amount]', el).value = inputCents(max); show(); });
    },
    read: (v, el) => {
      const mode = $('[name=mode]', el).value;
      if (mode === 'remainder') return {remainder: true};
      if (mode === 'target') {
        const targetCents = readMoney(el, 'target'), savedCents = readMoney(el, 'saved'), date = $('[name=date]', el).value;
        if (targetCents == null || savedCents == null) return 'Enter amounts like 125 or 125.50'; if (!targetCents) return 'Enter the amount you need';
        if (!parseISO(date) || !paydaysBetween(D.plan.effectiveFrom, date).length) return 'Choose a date with at least one paycheck before it';
        return {inputMode: mode, inputValue: {targetCents, savedCents, date}, abSplit: null};
      }
      if ($('[name=split]', el).checked) {
        const a = readMoney(el, 'a'), b = readMoney(el, 'b'); if (a == null || b == null) return 'Enter amounts like 125 or 125.50';
        if ((a + b) % 2) return 'The two amounts need to add up to an even number of cents';
        return {inputMode: 'paycheck', inputValue: (a + b) / 2, abSplit: a === b ? null : {aCents: a, bCents: b}};
      }
      const amt = readMoney(el, 'amount'); if (amt == null) return 'Enter an amount like 125 or 125.50';
      return {inputMode: mode, inputValue: amt, abSplit: null};
    }});
  if (!r) return;
  if (r.data.remainder) {
    const old = lineOf(D.plan.remainderFolderId), keep = Math.max(0, compute().rest);
    Object.assign(old, {inputMode: 'paycheck', inputValue: keep, abSplit: null}); D.plan.remainderFolderId = id;
    Object.assign(l, {inputMode: 'remainder', inputValue: null, abSplit: null});
  } else Object.assign(l, r.data);
  changed(true);
}

/* ---------- folders ---------- */
async function editFolder(id) {
  const isNew = !id, f = isNew ? {id: newId('f'), name: '', class: 'sinking', mode: 'physical', aliases: [], archived: false} : folderIn(id), rem = id === D.plan.remainderFolderId;
  const money = c => c ? inputCents(c) : '';
  const r = await openSheet({title: isNew ? 'New folder' : f.name, body: `${field('name', 'Name', f.name, 'maxlength="40"')}
      <label class="f" for="s_held">Where the money is</label><select id="s_held" name="held">${options(HELD_IN, f.mode)}</select>
      ${field('aliases', 'Names in Wealthfront <span class="muted">(separate with commas)</span>', (f.aliases || []).join(', '), '')}
      ${field('need', 'Needed per year <span class="muted">(optional)</span>', money(f.yearNeedCents))}${field('limit', 'Yearly limit <span class="muted">(optional)</span>', money(f.yearLimitCents))}${field('target', 'Balance to build up to <span class="muted">(optional)</span>', money(f.targetCents))}
      <label class="check"><input type="checkbox" name="protected"${f.class === 'protected' ? ' checked' : ''}><span>Protected: never suggest taking money from it</span></label>
      ${f.mode === 'external' ? `${field('autoAmt', 'Automatic deposit <span class="muted">(optional)</span>', f.auto ? inputCents(f.auto.cents) : '')}${field('autoDays', 'Days of the month <span class="muted">(like 1, 16)</span>', f.auto ? f.auto.days.join(', ') : '')}` : ''}`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: isNew ? 'Add' : 'Done', v: 'ok'}],
    read: (v, el) => {
      if (v !== 'ok') return {};
      const name = $('[name=name]', el).value.trim(), need = readMoney(el, 'need'), limit = readMoney(el, 'limit'), target = readMoney(el, 'target');
      if (!name) return 'Give the folder a name';
      if (D.folders.some(x => x.id !== f.id && !x.deleted && normDesc(x.name) === normDesc(name))) return 'Another folder already has that name';
      const auto = {cents: readMoney(el, 'autoAmt'), days: (f.mode === 'external' ? $('[name=autoDays]', el).value : '').split(/[\s,]+/).filter(Boolean).map(Number)};
      if (f.mode === 'external' && (auto.cents || auto.days.length || auto.cents == null) && badAuto(auto)) return 'For automatic deposits, enter an amount and days from 1 to 28';
      if (need == null || limit == null || target == null) return 'Enter amounts like 125 or 125.50';
      return {name, class: $('[name=protected]', el).checked ? 'protected' : f.class === 'protected' ? 'sinking' : f.class, mode: $('[name=held]', el).value, aliases: [...new Set($('[name=aliases]', el).value.split(',').map(x => x.trim()).filter(Boolean))], ...(f.mode === 'external' && {auto: auto.cents ? auto : null}), yearNeedCents: need || null, yearLimitCents: limit || null, targetCents: target || null};
    }});
  if (!r) return;
  Object.assign(f, r.data);
  if (isNew) { f.order = Math.max(-1, ...D.folders.map(x => x.order)) + 1; D.folders.push(f); D.plan.lines.push(zeroLine(f.id)); }
  changed(true);
}
// Deleting is part of the draft, like any other change: it happens when you save.
async function deleteFolder(id) {
  const f = folderIn(id), others = sortedFolders().filter(x => x !== f), saved = S.folders.find(x => x.id === id);
  if (id === D.plan.remainderFolderId) return openSheet({title: `Can’t delete ${f.name} yet`, body: '<p>This folder gets the rest of each paycheck. Open another folder, tap the button next to its amount and choose “the rest”. Then you can delete this one.</p>', buttons: [{label: 'Close', v: 'cancel', cls: 'sec'}]});
  const c = compute(), cents = c.lines.find(l => l.folderId === id).perPaycheckCents, n = saved ? folderRows(id).length : 0, bal = saved && balanceOf(saved), rem = folderIn(D.plan.remainderFolderId);
  const usual = (S.rules.find(r => r.catchAll) || {}).folderId, first = others.some(x => x.id === usual) ? usual : '';
  const r = await openSheet({title: `Delete ${f.name}?`, body: `<label class="f" for="s_into">Move its purchases${bal ? ' and money' : ''} to</label><select id="s_into" name="into">${options(Object.fromEntries([['', 'Nowhere'], ...others.map(x => [x.id, x.name])]), first)}</select>
      ${cents ? `<label class="check" data-for="amount"><input type="checkbox" name="amount" checked><span>Move its ${fmtCents(cents)} per paycheck too</span></label>` : ''}<p class="small muted" id="s_what"></p>`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Delete', v: 'ok'}],
    onOpen: el => {
      const into = $('[name=into]', el), amount = $('[name=amount]', el);
      const show = () => {
        const t = others.find(x => x.id === into.value), parts = [];
        if (amount) $('[data-for=amount]', el).hidden = !t || t === rem;
        if (n) parts.push(t ? `${plural(n, 'purchase')} will move to ${t.name}, and so will new ones like them.` : `${plural(n, 'purchase')} will be sorted again. Some may need a folder.`);
        if (bal && bal.left) parts.push(!t ? `The ${fmtCents(bal.left)} it has now will no longer be counted.` : t.mode === 'external' ? `The ${fmtCents(bal.left)} here will be added to what you have to invest.` : START(t) ? '' : `${t.name} has no current total yet, so enter one after you save.`);
        if (saved && f.mode === 'external' && investOf(f).total) parts.push(t && t.mode === 'external' ? `The ${fmtCents(investOf(f).total)} you’ve put in will be added to ${t.name}.` : `The ${fmtCents(investOf(f).total)} you’ve put in will no longer be counted.`);
        if (cents && !(t && t !== rem && amount.checked)) parts.push(`Its ${fmtCents(cents)} per paycheck will go to ${rem.name}.`);
        $('#s_what', el).textContent = parts.filter(Boolean).join(' ');
      };
      into.addEventListener('change', show); if (amount) amount.addEventListener('change', show); show();
    },
    read: (v, el) => ({into: $('[name=into]', el).value, amount: !!cents && $('[name=amount]', el).checked})});
  if (!r) return;
  if (r.data.into && r.data.amount) giveAmount(D.plan, c, id, r.data.into);
  if (saved) Object.assign(f, {archived: true, deleted: true, into: r.data.into || null});
  else { D.folders.splice(D.folders.indexOf(f), 1); D.plan.lines = D.plan.lines.filter(l => l.folderId !== id); }
  D.dirty = true; if (location.hash === '#/budget') render(); else location.hash = '#/budget';
  toast(`${f.name} will be deleted when you save`, 4000);
}
function unarchive(id) { folderIn(id).archived = false; if (!lineOf(id)) D.plan.lines.push(zeroLine(id)); changed(true); }

/* ---------- saving ---------- */
const diffHTML = d => d.length ? `<ul class="lines">${d.map(x => `<li><span>${esc(x.name)}</span><span class="num">${fmtCents(x.from)} → ${fmtCents(x.to)}</span></li>`).join('')}</ul>` : '<p class="muted">No amounts changed.</p>';
async function saveDraft() {
  const c = compute(); if (!c.canSave) return;
  const diff = D.base ? diffPlans(D.base, c, D.folders) : [], first = !S.budgetPlans.length;
  if (!first && !diff.length) { await writeBudget(D.folders); D = null; render(); toast('Folders saved'); return; }
  const r = await openSheet({title: first ? 'Save your budget?' : 'Save these changes?', body: `${first ? '' : diffHTML(diff)}<p class="small muted">Your next paycheck will use these amounts.</p>${field('note', 'Note <span class="muted">(optional)</span>', '', 'maxlength="120"')}`,
    buttons: [{label: 'Cancel', v: 'cancel', cls: 'sec'}, {label: 'Save', v: 'ok'}], read: (v, el) => ({note: $('[name=note]', el).value.trim()})});
  if (!r) return;
  const at = Date.now();
  await writeBudget(D.folders, {id: newId('plan'), effectiveFrom: D.plan.effectiveFrom, expectedPaycheckCents: D.plan.expectedPaycheckCents, remainderFolderId: D.plan.remainderFolderId, note: r.data.note, createdAt: at, updatedAt: at, lines: c.lines});
  D = null; render(); toast('Saved');
}
async function discardDraft() { if (await confirmSheet('Discard your changes?', 'Your saved budget stays as it was.', 'Discard')) { D = null; render(); } }

/* ---------- setup ---------- */
async function loadSetup() {
  const [f] = await pickFiles('#setupInput'); if (!f) return;
  let s; try { s = readSetup(await f.text()); } catch (e) { toast(e.message, 5000); return; }
  const c = computePlan(s.plan, s.folders);
  const gone = S.folders.filter(f => !f.archived && !s.folders.some(x => x.id === f.id)), again = S.budgetPlans.length > 0;
  const into = id => s.merge[id] && s.folders.find(f => f.id === s.merge[id]).name, joined = gone.filter(f => into(f.id)), dropped = gone.filter(f => !into(f.id));
  const back = s.folders.filter(f => (S.folders.find(x => x.id === f.id) || {}).deleted);
  const canRules = again && !gone.length && s.rules.length && s.rules.every(r => r.share === 0 || S.folders.some(f => f.id === r.folderId));
  const ok = await openSheet({title: 'Use this setup file?', stack: true, body: `<ul class="lines"><li><span class="muted">Paycheck</span><span class="num">${fmtCents(s.plan.expectedPaycheckCents)}</span></li>${s.folders.map(x => `<li><span>${esc(x.name)}</span><span class="num">${fmtCents((c.lines.find(l => l.folderId === x.id) || {perPaycheckCents: 0}).perPaycheckCents)}</span></li>`).join('')}${s.rules.length ? `<li><span class="muted">Sorting rules</span><span>${s.rules.length}</span></li>` : ''}</ul>
      ${again ? `<p>${canRules ? 'Choose “Only the sorting rules” to keep your folders and amounts as they are. Otherwise, these' : 'These'} amounts replace yours. Your earlier ones stay in Budget history.${joined.map(f => ` ${esc(f.name)} becomes part of ${esc(into(f.id))}.`).join('')}${dropped.length ? ` ${esc(dropped.map(f => f.name).join(', '))} will be archived.` : ''}${back.length ? ` Folders you deleted that will come back${canRules ? ' if you load the folders' : ''}: ${esc(back.map(f => f.name).join(', '))}.` : ''}</p>` : ''}<p class="small muted">You can change any of this afterward.</p>`, buttons: [...(canRules ? [{label: 'Only the sorting rules', v: 'rules'}] : []), {label: canRules ? 'Rules, folders and amounts' : 'Use it', v: 'ok', cls: canRules ? 'plain' : ''}, {label: 'Cancel', v: 'cancel', cls: 'sec'}]});
  if (!ok) return;
  if (ok === 'rules') { await writeSetup(s); render(); toast('Sorting rules updated'); return; }
  const at = Date.now(); await writeSetup(s, {...s.plan, id: newId('plan'), createdAt: at, updatedAt: at});
  D = null; render(); toast('Budget loaded');
}
function startEmpty() {
  const s = starterBudget(today());
  D = {plan: s.plan, folders: s.folders, base: null, dirty: true}; viewBudget();
}

/* ---------- history ---------- */
function viewHistory() {
  setTop('Budget history', {back: '#/settings'});
  const made = [...S.budgetPlans].sort((a, b) => a.createdAt - b.createdAt), list = [...S.budgetPlans].sort(newestFirst);
  appEl().innerHTML = list.length ? list.map(p => {
    const before = made[made.indexOf(p) - 1], inUse = p === list[0];
    return `<div class="panel"><h2>Saved ${fmtDate(localDate(new Date(p.createdAt)))}</h2><p>${inUse ? 'In use now' : 'Past'}${p.note ? ` · ${esc(p.note)}` : ''}</p>
      ${before ? `<p class="small">Compared with the version saved before it:</p>${diffHTML(diffPlans(before, p, S.folders))}` : `<p>Your first budget. Paycheck ${fmtCents(p.expectedPaycheckCents)}.</p>`}
      ${inUse ? '' : `<div class="row"><button class="btn sec" data-act="reuse" data-id="${esc(p.id)}">Use these amounts again</button></div>`}</div>`;
  }).join('') : '<div class="empty"><p>Saved budgets will be listed here.</p></div>';
}
async function reusePlan(id) {
  if (D && D.dirty && !await confirmSheet('Replace your unsaved changes?', 'The amounts you were editing will be lost.', 'Replace')) return;
  startDraft(S.budgetPlans.find(p => p.id === id), true); location.hash = '#/budget'; toast('Check the amounts, then save', 3500);
}
function budgetCard() {
  if (!S.budgetPlans.length) return `<div class="panel"><h2>Budget</h2><p>Set up your folders and how much goes to each one.</p><a class="btn sec" href="#/budget">Set up budget</a></div>`;
  const p = currentPlan(S.budgetPlans), c = computePlan(p, S.folders.map(f => ({...f, archived: f.archived && !p.lines.some(l => l.folderId === f.id)})));
  const rem = S.folders.find(f => f.id === p.remainderFolderId);
  return `<div class="panel"><h2>Budget</h2><ul class="lines"><li><span class="muted">Paycheck</span><span class="num">${fmtCents(p.expectedPaycheckCents)}</span></li><li><span class="muted">To folders</span><span class="num">${fmtCents(c.assigned)}</span></li><li><span class="muted">To ${esc(rem.name)}</span><span class="num">${fmtCents(c.rest)}</span></li></ul></div>`;
}
const BUDGET_ACTIONS = {seeAccount: t => { T.q = T.month = T.folder = ''; T.account = t.dataset.id; T.limit = PAGE; location.hash = '#/activity'; }, deleteFolder: t => deleteFolder(t.dataset.id), loadSetup, startEmpty, saveDraft, discardDraft, addFolder: () => editFolder(null), editFolder: t => editFolder(t.dataset.id), editAmount: t => editAmount(t.dataset.id), unarchive: t => unarchive(t.dataset.id), reuse: t => reusePlan(t.dataset.id),
  takeFrom: t => { const c = compute(), i = D.plan.lines.findIndex(l => l.folderId === t.dataset.id); D.plan.lines[i] = takeFrom(c.lines.find(l => l.folderId === t.dataset.id), c.over); changed(true); }};
