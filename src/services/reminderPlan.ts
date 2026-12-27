import { addDays, effectiveDay } from '@shared/dates';
import type { NotificationPreferences } from '@shared/types';
import { WARRANTY_REMIND_DAYS } from '@shared/warranty';
import type { View } from '@/database/replica';
import { t } from '@/i18n';

export interface PlannedReminder { day: string; title: string; body: string; route: string }
const MAX_DAYS = 30;
const MAX_WARRANTIES = 20;

/**
 * One reminder per morning that lists all food that is due, rather than one per product, and one for each warranty.
 * Pure, so the plan can be tested without a phone.
 */
export function planReminders(view: Pick<View, 'products' | 'inventoryBatches' | 'warranties'>, prefs: NotificationPreferences, today: string): PlannedReminder[] {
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
  const food = [...byDay].sort(([a], [b]) => a.localeCompare(b)).slice(0, MAX_DAYS).map(([day, items]) => {
    const list = [...items].sort(([, a], [, b]) => a.left - b.left);
    const [first] = list;
    const when = (left: number) => (left === 0 ? t('today') : left === 1 ? t('tomorrow') : t('in {n} days', { n: left }));
    if (list.length === 1 && first) return { day, title: t('{name} expires {when}', { name: first[1].name, when: when(first[1].left) }), body: t('Use it in time so it does not go to waste.'), route: `/products/${first[0]}` };
    const names = list.slice(0, 4).map(([, i]) => `${i.name} (${when(i.left)})`).join(', ');
    return { day, title: t('{n} products to use soon', { n: list.length }), body: list.length > 4 ? t('{names} and {n} more', { names, n: list.length - 4 }) : names, route: '/expiry' };
  });
  const warranties = Object.values(view.warranties).flatMap((w) => WARRANTY_REMIND_DAYS.map((left) => ({
    day: addDays(w.endsOn, -left), title: left === 0 ? t('The warranty of {name} ends today', { name: w.name }) : t('The warranty of {name} ends in {n} days', { name: w.name, n: left }),
    body: t('If it does not work well, take it back to the shop in time.'), route: `/warranties/${w._id}`,
  }))).filter((r) => r.day >= today).sort((a, b) => a.day.localeCompare(b.day)).slice(0, MAX_WARRANTIES);
  return [...food, ...warranties];
}
