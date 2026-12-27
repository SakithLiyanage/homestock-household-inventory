/**
 * Calendar dates are plain strings ("2027-03-14"), never JS Dates, so a date
 * never shifts when a phone changes timezone. "Today" is always computed in the
 * household's timezone.
 */
export type DatePrecision = 'day' | 'month';

/** Month-only labels ("EXP 03/2027") keep precision 'month' and value "2027-03". */
export interface FlexibleDate {
  value: string;
  precision: DatePrecision;
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

export const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

export function isValidDay(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return y >= 1970 && y <= 2199 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

export function isValidMonth(value: string): boolean {
  const m = /^(\d{4})-(\d{2})$/.exec(value);
  return !!m && Number(m[1]) >= 1970 && Number(m[1]) <= 2199 && Number(m[2]) >= 1 && Number(m[2]) <= 12;
}

export const isValidFlexible = (d: FlexibleDate): boolean =>
  d.precision === 'month' ? isValidMonth(d.value) : isValidDay(d.value);

/** Month-only expiry is usable until the last day of that month. */
export function effectiveDay(d: FlexibleDate): string {
  if (d.precision === 'day') return d.value;
  const [y = 0, m = 0] = d.value.split('-').map(Number);
  return `${d.value}-${pad(daysInMonth(y, m))}`;
}

export function todayIn(timezone: string, now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const day = `${get('year')}-${get('month')}-${get('day')}`;
    if (isValidDay(day)) return day;
  } catch {
    // Unknown timezone: fall through to the device's own calendar day.
  }
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const toUtc = (day: string): number => {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUtc = (ms: number): string => {
  const d = new Date(ms);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

export const addDays = (day: string, n: number): string => fromUtc(toUtc(day) + n * 86_400_000);
export const diffDays = (from: string, to: string): number => Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
/** 0 = Monday … 6 = Sunday. */
export const weekday = (day: string): number => (new Date(toUtc(day)).getUTCDay() + 6) % 7;
export const monthOf = (day: string): string => day.slice(0, 7);
export const monthStart = (day: string): string => `${day.slice(0, 7)}-01`;
export const monthEnd = (day: string): string => effectiveDay({ value: day.slice(0, 7), precision: 'month' });
export const weekStart = (day: string): string => addDays(day, -weekday(day));

export function addMonths(day: string, n: number): string {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number);
  const index = y * 12 + (m - 1) + n;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${pad(year, 4)}-${pad(month)}-${pad(Math.min(d, daysInMonth(year, month)))}`;
}

export const MONTHS: readonly string[] = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
let monthNames = MONTHS;
/** The app shows months in the chosen language; the server never changes them. */
export const setMonthNames = (names: readonly string[]): void => { monthNames = names; };

export function formatDay(day: string, options: { year?: boolean } = {}): string {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number);
  return `${d} ${monthNames[m - 1]}${options.year === false ? '' : ` ${y}`}`;
}
export function formatMonth(month: string, options: { year?: boolean } = {}): string {
  const [y = 0, m = 1] = month.split('-').map(Number);
  return `${monthNames[m - 1]}${options.year === false ? '' : ` ${y}`}`;
}
/** Never invents a day for month-only dates. */
export const formatFlexible = (d: FlexibleDate): string =>
  d.precision === 'month' ? formatMonth(d.value) : formatDay(d.value);

export type RangePreset = 'week' | 'month' | 'lastMonth' | 'threeMonths' | 'year';
export interface DateRange { from: string; to: string }

export function rangeFor(preset: RangePreset, today: string): DateRange {
  switch (preset) {
    case 'week':
      return { from: weekStart(today), to: addDays(weekStart(today), 6) };
    case 'month':
      return { from: monthStart(today), to: monthEnd(today) };
    case 'lastMonth': {
      const last = addMonths(monthStart(today), -1);
      return { from: last, to: monthEnd(last) };
    }
    case 'threeMonths':
      return { from: addMonths(monthStart(today), -2), to: monthEnd(today) };
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  }
}
export const inRange = (day: string, r: DateRange): boolean => day >= r.from && day <= r.to;
