import { useRouter } from 'expo-router';
import { Check, Clock, MapPin, TriangleAlert } from 'lucide-react-native';
import { memo } from 'react';
import { View } from 'react-native';
import { formatDay, formatFlexible, type FlexibleDate } from '@shared/dates';
import type { ExpiryBucket } from '@shared/inventory';
import { formatMoney, formatQty } from '@shared/numbers';
import type { Expense } from '@shared/types';
import { useCategories, useLocations, type ExpiringBatch, type StockItem } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { useColors } from '@/theme/colors';
import { iconFor } from './Icon';
import { Press } from './Press';
import { ProgressIndicator } from './Progress';
import { ProductImage } from './RemoteImage';
import { Text } from './Text';

export function useExpiryText() {
  const t = useT();
  return (days: number | null, expiry?: FlexibleDate | null): string => {
    if (days === null) return t('No expiry date');
    if (days < -1) return t('Expired {n} days ago', { n: -days });
    if (days === -1) return t('Expired yesterday');
    if (days === 0) return t('Expires today');
    if (days === 1) return t('Expires tomorrow');
    if (days <= 30) return t('{n} days left', { n: days });
    return expiry ? formatFlexible(expiry) : t('{n} days left', { n: days });
  };
}

const TAG: Record<ExpiryBucket, { box: string; tone: 'danger' | 'warn' | 'muted' }> = {
  expired: { box: 'bg-danger-tint', tone: 'danger' }, today: { box: 'bg-danger-tint', tone: 'danger' }, soon: { box: 'bg-warn-tint', tone: 'warn' }, week: { box: 'bg-warn-tint', tone: 'warn' },
  month: { box: 'bg-sunken', tone: 'muted' }, later: { box: 'bg-sunken', tone: 'muted' }, none: { box: '', tone: 'muted' },
};
/** Says it in words and with an icon; colour only supports it. */
export function ExpiryTag({ days, bucket, expiry }: { days: number | null; bucket: ExpiryBucket; expiry?: FlexibleDate | null }) {
  const c = useColors();
  const text = useExpiryText();
  const { box, tone } = TAG[bucket];
  const Icon = tone === 'danger' ? TriangleAlert : Clock;
  return (
    <View className={`flex-row items-center max-w-full gap-1.5 self-start rounded-2xl ${box ? `${box} px-2.5 py-1` : ''}`}>
      {bucket !== 'none' ? <Icon size={14} color={tone === 'danger' ? c.dangerInk : tone === 'warn' ? c.warnInk : c.muted} /> : null}
      <Text variant="captionStrong" tone={tone} className="shrink">{text(days, expiry)}</Text>
    </View>
  );
}

/** Inventory row (list view). */
export const InventoryCard = memo(function InventoryCard({ item }: { item: StockItem }) {
  const router = useRouter();
  const t = useT();
  const c = useColors();
  const categories = useCategories();
  const locations = useLocations();
  const { product, total, days, bucket, next, low, batches } = item;
  return (
    <Press scale={0.985} onPress={() => router.push(`/products/${product._id}`)} accessibilityLabel={`${product.name}, ${formatQty(total, t(product.unit))}`} accessibilityHint={t('Opens the product')} className="flex-row items-center gap-3.5 rounded-card bg-surface p-3.5">
      <ProductImage url={product.imageUrl} icon={categories.map[product.categoryId ?? '']?.icon} size={60} />
      <View className="flex-1 gap-1">
        <Text variant="strong" numberOfLines={2}>{product.name}</Text>
        <View className="flex-row items-center gap-1">
          <MapPin size={13} color={c.muted} />
          <Text variant="caption" tone="muted" numberOfLines={1} className="flex-1">{locations.label(next?.locationId ?? product.defaultLocationId)}{batches.length > 1 ? `  ·  ${t('{n} batches', { n: batches.length })}` : ''}</Text>
        </View>
        {total > 0 ? <ExpiryTag days={days} bucket={bucket} expiry={next?.expiry} /> : null}
      </View>
      <View className="max-w-[92px] items-end gap-0.5">
        <Text variant="subheading" className="text-right">{formatQty(total)}</Text>
        <Text variant="caption" tone="muted">{t(product.unit)}</Text>
        {low || total === 0 ? <Text variant="captionStrong" tone="warn">{total === 0 ? t('Finished') : t('Low')}</Text> : null}
      </View>
    </Press>
  );
});

