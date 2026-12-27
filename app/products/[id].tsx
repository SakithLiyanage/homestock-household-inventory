import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowRightLeft, BadgeCheck, Check, PackagePlus, Pencil, ShoppingCart, SlidersHorizontal, Trash2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { enterPop } from '@/animations/presets';
import { formatDay, formatFlexible } from '@shared/dates';
import { daysUntilExpiry, expiryBucket } from '@shared/inventory';
import { formatMoney, formatQty } from '@shared/numbers';
import type { Batch, InventoryTransaction, WasteReason } from '@shared/types';
import { sortWarranties } from '@shared/warranty';
import { BottomSheet, ButtonPair, EmptyState, ExpiryTag, IconButton, ListRow, Press, PrimaryButton, ProductImage, Screen, SecondaryButton, Section, Surface, Text, TextButton } from '@/components';
import { addToShoppingList } from '@/features/inventory/actions';
import { ConsumeSheet, DiscardSheet, MoveSheet, REASON_LABEL } from '@/features/inventory/StockSheets';
import { WarrantyCard } from '@/features/warranty/WarrantyCard';
import { batchValue, useCategories, useHousehold, useInventory, useLocations, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { useData } from '@/stores/data';

type Sheet = { kind: 'consume' | 'discard' | 'move' | 'batch'; batch?: Batch } | null;

export default function ProductDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const router = useRouter();
  const today = useToday();
  const { allowed, currency, nameOf } = useHousehold();
  const categories = useCategories();
  const locations = useLocations();
  const item = useInventory().find((i) => i.product._id === id);
  const history = useData((s) => s.view.inventoryTransactions);
  const warranties = useData((s) => s.view.warranties);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [all, setAll] = useState(false);
  const movements = useMemo(() => Object.values(history).filter((h) => h.productId === id).sort((a, b) => b.at.localeCompare(a.at)), [history, id]);

  if (!item) return <Screen title={t('Product')}><EmptyState title={t('This product is gone')} message={t('Someone in your family may have deleted it.')} action={<SecondaryButton label={t('Back to inventory')} onPress={() => router.replace('/inventory')} />} /></Screen>;
  const { product, batches, total, low, value } = item;
  const canEdit = allowed('inventory');
  const unit = t(product.unit);
  const close = () => setSheet(null);
  const covered = sortWarranties(Object.values(warranties).filter((w) => w.productId === product._id), today);
  // Nobody asks for a warranty on milk: offered only outside the built-in food and household groups.
  const category = categories.map[product.categoryId ?? ''];
  const mayHaveWarranty = !category || category.key === null || category.key === 'other';
  const chosen = sheet?.batch && batches.find((b) => b._id === sheet.batch?._id);

  const noteOf = (note?: string | null) => (!note || note === 'undo' ? null : note in REASON_LABEL ? t(REASON_LABEL[note as WasteReason]) : note);
  const describe = (m: InventoryTransaction) => {
    const amount = formatQty(Math.abs(m.delta || m.quantityAfter), unit);
    const text = m.note === 'undo' ? (m.delta > 0 ? t('Put back {amount}', { amount }) : t('Took back {amount}', { amount }))
      : m.type === 'add' ? t('Added {amount}', { amount }) : m.type === 'consume' ? t('Used {amount}', { amount }) : m.type === 'discard' ? t('Discarded {amount}', { amount })
        : m.type === 'transfer' ? t('Moved {amount}', { amount }) : m.delta > 0 ? t('Corrected up by {amount}', { amount }) : t('Corrected down by {amount}', { amount });
    return text;
  };

  return (
    <Screen
      title={product.name} subtitle={product.brand || undefined} refresh
      actions={canEdit ? <IconButton icon={Pencil} label={t('Edit product')} onPress={() => router.push(`/products/edit?id=${product._id}`)} /> : undefined}
      footer={canEdit ? (
        <ButtonPair>
          {total > 0 ? <PrimaryButton icon={Check} label={t('Use')} onPress={() => setSheet({ kind: 'consume' })} /> : null}
          <SecondaryButton icon={PackagePlus} label={t('Add stock')} onPress={() => router.push(`/products/confirm?productId=${product._id}`)} />
        </ButtonPair>
      ) : undefined}
    >
      <View className="flex-row items-center gap-5">
        <Animated.View entering={enterPop}><ProductImage url={product.imageUrl} icon={categories.map[product.categoryId ?? '']?.icon} size={112} radius={22} /></Animated.View>
        <View className="flex-1 gap-1.5">
          <Text variant="display">{formatQty(total)} <Text variant="heading" tone="muted">{unit}</Text></Text>
          {total > 0 ? <ExpiryTag days={item.days} bucket={item.bucket} expiry={item.next?.expiry} /> : <Text tone="muted">{t('Finished')}</Text>}
          {low ? <Text variant="label" tone="warn">{t('Running low')}</Text> : null}
        </View>
      </View>

      <Surface>
        <ListRow first title={categories.label(product.categoryId)} subtitle={t('Category')} />
        {value > 0 ? <ListRow title={formatMoney(value, currency)} subtitle={t('Value of what is left')} /> : null}
        {product.barcode ? <ListRow title={product.barcode} subtitle={t('Barcode')} /> : null}
        {product.notes ? <ListRow title={product.notes} subtitle={t('Notes')} /> : null}
      </Surface>
      {allowed('shopping') ? <SecondaryButton icon={ShoppingCart} label={t('Add to shopping list')} onPress={() => void addToShoppingList(product)} /> : null}

      {batches.length ? (
        <Section title={batches.length > 1 ? t('Packets, first to expire on top') : t('In stock')}>
          <Surface>
            {batches.map((b, i) => (
              <Press key={b._id} scale={0.99} onPress={canEdit ? () => setSheet({ kind: 'batch', batch: b }) : undefined} accessibilityLabel={`${formatQty(b.quantity, unit)}, ${b.expiry ? formatFlexible(b.expiry) : t('No expiry date')}`} className={`flex-row items-center gap-3 px-4 py-3.5 ${i ? 'border-t border-line' : ''}`}>
                <View className="flex-1 gap-1">
                  <Text variant="strong">{b.expiry ? formatFlexible(b.expiry) : t('No expiry date')}</Text>
                  <Text variant="caption" tone="muted">{locations.label(b.locationId)}{b.purchaseDate ? `  ·  ${t('bought {date}', { date: formatDay(b.purchaseDate, { year: false }) })}` : ''}{b.batchNumber ? `  ·  ${b.batchNumber}` : ''}</Text>
                  {b.expiry ? <ExpiryTag days={daysUntilExpiry(b.expiry, today)} bucket={expiryBucket(b.expiry, today)} /> : null}
                </View>
                <View className="items-end">
                  <Text variant="subheading">{formatQty(b.quantity, unit)}</Text>
                  {b.purchasePrice !== null ? <Text variant="caption" tone="muted">{formatMoney(batchValue(b), currency)}</Text> : null}
                </View>
              </Press>
            ))}
          </Surface>
        </Section>
      ) : null}

      {covered.length ? <Section title={t('Warranty')}>{covered.map((w) => <WarrantyCard key={w._id} warranty={w} />)}</Section> : null}
      {canEdit && mayHaveWarranty && !covered.length ? <SecondaryButton icon={BadgeCheck} label={t('Add a warranty')} onPress={() => router.push(`/warranties/edit?productId=${product._id}`)} /> : null}

      {movements.length ? (
        <Section title={t('History')}>
          <Surface>
            {(all ? movements : movements.slice(0, 6)).map((m, i) => (
              <ListRow key={m._id} first={i === 0} title={describe(m)} subtitle={[formatDay(m.day), nameOf(m.userId) ?? t('You'), m.reversed ? t('undone later') : noteOf(m.note)].filter(Boolean).join('  ·  ')} />
            ))}
          </Surface>
          {movements.length > 6 && !all ? <TextButton compact label={t('Show all {n}', { n: movements.length })} onPress={() => setAll(true)} /> : null}
        </Section>
      ) : null}

      {sheet?.kind === 'consume' ? <ConsumeSheet product={product} batch={chosen} available={chosen?.quantity ?? total} onClose={close} /> : null}
      {sheet?.kind === 'discard' && chosen ? <DiscardSheet product={product} batch={chosen} onClose={close} /> : null}
      {sheet?.kind === 'move' && chosen ? <MoveSheet product={product} batch={chosen} onClose={close} /> : null}
      <BottomSheet open={sheet?.kind === 'batch' && !!chosen} onClose={close} title={chosen?.expiry ? formatFlexible(chosen.expiry) : t('No expiry date')}>
        {chosen ? (
          <Surface>
            <ListRow first icon={Check} title={t('Use from this packet')} onPress={() => setSheet({ kind: 'consume', batch: chosen })} />
            <ListRow icon={ArrowRightLeft} title={t('Move to another place')} onPress={() => setSheet({ kind: 'move', batch: chosen })} />
            <ListRow icon={SlidersHorizontal} title={t('Edit dates, price or amount')} onPress={() => { close(); router.push(`/products/batch?id=${chosen._id}`); }} />
            <ListRow icon={Trash2} tone="danger" title={t('Throw away')} onPress={() => setSheet({ kind: 'discard', batch: chosen })} />
          </Surface>
        ) : null}
      </BottomSheet>
    </Screen>
  );
}
