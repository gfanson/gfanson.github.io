// Budget math: folders, amounts per paycheck, and plan versions. No page or storage code, so the tests can load it alone.
//
// A plan is {id, effectiveFrom, expectedPaycheckCents, remainderFolderId, note, createdAt, updatedAt, lines}.
// A line is {folderId, inputMode, inputValue, perPaycheckCents, abSplit}. perPaycheckCents is what counts;
// the mode and value remember how you typed it. Saved plans are never edited: each save adds a new one.
'use strict';

const PAYCHECKS_PER_YEAR = 24;
const CLASSES = {protected: 'Protected', sinking: 'Saved up for', everyday: 'Everyday', goal: 'Investing'};
const HELD_IN = {physical: 'Wealthfront folder', virtual: 'Main, tracked in this app', external: 'Outside account'};
const INPUT_MODES = {paycheck: 'per paycheck', week: 'per week', month: 'per month', year: 'per year', target: 'by a date', percent: '% of paycheck', remainder: 'the rest'};

/* ---------- paydays ----------
   Pay lands one business day before the 15th and before the last business day of the month. */
function isBankDay(day) {
  const d = new Date(day * 864e5), w = d.getUTCDay(), m = d.getUTCMonth(), n = d.getUTCDate();
  if (w === 0 || w === 6) return false;
  if (w !== 1) return true;
  // Monday holidays that can fall next to a payday: MLK Day, Presidents’ Day, Memorial Day, Columbus Day.
  return !((m === 0 || m === 1) && n >= 15 && n <= 21) && !(m === 4 && n >= 25) && !(m === 9 && n >= 8 && n <= 14);
}
const dayText = day => new Date(day * 864e5).toISOString().slice(0, 10);
function paydaysInMonth(y, m) {   // m = 1–12; [mid-month (A), end of month (B)]
  return [Date.UTC(y, m - 1, 15) / 864e5, Date.UTC(y, m, 0) / 864e5].map(day => {
    while (!isBankDay(day)) day--;
    do day--; while (!isBankDay(day));
    return dayText(day);
  });
}
// Paydays from one date through another, including both.
function paydaysBetween(from, to) {
  const out = []; let y = +from.slice(0, 4), m = +from.slice(5, 7);
  while (`${y}-${pad(m)}` <= to.slice(0, 7)) { out.push(...paydaysInMonth(y, m).filter(d => d >= from && d <= to)); if (++m > 12) { m = 1; y++; } }
  return out;
}
const nextPayday = now => paydaysBetween(now, dayText(dayNumber(now) + 40))[0];

/* ---------- one folder's amount ---------- */
// inputValue: cents for most modes; hundredths of a percent for "percent"; {targetCents, savedCents, date} for "target".
function perPaycheck(mode, value, {payCents = 0, from} = {}) {
  switch (mode) {
    case 'paycheck': return value;
    case 'week': return Math.round(value * 52 / 24);
    case 'month': return Math.round(value / 2);
    case 'year': return Math.round(value / 24);
    case 'percent': return Math.round(payCents * value / 10000);
    case 'target': {
      const gap = value.targetCents - value.savedCents, n = paydaysBetween(from, value.date).length;
      return gap <= 0 ? 0 : n ? Math.ceil(gap / n) : gap;   // rounded up so the target is reached in time
    }
  }
  return 0;
}
// How far the rounded amount is from what was typed, over a year.
function yearlyDrift(line) {
  const y = {week: v => v * 52, month: v => v * 12, year: v => v}[line.inputMode];
  return y ? line.perPaycheckCents * PAYCHECKS_PER_YEAR - y(line.inputValue) : 0;
}

