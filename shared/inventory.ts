import { diffDays, effectiveDay, type FlexibleDate } from './dates';
import { roundQty, subQty, sumQty } from './numbers';
import type { Batch, Expense, ExpenseItem } from './types';

export type ExpiryBucket = 'expired' | 'today' | 'soon' | 'week' | 'month' | 'later' | 'none';

export function daysUntilExpiry(expiry: FlexibleDate | null | undefined, today: string): number | null {
  return expiry ? diffDays(today, effectiveDay(expiry)) : null;
}

export function expiryBucket(expiry: FlexibleDate | null | undefined, today: string): ExpiryBucket {
  const days = daysUntilExpiry(expiry, today);
  if (days === null) return 'none';
  if (days < 0) return 'expired';
  if (days === 0) return 'today';
  if (days <= 3) return 'soon';
  if (days <= 7) return 'week';
  if (days <= 30) return 'month';
  return 'later';
}

export interface BatchLike {
  _id: string;
  quantity: number;
  expiry?: FlexibleDate | null;
  purchaseDate?: string | null;
}

/** First-expired-first-out; undated batches last, then oldest purchase, then id for a stable order. */
export function fefoSort<T extends BatchLike>(batches: readonly T[]): T[] {
  return [...batches].sort((a, b) => {
    const ea = a.expiry ? effectiveDay(a.expiry) : '9999-12-31';
    const eb = b.expiry ? effectiveDay(b.expiry) : '9999-12-31';
    return ea.localeCompare(eb) || (a.purchaseDate ?? '').localeCompare(b.purchaseDate ?? '') || a._id.localeCompare(b._id);
  });
}

export interface Allocation { batchId: string; quantity: number }

/**
 * Splits a requested quantity over batches, first-expired-first-out.
 * With a `today`, batches already past expiry are skipped: we never suggest eating them.
 * Returns null when there is not enough stock.
 */
export function allocateFefo(batches: readonly BatchLike[], quantity: number, today?: string): Allocation[] | null {
  let remaining = roundQty(quantity);
  const out: Allocation[] = [];
  for (const batch of fefoSort(batches)) {
    if (remaining <= 0) break;
    if (batch.quantity <= 0) continue;
    if (today && expiryBucket(batch.expiry, today) === 'expired') continue;
    const take = Math.min(batch.quantity, remaining);
    out.push({ batchId: batch._id, quantity: roundQty(take) });
    remaining = subQty(remaining, take);
  }
  return remaining > 0 ? null : out;
}

/** The lines of a bill that were not put into stock with it. `batches` may be all of them or only those of this bill. */
export function notInStock(expense: Pick<Expense, '_id' | 'items'>, batches: readonly Pick<Batch, 'expenseId' | 'productId'>[]): ExpenseItem[] {
  const stocked = new Set(batches.filter((b) => b.expenseId === expense._id).map((b) => b.productId));
  return expense.items.filter((i) => !i.productId || !stocked.has(i.productId));
}

export const totalQuantity = (batches: readonly BatchLike[]): number => sumQty(batches.map((b) => b.quantity));

export const isLowStock = (total: number, threshold: number | null | undefined): boolean =>
  threshold != null && threshold > 0 && total <= threshold;
