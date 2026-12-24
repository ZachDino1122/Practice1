// Date maths for deadlines and repeating tasks.
// Dates are 'YYYY-MM-DD' strings, which sort and compare correctly as text.
const DAY_MS = 86400000;

const RULES = {
  daily: { days: 1 },
  weekdays: { days: 1 },
  weekly: { days: 7 },
  fortnightly: { days: 14 },
  monthly: { months: 1 },
  yearly: { months: 12 },
};

export const REPEATS = Object.keys(RULES);

const parts = (date) => date.split('-').map(Number);
const toUtc = (date) => { const [y, m, d] = parts(date); return Date.UTC(y, m - 1, d); };
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (date, days) => fromUtc(toUtc(date) + days * DAY_MS);
export const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
export const weekday = (date) => new Date(toUtc(date)).getUTCDay(); // Sunday is 0

export function today() {
  const now = new Date();
  return fromUtc(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

// Years 2000 to 2999, and no impossible dates such as 30 February.
export function isValidDate(value) {
  if (typeof value !== 'string' || !/^2\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function addMonths(month, count) {
  const [year, number] = parts(month);
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
}

export function daysInMonth(month) {
  const [year, number] = parts(month);
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
}

// The nth repeat, counted from the first date. Counting from the first date keeps
// "monthly on the 31st" on the 31st after a shorter month.
function nth(first, rule, n) {
  if (rule.days) return addDays(first, n * rule.days);
  const month = addMonths(first.slice(0, 7), n * rule.months);
  const day = Math.min(parts(first)[2], daysInMonth(month));
  return `${month}-${String(day).padStart(2, '0')}`;
}

// The first repeat on or after a date.
export function onOrAfter(first, repeat, date) {
  const rule = RULES[repeat];
  const [y1, m1] = parts(first);
  const [y2, m2] = parts(date);
  const steps = rule.days
    ? daysBetween(first, date) / rule.days
    : ((y2 - y1) * 12 + m2 - m1) / rule.months;
  for (let n = Math.max(0, Math.floor(steps) - 1); ; n++) {
    const result = nth(first, rule, n);
    const skipped = repeat === 'weekdays' && [0, 6].includes(weekday(result));
    if (result >= date && !skipped) return result;
  }
}

export function between(first, repeat, from, to) {
  const dates = [];
  let date = onOrAfter(first, repeat, from);
  while (date <= to) {
    dates.push(date);
    date = onOrAfter(first, repeat, addDays(date, 1));
  }
  return dates;
}
