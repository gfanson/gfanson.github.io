// Reads the bank files. Each parser turns CSV text into rows; nothing is saved here.
//
// A parser returns {format, account, rows, skipped, problems, pending}:
//   rows      ready to save. Card and Venmo rows: positive amountCents = spending.
//             Wealthfront rows keep the bank's own sign: negative = money left main.
//   skipped   {reason: count} for rows left out on purpose
//   problems  [{line, text}] rows that couldn't be read. They are shown, never guessed at.
'use strict';

/* ---------- CSV ---------- */
// Returns [{line, cells}]. Handles quotes, commas and line breaks inside quotes, and Windows line endings.
function parseCSV(text) {
  const s = String(text).replace(/^\uFEFF/, '');
  const out = [];
  let cells = [], cur = '', quoted = false, line = 1, start = 1;
  const endRow = () => { cells.push(cur); if (cells.some(c => c.trim() !== '')) out.push({line: start, cells}); cells = []; cur = ''; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else quoted = false; }
      else { if (c === '\n') line++; cur += c; }
    } else if (c === '"') quoted = true;
    else if (c === ',') { cells.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; endRow(); line++; start = line; }
    else cur += c;
  }
  if (quoted) throw new Error('The file seems to be cut off (a quotation mark is never closed). Download it again.');
  if (cur !== '' || cells.length) endRow();
  return out;
}

const normHead = h => String(h).toLowerCase().replace(/\s+/g, ' ').trim();
const normDesc = d => String(d ?? '').toUpperCase().replace(/\s+/g, ' ').trim();

/* ---------- which bank is it? ---------- */
const FORMATS = {
  capone: {name: 'Capital One', need: ['transaction date', 'posted date', 'card no.', 'description', 'category', 'debit', 'credit']},
  elan: {name: 'Elan Visa', need: ['transactiontype', 'category', 'subcategory', 'transactiondate', 'posteddate', 'merchant', 'amount']},
  wf: {name: 'Wealthfront', need: ['transaction date', 'description', 'type', 'amount']},
  venmo: {name: 'Venmo', need: ['id', 'datetime', 'type', 'status', 'note', 'from', 'to', 'amount (total)']},
  apple: {name: 'Apple Card', need: ['transaction date', 'clearing date', 'description', 'merchant', 'category', 'type', 'amount (usd)']},
};
const accountName = id => (FORMATS[id] || {name: id === 'cash' ? 'Cash' : id}).name;

// Venmo puts title rows above the real header, so look through the first rows. The most specific match wins.
function detectFormat(table) {
  for (let i = 0; i < Math.min(table.length, 15); i++) {
    const head = table[i].cells.map(normHead);
    const hit = Object.keys(FORMATS).filter(k => FORMATS[k].need.every(n => head.includes(n)))
      .sort((a, b) => FORMATS[b].need.length - FORMATS[a].need.length)[0];
    if (hit) return {format: hit, headerIndex: i, head};
  }
  return null;
}

/* ---------- shared row handling ---------- */
function newResult(format) { return {format, account: format, rows: [], skipped: {}, problems: [], pending: []}; }
const skip = (r, why) => { r.skipped[why] = (r.skipped[why] || 0) + 1; };
const problem = (r, line, text) => { r.problems.push({line, text}); };

function parseCapone(r, line, g) {
  const desc = g('description').trim(), date = parseISO(g('transaction date')), posted = parseISO(g('posted date'));
  const debit = g('debit').trim(), credit = g('credit').trim();
  if (/^CAPITAL ONE (AUTOPAY|MOBILE|ONLINE) PYMT/i.test(desc)) return skip(r, 'card payment');
  if (date && !g('posted date').trim()) return skip(r, 'not posted yet');
  if (!date || !posted) return problem(r, line, 'the date couldn’t be read');
  if (!debit === !credit) return problem(r, line, 'expected either a debit or a credit');
  const cents = parseCents(debit || credit);
  if (cents == null) return problem(r, line, 'the amount couldn’t be read');
  if (!cents) return skip(r, '$0.00 row');
  const kind = debit ? 'purchase' : /CREDIT-CASH BACK REWARD/i.test(desc) ? 'reward' : 'refund';
  r.rows.push({date, postedDate: posted, description: desc, amountCents: debit ? cents : -cents, kind, card: g('card no.').trim(), bankCategory: g('category').trim()});
}

