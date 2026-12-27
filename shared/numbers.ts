/**
 * Money is always an integer number of minor units (cents). Quantities are
 * decimals rounded to 3 places. Neither is ever accumulated as raw floats.
 */
const QTY = 1000;

export const roundQty = (n: number): number => Math.round((n + Number.EPSILON) * QTY) / QTY;
export const addQty = (a: number, b: number): number => (Math.round(a * QTY) + Math.round(b * QTY)) / QTY;
export const subQty = (a: number, b: number): number => (Math.round(a * QTY) - Math.round(b * QTY)) / QTY;
export const sumQty = (values: readonly number[]): number =>
  values.reduce((total, v) => total + Math.round(v * QTY), 0) / QTY;

/** Parses "1,250.50", "Rs. 1250.5" → 125050. Returns null when it is not an amount. */
export function parseMoney(input: string): number | null {
  const cleaned = input.replace(/(rs\.?|lkr|\/=|[,\s$€£₹])/gi, '');
  if (!/^\d{1,10}(\.\d{0,2})?$/.test(cleaned)) return null;
  const [whole = '0', fraction = ''] = cleaned.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0') || '0');
}

/** Parses a quantity such as "2", "1.5" or "0,75". */
export function parseQty(input: string): number | null {
  const cleaned = input.trim().replace(',', '.');
  if (!/^\d{1,7}(\.\d{1,3})?$/.test(cleaned)) return null;
  return roundQty(Number(cleaned));
}

const SYMBOLS: Record<string, string> = { LKR: 'Rs', INR: '₹', USD: '$', EUR: '€', GBP: '£', AUD: 'A$', AED: 'AED' };
export const CURRENCIES = Object.keys(SYMBOLS);
export const currencySymbol = (currency: string): string => SYMBOLS[currency] ?? currency;

const group = (whole: string): string => whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export function formatMoney(minor: number, currency = 'LKR', options: { decimals?: 'auto' | 'always' | 'never' } = {}): string {
  'worklet';
  const { decimals = 'auto' } = options;
  const symbols: Record<string, string> = { LKR: 'Rs', INR: '₹', USD: '$', EUR: '€', GBP: '£', AUD: 'A$', AED: 'AED' };
  const abs = Math.abs(Math.round(decimals === 'never' ? Math.round(minor / 100) * 100 : minor));
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const cents = abs % 100;
  const fraction = decimals === 'always' || (decimals === 'auto' && cents > 0) ? '.' + cents.toString().padStart(2, '0') : '';
  const symbol = symbols[currency] ?? currency;
  return `${minor < 0 ? '-' : ''}${symbol}${symbol.length > 1 ? ' ' : ''}${whole}${fraction}`;
}

export const moneyToInput = (minor: number | null | undefined): string =>
  minor == null ? '' : minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2);

export function formatQty(quantity: number, unit?: string): string {
  const [whole = '0', fraction] = String(roundQty(quantity)).split('.');
  return `${group(whole)}${fraction ? '.' + fraction : ''}${unit ? ' ' + unit : ''}`;
}

/** Line total in minor units: unit price × quantity − discount, never negative. */
export const lineTotal = (unitPrice: number, quantity: number, discount = 0): number =>
  Math.max(0, Math.round((unitPrice * Math.round(quantity * QTY)) / QTY) - discount);

/** Value of a partial quantity of something that cost `price` for `original` units. */
export const proportionalValue = (price: number | null | undefined, original: number, part: number): number =>
  price == null || original <= 0 ? 0 : Math.round((price * part) / original);
