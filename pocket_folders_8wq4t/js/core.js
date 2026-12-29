// Budget core: money, dates and small helpers. No page or storage code here, so the tests can load it alone.
'use strict';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : (many || one + 's')}`;

/* ---------- money ----------
   Money is always whole cents. Text is turned into cents digit by digit, never through a decimal number. */
function parseCents(text) {
  let s = String(text ?? '').replace(/[\u2212\u2013\u2014\uFE63\uFF0D]/g, '-').replace(/[\s\u00A0$,]/g, '');
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  const m = /^([+-]?)(\d*)(?:\.(\d{0,2}))?$/.exec(s);
  if (!m || (!m[2] && !m[3])) return null;
  if (m[1] === '-') neg = !neg;
  const c = Number(m[2] || 0) * 100 + Number((m[3] || '').padEnd(2, '0'));
  if (!Number.isSafeInteger(c)) return null;
  return neg && c ? -c : c;
}
function fmtCents(c) {
  const a = Math.abs(c);
  return `${c < 0 ? '−' : ''}$${Math.floor(a / 100).toLocaleString('en-US')}.${pad(a % 100)}`;
}
// Money from your point of view: "+" came in, "−" went out.
const fmtFlow = c => (c > 0 ? '+' : '') + fmtCents(c);

/* ---------- dates ---------- (stored as "2026-07-02") */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const localDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => localDate(new Date());
function makeDate(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}
// "2026-07-02", with or without a time after it
function parseISO(s) { const m = /^\s*(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(String(s ?? '')); return m ? makeDate(+m[1], +m[2], +m[3]) : null; }
// "7/2/2026"
function parseMDY(s) { const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(String(s ?? '')); return m ? makeDate(+m[3], +m[1], +m[2]) : null; }
function fmtDate(s) { if (!s) return ''; const [y, m, d] = s.split('-').map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; }
const fmtMonth = ym => `${MONTHS_LONG[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const fmtRange = r => !r ? '' : r[0] === r[1] ? fmtDate(r[0]) : `${fmtDate(r[0])} – ${fmtDate(r[1])}`;
const dateRange = list => { const d = list.filter(Boolean).sort(); return d.length ? [d[0], d[d.length - 1]] : null; };
const daysAgo = (ms, now = Date.now()) => {
  const day = t => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  return Math.round((day(now) - day(ms)) / 864e5);
};
const agoText = n => n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;

/* ---------- quarterly estimated taxes ----------
   Which payments to remind about today, or null. A reminder starts two weeks before the due date. After the due date it
   stays for two more weeks, or for as long as imported Wealthfront rows reach past the due date and show no payment.
   A payment counts if it left Wealthfront after 30 days before the due date, so one made late still counts. */
const TAX_DUE = ['01-15', '04-15', '06-15', '09-15'];
const dayNumber = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
function taxReminder(now, wfEvents, closedFor) {
  const y = +now.slice(0, 4), left = d => dayNumber(d) - dayNumber(now);
  const due = [`${y - 1}-09-15`, ...TAX_DUE.map(d => `${y}-${d}`)].filter(d => left(d) <= 14).pop();
  if (closedFor === due) return null;
  if (left(due) < -14 && !wfEvents.some(x => x.date > due)) return null;
  const made = wfEvents.filter(x => x.kind === 'tax payment' && x.amountCents < 0 && dayNumber(due) - dayNumber(x.date) <= 30);
  const isMA = x => /ma dor/i.test(x.description), unpaid = [];
  if (!made.some(x => !isMA(x))) unpaid.push('IRS');
  if (!made.some(isMA)) unpaid.push('Massachusetts');
  return unpaid.length ? {due, days: left(due), unpaid} : null;
}
