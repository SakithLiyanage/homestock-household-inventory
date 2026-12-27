import { budgetFor, netItemTotals, spendingSummary, wasteSummary } from '@shared/analytics';
import { addDays, addMonths, diffDays, effectiveDay, isValidDay, rangeFor, todayIn, weekStart } from '@shared/dates';
import { allocateFefo, expiryBucket } from '@shared/inventory';
import { addQty, formatMoney, formatQty, lineTotal, parseMoney, parseQty, subQty } from '@shared/numbers';
import type { Budget, Expense, WasteRecord } from '@shared/types';

const day = (value: string) => ({ value, precision: 'day' as const });

test('money never picks up rounding errors', () => {
  expect(parseMoney('Rs. 1,250.5')).toBe(125050);
  expect(parseMoney('0.1')! + parseMoney('0.2')!).toBe(parseMoney('0.3'));
  expect([parseMoney('abc'), parseMoney('-5'), parseMoney('1.234')]).toEqual([null, null, null]);
  expect(formatMoney(123456789)).toBe('Rs 1,234,567.89');
  expect(formatMoney(-50000)).toBe('-Rs 500');
  expect(formatMoney(1999, 'USD')).toBe('$19.99');
  expect(lineTotal(33333, 1.5)).toBe(50000);
});
test('quantities stay exact', () => {
  expect(addQty(0.1, 0.2)).toBe(0.3);
  expect(subQty(1, 0.9)).toBe(0.1);
  expect(parseQty('1,5')).toBe(1.5);
  expect(parseQty('1.2345')).toBeNull();
  expect(formatQty(1500.5, 'g')).toBe('1,500.5 g');
});
test('dates', () => {
  expect(isValidDay('2027-02-29')).toBe(false);
  expect(effectiveDay({ value: '2028-02', precision: 'month' })).toBe('2028-02-29');
  expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
  expect(addMonths('2026-01-15', -2)).toBe('2025-11-15');
  expect(diffDays('2026-12-31', '2027-01-01')).toBe(1);
  expect(weekStart('2026-12-27')).toBe('2026-12-21');
  expect(rangeFor('lastMonth', '2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
});
test('"today" follows the household, not the phone', () => {
  const lateEvening = new Date('2026-12-27T20:00:00Z');
  expect(todayIn('Asia/Colombo', lateEvening)).toBe('2026-12-28');
  expect(todayIn('Europe/London', lateEvening)).toBe('2026-12-27');
});
test('expiry groups', () => {
  const t = '2026-12-27';
  const bucket = (n: number) => expiryBucket(day(addDays(t, n)), t);
  expect([-1, 0, 1, 3, 4, 7, 8, 30, 31].map(bucket)).toEqual(['expired', 'today', 'soon', 'soon', 'week', 'week', 'month', 'month', 'later']);
  expect(expiryBucket(null, t)).toBe('none');
  // "EXP 12/2026" is good until the 31st.
  expect(expiryBucket({ value: '2026-12', precision: 'month' }, t)).toBe('week');
});
test('first expired, first out', () => {
  const batches = [
    { _id: 'undated', quantity: 5 }, { _id: 'late', quantity: 2, expiry: day('2027-03-01') },
    { _id: 'soon', quantity: 1, expiry: day('2027-01-01') }, { _id: 'old', quantity: 9, expiry: day('2026-01-01') },
  ];
  expect(allocateFefo(batches, 2.5, '2026-12-27')).toEqual([{ batchId: 'soon', quantity: 1 }, { batchId: 'late', quantity: 1.5 }]);
  expect(allocateFefo(batches, 100)).toBeNull();
});

const expense = (date: string, total: number, categoryId: string | null = null): Expense =>
  ({ date, total, discount: 0, store: 'Keells', items: [{ total, categoryId }] }) as unknown as Expense;
test('bill discounts are shared out to the last cent', () => {
  const items = [{ total: 1000 }, { total: 1000 }, { total: 1000 }] as Expense['items'];
  const net = netItemTotals({ items, discount: 100, total: 2900 });
  expect(net.reduce((a, b) => a + b, 0)).toBe(2900);
});
test('spending summary fills quiet days with zero', () => {
  const s = spendingSummary([expense('2026-12-02', 500, 'a'), expense('2026-12-02', 300, 'b'), expense('2026-11-30', 999)], { from: '2026-12-01', to: '2026-12-07' });
  expect(s.total).toBe(800);
  expect(s.trend.points.map((p) => p.total)).toEqual([0, 800, 0, 0, 0, 0, 0]);
  expect(s.byCategory[0]).toEqual({ key: 'a', total: 500, share: 0.625 });
});
test('a budget carries over until it is changed', () => {
  const budgets = [{ month: '2026-10', amount: 100 }, { month: '2026-12', amount: 200 }] as Budget[];
  expect([budgetFor(budgets, '2026-09'), budgetFor(budgets, '2026-11'), budgetFor(budgets, '2027-02')]).toEqual([null, 100, 200]);
});
test('savings are only estimated when there is something to compare with', () => {
  const w = (d: string, value: number) => ({ day: d, value, valueKnown: true, reason: 'expired', productId: 'p', quantity: 1 }) as unknown as WasteRecord;
  const range = { from: '2026-12-01', to: '2026-12-31' };
  expect(wasteSummary([w('2026-12-05', 100)], [], [], range).estimatedSavings).toBeNull();
  expect(wasteSummary([w('2026-12-05', 100), w('2026-11-05', 400)], [], [], range).estimatedSavings).toBe(300);
});
