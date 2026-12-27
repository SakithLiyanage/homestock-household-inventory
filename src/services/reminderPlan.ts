import { addDays, effectiveDay } from '@shared/dates';
import type { NotificationPreferences } from '@shared/types';
import type { View } from '@/database/replica';
import { t } from '@/i18n';

export interface PlannedReminder { day: string; title: string; body: string; route: string }
const MAX_DAYS = 30;

/**
 * One reminder per morning that lists everything due, rather than one per product.
 * Pure, so the plan can be tested without a phone.
 */
export function planReminders(view: Pick<View, 'products' | 'inventoryBatches'>, prefs: NotificationPreferences, today: string): PlannedReminder[] {
  if (!prefs.enabled) return [];
  const byDay = new Map<string, Map<string, { name: string; left: number }>>();
  for (const batch of Object.values(view.inventoryBatches)) {
    const product = view.products[batch.productId];
    if (batch.quantity <= 0 || !batch.expiry || !product) continue;
    for (const left of prefs.expiryDays) {
      const day = addDays(effectiveDay(batch.expiry), -left);
      if (day < today) continue;
      const items = byDay.get(day) ?? new Map();
      const known = items.get(product._id);
      if (!known || left < known.left) items.set(product._id, { name: product.name, left });
      byDay.set(day, items);
    }
  }
  return [...byDay].sort(([a], [b]) => a.localeCompare(b)).slice(0, MAX_DAYS).map(([day, items]) => {
    const list = [...items].sort(([, a], [, b]) => a.left - b.left);
    const [first] = list;
    const when = (left: number) => (left === 0 ? t('today') : left === 1 ? t('tomorrow') : t('in {n} days', { n: left }));
    if (list.length === 1 && first) return { day, title: t('{name} expires {when}', { name: first[1].name, when: when(first[1].left) }), body: t('Use it in time so it does not go to waste.'), route: `/products/${first[0]}` };
    const names = list.slice(0, 4).map(([, i]) => `${i.name} (${when(i.left)})`).join(', ');
    return { day, title: t('{n} products to use soon', { n: list.length }), body: list.length > 4 ? t('{names} and {n} more', { names, n: list.length - 4 }) : names, route: '/expiry' };
  });
}