function parseElan(r, line, g) {
  const type = g('transactiontype').trim().toUpperCase(), desc = g('merchant').trim();
  if (type === 'PAYMENT') return skip(r, 'card payment');
  const cents = parseCents(g('amount'));
  if (cents == null) return problem(r, line, 'the amount couldn’t be read');
  if (!cents) return skip(r, '$0.00 row');
  const date = parseISO(g('transactiondate')), posted = parseISO(g('posteddate'));
  if (date && !g('posteddate').trim()) return skip(r, 'not posted yet');
  if (!date || !posted) return problem(r, line, 'the date couldn’t be read');
  const kind = {PURCHASE: 'purchase', FEE: 'fee', RETURN: 'refund'}[type];
  if (!kind) return problem(r, line, `unknown transaction type “${type || 'blank'}”`);
  // The type decides the sign, whichever way the file writes the amount.
  const amountCents = kind === 'refund' ? -Math.abs(cents) : Math.abs(cents);
  r.rows.push({date, postedDate: posted, description: desc, amountCents, kind, card: '', bankCategory: [g('category'), g('subcategory')].map(x => x.trim()).filter(Boolean).join(' / '), srcSign: Math.sign(cents)});
}
// A charge written with the opposite sign from the file's other charges may be a reversal, so it isn't guessed at.
function checkElanSigns(r) {
  for (const kinds of [['purchase', 'fee'], ['refund']]) {
    const rows = r.rows.filter(x => kinds.includes(x.kind)), minus = rows.filter(x => x.srcSign < 0).length;
    if (!minus || minus === rows.length) continue;
    const odd = minus * 2 <= rows.length ? -1 : 1;
    for (const x of rows.filter(y => y.srcSign === odd)) problem(r, x.line, `${x.description || 'a row'} has the opposite sign from the file’s other ${x.kind === 'refund' ? 'returns' : 'charges'}`);
    r.rows = r.rows.filter(x => !(kinds.includes(x.kind) && x.srcSign === odd));
  }
  r.rows.forEach(x => delete x.srcSign);
}

/* Wealthfront: what each row means. Kept separate so rows can be sorted again when settings change. */
const DEFAULT_EXTERNAL = ['Roth IRA', 'Investing 500'];
const cleanTransferName = d => String(d).replace(/^\s*transfer\s+(to|from)\s+/i, '').trim();
function classifyWf(type, desc, cents, external = DEFAULT_EXTERNAL) {
  const t = normHead(type), d = String(desc).trim();
  if (t === 'transfer') {
    const name = cleanTransferName(d);
    const isExt = external.some(e => normDesc(e) === normDesc(name));
    return {kind: isExt ? 'contribution' : 'folder transfer', folderName: name};
  }
  const interest = /^(.*?)\s*interest\s*\((.+)\)\s*$/i.exec(d);
  if (interest) return /^main balance$/i.test(interest[2].trim()) ? {kind: 'interest to main'} : {kind: 'folder interest', folderName: interest[2].trim()};
  if (t === 'interest payment') return {kind: 'interest to main'};
  for (const k of ['fee payment', 'atm withdrawal', 'atm fee reimbursement', 'returned check', 'check payment']) if (t === k) return {kind: k};
  const pats = [
    [/\bpayroll\b/i, 'paycheck'], [/echeckpay/i, 'reimbursement'], [/\bzrent\b/i, 'rent'],
    [/tax ref|masttaxrfd/i, 'tax refund'], [/\birs\b.*usa ?tax|ma dor pay/i, 'tax payment'],
    [/^elan\b|cardmember serv/i, 'card payment', 'elan'], [/capital one\s*-\s*(credit card payment|crcardpmt|mobile pmt)/i, 'card payment', 'capone'],
    [/applecard gsbank/i, 'card payment', 'apple'],
    [/venmo\s*-\s*payment/i, 'venmo payment'], [/venmo\s*-\s*cashout/i, 'venmo cashout'], [/check deposit/i, 'check deposit'],
  ];
  for (const [re, kind, card] of pats) if (re.test(d) || (kind === 'check deposit' && re.test(t))) return card ? {kind, cardAccount: card} : {kind};
  return {kind: cents < 0 ? 'other withdrawal' : 'other deposit'};
}
function parseWf(r, line, g, opts) {
  const date = parseMDY(g('transaction date')), cents = parseCents(g('amount')), desc = g('description').trim(), type = g('type').trim();
  if (!date) return problem(r, line, 'the date couldn’t be read');
  if (cents == null) return problem(r, line, 'the amount couldn’t be read');
  if (!cents) return skip(r, '$0.00 row');
  r.rows.push({date, description: desc, wfType: type, amountCents: cents, ...classifyWf(type, desc, cents, opts.external)});
}

