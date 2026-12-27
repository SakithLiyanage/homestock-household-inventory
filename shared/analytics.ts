import { addDays, addMonths, diffDays, inRange, monthOf, monthStart, weekStart, type DateRange } from './dates';
import { addQty } from './numbers';
import type { Budget, ConsumptionRecord, Expense, Product, WasteReason, WasteRecord } from './types';

export interface Slice { key: string; total: number; share: number }

const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
const slices = (totals: Map<string, number>): Slice[] => {
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  return [...totals]
    .map(([key, total]) => ({ key, total, share: sum ? total / sum : 0 }))
    .filter((s) => s.total > 0)
    .sort((a, b) => b.total - a.total);
};

/**
 * Spreads a bill-level discount over its lines (largest remainder), so that
 * category totals always add up exactly to what was paid.
 */
export function netItemTotals(e: Pick<Expense, 'items' | 'discount' | 'total'>): number[] {
  const gross = e.items.reduce((s, i) => s + i.total, 0);
  if (!e.discount || !gross) return e.items.map((i) => i.total);
  const exact = e.items.map((i) => i.total - (e.discount * i.total) / gross);
  const result = exact.map(Math.floor);
  let left = e.total - result.reduce((a, b) => a + b, 0);
  const order = exact.map((v, i) => ({ i, rest: v - Math.floor(v) })).sort((a, b) => b.rest - a.rest);
  for (const { i } of order) {
    if (left <= 0) break;
    result[i] = (result[i] ?? 0) + 1;
    left -= 1;
  }
  return result;
}

export interface TrendPoint { key: string; total: number }
export interface SpendingSummary {
  total: number;
  count: number;
  byCategory: Slice[];
  byStore: Slice[];
  /** Daily up to 31 days, weekly up to ~4 months, monthly beyond. Gaps are zero, not missing. */
  trend: { unit: 'day' | 'week' | 'month'; points: TrendPoint[] };
}

export function spendingSummary(expenses: readonly Expense[], range: DateRange): SpendingSummary {
  const list = expenses.filter((e) => inRange(e.date, range));
  const days = diffDays(range.from, range.to) + 1;
  const unit = days <= 31 ? 'day' : days <= 125 ? 'week' : 'month';
  const keyOf = (day: string) => (unit === 'day' ? day : unit === 'week' ? weekStart(day) : monthOf(day));
  const next = (day: string) => (unit === 'day' ? addDays(day, 1) : unit === 'week' ? addDays(day, 7) : addMonths(day, 1));
  const first = unit === 'day' ? range.from : unit === 'week' ? weekStart(range.from) : monthStart(range.from);

  const trend = new Map<string, number>();
  for (let d = first; d <= range.to; d = next(d)) trend.set(keyOf(d), 0);
  const category = new Map<string, number>();
  const store = new Map<string, number>();
  let total = 0;
  for (const e of list) {
    total += e.total;
    add(store, e.store.trim(), e.total);
    add(trend, keyOf(e.date), e.total);
    const net = netItemTotals(e);
    e.items.forEach((item, i) => add(category, item.categoryId ?? '', net[i] ?? 0));
  }
  return {
    total, count: list.length, byCategory: slices(category), byStore: slices(store),
    trend: { unit, points: [...trend].map(([key, t]) => ({ key, total: t })) },
  };
}

/** A budget stays in force until a later month sets a new one. */
export function budgetFor(budgets: readonly Budget[], month: string): number | null {
  const hit = budgets.filter((b) => b.month <= month).sort((a, b) => b.month.localeCompare(a.month))[0];
  return hit && hit.amount > 0 ? hit.amount : null;
}

export interface BudgetStatus {
  limit: number | null;
  spent: number;
  /** Negative when over budget. */
  remaining: number | null;
  ratio: number;
  level: 'none' | 'ok' | 'near' | 'over';
}

export function budgetStatus(budgets: readonly Budget[], expenses: readonly Expense[], month: string): BudgetStatus {
  const limit = budgetFor(budgets, month);
  const spent = expenses.reduce((s, e) => (monthOf(e.date) === month ? s + e.total : s), 0);
  if (limit === null) return { limit, spent, remaining: null, ratio: 0, level: 'none' };
  const ratio = spent / limit;
  return { limit, spent, remaining: limit - spent, ratio, level: ratio > 1 ? 'over' : ratio >= 0.8 ? 'near' : 'ok' };
}

export interface WastedProduct { productId: string; name: string; unit: string; count: number; quantity: number; value: number }
export interface WasteSummary {
  value: number;
  count: number;
  /** Discards with no recorded price; their value is not in `value`. */
  unpriced: number;
  byReason: { reason: WasteReason; count: number; value: number }[];
  topProducts: WastedProduct[];
  trend: TrendPoint[];
  consumedBeforeExpiry: number;
  consumedAfterExpiry: number;
  /** Share of dated items used in time; null when there is no data yet. */
  usedInTimeRate: number | null;
  /**
   * Estimate only: how much less was discarded than in the equally long previous
   * period. null when there is no earlier waste to compare with.
   */
  estimatedSavings: number | null;
}

export function wasteSummary(
  waste: readonly WasteRecord[], consumption: readonly ConsumptionRecord[], products: readonly Pick<Product, '_id' | 'name' | 'unit'>[], range: DateRange,
): WasteSummary {
  const list = waste.filter((w) => inRange(w.day, range));
  const used = consumption.filter((c) => inRange(c.day, range));
  const length = diffDays(range.from, range.to) + 1;
  const previous = waste.filter((w) => inRange(w.day, { from: addDays(range.from, -length), to: addDays(range.from, -1) }));

  const names = new Map(products.map((p) => [p._id, p]));
  const byProduct = new Map<string, WastedProduct>();
  const byReason = new Map<WasteReason, { reason: WasteReason; count: number; value: number }>();
  const trend = new Map<string, number>();
  for (let m = monthStart(range.from); m <= range.to; m = addMonths(m, 1)) trend.set(monthOf(m), 0);

  for (const w of list) {
    const product = names.get(w.productId);
    const p = byProduct.get(w.productId) ?? {
      productId: w.productId, name: product?.name ?? 'Deleted product', unit: product?.unit ?? '', count: 0, quantity: 0, value: 0,
    };
    byProduct.set(w.productId, { ...p, count: p.count + 1, quantity: addQty(p.quantity, w.quantity), value: p.value + w.value });
    const r = byReason.get(w.reason) ?? { reason: w.reason, count: 0, value: 0 };
    byReason.set(w.reason, { ...r, count: r.count + 1, value: r.value + w.value });
    add(trend, monthOf(w.day), w.value);
  }

  const value = list.reduce((s, w) => s + w.value, 0);
  const before = previous.reduce((s, w) => s + w.value, 0);
  const inTime = used.filter((c) => c.beforeExpiry === true).length;
  const late = used.filter((c) => c.beforeExpiry === false).length;
  const dated = inTime + late + list.filter((w) => w.reason === 'expired').length;
  return {
    value, count: list.length, unpriced: list.filter((w) => !w.valueKnown).length,
    byReason: [...byReason.values()].sort((a, b) => b.count - a.count),
    topProducts: [...byProduct.values()].sort((a, b) => b.value - a.value || b.count - a.count).slice(0, 5),
    trend: [...trend].map(([key, total]) => ({ key, total })),
    consumedBeforeExpiry: inTime, consumedAfterExpiry: late, usedInTimeRate: dated ? inTime / dated : null,
    estimatedSavings: before > 0 ? Math.max(0, before - value) : null,
  };
}