/* ---------- the whole plan ---------- */
// Fills in every line, gives the remainder folder what's left, and reports problems. Doesn't change its input.
function computePlan(plan, folders, from = plan.effectiveFrom) {
  const pay = plan.expectedPaycheckCents, byId = new Map(folders.map(f => [f.id, f]));
  const lines = plan.lines.filter(l => byId.has(l.folderId) && !byId.get(l.folderId).archived).map(l => {
    if (l.folderId === plan.remainderFolderId) return {...l, inputMode: 'remainder', inputValue: null, abSplit: null};
    return {...l, perPaycheckCents: perPaycheck(l.inputMode, l.inputValue, {payCents: pay, from})};
  });
  let assigned = 0, a = 0, b = 0;
  const errors = [];
  for (const l of lines) {
    if (l.folderId === plan.remainderFolderId) continue;
    assigned += l.perPaycheckCents;
    a += l.abSplit ? l.abSplit.aCents : l.perPaycheckCents;
    b += l.abSplit ? l.abSplit.bCents : l.perPaycheckCents;
    if (l.abSplit && l.abSplit.aCents + l.abSplit.bCents !== 2 * l.perPaycheckCents) errors.push({folderId: l.folderId, text: `The two paychecks for ${byId.get(l.folderId).name} need to add up to ${fmtCents(2 * l.perPaycheckCents)}`});
  }
  const rest = pay - assigned, restA = pay - a, restB = pay - b, over = Math.max(0, -rest, -restA, -restB);
  const last = lines.find(l => l.folderId === plan.remainderFolderId);
  if (last) { last.perPaycheckCents = rest; if (restA !== restB) last.abSplit = {aCents: restA, bCents: restB}; }
  else errors.push({text: 'Choose a folder to receive what’s left'});
  if (pay <= 0) errors.push({text: 'Enter your paycheck'});
  const invested = lines.filter(l => byId.get(l.folderId).mode === 'external').reduce((t, l) => t + l.perPaycheckCents, 0);
  return {...plan, lines, assigned, rest, restA, restB, over, errors, invested, savingsRate: pay > 0 ? invested / pay : 0, canSave: !over && !errors.length};
}
// Things worth knowing that don't stop you from saving.
function planWarnings(c, folders, from) {
  const out = {};
  for (const l of c.lines) {
    const f = folders.find(x => x.id === l.folderId), year = l.perPaycheckCents * PAYCHECKS_PER_YEAR, w = [];
    if (f.yearNeedCents && year < f.yearNeedCents) w.push(`${fmtCents(f.yearNeedCents - year)} a year short of the ${fmtCents(f.yearNeedCents)} it needs`);
    if (f.yearLimitCents && year > f.yearLimitCents) w.push(`${fmtCents(year - f.yearLimitCents)} a year over its ${fmtCents(f.yearLimitCents)} limit`);
    if (l.inputMode === 'target' && l.inputValue.savedCents < l.inputValue.targetCents) {
      if (l.inputValue.date < from) w.push('its target date has passed');
      else if (!paydaysBetween(from, l.inputValue.date).length) w.push('there’s no paycheck before its target date');
    }
    if (w.length) out[l.folderId] = w;
  }
  return out;
}
// Folders that could give up the whole overage, largest first. Never protected ones.
function whereToTake(c, folders) {
  if (!c.over) return [];
  return c.lines.filter(l => { const f = folders.find(x => x.id === l.folderId); return l.folderId !== c.remainderFolderId && f.class !== 'protected' && !l.abSplit && l.perPaycheckCents >= c.over; })
    .sort((x, y) => y.perPaycheckCents - x.perPaycheckCents).slice(0, 3);
}
const takeFrom = (l, cents) => ({...l, inputMode: 'paycheck', inputValue: l.perPaycheckCents - cents, perPaycheckCents: l.perPaycheckCents - cents, abSplit: null});
// The most each paycheck can put toward a yearly limit without passing it.
function maxForYear(limitCents, alreadyCents, from) {
  const n = paydaysBetween(from, `${from.slice(0, 4)}-12-31`).length;
  return n ? Math.max(0, Math.floor((limitCents - alreadyCents) / n)) : 0;
}

// Gives one folder's paycheck amount to another. The folder that gets what's left doesn't need it: it grows on its own.
function giveAmount(plan, c, fromId, toId) {
  if (toId === plan.remainderFolderId) return;
  const a = c.lines.find(l => l.folderId === fromId), b = c.lines.find(l => l.folderId === toId), part = (l, k) => l.abSplit ? l.abSplit[k] : l.perPaycheckCents;
  const cents = a.perPaycheckCents + b.perPaycheckCents, split = a.abSplit || b.abSplit ? {aCents: part(a, 'aCents') + part(b, 'aCents'), bCents: part(a, 'bCents') + part(b, 'bCents')} : null;
  if (a.perPaycheckCents) Object.assign(plan.lines.find(l => l.folderId === toId), {inputMode: 'paycheck', inputValue: cents, perPaycheckCents: cents, abSplit: split});
}

/* ---------- versions ---------- */
// The budget you saved last is the one in use. effectiveFrom is only used to count the paychecks left before a target date or in a year.
const newestFirst = (a, b) => b.createdAt - a.createdAt;
const currentPlan = plans => [...plans].sort(newestFirst)[0] || null;
function diffPlans(before, after, folders) {
  const name = id => (folders.find(f => f.id === id) || {name: 'Deleted folder'}).name, out = [];
  const amt = p => new Map((p ? p.lines : []).map(l => [l.folderId, l])), a = amt(before), b = amt(after);
  if (before && before.expectedPaycheckCents !== after.expectedPaycheckCents) out.push({name: 'Paycheck', from: before.expectedPaycheckCents, to: after.expectedPaycheckCents});
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(id), y = b.get(id), from = x ? x.perPaycheckCents : 0, to = y ? y.perPaycheckCents : 0;
    const split = l => l && l.abSplit ? `${l.abSplit.aCents}/${l.abSplit.bCents}` : '';
    if (from !== to) out.push({name: name(id), from, to});
    else if (split(x) !== split(y)) out.push({name: `${name(id)} (split between paychecks)`, from, to});
  }
  return out;
}

/* ---------- starting points ---------- */
const STARTER = [['Rent', 'protected', 'virtual'], ['Taxes', 'protected', 'physical'], ['Bills', 'protected', 'virtual'], ['Car', 'sinking', 'physical'], ['Travel', 'sinking', 'physical'], ['Health', 'sinking', 'physical'],
  ['Buffer', 'sinking', 'virtual'], ['Savings', 'sinking', 'physical'], ['Grocery', 'everyday', 'virtual'], ['Dining', 'everyday', 'virtual'], ['Hobbies', 'everyday', 'virtual'], ['Spending', 'everyday', 'virtual'], ['Investing', 'goal', 'external']];
