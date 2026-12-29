// Sorting purchases into folders, working out card bills, and dividing paychecks. No page or storage code, so the tests can load it alone.
//
// A rule is {id, order, any: [text or /pattern/], note: [the same, for Venmo notes], person, category, account, kind, minCents, maxCents, folderId, share}.
// The first match wins.
// Your own choices beat rules: a transaction's pick is {folderId, share}. share is the percentage that's yours: 100, 50 or 0.
'use strict';

const WF_SPENDING = ['rent', 'tax payment', 'atm withdrawal', 'check payment', 'other withdrawal'];
// Rows that take money out of a folder. Venmo rows in Wealthfront are left out because the Venmo file has them.
function isSpending(x) {
  if (x.account === 'wf') return WF_SPENDING.includes(x.kind);
  return x.account === 'venmo' ? x.kind === 'purchase' || x.kind === 'received' : x.kind !== 'reward';   // money you receive counts back toward a folder
}
const spentCents = x => x.account === 'wf' ? -x.amountCents : x.amountCents;
// An odd cent in a half share is yours.
function myShare(cents, share) { return share === 100 ? cents : share === 50 ? Math.sign(cents) * Math.ceil(Math.abs(cents) / 2) : 0; }

// In Venmo notes, text only matches from the start of a word, so “H MART” doesn't match “with Martha”.
function noteTest(p) {
  if (/^\/.+\/$/.test(p)) return patternTest(p);
  const re = new RegExp(`(^|[^a-z0-9])${normDesc(p).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}`, 'i'); return s => re.test(normDesc(s));
}
const venmoPerson = x => x.description.replace(/^Venmo (to|from) /, '');
// On a card you share, the other half often comes back over Venmo. It's already left out of your share, so it isn't counted again.
// It's recognized by its amount: half of a bill paid within a month of it, or half of what one day's charges came to in the two
// weeks before it. Whole-dollar amounts are too common to trust for a single day.
function sharedDays(transactions, shares) {
  const days = new Map();
  for (const t of transactions) if (t.account !== 'venmo' && t.account !== 'wf' && shares[t.account] === 50 && t.amountCents > 0) {
    const k = `${t.account}|${t.date}`, d = days.get(k) || {date: t.date, sums: new Set(), total: 0};
    d.sums.add(t.amountCents); d.total += t.amountCents; days.set(k, d);
  }
  return [...days.values()].map(d => ({date: d.date, sums: [...d.sums, d.total]}));
}
function isCardHalf(x, wfEvents, shares, days = []) {
  if (x.account !== 'venmo' || x.kind !== 'received') return false;
  const got = Math.abs(x.amountCents), after = d => dayNumber(x.date) - dayNumber(d);
  if (got % 100 && days.some(d => after(d.date) >= 0 && after(d.date) <= 14 && d.sums.some(s => Math.abs(s - 2 * got) <= 1))) return true;
  return wfEvents.some(w => w.kind === 'card payment' && shares[w.cardAccount] === 50 && w.amountCents < 0 && Math.abs(-w.amountCents - 2 * got) <= 1 && Math.abs(dayNumber(w.date) - dayNumber(x.date)) <= 31);
}
function patternTest(p) {
  const m = /^\/(.+)\/$/.exec(p);
  if (m) { const re = new RegExp(m[1], 'i'); return s => re.test(s); }
  const t = normDesc(p); return s => normDesc(s).includes(t);
}
const byRuleOrder = (a, b) => a.order - b.order || (a.id < b.id ? -1 : 1);
// A deleted folder stays in storage so old budgets still show its name: {archived, deleted: true, into: the folder that took over, deletedOn}.
// Anything pointing at it leads to that folder instead, or to nothing.
function currentFolder(id, folders) {
  for (let n = 0; n <= folders.length; n++) { const f = folders.find(x => x.id === id); if (!f || !f.deleted) return f ? id : null; id = f.into; }
  return null;
}
function makeSorter(rules, folders, shares = {}, wfEvents = [], transactions = []) {
  const days = sharedDays(transactions, shares);
  const paid = wfEvents.filter(w => w.kind === 'card payment');
  const live = new Set(folders.filter(f => !f.archived).map(f => f.id));
  const home = new Map(folders.map(f => [f.id, currentFolder(f.id, folders)])), to = id => home.get(id) ?? null;
  const ready = rules.filter(r => r.share === 0 || live.has(to(r.folderId))).sort(byRuleOrder).map(r => ({...r, mine: r.id.startsWith('mine|'), tests: (r.any || []).map(patternTest), notes: [...(r.note || []), ...(r.any || [])].map(noteTest), cat: r.category ? patternTest(r.category) : null}));
  return x => {
    const usual = shares[x.account] ?? 100;
    if (x.pick && (x.pick.share === 0 || to(x.pick.folderId))) return {folderId: x.pick.share === 0 ? null : to(x.pick.folderId), share: x.pick.share, by: 'you'};
    if (!isSpending(x)) return null;
    const cents = Math.abs(x.amountCents), venmo = x.account === 'venmo', note = venmo ? x.venmo.note : '', who = venmo ? normDesc(venmoPerson(x)) : '';
    // Store rules are for cards. A Venmo payment is sorted by its note or person.
    const says = r => venmo ? !(r.any && !r.account && !r.mine) && (!r.notes.length || r.notes.some(t => t(note)) || (r.mine && r.tests.some(t => t(x.description)))) : !(r.note || r.person) && (!r.tests.length || r.tests.some(t => t(x.description)));
    const half = venmo && isCardHalf(x, paid, shares, days);
    const r = ready.find(r => (!half || r.mine) && (!r.person || normDesc(r.person) === who) && (!r.account || r.account === x.account) && (!r.kind || r.kind === x.kind) && (r.minCents == null || cents >= r.minCents) && (r.maxCents == null || cents <= r.maxCents)
      && says(r) && (!r.cat || r.cat(x.bankCategory || '')));
    if (!r && half) return {folderId: null, share: 0, by: 'half'};
    return r ? {folderId: r.share === 0 ? null : to(r.folderId), share: r.share ?? usual, by: 'rule', ruleId: r.id} : {folderId: null, share: usual, by: null};
  };
}
// The part of a description that stays the same from one visit to the next.
function merchantKey(desc) {
  const s = normDesc(desc).toUpperCase();
  const cut = (/^(AMAZON|AMZN|UBER|LYFT)\b[^*]*/.exec(s) || [s.replace(/\s*[#*]?\s*\d{3,}.*$/, '')])[0].trim();
  return cut.length >= 4 ? cut : s;
}
function badRules(rules) {
  return rules.some(r => {
    if (!r || typeof r.id !== 'string' || !Number.isFinite(r.order) || [r.any, r.note].some(l => l && !(Array.isArray(l) && l.every(p => typeof p === 'string' && p.trim()))) || (r.person != null && typeof r.person !== 'string')) return true;
    if (!(r.any && r.any.length) && !(r.note && r.note.length) && !r.person && !r.category && !r.kind && !r.catchAll) return true;
    if (r.share != null && ![0, 50, 100].includes(r.share)) return true;
    try { [...(r.any || []), ...(r.note || []), r.category].filter(Boolean).forEach(patternTest); } catch (e) { return true; }
    return r.share !== 0 && typeof r.folderId !== 'string';
  });
}

/* ---------- card bills ----------
   A bill covers charges posted after the last closing date, through its own. The downloads don't give closing dates, so for a paid
   bill, look for the one where the charges add up to exactly what left Wealthfront. Anything else is marked as an estimate. */
const addDays = (date, n) => dayText(dayNumber(date) + n);
function dayInMonth(y, m, day) { while (m > 12) { m -= 12; y++; } return makeDate(y, m, Math.min(day, new Date(Date.UTC(y, m, 0)).getUTCDate())); }
function nextOnDay(after, day) {   // the first date after "after" that falls on that day of the month
  let y = +after.slice(0, 4), m = +after.slice(5, 7), d = dayInMonth(y, m, day);
  if (d <= after) { if (++m > 12) { m = 1; y++; } d = dayInMonth(y, m, day); }
  return d;
}
const goodDay = n => Number.isInteger(n) && n >= 1 && n <= 31;
const badCardSettings = ({shares = {}, cardDays = {}}) => Object.values(shares).some(n => ![50, 100].includes(n)) || Object.values(cardDays).some(d => !d || !goodDay(d.closeDay) || !goodDay(d.payDay));
const DEFAULT_CARD_DAYS = {closeDay: 28, payDay: 25};
function cardBills(transactions, wfEvents, account, days = DEFAULT_CARD_DAYS) {
  const rows = transactions.filter(x => x.account === account).sort((a, b) => a.postedDate < b.postedDate ? -1 : a.postedDate > b.postedDate ? 1 : 0);
  if (!rows.length) return [];
  const total = (from, to, only) => rows.reduce((t, x) => t + (x.postedDate > from && x.postedDate <= to && (!only || only(x)) ? x.amountCents : 0), 0);
  // Refunds after closing can lower the payment.
  const fits = (from, close, paid, cents) => { const t = total(from, close); return t > 0 && (t === cents || Array.from({length: dayNumber(paid) - dayNumber(close)}, (_, i) => addDays(close, i + 1)).some(d => t + total(close, d, x => x.amountCents < 0) === cents)); };
  const first = addDays(rows[0].postedDate, -1), pays = new Map();
  for (const x of wfEvents) if (x.kind === 'card payment' && x.cardAccount === account && x.amountCents < 0) pays.set(x.date, (pays.get(x.date) || 0) - x.amountCents);
  const bills = []; let from = first, lag = 25, known = false;
  for (const [paid, cents] of [...pays].sort((a, b) => a[0] < b[0] ? -1 : 1)) {
    if (addDays(paid, -8) <= from) continue;
    let hit = null;
    const tries = Array.from({length: 33}, (_, i) => i + 8).sort((a, b) => Math.abs(a - lag) - Math.abs(b - lag)).map(n => addDays(paid, -n));
    hit = tries.find(c => c > from && fits(from, c, paid, cents));
    let start = from;
    if (!hit && !known) outer: for (const c of tries) for (let n = 26; n <= 36; n++) { const s = addDays(c, -n); if (s >= first && fits(s, c, paid, cents)) { hit = c; start = s; break outer; } }
    const close = hit || addDays(paid, -lag);
    if (close <= from) continue;
    if (start > from) bills.push({account, from, close: start, payDate: null, paid: true, exact: false, cents: null});
    bills.push({account, from: start, close, payDate: paid, paid: true, exact: !!hit, cents});
    if (hit) { lag = dayNumber(paid) - dayNumber(hit); known = true; }
    from = close;
  }
  // Bills still to come, from the usual days of the month.
  const last = rows[rows.length - 1].postedDate, lastPaid = bills.length ? bills[bills.length - 1].payDate : '';
  do {
    let close = nextOnDay(from, days.closeDay), payDate = nextOnDay(close, days.payDay);
    while (payDate <= lastPaid) { close = nextOnDay(close, days.closeDay); payDate = nextOnDay(close, days.payDay); }
    bills.push({account, from, close, payDate, paid: false, exact: false, cents: null}); from = close;
  } while (from < last);
  return bills;
}
const onBill = (x, b) => x.account === b.account && x.postedDate > b.from && x.postedDate <= b.close;

/* ---------- paychecks ----------
   Recorded when you tap "I got paid": {id, type: 'paycheck', date, at, cents, lines: [{folderId, cents}]}. at is when you tapped. */
function paycheckAmount(plan, folderId, date) {
  const l = plan && plan.lines.find(x => x.folderId === folderId); if (!l) return 0;
  return l.abSplit ? (+date.slice(8) <= 15 ? l.abSplit.aCents : l.abSplit.bCents) : l.perPaycheckCents;
}
// How one paycheck is divided. The folder that gets what's left takes any difference from the usual amount.
// Gives {lines}, or {short: cents} when the other folders need more than the paycheck.
function splitPaycheck(plan, folders, date, cents) {
  const live = id => { const to = currentFolder(id, folders), f = folders.find(x => x.id === to); return f && !f.archived ? to : null; };
  const rem = live(plan.remainderFolderId); if (!rem) return {lines: null};
  const got = new Map([[rem, cents]]);
  for (const l of plan.lines) {
    const to = live(l.folderId) || rem, c = l.folderId === plan.remainderFolderId ? 0 : paycheckAmount(plan, l.folderId, date);
    if (to !== rem) { got.set(to, (got.get(to) || 0) + c); got.set(rem, got.get(rem) - c); }
  }
  if (got.get(rem) < 0) return {short: -got.get(rem)};
  return {lines: folders.filter(f => got.get(f.id)).sort((x, y) => x.order - y.order).map(f => ({folderId: f.id, cents: got.get(f.id)}))};
}
const folderIncome = (paychecks, id) => paychecks.flatMap(p => p.lines.filter(l => l.folderId === id).map(l => ({date: p.date, at: p.at, cents: l.cents}))).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.at - b.at);
const badPaychecks = list => list.some(p => p.type === 'paycheck' && (!parseISO(p.date) || !Number.isFinite(p.at) || !Number.isSafeInteger(p.cents) || !Array.isArray(p.lines) || p.lines.some(l => !l || typeof l.folderId !== 'string' || !Number.isSafeInteger(l.cents)) || p.lines.reduce((t, l) => t + l.cents, 0) !== p.cents));

/* ---------- transactions you add yourself ----------
   {id, at, date, account, cents, description, pick: {folderId, share}, matchedId, notIds, askIds}. cents is positive for money out.
   When an upload has the real one, the two are linked (matchedId) and only the real one counts. notIds are ones you said are different.
   askIds were already here when you added it, so they're never linked without asking. */
const manualRow = q => q.invest ? {id: q.id, manual: true, account: 'wf', kind: 'contribution', investId: q.pick.folderId, date: q.date, postedDate: q.date, description: q.description, amountCents: -q.cents, loggedAt: q.at} : ({id: q.id, manual: true, account: q.account, kind: q.account !== 'wf' ? (q.cents < 0 && q.account === 'venmo' ? 'received' : 'purchase') : q.cents < 0 ? 'other deposit' : 'other withdrawal',
  date: q.date, postedDate: q.date, description: q.description, amountCents: q.account === 'wf' ? -q.cents : q.cents, loggedAt: q.at, pick: q.pick, ...(q.account === 'venmo' && {venmo: {note: q.description}})});
// Finds the real transactions for the ones you added. Gives {links: [{q, x}], ask: [{q, list}]}.
// Linked without asking: the same account and amount, at most 5 days apart, with no other possible match on either side.
// Asked about: any other close match, including a card charge that grew by a tip, or the same amount on another account.
function matchManual(added, real) {
  const taken = new Set(added.flatMap(q => [q.matchedId, ...(q.alsoIds || [])]).filter(Boolean)), open = added.filter(q => !q.matchedId && !q.invest), links = [], ask = [];
  // One investment you logged can be up to three transfers, such as part to an IRA. Which ones doesn't change any total, so it never asks.
  for (const q of added.filter(q => !q.matchedId && q.invest)) {
    const c = real.filter(x => x.kind === 'contribution' && x.amountCents < 0 && !taken.has(x.id) && !(q.notIds || []).includes(x.id) && Math.abs(dayNumber(x.date) - dayNumber(q.date)) <= 5);
    const pickSum = (from, left, n) => { for (let i = from; i < c.length; i++) { const rest = left + c[i].amountCents; if (n === 1 ? rest === 0 : rest > 0) { const more = n === 1 ? [] : pickSum(i + 1, rest, n - 1); if (more) return [c[i], ...more]; } } return null; };
    const xs = pickSum(0, q.cents, 1) || pickSum(0, q.cents, 2) || pickSum(0, q.cents, 3);
    if (xs) { xs.forEach(x => taken.add(x.id)); links.push({q, x: xs[0], also: xs.slice(1)}); }
  }
  const free = real.filter(x => !taken.has(x.id) && (isSpending(x) || x.kind === 'other deposit'));
  const found = open.map(q => {
    const near = free.filter(x => !(q.notIds || []).includes(x.id)).map(x => ({x, days: Math.abs(dayNumber(x.date) - dayNumber(q.date)), cents: spentCents(x), same: x.account === q.account})).filter(c => c.days <= 14);
    const exact = near.filter(c => c.same && c.cents === q.cents && c.days <= 5);
    const maybe = near.filter(c => c.same ? (c.cents === q.cents || (CARDS.includes(q.account) && c.days <= 3 && q.cents > 0 && c.cents > q.cents && c.cents <= q.cents * 1.3)) : q.account !== 'cash' && c.cents === q.cents && c.days <= 3);
    return {q, exact: exact.map(c => c.x), list: (exact.length ? exact : maybe).map(c => c.x)};
  });
  for (const f of found) {
    if (!f.list.length) continue;
    const x = f.exact[0], sure = f.exact.length === 1 && !(f.q.askIds || []).includes(x.id) && !found.some(o => o !== f && o.exact.includes(x));
    if (sure) links.push({q: f.q, x}); else ask.push({q: f.q, list: f.list});
  }
  const used = new Set(links.map(l => l.x.id));
  return {links, ask: ask.map(a => ({q: a.q, list: a.list.filter(x => !used.has(x.id))})).filter(a => a.list.length)};
}
const badManual = list => list.some(q => !Number.isSafeInteger(q.cents) || !parseISO(q.date) || !Number.isFinite(q.at) || typeof q.account !== 'string' || typeof q.description !== 'string' || !q.pick);
/* ---------- investing ----------
   Outside accounts have no balance here, only what you've put in and what's waiting to be invested. sent is the money you put in, added is
   money from paychecks and moves. start is {cents: put in so far, owed: waiting to be invested, date, at}. Without a start, the total is every
   transfer the app knows about, and only transfers since the first paycheck count against what's waiting. */
function investState(start, sent, added) {
  const add = list => list.reduce((t, r) => t + r.cents, 0);
  if (!start) {
    const first = added.reduce((m, a) => a.date < m ? a.date : m, '9999-12-31');
    return {before: 0, put: add(sent), total: add(sent), due: add(added) - add(sent.filter(r => (r.x.loggedOn || r.date) >= first))};
  }
  const put = add(sent.filter(r => afterStart(start, r)));
  return {before: start.cents, put, total: start.cents + put, due: (start.owed || 0) + add(added.filter(p => sinceStart(start, p))) - put};
}
/* Deposits Wealthfront makes by itself, such as to an IRA. The app counts each one on its day, until an upload has the real one.
   auto is {cents, days of the month}, last is the newest real transfer, through is the newest date in any upload, after is the start date.
   A weekend deposit goes through on Monday. If an upload reaches 4 days past a deposit without it, it didn't happen. */
function autoDeposits(auto, last, through, after, now) {
  const from = [last, after].filter(Boolean).sort().pop(), out = [];
  if (!auto || !from) return out;
  for (let [y, m] = from.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= now.slice(0, 7); m === 12 ? (y++, m = 1) : m++) for (const day of [...new Set(auto.days)]) {
    let d = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const w = new Date(d + 'T12:00:00Z').getUTCDay(); d = addDays(d, w === 6 ? 2 : w === 0 ? 1 : 0);
    if (d > from && d <= now && !(through && through >= addDays(d, 4))) out.push({x: {auto: true}, date: d, cents: auto.cents});
  }
  return out.sort((a, b) => a.date < b.date ? 1 : -1);
}
/* Money you moved from one folder to another: {id, type: 'move', date, at, fromId, toId, cents}. */
const folderMoves = (moves, id) => moves.filter(m => m.fromId !== m.toId && (m.fromId === id || m.toId === id)).map(m => ({m, date: m.date, at: m.at, cents: m.toId === id ? m.cents : -m.cents}));
const badMoves = list => list.some(m => m.type === 'move' && (!Number.isSafeInteger(m.cents) || m.cents <= 0 || !parseISO(m.date) || !Number.isFinite(m.at) || typeof m.fromId !== 'string' || typeof m.toId !== 'string'));

/* ---------- what's left in a folder ----------
   You enter what a folder holds on a day. After that: + paychecks you record afterward, ± moves, − purchases after that day.
   Nothing from before it counts, including card purchases you hadn't paid for yet. start is {cents, date, at}; at is the moment you saved it.
   Older ones also have unpaidTaken and cuts, which no longer change anything. */
const CARDS = ['elan', 'capone'];
function paidThrough(bills, date) {
  const out = {};
  for (const b of bills) { out[b.account] ??= ''; if ((b.payDate || b.close) <= date && b.close > out[b.account]) out[b.account] = b.close; }
  return out;
}
// One you added yourself on that same day counts if you added it after saving the amount. Its real match keeps that date and time.
const sinceStart = (start, p) => start.at && p.at ? p.at > start.at : p.date > start.date;
function afterStart(start, r) { const d = r.x.loggedOn || r.date; return d > start.date || (d === start.date && !!r.x.loggedAt && !!start.at && r.x.loggedAt > start.at); }
function folderLeft(start, rows, income, moves = []) {
  const add = list => list.reduce((t, r) => t + r.cents, 0);
  const since = p => sinceStart(start, p), after = r => afterStart(start, r);
  const paychecks = add(income.filter(since)), moved = add(moves.filter(since)), spent = add(rows.filter(after));
  return {start: start.cents, paychecks, moved, spent, left: start.cents + paychecks + moved - spent};
}
// Starting amounts after folders are combined. merge is {old id: new id}; leftNow(id) is what a folder has left today.
// Amounts entered together are added, with the paychecks the old folder got since (paidSince). Otherwise what's left in each today is added, as a new starting amount.
function mergeStarts(starts, merge, leftNow, paidSince, today, cuts, at) {
  const out = {...starts}, groups = {};
  for (const [from, to] of Object.entries(merge)) { if (starts[from]) (groups[to] ??= []).push(from); delete out[from]; }
  for (const [to, froms] of Object.entries(groups)) {
    if (!starts[to]) continue;   // nothing to add it to: the combined folder asks for an amount
    const all = [to, ...froms], a = starts[to], same = all.every(id => starts[id].date === a.date && starts[id].at === a.at && !!starts[id].unpaidTaken === !!a.unpaidTaken);
    out[to] = same ? {...a, cents: a.cents + froms.reduce((t, id) => t + starts[id].cents + paidSince(id), 0)} : {cents: all.reduce((t, id) => t + leftNow(id), 0), date: today, unpaidTaken: true, cuts, at};
  }
  return out;
}
const badStarts = starts => !starts || typeof starts !== 'object' || Object.values(starts).some(s => !s || !Number.isSafeInteger(s.cents) || !parseISO(s.date) || (s.cuts && typeof s.cuts !== 'object') || (s.owed != null && !Number.isSafeInteger(s.owed)));