/** Inventory tile (grid view). */
export const ProductCard = memo(function ProductCard({ item, width }: { item: StockItem; width: number }) {
  const router = useRouter();
  const t = useT();
  const categories = useCategories();
  const { product, total, days, bucket, next } = item;
  return (
    <Press onPress={() => router.push(`/products/${product._id}`)} accessibilityLabel={`${product.name}, ${formatQty(total, t(product.unit))}`} className="gap-2 rounded-card bg-surface p-3">
      <View style={{ width: width - 24 }}><ProductImage url={product.imageUrl} icon={categories.map[product.categoryId ?? '']?.icon} size={width - 24} /></View>
      <Text variant="strong" numberOfLines={2} className="min-h-[46px]">{product.name}</Text>
      <Text variant="label" tone="muted">{formatQty(total, t(product.unit))}</Text>
      <ExpiryTag days={days} bucket={bucket} expiry={next?.expiry} />
    </Press>
  );
});

export const ExpiryCard = memo(function ExpiryCard({ item, onUse }: { item: ExpiringBatch; onUse?: () => void }) {
  const router = useRouter();
  const t = useT();
  const c = useColors();
  const categories = useCategories();
  const { product, batch, days, bucket } = item;
  return (
    <Press scale={0.985} onPress={() => router.push(`/products/${product._id}`)} accessibilityLabel={product.name} className="flex-row items-center gap-3.5 rounded-card bg-surface p-3.5">
      <ProductImage url={product.imageUrl} icon={categories.map[product.categoryId ?? '']?.icon} size={52} />
      <View className="flex-1 gap-1">
        <Text variant="strong" numberOfLines={1}>{product.name}</Text>
        <Text variant="caption" tone="muted">{formatQty(batch.quantity, t(product.unit))}{batch.expiry ? `  ·  ${batch.expiry.precision === 'day' && days !== null && days < 300 ? formatDay(batch.expiry.value, { year: false }) : formatFlexible(batch.expiry)}` : ''}</Text>
        <ExpiryTag days={days} bucket={bucket} expiry={batch.expiry} />
      </View>
      {onUse ? (
        <Press onPress={onUse} feedback accessibilityLabel={t('Use {name}', { name: product.name })} className="min-h-[48px] flex-row items-center gap-1.5 rounded-field bg-tint px-3">
          <Check size={18} color={c.accent} /><Text variant="label" tone="accent">{t('Use')}</Text>
        </Press>
      ) : null}
    </Press>
  );
});

export const ExpenseCard = memo(function ExpenseCard({ expense, currency, first }: { expense: Expense; currency: string; first?: boolean }) {
  const router = useRouter();
  const t = useT();
  const categories = useCategories();
  const [item] = expense.items;
  const title = expense.store || item?.name || t('Expense');
  const detail = expense.items.length === 1 ? (expense.store ? item?.name : undefined) : t('{n} items', { n: expense.items.length });
  const Icon = iconFor(categories.map[item?.categoryId ?? '']?.icon);
  const c = useColors();
  return (
    <Press scale={0.99} onPress={() => router.push(`/expenses/${expense._id}`)} accessibilityLabel={`${title}, ${formatMoney(expense.total, currency)}`} className={`min-h-[68px] flex-row items-center gap-3.5 px-4 py-3 ${first ? '' : 'border-t border-line'}`}>
      <View className="h-11 w-11 items-center justify-center rounded-full bg-tint"><Icon size={20} color={c.accent} /></View>
      <View className="flex-1">
        <Text variant="strong" numberOfLines={1}>{title}</Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>{formatDay(expense.date, { year: false })}{detail ? `  ·  ${detail}` : ''}</Text>
      </View>
      <Text variant="strong">{formatMoney(expense.total, currency)}</Text>
    </Press>
  );
});

/** Compact budget line for the expense screens; the dashboard has its own larger version. */
export function BudgetCard({ spent, limit, ratio, level, currency, onPress }: { spent: number; limit: number | null; ratio: number; level: 'none' | 'ok' | 'near' | 'over'; currency: string; onPress?: () => void }) {
  const t = useT();
  const money = (v: number) => formatMoney(v, currency);
  const message = limit === null ? t('No budget set for this month') : level === 'over' ? t('{amount} over budget', { amount: money(spent - limit) }) : t('{amount} left of {limit}', { amount: money(limit - spent), limit: money(limit) });
  return (
    <Press disabled={!onPress} onPress={onPress} accessibilityLabel={message} className="gap-3 rounded-card bg-surface p-4">
      <View className="flex-row items-center justify-between gap-3">
        <Text variant="label" tone={level === 'over' ? 'danger' : level === 'near' ? 'warn' : 'muted'} className="flex-1">{message}</Text>
        {onPress ? <Text variant="strong" tone="accent">{limit === null ? t('Set budget') : t('Change')}</Text> : null}
      </View>
      {limit !== null ? <ProgressIndicator ratio={ratio} label={t('Budget used')} fill={level === 'over' ? 'bg-danger' : level === 'near' ? 'bg-warn' : 'bg-accent'} /> : null}
    </Press>
  );
}
