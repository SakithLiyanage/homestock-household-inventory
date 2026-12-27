import { addDays, addMonths, daysInMonth, effectiveDay, isValidFlexible, type FlexibleDate } from '../dates';
import { toRows, type OcrLine } from './lines';

export type DateKind = 'expiry' | 'manufacture' | 'packaging' | 'unknown';

export interface DateCandidate {
  date: FlexibleDate;
  kind: DateKind;
  /** 0–1: recogniser confidence × how sure we are about format and meaning. */
  confidence: number;
  raw: string;
  /** True when day and month could be swapped (e.g. 04/05/2027). */
  ambiguous: boolean;
  /** True when computed from "best before N months from manufacture". */
  derived?: boolean;
  /** Looks like a date only if nothing better is on the packet: unlabelled and in a loose form. */
  weak?: boolean;
  /** How many separate readings of the packet found this date. */
  votes?: number;
  /** 27/03/14 read as year/month/day, for when day/month/year makes no sense. */
  yearFirst?: FlexibleDate;
  /** Can only be day/month/year, which shows how this packet writes its dates. */
  dayFirst?: boolean;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MONTH_NAMES = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const MONTH = '(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEPT|SEP|OCT|NOV|DEC)[A-Z]*';
/** Digits plus the letters OCR commonly confuses with them. */
const D = '[0-9OQDCUIL|!ZSGB]';
/** Printers use / . - and spaces; OCR adds commas, quotes and dots of its own. */
const SEP = '\\s*[\\/.\\-:,\'’"*·•_\\\\\\s][\\s\\/.\\-:,\'’"*·•_\\\\]{0,3}';
/** A year in full, also when OCR put a gap inside it ("2 027"). */
const YYYY = `2\\s?[0OQDCU]\\s?${D}\\s?${D}`;
const START = '(?<![0-9])';
/** Not in the middle of a longer number such as 1.03.09.2027 or a price. */
const END = '(?![0-9]|[.\\/\\-][0-9])';

const digits = (s: string): number =>
  Number(s.replace(/\s/g, '').replace(/[OQDCU]/g, '0').replace(/[IL|!]/g, '1').replace(/Z/g, '2').replace(/S/g, '5').replace(/G/g, '6').replace(/B/g, '8'));
const pad = (n: number): string => String(n).padStart(2, '0');
const compact = (s: string): string => s.replace(/\s/g, '');
const fullYear = (s: string): number => (compact(s).length === 2 ? 2000 + digits(s) : digits(s));

/** Reads a month name with up to one wrong letter ("0CT", "N0V", "JU1", "MAV"). Null when two months fit equally well. */
export function monthFrom(word: string): { month: number; exact: boolean } | null {
  const w = word.toUpperCase();
  const known = MONTHS.indexOf(w.slice(0, 3));
  if (known >= 0 && (w.length === 3 || MONTH_NAMES[known]!.startsWith(w) || w === 'SEPT')) return { month: known + 1, exact: true };
  if (w.length !== 3) return null;
  const read = w.replace(/0/g, 'O').replace(/[1!|]/g, 'L').replace(/5/g, 'S').replace(/8/g, 'B').replace(/6/g, 'G').replace(/4/g, 'A').replace(/V$/, 'Y').replace(/^[L|]/, 'J');
  const same = MONTHS.indexOf(read);
  if (same >= 0) return { month: same + 1, exact: false };
  const near = MONTHS.map((name, i) => ({ i, wrong: [...name].filter((c, n) => c !== read[n]).length })).filter((x) => x.wrong === 1);
  return near.length === 1 ? { month: near[0]!.i + 1, exact: false } : null;
}

interface Found { date: FlexibleDate; ambiguous: boolean; quality: number; yearFirst?: FlexibleDate; dayFirst?: boolean }
interface Raw extends Found { index: number; raw: string }

function day(y: number, m: number, d: number): FlexibleDate | null {
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  const date: FlexibleDate = { value: `${y}-${pad(m)}-${pad(d)}`, precision: 'day' };
  return y >= 2000 && y <= 2099 && isValidFlexible(date) ? date : null;
}
function month(y: number, m: number): FlexibleDate | null {
  const date: FlexibleDate = { value: `${y}-${pad(m)}`, precision: 'month' };
  return y >= 2000 && y <= 2099 && isValidFlexible(date) ? date : null;
}
const one = (date: FlexibleDate | null, quality: number, ambiguous = false): Found[] => (date ? [{ date, quality, ambiguous }] : []);

interface Pattern { re: RegExp; /** Which group is a month name, possibly misread. */ name?: number; read: (m: RegExpExecArray) => Found[] }

/** At or above this, a form is believable as a date even without a label next to it. */
const CLEAR = 0.75;

/** Ordered from most to least specific; text claimed by one pattern is not reused by the next. */
const PATTERNS: Pattern[] = [
  { // 2027-03-14
    re: new RegExp(`${START}(${YYYY})${SEP}(${D}{1,2})${SEP}(${D}{1,2})${END}`, 'g'),
    read: (m) => one(day(digits(m[1]!), digits(m[2]!), digits(m[3]!)), 1),
  },
  { // 14 MAR 2027, 14MAR27, 04 N0V 2027
    re: new RegExp(`${START}(${D}{1,2})[\\s\\/.\\-,:]*([A-Z0-9!|]{3}|[A-Z]{4,9})[\\s\\/.\\-,:']*(${YYYY}|${D}{2})(?![0-9])`, 'g'),
    name: 2,
    read: (m) => {
      const name = monthFrom(m[2]!);
      return name ? one(day(fullYear(m[3]!), name.month, digits(m[1]!)), name.exact ? 1 : 0.85) : [];
    },
  },
  { // MAR 14, 2027
    re: new RegExp(`(?<![A-Z])${MONTH}[\\s.\\-]*(${D}{1,2})[\\s,.\\-]+(${YYYY})(?![0-9])`, 'g'),
    read: (m) => one(day(digits(m[3]!), MONTHS.indexOf(m[1]!.slice(0, 3)) + 1, digits(m[2]!)), 1),
  },
  { // 14/03/2027, 14.03.27 — day first, as printed in Sri Lanka
    re: new RegExp(`${START}(${D}{1,2})(${SEP})(${D}{1,2})(${SEP})(${YYYY}|${D}{2})${END}`, 'g'),
    read: (m) => {
      const [a, b, y] = [digits(m[1]!), digits(m[3]!), fullYear(m[5]!)];
      const long = compact(m[5]!).length === 4;
      const marks = m[2]! + m[4]!;
      // "7 12 26" and "10:11:12" are more often amounts and times than dates.
      const quality = long ? 1 : /[\/.\-]/.test(marks) ? 0.92 : 0.7;
      const dayFirst = day(y, b, a);
      // 27/03/14 is also how some factories print 14 March 2027.
      const yearFirst = long ? null : day(2000 + a, b, digits(m[5]!));
      const date = dayFirst ?? day(y, a, b);
      if (!date) return one(yearFirst, 0.72);
      return [{ date, quality: dayFirst ? quality : 0.8, ambiguous: !!dayFirst && a <= 12 && a !== b, ...(dayFirst && a > 12 && { dayFirst: true }), ...(yearFirst && { yearFirst }) }];
    },
  },
  { // MAR 2027, MAR/27, 0CT 2027
    re: new RegExp(`(?<![A-Z0-9])${MONTH}[\\s\\/.\\-,':]*(${YYYY}|${D}{2})(?![0-9])`, 'g'),
    read: (m) => one(month(fullYear(m[2]!), MONTHS.indexOf(m[1]!.slice(0, 3)) + 1), compact(m[2]!).length === 4 ? 1 : 0.85),
  },
  { // 03/2027
    re: new RegExp(`(?<![0-9\\/.\\-])(${D}{1,2})\\s*[\\/.\\-]\\s*(${YYYY})${END}`, 'g'),
    read: (m) => one(month(digits(m[2]!), digits(m[1]!)), 0.95),
  },
  { // 2027/03
    re: new RegExp(`${START}(${YYYY})\\s*[\\/.\\-]\\s*(${D}{2})${END}`, 'g'),
    read: (m) => one(month(digits(m[1]!), digits(m[2]!)), 0.74),
  },
  { // 03 2027
    re: new RegExp(`(?<![0-9\\/.\\-][\\s]?)(${D}{2})\\s+(${YYYY})${END}`, 'g'),
    read: (m) => one(month(digits(m[2]!), digits(m[1]!)), 0.72),
  },
  { // 14032027 or 20270314 — only trusted next to a label
    re: /(?<![0-9])(\d{8})(?![0-9])/g,
    read: ({ 1: s = '' }) => [...one(day(Number(s.slice(4)), Number(s.slice(2, 4)), Number(s.slice(0, 2))), 0.72), ...one(day(Number(s.slice(0, 4)), Number(s.slice(4, 6)), Number(s.slice(6))), 0.72)],
  },
  { // 140327 or 270314 — only trusted next to a label
    re: /(?<![0-9])(\d{6})(?![0-9])/g,
    read: ({ 1: s = '' }) => {
      const [a, b, c] = [Number(s.slice(0, 2)), Number(s.slice(2, 4)), Number(s.slice(4))];
      return [...one(day(2000 + c, b, a), 0.6), ...one(day(2000 + a, b, c), 0.6)];
    },
  },
  { // 03/27
    re: new RegExp(`(?<![0-9\\/.\\-])(${D}{2})\\s*[\\/\\-.]\\s*(${D}{2})(?![0-9\\/.\\-])`, 'g'),
    read: (m) => one(month(fullYear(m[2]!), digits(m[1]!)), 0.6),
  },
];

/** Every date in a text. A form that can be read two ways gives both readings. */
export function findDates(input: string): Raw[] {
  let text = input.toUpperCase();
  const found: Raw[] = [];
  for (const { re, read, name } of PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      // Enough real digits: letters alone must never become a date.
      const real = (m[0].match(/\d/g) ?? []).length;
      const parts = m.slice(1).filter((p) => p && /^[^\s\/.\-:,'’"*·•_\\]/.test(p) && !/[A-Z]{3}/.test(p));
      // "2g 45g 15" is a table of amounts: with odd letters there must be printed marks as well.
      const marked = !!name || /[\/.\-]|[A-Z]{3}/.test(m[0]);
      const doubtful = (m[0].replace(name ? m[name]! : /[A-Z]{3,}/g, '').match(/[DCUZG!]/g) ?? []).length;
      const enough = real >= (/[A-Z]{3}/.test(m[0]) ? 2 : 3) && (!doubtful || (marked && real >= 4 && doubtful <= 2)) && parts.every((p) => /\d/.test(p));
      const dates = enough ? read(m) : [];
      if (!dates.length) { re.lastIndex = m.index + 1; continue; }
      const raw = input.slice(m.index, m.index + m[0].length).trim();
      for (const d of dates) found.push({ ...d, quality: d.quality * (doubtful ? 0.9 : 1), index: m.index, raw });
      text = text.slice(0, m.index) + '#'.repeat(m[0].length) + text.slice(m.index + m[0].length);
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

type LabelKind = Exclude<DateKind, 'unknown'>;
const NOT_WHO = '(?!\\s*(?:BY|IN|FOR|AT)\\b)';
const LABELS: { kind: LabelKind; re: RegExp }[] = [
  { kind: 'expiry', re: /(?<![A-Z])(EXP(IRY|IRES?|IRATION)?(\.?\s*D(ATE|T))?|EXD|E\s?\.?\s?X\s?\.?\s?P|BEST\s*BEF(ORE)?(\s*END)?|BEST\s*BY|B\s?[.\/]\s?B|BB[EDF]?|USE\s*(BY|BEFORE)|CONSUME\s*(BY|BEFORE)|VALID\s*(TILL|UNTIL|UPTO|UP TO))(?![A-Z])/g },
  { kind: 'manufacture', re: new RegExp(`(?<![A-Z])(MFG|MFD|MFR|MAN(UFACTUR(ED|ING|E))?|MANF|M\\.?F\\.?[GD]|PROD(UCTION|UCED)?|PRO|DOM|D\\.O\\.M)(?![A-Z])${NOT_WHO}`, 'g') },
  { kind: 'packaging', re: new RegExp(`(?<![A-Z])(PKD|PKG|PACK(ED|AGED|ING|AGING)|PCK)(?![A-Z])${NOT_WHO}`, 'g') },
];
/** Labels with one letter misread, or shortened to one letter. Only believed when the date follows at once. */
const NEAR_LABELS: { kind: LabelKind; re: RegExp }[] = [
  { kind: 'expiry', re: /(?<![A-Z0-9])(E[A-Z0-9]P[A-Z]?|EX[A-Z0-9]|[A-Z0-9]XP|EP)(?=[\s.:;,\-]*$)/ },
  { kind: 'manufacture', re: /(?<![A-Z0-9])([A-Z0-9]F[DG]|M[A-Z0-9][DG]|MF[A-Z0-9])(?=[\s.:;,\-]*$)/ },
  { kind: 'packaging', re: /(?<![A-Z0-9])(P[A-Z0-9]D|[A-Z0-9]KD)(?=[\s.:;,\-]*$)/ },
  { kind: 'expiry', re: /^\s*(E)(?=[\s.:;,\-]*$)/ },
  { kind: 'manufacture', re: /^\s*([MP])(?=[\s.:;,\-]*$)/ },
];

interface Label { kind: LabelKind; index: number; end: number }

export function findLabels(input: string): Label[] {
  const text = input.toUpperCase().replace(/0(?=[A-Z])/g, 'O');
  return LABELS.flatMap(({ kind, re }) =>
    [...text.matchAll(re)].map((m) => ({ kind, index: m.index, end: m.index + m[0].length })),
  ).sort((a, b) => a.index - b.index);
}

/** "BEST BEFORE 6 MONTHS FROM MFG" */
function findShelfLife(text: string): { count: number; unit: 'day' | 'month' | 'year' } | null {
  const m = /(?:BEST\s*BEFORE|USE\s*(?:WITHIN|BEFORE)|SHELF\s*LIFE|EXPIRY)[^0-9]{0,20}(\d{1,3})\s*(DAY|MONTH|YEAR)S?/.exec(text.toUpperCase());
  return m ? { count: Number(m[1]), unit: m[2]!.toLowerCase() as 'day' | 'month' | 'year' } : null;
}

/** The recogniser gives sharp, correct print about 0.75, and wrong guesses 0.5 or less. */
const trust = (confidence: number): number => Math.max(0, Math.min(1, (confidence - 0.3) / 0.45));

/** Finds every date on a label and works out what each one means. */
export function extractDates(lines: readonly OcrLine[]): DateCandidate[] {
  // Printed text is often cut into pieces ("EXP", "20 / 03", "/ 27"), so whole rows are read.
  const rows = toRows(lines).map((row) => {
    let text = '';
    const pieces = row.map((line) => { const start = text.length + (text ? 2 : 0); text += `${text ? '  ' : ''}${line.text}`; return { line, start, end: text.length }; });
    return { text, pieces, labels: findLabels(text), dates: findDates(text) };
  });
  const out: DateCandidate[] = [];

  rows.forEach((row, rowIndex) => {
    const places = [...new Set(row.dates.map((d) => d.index))];
    for (const d of row.dates) {
      const i = places.indexOf(d.index);
      const over = row.pieces.filter((p) => p.start < d.index + d.raw.length && p.end > d.index);
      const read = Math.min(...over.map((p) => p.line.confidence));
      const x = over[0]!.line.x;
      let kind: DateKind = 'unknown';
      let certainty = 0.55;
      // 1. A label printed before the date in the same row.
      const before = row.labels.filter((l) => l.index < d.index);
      const nearest = before[before.length - 1];
      const near = NEAR_LABELS.find(({ re }) => re.test(row.text.slice(0, d.index).toUpperCase().replace(/^.*\d(?=[^\d]*$)/, '')));
      if (nearest) {
        kind = nearest.kind;
        certainty = 1;
        // "MFG/EXP: 01.01.26 01.01.27": labels grouped first, then dates in the same order.
        const grouped = row.labels.length === places.length && places.length > 1 && row.labels.every((l) => l.index < places[0]!);
        if (grouped) { kind = row.labels[i]!.kind; certainty = 0.85; }
        // A label belongs to the first date after it; a second date there is something else.
        else if (places.some((p) => p > nearest.index && p < d.index)) { kind = 'unknown'; certainty = 0.55; }
      } else if (near) { kind = near.kind; certainty = 0.85; } else {
        // 2. A label above, with no date of its own.
        const above = [rows[rowIndex - 1], rows[rowIndex - 2]].find((r) => r && r.labels.length > 0 && r.dates.length === 0);
        const between = above === rows[rowIndex - 2] && !!rows[rowIndex - 1]?.dates.length;
        if (above && !between) {
          const labels = above.labels.map((l) => ({ ...l, x: above.pieces.find((p) => l.index < p.end)!.line.x }));
          const matching = labels.length === places.length;
          kind = (matching ? labels[i]! : labels.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a))).kind;
          certainty = matching ? 0.85 : 0.6;
        }
      }
      out.push({
        date: d.date, kind, raw: d.raw, ambiguous: d.ambiguous, ...(d.yearFirst && { yearFirst: d.yearFirst }), ...(d.dayFirst && { dayFirst: true }), ...(kind === 'unknown' && d.quality < CLEAR && { weak: true }),
        confidence: round(trust(read) * d.quality * certainty * (d.ambiguous ? 0.88 : 1)),
      });
    }
  });

  const shelf = findShelfLife(rows.map((r) => r.text).join(' '));
  if (shelf && !out.some((c) => c.kind === 'expiry')) {
    const made = out.find((c) => c.kind === 'manufacture' || c.kind === 'packaging');
    if (made) {
      const from = made.date.precision === 'day' ? made.date.value : `${made.date.value}-01`;
      const to = shelf.unit === 'day' ? addDays(from, shelf.count) : addMonths(from, shelf.count * (shelf.unit === 'year' ? 12 : 1));
      out.push({
        date: made.date.precision === 'day' ? { value: to, precision: 'day' } : { value: to.slice(0, 7), precision: 'month' },
        kind: 'expiry', derived: true, ambiguous: made.ambiguous, confidence: round(made.confidence * 0.7),
        raw: `${shelf.count} ${shelf.unit}${shelf.count > 1 ? 's' : ''} from ${made.raw}`,
      });
    }
  }
  return dedupe(out);
}

const round = (n: number): number => Math.round(Math.max(0, Math.min(1, n)) * 100) / 100;

function dedupe(items: DateCandidate[]): DateCandidate[] {
  const best = new Map<string, DateCandidate>();
  for (const c of items) {
    const key = `${c.kind}:${c.date.value}`;
    const seen = best.get(key);
    if (!seen || seen.confidence < c.confidence) best.set(key, c);
  }
  return [...best.values()].sort((a, b) => b.confidence - a.confidence);
}

/**
 * Combines several readings of one packet (different sizes, contrast, photos).
 * A date seen again and again is right far more often than one seen once.
 */
export function mergeReadings(readings: readonly DateCandidate[][]): DateCandidate[] {
  const byDate = new Map<string, DateCandidate[]>();
  for (const reading of readings) for (const c of reading) byDate.set(c.date.value, [...(byDate.get(c.date.value) ?? []), c]);
  const merged = [...byDate.values()].map((seen): DateCandidate => {
    const votes = readings.filter((r) => r.some((c) => c.date.value === seen[0]!.date.value)).length;
    const count = (kind: DateKind) => seen.filter((c) => c.kind === kind).length;
    const [first, second] = (['expiry', 'manufacture', 'packaging'] as const).map((kind) => ({ kind, n: count(kind) })).sort((a, b) => b.n - a.n);
    // The label was read differently each time: say we do not know.
    const kind = first!.n > second!.n ? first!.kind : 'unknown';
    const best = seen.filter((c) => c.kind === kind || kind === 'unknown').sort((a, b) => Number(!!a.derived) - Number(!!b.derived) || b.confidence - a.confidence)[0]!;
    const { weak, ...rest } = best;
    return { ...rest, kind, votes, confidence: round(best.confidence + 0.1 * (votes - 1)), ...(kind === 'unknown' && seen.every((c) => c.weak) && { weak: true }) };
  });
  const printed = merged.some((c) => c.kind === 'expiry' && !c.derived);
  return merged
    .filter((c) => !(c.derived && printed))
    // "03 2027" is a piece of "14 03 2027".
    .filter((c) => c.date.precision === 'day' || !merged.some((o) => o.date.precision === 'day' && o.date.value.startsWith(c.date.value) && o.votes! >= c.votes!))
    .sort((a, b) => b.votes! - a.votes! || b.confidence - a.confidence);
}

/** At or above this, a date is pre-filled; the user still sees and confirms it. */
export const CONFIDENT = 0.8;

export interface DateResolution {
  status: 'confident' | 'choose' | 'none';
  expiry: DateCandidate | null;
  manufacture: DateCandidate | null;
  /** Everything that might be the expiry date, best first. */
  options: DateCandidate[];
}

/**
 * Decides whether an expiry date can be pre-filled. Anything uncertain — several
 * candidates, an unlabelled date, swappable day/month, low confidence, or an
 * expiry earlier than manufacture — is handed back to the user to choose.
 * With today's date, readings that no packet at home would carry are left out.
 */
export function resolveDates(found: readonly DateCandidate[], today?: string): DateResolution {
  const likely = (c: { date: FlexibleDate }): boolean => !today || (effectiveDay(c.date) >= addMonths(today, -36) && c.date.value <= addMonths(today, 120));
  const reread = found.map((c) => (!likely(c) && c.yearFirst && likely({ date: c.yearFirst }) ? { ...c, date: c.yearFirst, ambiguous: false, confidence: round(c.confidence * 0.8) } : c));
  // "MFD 20/01/26 EXP 05/01/27": the first date shows that this packet prints the day first.
  const shown = reread.some((c) => c.dayFirst && likely(c) && (c.votes ?? 1) * c.confidence >= 0.5);
  const candidates = shown ? reread.map((c) => (c.ambiguous ? { ...c, ambiguous: false } : c)) : reread;
  const made = candidates.filter((c) => (c.kind === 'manufacture' || c.kind === 'packaging') && (!today || c.date.value <= today));
  const manufacture = made.find((c) => c.kind === 'manufacture') ?? null;
  const all = candidates.filter((c) => c.kind === 'expiry');
  const expiries = all.some(likely) ? all.filter(likely) : all;
  const weight = (c: DateCandidate): number => (c.votes ?? 1) * c.confidence;
  const loose = candidates.filter((c) => c.kind === 'unknown' && likely(c));
  const heaviest = Math.max(0, ...loose.map(weight));
  // The later of two dates is usually the expiry date, but a date hardly seen at all comes last.
  const later = loose.sort((a, b) => Number(weight(b) >= heaviest * 0.4) - Number(weight(a) >= heaviest * 0.4) || effectiveDay(b.date).localeCompare(effectiveDay(a.date)));
  const clear = later.filter((c) => !c.weak);
  // Loose forms are only worth asking about when there is nothing better.
  const unknown = clear.length || expiries.length ? clear : later;
  const options = [...expiries, ...unknown];
  const [only, next] = expiries;
  if (!options.length) return { status: 'none', expiry: null, manufacture, options };
  const consistent = !!only && made.every((m) => effectiveDay(m.date) <= effectiveDay(only.date));
  const alone = !next || (only!.votes ?? 1) >= 3 * (next.votes ?? 1);
  if (only && alone && likely(only) && consistent && !only.ambiguous && !only.derived && only.confidence >= CONFIDENT) {
    return { status: 'confident', expiry: only, manufacture, options };
  }
  return { status: 'choose', expiry: null, manufacture, options };
}

/** Reads the dates from one or more readings of the same packet. */
export const readDates = (readings: readonly (readonly OcrLine[])[], today?: string): DateResolution => resolveDates(mergeReadings(readings.map(extractDates)), today);

/** The other reading of 04/05/2027, offered next to the day-first one. */
export function swapDayMonth(date: FlexibleDate): FlexibleDate | null {
  if (date.precision !== 'day') return null;
  const [y = 0, m = 0, d = 0] = date.value.split('-').map(Number);
  return day(y, d, m);
}
