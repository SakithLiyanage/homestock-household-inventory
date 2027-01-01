import { parseMoney } from '../numbers';
import { findDates } from './dates';
import { rowText, titleCase, toRows, type OcrLine } from './lines';

export interface ReceiptItem { name: string; quantity: number; unitPrice: number; total: number }
export interface ReceiptScan {
  store: string | null;
  date: string | null;
  items: ReceiptItem[];
  /** The printed total, in cents. */
  total: number | null;
  /** Taken off the whole bill. Only given when it explains the printed total exactly. */
  discount: number;
  /** True when the item lines add up to the printed total, after the discount. */
  balanced: boolean;
}

/** "Rs" has to stand alone: in "CRACKERS 350.00" it belongs to the name. */
const AMOUNT = /(?:\bRS\.?\s*)?(\d{1,3}(?:,\d{3})+\.\d{2}|\d{1,7}\.\d{2})\s*[A-Z]?\s*$/i;
const TOTAL = /^\W*(grand\s*total|net\s*(total|amount|payable)|total\s*(amount|payable|due|lkr|rs\.?)?|amount\s*(due|payable))\b/i;
const NOT_ITEM = /(sub\s*-?\s*total|total|cash|change|balance|card|visa|master|amex|tax|vat|discount|saving|points?|loyalty|tender|paid|round|qty|items?\b.*\d+$|invoice|receipt|cashier|tel|thank)/i;
const QTY_PRICE = /(\d{1,4}(?:\.\d{1,3})?)\s*(?:kg|g|l|pcs?|nos?)?\s*[xX*@×]\s*(?:RS\.?\s*)?(\d{1,3}(?:,\d{3})*\.\d{2}|\d+(?:\.\d{1,2})?)/i;

const DISCOUNT = /\b(discounts?|disc\.?|savings?|promo(tion)?)\b/i;

export function parseReceipt(lines: readonly OcrLine[]): ReceiptScan {
  const rows = toRows(lines).map(rowText);
  const store = rows.slice(0, 5).find((r) => (r.match(/\p{L}/gu) ?? []).length >= 4 && !/receipt|invoice|tel|welcome|\d{4,}/i.test(r))?.trim() ?? null;
  const date = rows.flatMap((r) => findDates(r)).find((d) => d.date.precision === 'day' && d.quality >= 0.9)?.date.value ?? null;

  let total: number | null = null;
  const items: ReceiptItem[] = [];
  let pendingName: string | null = null;
  let taken = 0;

  for (const row of rows) {
    const amountMatch = AMOUNT.exec(row);
    const amount = amountMatch?.[1] ? parseMoney(amountMatch[1]) : null;
    if (TOTAL.test(row)) {
      if (amount !== null) total = Math.max(total ?? 0, amount);
      pendingName = null;
      continue;
    }
    // Everything after the total is payment details.
    if (total !== null) continue;
    if (DISCOUNT.test(row) && amount !== null) { taken += amount; pendingName = null; continue; }
    if (NOT_ITEM.test(row)) { pendingName = null; continue; }
    if (amount === null || !amountMatch) {
      pendingName = /\p{L}{3}/u.test(row) ? cleanName(row) : null;
      continue;
    }
    const head = row.slice(0, amountMatch.index);
    const qp = QTY_PRICE.exec(head);
    const ownName = cleanName(qp ? head.slice(0, qp.index) : head);
    const name = /\p{L}{2}/u.test(ownName) ? ownName : pendingName;
    pendingName = null;
    if (!name || amount <= 0) continue;
    const quantity = qp?.[1] ? Number(qp[1]) : 1;
    const unitPrice = (qp?.[2] ? parseMoney(qp[2]) : null) ?? amount;
    const agrees = Math.abs(Math.round(quantity * unitPrice) - amount) <= 1;
    items.push(agrees ? { name, quantity, unitPrice, total: amount } : { name, quantity: 1, unitPrice: amount, total: amount });
  }
  const sum = items.reduce((s, i) => s + i.total, 0);
  const discount = total !== null && taken > 0 && sum - taken === total ? taken : 0;
  return {
    store: store && titleCase(store), date, discount,
    items: readQuantityColumn(items).map((i) => ({ ...i, name: titleCase(i.name) })),
    total: total ?? (items.length ? sum : null), balanced: total !== null && total === sum - discount,
  };
}

/** Many tills print "NAME  2  1,100.00". A lone number is only read as a quantity when every line ends in one. */
function readQuantityColumn(items: ReceiptItem[]): ReceiptItem[] {
  const split = items.map((i) => (i.quantity === 1 ? /^(.*\p{L}.*?)\s+(\d{1,2})$/u.exec(i.name) : null));
  if (items.length < 2 || split.some((m) => !m)) return items;
  return items.map((i, n) => {
    const quantity = Number(split[n]![2]);
    const even = quantity > 0 && i.total % quantity === 0;
    return { ...i, name: split[n]![1]!.trim(), ...(even && { quantity, unitPrice: i.total / quantity }) };
  });
}

const cleanName = (s: string): string => s.replace(/^\s*\d{1,3}[.)]?\s+/, '').replace(/\b\d{6,14}\b/g, '').replace(/[*#|_]+/g, ' ').replace(/\s{2,}/g, ' ').trim().replace(/\s+[xX×]\s?1$/, '');
