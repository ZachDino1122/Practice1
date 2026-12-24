// Date maths for repeating tasks. Used by both the browser and server.js.
// Dates are 'YYYY-MM-DD' strings, which sort and compare correctly as text.
const Repeat = (() => {
  const DAY_MS = 86400000;
  const RULES = {
    daily: { days: 1 },
    weekdays: { days: 1 },
    weekly: { days: 7 },
    fortnightly: { days: 14 },
    monthly: { months: 1 },
    yearly: { months: 12 },
  };

  const parts = (date) => date.split('-').map(Number);
  const toUtc = (date) => { const [y, m, d] = parts(date); return Date.UTC(y, m - 1, d); };
  const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);
  const addDays = (date, days) => fromUtc(toUtc(date) + days * DAY_MS);
  const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / DAY_MS);

  function today() {
    const now = new Date();
    return fromUtc(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  }

  // The nth repeat, counted from the first date. Counting from the first date keeps
  // "monthly on the 31st" on the 31st after a shorter month.
  function nth(first, rule, n) {
    if (rule.days) return addDays(first, n * rule.days);
    const [y, m, d] = parts(first);
    const month = m - 1 + n * rule.months;
    const lastDay = new Date(Date.UTC(y, month + 1, 0)).getUTCDate();
    return fromUtc(Date.UTC(y, month, Math.min(d, lastDay)));
  }

  const isWeekend = (date) => [0, 6].includes(new Date(toUtc(date)).getUTCDay());

  function onOrAfter(first, repeat, date) {
    const rule = RULES[repeat];
    const [y1, m1] = parts(first);
    const [y2, m2] = parts(date);
    const steps = rule.days
      ? daysBetween(first, date) / rule.days
      : ((y2 - y1) * 12 + m2 - m1) / rule.months;
    for (let n = Math.max(0, Math.floor(steps) - 1); ; n++) {
      const result = nth(first, rule, n);
      if (result >= date && !(repeat === 'weekdays' && isWeekend(result))) return result;
    }
  }

  function between(first, repeat, from, to) {
    const dates = [];
    let date = onOrAfter(first, repeat, from);
    while (date <= to) {
      dates.push(date);
      date = onOrAfter(first, repeat, addDays(date, 1));
    }
    return dates;
  }

  return { names: Object.keys(RULES), today, addDays, daysBetween, onOrAfter, between };
})();

if (typeof module !== 'undefined') module.exports = Repeat;
