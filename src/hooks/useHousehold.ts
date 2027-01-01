import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { budgetStatus } from '@shared/analytics';
import { monthOf, todayIn } from '@shared/dates';
import { daysUntilExpiry, expiryBucket, fefoSort, isLowStock, totalQuantity, type ExpiryBucket } from '@shared/inventory';
import { proportionalValue } from '@shared/numbers';
import { can, type Batch, type Permission, type Product } from '@shared/types';
import { iconFor } from '@/components/Icon';
import type { Option } from '@/components/Inputs';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { newId } from '@/utils/ids';

export function useHousehold() {
  const household = useData((s) => (s.householdId ? s.view.households[s.householdId] : undefined));
  const members = useData((s) => s.view.householdMembers);
  const userId = useData((s) => s.userId);
  const me = Object.values(members).find((m) => m.userId === userId);
  return {
    household, me, role: me?.role, currency: household?.currency ?? 'LKR', timezone: household?.timezone ?? 'Asia/Colombo',
    allowed: (p: Permission) => can(me?.role, p),
    nameOf: (id: string) => (id === userId ? undefined : Object.values(members).find((m) => m.userId === id)?.name),
  };
}

/** The household's calendar day; moves on when the app is opened again after midnight. */
export function useToday(): string {
  const { timezone } = useHousehold();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setNow(Date.now()); });
    const timer = setInterval(() => setNow(Date.now()), 5 * 60_000);
    return () => { sub.remove(); clearInterval(timer); };
  }, []);
  return todayIn(timezone, new Date(now));
}

export interface StockItem {
  product: Product;
  /** With stock left, first to expire first. */
  batches: Batch[];
  total: number;
  next: Batch | null;
  days: number | null;
  bucket: ExpiryBucket;
  low: boolean;
  value: number;
}
export const batchValue = (b: Batch): number => proportionalValue(b.purchasePrice, b.initialQuantity, b.quantity);

export function useInventory(): StockItem[] {
  const products = useData((s) => s.view.products);
  const batches = useData((s) => s.view.inventoryBatches);
  const today = useToday();
  return useMemo(() => {
    const byProduct = new Map<string, Batch[]>();
    for (const b of Object.values(batches)) {
      if (b.quantity <= 0) continue;
      const list = byProduct.get(b.productId);
      if (list) list.push(b); else byProduct.set(b.productId, [b]);
    }
    return Object.values(products).map((product) => {
      const own = fefoSort(byProduct.get(product._id) ?? []);
      const next = own.find((b) => b.expiry) ?? own[0] ?? null;
      const total = totalQuantity(own);
      return {
        product, batches: own, total, next, days: daysUntilExpiry(next?.expiry, today), bucket: expiryBucket(next?.expiry, today),
        low: isLowStock(total, product.lowStockThreshold), value: own.reduce((s, b) => s + batchValue(b), 0),
      };
    });
  }, [products, batches, today]);
}

export interface ExpiringBatch { batch: Batch; product: Product; days: number; bucket: ExpiryBucket }
export function useExpiring(): ExpiringBatch[] {
  const inventory = useInventory();
  const today = useToday();
  return useMemo(() => inventory
    .flatMap(({ product, batches }) => batches.filter((b) => b.expiry).map((batch) => ({ batch, product, days: daysUntilExpiry(batch.expiry, today) ?? 0, bucket: expiryBucket(batch.expiry, today) })))
    .sort((a, b) => a.days - b.days || a.product.name.localeCompare(b.product.name)), [inventory, today]);
}

export function useBudget() {
  const budgets = useData((s) => s.view.budgets);
  const expenses = useData((s) => s.view.expenses);
  const month = monthOf(useToday());
  return useMemo(() => ({ month, ...budgetStatus(Object.values(budgets), Object.values(expenses), month) }), [budgets, expenses, month]);
}

export function useCategories() {
  const map = useData((s) => s.view.categories);
  const t = useT();
  const options: Option<string>[] = Object.values(map).sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c._id, label: c.key ? t(c.name) : c.name, icon: iconFor(c.icon) }));
  return {
    map, options, byKey: (key: string | null) => Object.values(map).find((c) => c.key === key)?._id ?? null,
    label: (id: string | null | undefined) => { const c = id ? map[id] : undefined; return c ? (c.key ? t(c.name) : c.name) : t('No category'); },
    create: async (name: string) => { const _id = newId(); await dispatch('category.create', { _id, name }); return _id; },
    rename: (categoryId: string, name: string) => dispatch('category.rename', { categoryId, name }),
    remove: (categoryId: string, moveTo: string | null) => dispatch('category.delete', { categoryId, moveTo }),
  };
}
export function useLocations() {
  const map = useData((s) => s.view.storageLocations);
  const t = useT();
  const options: Option<string>[] = Object.values(map).sort((a, b) => a.name.localeCompare(b.name)).map((l) => ({ value: l._id, label: l.key ? t(l.name) : l.name, icon: iconFor(l.icon) }));
  return {
    map, options, byKey: (key: string) => Object.values(map).find((l) => l.key === key)?._id ?? null,
    label: (id: string | null | undefined) => { const l = id ? map[id] : undefined; return l ? (l.key ? t(l.name) : l.name) : t('No location'); },
    create: async (name: string) => { const _id = newId(); await dispatch('location.create', { _id, name }); return _id; },
    rename: (locationId: string, name: string) => dispatch('location.rename', { locationId, name }),
    remove: (locationId: string, moveTo: string | null) => dispatch('location.delete', { locationId, moveTo }),
  };
}