function starterBudget(now) {
  const folders = STARTER.map(([name, cls, mode], i) => ({id: `f${i + 1}`, name, class: cls, mode, aliases: [], order: i, archived: false, updatedAt: 1}));
  const rem = folders[folders.length - 1].id;
  return {folders, plan: {effectiveFrom: nextPayday(now), expectedPaycheckCents: 0, remainderFolderId: rem, note: '', lines: folders.map(f => ({folderId: f.id, inputMode: f.id === rem ? 'remainder' : 'paycheck', inputValue: f.id === rem ? null : 0, perPaycheckCents: 0, abSplit: null}))}};
}
const wholeCents = n => Number.isSafeInteger(n);
function badBudget(folders, plans) {
  const ids = new Set(folders.map(f => f.id));
  if (folders.some(f => typeof f.name !== 'string' || !f.name.trim() || !CLASSES[f.class] || !HELD_IN[f.mode])) return 'a folder can’t be read';
  for (const p of plans) {
    if (!parseISO(p.effectiveFrom) || !wholeCents(p.expectedPaycheckCents) || !Array.isArray(p.lines) || !ids.has(p.remainderFolderId)) return 'a budget can’t be read';
    for (const l of p.lines) {
      const v = l.inputValue, ok = l.inputMode === 'remainder' ? l.folderId === p.remainderFolderId : l.inputMode === 'target' ? v && wholeCents(v.targetCents) && wholeCents(v.savedCents) && parseISO(v.date) : INPUT_MODES[l.inputMode] && wholeCents(v) && v >= 0;
      if (!ids.has(l.folderId) || !ok || !wholeCents(l.perPaycheckCents)) return 'an amount can’t be read';
    }
  }
  return '';
}
// A setup file holds your folders and first plan. It's loaded once and never published with the app.
// Outside accounts come first, next to each other, then everything else from the most per paycheck to the least.
function byAmount(folders, lines) {
  const amt = new Map(lines.map(l => [l.folderId, l.perPaycheckCents || 0])), out = f => f.mode === 'external' ? 0 : 1;
  return folders.filter(f => !f.archived).sort((a, b) => out(a) - out(b) || (out(a) ? (amt.get(b.id) || 0) - (amt.get(a.id) || 0) : 0) || a.order - b.order);
}
const badAuto = a => a != null && !(Number.isSafeInteger(a.cents) && a.cents > 0 && Array.isArray(a.days) && a.days.length && a.days.every(d => Number.isInteger(d) && d >= 1 && d <= 28));
// The folders in merge that can still be combined. One this phone never had, or already combined or deleted, is skipped.
const knownMerges = (merge, folders) => Object.fromEntries(Object.entries(merge || {}).filter(([from]) => folders.some(f => f.id === from && !f.deleted)));
function readSetup(text) {
  let j; try { j = JSON.parse(text); } catch (e) { throw new Error('That isn’t a budget setup file.'); }
  if (!j || j.app !== 'pocket-folders-setup' || j.version !== 1 || !Array.isArray(j.folders) || !j.plan) throw new Error('That isn’t a budget setup file.');
  const folders = j.folders.map((f, i) => ({aliases: [], archived: false, order: i, ...f, updatedAt: 1}));
  const plan = {note: '', ...j.plan, lines: (j.plan.lines || []).map(l => ({abSplit: null, perPaycheckCents: 0, ...l}))};
  if (folders.some(f => badAuto(f.auto))) throw new Error('This setup file has a problem: an automatic deposit can’t be read.');
  const bad = badBudget(folders, [plan]); if (bad) throw new Error(`This setup file has a problem: ${bad}.`);
  const c = computePlan(plan, folders);
  if (!c.canSave) throw new Error(c.over ? `This setup file assigns ${fmtCents(c.over)} more than the paycheck.` : `This setup file has a problem: ${c.errors[0].text}.`);
  const rules = Array.isArray(j.rules) ? j.rules : [], ids = new Set(folders.map(f => f.id)), {shares = {}, cardDays = {}} = j.settings || {};
  if (badRules(rules) || rules.some(r => r.share !== 0 && !ids.has(r.folderId)) || badCardSettings({shares, cardDays})) throw new Error('This setup file has a problem: a sorting rule can’t be read.');
  // merge: {old folder id: the folder that takes over its purchases, choices and starting amount}
  const merge = j.merge || {};
  if (typeof merge !== 'object' || Object.entries(merge).some(([from, to]) => ids.has(from) || !ids.has(to))) throw new Error('This setup file has a problem: a combined folder can’t be read.');
  return {folders, plan: {...plan, lines: c.lines}, merge, rules, settings: {...(j.settings && j.settings.shares ? {shares} : {}), ...(j.settings && j.settings.cardDays ? {cardDays} : {})}};
}
