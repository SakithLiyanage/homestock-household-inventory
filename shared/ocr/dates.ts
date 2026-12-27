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
}

const MONTH_INDEX: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, SEPT: 9, OCT: 10, NOV: 11, DEC: 12,
};
const MONTH = '(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEPT|SEP|OCT|NOV|DEC)[A-Z]*';
const SEP = '\\s*[\\/.\\-:\\s]\\s*';
/** Digits plus the letters OCR commonly confuses with them. */
const D = '[0-9OQIL|SB]';

const digits = (s: string): number =>
  Number(s.replace(/[OQ]/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8'));
const pad = (n: number): string => String(n).padStart(2, '0');
const fullYear = (s: string): number => (s.length === 2 ? 2000 + digits(s) : digits(s));

interface Raw { date: FlexibleDate; ambiguous: boolean; quality: number; index: number; raw: string }

function day(y: number, m: number, d: number): FlexibleDate | null {
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  const date: FlexibleDate = { value: `${y}-${pad(m)}-${pad(d)}`, precision: 'day' };
  return y >= 2000 && y <= 2099 && isValidFlexible(date) ? date : null;
}
function month(y: number, m: number): FlexibleDate | null {
  const date: FlexibleDate = { value: `${y}-${pad(m)}`, precision: 'month' };
  return y >= 2000 && y <= 2099 && isValidFlexible(date) ? date : null;
}

interface Pattern { re: RegExp; read: (m: RegExpExecArray) => { date: FlexibleDate | null; ambiguous?: boolean; quality: number } }

/** Ordered from most to least specific; text claimed by one pattern is not reused by the next. */
const PATTERNS: Pattern[] = [
  { // 2027-03-14
    re: new RegExp(`(?<![0-9])(2[0OQ]${D}{2})${SEP}(${D}{1,2})${SEP}(${D}{1,2})(?![0-9])`, 'g'),
    read: (m) => ({ date: day(digits(m[1]!), digits(m[2]!), digits(m[3]!)), quality: 1 }),
  },
  { // 14 MAR 2027, 14MAR27
    re: new RegExp(`(?<![0-9])(${D}{1,2})[\\s\\/.\\-]*${MONTH}[\\s\\/.\\-,]*(2[0OQ]${D}{2}|${D}{2})(?![0-9])`, 'g'),
    read: (m) => ({ date: day(fullYear(m[3]!), MONTH_INDEX[m[2]!]!, digits(m[1]!)), quality: 1 }),
  },
  { // MAR 14, 2027
    re: new RegExp(`(?<![A-Z])${MONTH}[\\s.\\-]*(${D}{1,2})[\\s,.\\-]+(2[0OQ]${D}{2})(?![0-9])`, 'g'),
    read: (m) => ({ date: day(digits(m[3]!), MONTH_INDEX[m[1]!]!, digits(m[2]!)), quality: 1 }),
  },
  { // 14/03/2027, 14.03.27 — day first, as printed in Sri Lanka
    re: new RegExp(`(?<![0-9])(${D}{1,2})${SEP}(${D}{1,2})${SEP}(2[0OQ]${D}{2}|${D}{2})(?![0-9])`, 'g'),
    read: (m) => {
      const [a, b, y] = [digits(m[1]!), digits(m[2]!), fullYear(m[3]!)];
      const dayFirst = day(y, b, a);
      if (dayFirst) return { date: dayFirst, ambiguous: a <= 12 && a !== b, quality: m[3]!.length === 4 ? 1 : 0.92 };
      return { date: day(y, a, b), quality: 0.8 };
    },
  },
  { // MAR 2027, MAR/27
    re: new RegExp(`(?<![A-Z0-9])${MONTH}[\\s\\/.\\-,']*(2[0OQ]${D}{2}|${D}{2})(?![0-9])`, 'g'),
    read: (m) => ({ date: month(fullYear(m[2]!), MONTH_INDEX[m[1]!]!), quality: m[2]!.length === 4 ? 1 : 0.85 }),
  },
  { // 03/2027
    re: new RegExp(`(?<![0-9\\/.\\-])(${D}{1,2})\\s*[\\/.\\-]\\s*(2[0OQ]${D}{2})(?![0-9])`, 'g'),
    read: (m) => ({ date: month(digits(m[2]!), digits(m[1]!)), quality: 0.95 }),
  },
  { // 14032027 — only trusted next to a label
    re: /(?<![0-9])(\d{2})(\d{2})(20\d{2})(?![0-9])/g,
    read: (m) => ({ date: day(Number(m[3]), Number(m[2]), Number(m[1])), quality: 0.7 }),
  },
  { // 03/27
    re: new RegExp(`(?<![0-9\\/.\\-])(${D}{2})\\s*[\\/\\-]\\s*(${D}{2})(?![0-9\\/.\\-])`, 'g'),
    read: (m) => ({ date: month(fullYear(m[2]!), digits(m[1]!)), quality: 0.6 }),
  },
];

export function findDates(input: string): Raw[] {
  let text = input.toUpperCase();
  const found: Raw[] = [];
  for (const { re, read } of PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      // Enough real digits: letters alone must never become a date.
      if ((m[0].match(/\d/g) ?? []).length < (/[A-Z]{3}/.test(m[0]) ? 2 : 3)) continue;
      const { date, ambiguous = false, quality } = read(m);
      if (!date) continue;
      found.push({ date, ambiguous, quality, index: m.index, raw: input.slice(m.index, m.index + m[0].length).trim() });
      text = text.slice(0, m.index) + '#'.repeat(m[0].length) + text.slice(m.index + m[0].length);
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

const LABELS: { kind: Exclude<DateKind, 'unknown'>; re: RegExp }[] = [
  { kind: 'expiry', re: /\b(EXP(IRY|IRES?|IRATION|\.?\s*D(ATE|T))?|EXD|E\.?X\.?P|BEST\s*BEFORE|BEST\s*BY|BB[ED]?|USE\s*(BY|BEFORE)|CONSUME\s*BEFORE|VALID\s*(TILL|UNTIL))(?![A-Z])/g },
  { kind: 'manufacture', re: /\b(MFG|MFD|MFR|MAN(UFACTUR(ED|ING))?|MANF|M\.?F\.?[GD]|PROD(UCTION|UCED)?|DOM|D\.O\.M)(?![A-Z])/g },
  { kind: 'packaging', re: /\b(PKD|PKG|PACK(ED|AGED|ING|AGING)|PCK)(?![A-Z])/g },
];

interface Label { kind: Exclude<DateKind, 'unknown'>; index: number; end: number }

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

/** Finds every date on a label and works out what each one means. */
export function extractDates(lines: readonly OcrLine[]): DateCandidate[] {
  const rows = toRows(lines);
  const out: DateCandidate[] = [];

  rows.forEach((row, rowIndex) => {
    for (const line of row) {
      const own = findLabels(line.text);
      const dates = findDates(line.text);
      dates.forEach((d, i) => {
        // 1. A label printed before the date on the same line.
        const before = own.filter((l) => l.index < d.index);
        let kind: DateKind = 'unknown';
        let certainty = 0.55;
        const nearest = before[before.length - 1];
        if (nearest) {
          kind = nearest.kind;
          certainty = 1;
          // "MFG/EXP: 01.01.26 01.01.27": labels grouped first, then dates in the same order.
          const grouped = own.length === dates.length && own.length > 1 && own.every((l) => l.index < dates[0]!.index);
          if (grouped) { kind = own[i]!.kind; certainty = 0.85; }
        } else {
          // 2. A label to the left in the same row, else 3. directly above in the same column.
          const left = row.filter((l) => l !== line && l.x < line.x && findLabels(l.text).length === 1).pop();
          const above = (rows[rowIndex - 1] ?? [])
            .filter((l) => findLabels(l.text).length > 0 && findDates(l.text).length === 0)
            .sort((a, b) => Math.abs(a.x - line.x) - Math.abs(b.x - line.x))[0];
          if (left) { kind = findLabels(left.text)[0]!.kind; certainty = 0.95; }
          else if (above) {
            const labels = findLabels(above.text);
            const label = labels.length === dates.length ? labels[i]! : labels[0]!;
            kind = label.kind;
            certainty = labels.length === dates.length ? 0.85 : 0.6;
          }
        }
        // Short or run-together forms are only believable next to a label.
        if (kind === 'unknown' && d.quality < 0.75) return;
        out.push({
          date: d.date, kind, raw: d.raw, ambiguous: d.ambiguous,
          confidence: round(line.confidence * d.quality * certainty * (d.ambiguous ? 0.88 : 1)),
        });
      });
    }
  });

  const shelf = findShelfLife(rows.map((r) => r.map((l) => l.text).join(' ')).join(' '));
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
 */
export function resolveDates(candidates: readonly DateCandidate[]): DateResolution {
  const made = candidates.filter((c) => c.kind === 'manufacture' || c.kind === 'packaging');
  const manufacture = made.find((c) => c.kind === 'manufacture') ?? null;
  const expiries = candidates.filter((c) => c.kind === 'expiry');
  const unknown = candidates.filter((c) => c.kind === 'unknown');
  const options = [...expiries, ...[...unknown].sort((a, b) => effectiveDay(b.date).localeCompare(effectiveDay(a.date)))];
  const [only] = expiries;
  if (!options.length) return { status: 'none', expiry: null, manufacture, options };
  const consistent = !!only && made.every((m) => effectiveDay(m.date) <= effectiveDay(only.date));
  if (only && expiries.length === 1 && consistent && !only.ambiguous && !only.derived && only.confidence >= CONFIDENT) {
    return { status: 'confident', expiry: only, manufacture, options };
  }
  return { status: 'choose', expiry: null, manufacture, options };
}

/** The other reading of 04/05/2027, offered next to the day-first one. */
export function swapDayMonth(date: FlexibleDate): FlexibleDate | null {
  if (date.precision !== 'day') return null;
  const [y = 0, m = 0, d = 0] = date.value.split('-').map(Number);
  return day(y, d, m);
}
