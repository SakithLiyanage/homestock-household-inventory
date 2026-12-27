import { DEFAULT_PREFERENCES, type Batch, type Product, type Warranty } from '@shared/types';
import { singular, t } from '@/i18n';
import { planReminders } from '@/services/reminderPlan';
import { useSettings } from '@/stores/settings';

const product = (id: string, name: string) => ({ _id: id, name }) as Product;
const batch = (id: string, productId: string, value: string, over: Partial<Batch> = {}) =>
  ({ _id: id, productId, quantity: 1, expiry: { value, precision: value.length === 7 ? 'month' : 'day' }, ...over }) as Batch;
const view = (products: Product[], batches: Batch[], warranties: Warranty[] = []) => ({
  warranties: Object.fromEntries(warranties.map((w) => [w._id, w])),
  products: Object.fromEntries(products.map((p) => [p._id, p])), inventoryBatches: Object.fromEntries(batches.map((b) => [b._id, b])),
});
const prefs = { ...DEFAULT_PREFERENCES, expiryDays: [0, 1, 3] };

describe('expiry reminders', () => {
  test('plans the chosen days and skips those already past', () => {
    const plan = planReminders(view([product('m', 'Milk')], [batch('1', 'm', '2026-12-29')]), prefs, '2026-12-27');
    expect(plan.map((p) => [p.day, p.title])).toEqual([['2026-12-28', 'Milk expires tomorrow'], ['2026-12-29', 'Milk expires today']]);
    expect(plan[0]!.route).toBe('/products/m');
  });
  test('sends one message for everything due the same morning', () => {
    const plan = planReminders(view([product('m', 'Milk'), product('b', 'Bread')], [batch('1', 'm', '2026-12-30'), batch('2', 'b', '2026-12-28')]), prefs, '2026-12-27');
    expect(plan.find((p) => p.day === '2026-12-27')).toMatchObject({ title: '2 products to use soon', body: 'Bread (tomorrow), Milk (in 3 days)', route: '/expiry' });
  });
  test('a month-only date counts to the end of that month', () => {
    expect(planReminders(view([product('m', 'Milk')], [batch('1', 'm', '2027-01')]), { ...prefs, expiryDays: [0] }, '2026-12-27')[0]!.day).toBe('2027-01-31');
  });
  test('stays quiet when finished, without a date, or switched off', () => {
    const v = view([product('m', 'Milk')], [batch('1', 'm', '2026-12-29', { quantity: 0 }), batch('2', 'm', '2026-12-29', { expiry: null })]);
    expect(planReminders(v, prefs, '2026-12-27')).toEqual([]);
    expect(planReminders(view([product('m', 'Milk')], [batch('1', 'm', '2026-12-29')]), { ...prefs, enabled: false }, '2026-12-27')).toEqual([]);
  });
});

describe('warranty reminders', () => {
  const bulb = (endsOn: string) => ({ _id: 'b', name: 'LED bulb', endsOn }) as Warranty;
  test('come a week before and on the last day, next to the food ones', () => {
    const plan = planReminders(view([product('m', 'Milk')], [batch('1', 'm', '2026-12-28')], [bulb('2027-01-10')]), prefs, '2026-12-27');
    expect(plan.filter((p) => p.route === '/warranties/b').map((p) => [p.day, p.title])).toEqual([['2027-01-03', 'The warranty of LED bulb ends in 7 days'], ['2027-01-10', 'The warranty of LED bulb ends today']]);
    expect(plan.some((p) => p.route === '/products/m')).toBe(true);
  });
  test('stay quiet when it has ended or reminders are off', () => {
    expect(planReminders(view([], [], [bulb('2026-12-26')]), prefs, '2026-12-27')).toEqual([]);
    expect(planReminders(view([], [], [bulb('2027-01-10')]), { ...prefs, enabled: false }, '2026-12-27')).toEqual([]);
  });
});

describe('texts', () => {
  afterEach(() => useSettings.setState({ language: 'en' }));
  test.each([['1 changes need your attention', '1 change needs your attention'], ['1 products are in your inventory.', '1 product is in your inventory.'], ['1 days left', '1 day left'], ['11 days left', '11 days left'], ['21 days left', '21 days left']])('%s', (from, to) => expect(singular(from)).toBe(to));
  test('follows the chosen language and falls back to English', () => {
    useSettings.setState({ language: 'si' });
    expect(t('Save')).toBe('සුරකින්න');
    expect(t('{n} days left', { n: 3 })).toContain('3');
    expect(t('A text nobody translated')).toBe('A text nobody translated');
  });
});
