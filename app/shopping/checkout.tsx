import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { FlexibleDate } from '@shared/dates';
import { formatMoney, formatQty, parseMoney } from '@shared/numbers';
import { PAYMENT_METHODS, type PaymentMethod, type ShoppingListItem } from '@shared/types';
import { DatePicker, EmptyState, FieldFrame, FilterChips, MoneyField, OptionField, PrimaryButton, QuantitySelector, Screen, SecondaryButton, stepFor, SuccessAnimation, Surface, Text, TextField, ToggleRow } from '@/components';
import { useHousehold, useLocations, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { attempt } from '@/utils/attempt';
import { newId } from '@/utils/ids';
import { PAYMENT_LABEL } from '../expenses/new';

interface Row { item: ShoppingListItem; include: boolean; quantity: number; price: string; expiry: FlexibleDate | null; locationId: string | null; ids: { product: string; batch: string; line: string } }

/** Turns what was bought into stock and one expense, in a single step. */
export default function Checkout() {
  const { listId = '' } = useLocalSearchParams<{ listId: string }>();
  const t = useT();
  const router = useRouter();
  const today = useToday();
  const { currency, allowed } = useHousehold();
  const locations = useLocations();
  const [expenseId] = useState(newId);
  const [rows, setRows] = useState<Row[]>(() => {
    const { shoppingListItems, products } = useData.getState().view;
    return Object.values(shoppingListItems).filter((i) => i.listId === listId && i.purchased && !i.batchId).map((item) => ({
      item, include: true, quantity: item.quantity, price: '', expiry: null,
      locationId: products[item.productId ?? '']?.defaultLocationId ?? locations.byKey('pantry'), ids: { product: item.productId ?? newId(), batch: newId(), line: newId() },
    }));
  });
  const [store, setStore] = useState('');
  const [payment, setPayment] = useState<PaymentMethod>('cash');
  const [record, setRecord] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const change = (id: string, values: Partial<Row>) => { setErrors({}); setRows((all) => all.map((r) => (r.item._id === id ? { ...r, ...values } : r))); };

  const chosen = rows.filter((r) => r.include);
  const total = chosen.reduce((s, r) => s + (parseMoney(r.price) ?? 0), 0);
  const asExpense = record && total > 0 && allowed('expenses');

  const save = async () => {
    const bad = Object.fromEntries(chosen.filter((r) => r.price.trim() && parseMoney(r.price) === null).map((r) => [r.item._id, t('Enter an amount like 450.00')]));
    setErrors(bad);
    if (Object.keys(bad).length) return;
    setBusy(true);
    const ok = await attempt(() => dispatch('list.checkout', {
      listId, date: today, store: store.trim(), paymentMethod: payment, expenseId: asExpense ? expenseId : null, total: asExpense ? total : 0,
      items: chosen.map((r) => ({ itemId: r.item._id, productId: r.ids.product, batchId: r.ids.batch, expenseItemId: r.ids.line, quantity: r.quantity, price: r.price.trim() ? parseMoney(r.price) : null, expiry: r.expiry, locationId: r.locationId })),
    }));
    setBusy(false);
    if (ok) setDone(chosen.length);
  };

  if (done !== null) {
    return (
      <Screen scroll={false}>
        <SuccessAnimation title={t('All put away')} message={asExpense ? t('{n} products are in your inventory and {amount} is in your expenses.', { n: done, amount: formatMoney(total, currency) }) : t('{n} products are in your inventory.', { n: done })}>
          <PrimaryButton label={t('Done')} onPress={() => router.back()} />
          <SecondaryButton label={t('See inventory')} onPress={() => router.dismissTo('/inventory')} />
        </SuccessAnimation>
      </Screen>
    );
  }
  if (!rows.length) return <Screen title={t('Put away shopping')}><EmptyState illustration="list" title={t('Nothing in the basket')} message={t('Tick what you bought on the list first.')} /></Screen>;

  return (
    <Screen title={t('Put away shopping')} footer={(
      <>
        <View className="flex-row items-baseline justify-between"><Text tone="muted">{t('Total')}</Text><Text variant="title">{formatMoney(total, currency)}</Text></View>
        <PrimaryButton label={t('Put {n} in the inventory', { n: chosen.length })} disabled={!chosen.length || chosen.some((r) => r.quantity <= 0)} loading={busy} onPress={() => void save()} />
      </>
    )}>
      {rows.map((r) => (
        <Surface key={r.item._id}>
          <ToggleRow first title={r.item.name} subtitle={r.include ? undefined : t('Stays on the list')} value={r.include} onChange={(include) => change(r.item._id, { include })} />
          {r.include ? (
            <View className="gap-4 border-t border-line p-4">
              <QuantitySelector label={r.item.name} value={r.quantity} onChange={(quantity) => change(r.item._id, { quantity })} unit={r.item.unit} step={stepFor(r.item.unit)} />
              <MoneyField label={t('Price for {amount}', { amount: formatQty(r.quantity, t(r.item.unit)) })} optional currency={currency} value={r.price} onChangeText={(price) => change(r.item._id, { price })} error={errors[r.item._id]} />
              <DatePicker label={t('Expiry date')} optional value={r.expiry} onChange={(expiry) => change(r.item._id, { expiry })} today={today} quick={[{ label: t('In 3 days'), days: 3 }, { label: t('In 1 week'), days: 7 }, { label: t('In 1 month'), months: 1 }, { label: t('In 6 months'), months: 6 }]} />
              <OptionField label={t('Where do you keep it?')} options={locations.options} value={r.locationId} onChange={(locationId) => change(r.item._id, { locationId })} onCreate={locations.create} />
            </View>
          ) : null}
        </Surface>
      ))}
      {allowed('expenses') ? (
        <Surface>
          <ToggleRow first title={t('Add to expenses')} subtitle={total ? undefined : t('Enter prices above to record what you paid')} value={record} onChange={setRecord} />
          {asExpense ? (
            <View className="gap-4 border-t border-line p-4">
              <TextField label={t('Shop')} optional value={store} onChangeText={setStore} maxLength={80} autoCapitalize="words" />
              <FieldFrame label={t('Paid with')}><FilterChips inset={false} value={payment} onChange={setPayment} options={PAYMENT_METHODS.map((p) => ({ value: p, label: t(PAYMENT_LABEL[p]) }))} /></FieldFrame>
            </View>
          ) : null}
        </Surface>
      ) : null}
    </Screen>
  );
}