const VENMO_DONE = ['complete', 'completed', 'issued'];   // Venmo marks finished bank transfers "Issued"
function parseVenmo(r, line, g) {
  if (!g('datetime').trim()) return skip(r, 'summary row');
  const id = g('id').replace(/["'\s]/g, ''), status = normHead(g('status')), type = g('type').trim();
  // Venmo uses two kinds of ID: 19 digits, or 17 letters and digits. A spreadsheet turns the long numbers into “4E+18”.
  if (!/^[A-Z0-9]{12,}$/i.test(id)) return problem(r, line, id ? 'the Venmo ID is damaged (was the file opened and saved in a spreadsheet?). Use the original download' : 'the Venmo ID is missing');
  const date = parseISO(g('datetime'));
  if (!date) return problem(r, line, 'the date couldn’t be read');
  const cents = parseCents(g('amount (total)'));
  if (cents == null) return problem(r, line, 'the amount couldn’t be read');
  const feeText = g('amount (fee)').trim(), fee = feeText ? parseCents(feeText) : 0;
  if (fee == null) return problem(r, line, 'the fee couldn’t be read');
  const isTransfer = /transfer/i.test(type), from = g('from').trim(), to = g('to').trim(), note = g('note').trim();
  const row = {venmoId: id, date, description: isTransfer ? 'Venmo transfer to bank' : cents < 0 ? `Venmo to ${to || 'someone'}` : `Venmo from ${from || 'someone'}`,
    amountCents: -cents, feeCents: Math.abs(fee), kind: isTransfer ? 'transfer' : cents < 0 ? 'purchase' : 'received',
    venmo: {type, status: g('status').trim(), note, from, to, fundingSource: g('funding source').trim(), destination: g('destination').trim()}};
  // A payment or request shows who it's with from either side ("Charge" rows swap From and To).
  if (/^charge$/i.test(type)) row.description = cents < 0 ? `Venmo to ${from || 'someone'}` : `Venmo from ${to || 'someone'}`;
  if (isTransfer && cents > 0) row.description = 'Venmo transfer from bank';
  if (VENMO_DONE.includes(status)) { if (!cents) return skip(r, '$0.00 row'); r.rows.push(row); }
  else if (/pending|processing|hold/.test(status)) r.pending.push(row);
  else if (/cancel|declin|fail|expire|denied|refus/.test(status)) skip(r, 'canceled or failed');
  else problem(r, line, `unknown Venmo status “${g('status').trim() || 'blank'}”`);
}

/* ---------- fingerprints ----------
   account + dates + amount + description + "nth identical row in this file".
   The posted date is included because two identical charges on one day can post on different days
   and land in two different downloads; without it, the second would look like a repeat. */
function addFingerprints(r) {
  const seen = new Map();
  for (const x of r.rows) {
    if (r.account === 'venmo') { x.fingerprint = `venmo|${x.venmoId}`; continue; }
    const base = [r.account, x.date, x.postedDate || '', x.amountCents, normDesc(x.description)].join('|');
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    x.fingerprint = `${base}|${n}`;
  }
  r.pending.forEach(x => { x.fingerprint = `venmo|${x.venmoId}`; });
}

function parseFile(text, opts = {}) {
  const table = parseCSV(text), found = detectFormat(table);
  if (!found) {
    const cols = table[0] ? table[0].cells.map(c => c.trim()).filter(Boolean).slice(0, 8).join(', ') : '';
    throw new Error(cols ? `This file’s columns don’t match any of your accounts. First row: ${cols}` : 'This file is empty.');
  }
  if (found.format === 'apple') throw new Error('This is an Apple Card file. Apple Card import comes in a later version.');
  const r = newResult(found.format), at = {};
  found.head.forEach((h, i) => { if (!(h in at)) at[h] = i; });
  const each = {capone: parseCapone, elan: parseElan, wf: parseWf, venmo: parseVenmo}[found.format];
  for (const {line, cells} of table.slice(found.headerIndex + 1)) {
    const before = r.rows.length;
    each(r, line, k => (at[k] == null ? '' : cells[at[k]] ?? ''), opts);
    if (r.rows.length > before) {
      const x = r.rows[r.rows.length - 1]; x.line = line;
      x.raw = {}; found.head.forEach((h, i) => { if (h && (cells[i] ?? '') !== '') x.raw[h] = cells[i]; });
    }
  }
  if (r.format === 'elan') checkElanSigns(r);
  addFingerprints(r);
  r.rows.forEach(x => delete x.line);
  r.range = dateRange(r.rows.map(x => x.date));
  return r;
}

/* ---------- plan an import ----------
   files: [{name, text}]; known: fingerprints already saved. Nothing is written until you confirm. */
function planImport(files, known, opts = {}) {
  const have = new Set(known), plan = {files: [], transactions: [], wfEvents: [], pending: [], now: opts.now || Date.now()};
  const pend = new Map();
  for (const f of files) {
    let r; try { r = parseFile(f.text, opts); } catch (e) { plan.files.push({name: f.name, error: e.message}); continue; }
    let fresh = 0, repeats = 0;
    for (const x of r.rows) {
      if (have.has(x.fingerprint)) { repeats++; continue; }
      have.add(x.fingerprint); fresh++;
      const rec = {id: x.fingerprint, account: r.account, ...x, importedAt: plan.now, updatedAt: plan.now};
      if (r.account === 'wf') plan.wfEvents.push(rec);
      else plan.transactions.push({...rec, lines: [], links: [], tags: [], flags: {}, note: '', sessionId: null, statementId: null});
    }
    for (const x of r.pending) pend.set(x.fingerprint, {id: x.fingerprint, account: 'venmo', ...x, importedAt: plan.now, updatedAt: plan.now});
    plan.files.push({name: f.name, format: r.format, range: r.range, fresh, repeats, pending: r.pending.length, skipped: r.skipped, problems: r.problems});
  }
  plan.pending = [...pend.values()].filter(x => !have.has(x.fingerprint));
  plan.fresh = plan.transactions.length + plan.wfEvents.length;
  return plan;
}
