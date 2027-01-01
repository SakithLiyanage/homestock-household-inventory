import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { formatFlexible, type FlexibleDate } from '@shared/dates';
import { notInStock } from '@shared/inventory';
import { formatQty } from '@shared/numbers';
import { UNITS, type ExpenseItem, type Product, type Unit } from '@shared/types';
import { matchProducts } from '@shared/voice';
import { DatePicker, EmptyState, FieldFrame, FilterChips, OptionField, PrimaryButton, QuantitySelector, Screen, SecondaryButton, stepFor, SuccessAnimation, Surface, Text, TextButton, ToggleRow } from '@/components';
import { useHousehold, useLocations, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { attempt } from '@/utils/attempt';
import { newId } from '@/utils/ids';

const NEW = 'new';
interface Row { line: ExpenseItem; include: boolean; open: boolean; known: Product[]; target: string; quantity: number; unit: Unit; expiry: FlexibleDate | null; locationId: string | null; ids: { product: string; batch: string } }

/** Puts the items of a saved bill into stock. What was paid is already in the expenses. */
export default function StockFromBill() {
  const { id = '', scanned } = useLocalSearchParams<{ id: string; scanned?: string }>();
  const t = useT();
  const router = useRouter();
  const today = useToday();
  const { allowed } = useHousehold();
  const locations = useLocations();
  // Ids are fixed when the screen opens, so pressing the button twice can never add the stock twice.
  const [rows, setRows] = useState<Row[]>(() => {
    const { expenses, inventoryBatches, products } = useData.getState().view;
    const expense = expenses[id];
    if (!expense) return [];
    return notInStock(expense, Object.values(inventoryBatches)).map((line) => {
      const linked = products[line.productId ?? ''];
      const matches = matchProducts(line.name, Object.values(products));
      const known = linked ? [linked] : matches.slice(0, 3).map((m) => m.product);
      // Only the same name is chosen by itself. A similar one is offered, because mixing up two products is hard to undo.
      const same = linked ?? (matches[0]?.score === 1 ? matches[0].product : undefined);
      return {
        line, include: true, open: false, known, target: same?._id ?? NEW, quantity: line.quantity, unit: same?.unit ?? (Number.isInteger(line.quantity) ? 'pcs' : 'kg'), expiry: null,
        locationId: same?.defaultLocationId ?? locations.byKey('pantry'), ids: { product: newId(), batch: newId() },
      };
    });
  });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const change = (lineId: string, values: Partial<Row>) => setRows((all) => all.map((r) => (r.line._id === lineId ? { ...r, ...values } : r)));
  const leave = () => { if (router.canGoBack()) router.back(); else router.replace('/expenses'); };
  const chosen = rows.filter((r) => r.include);

  const save = async () => {
    setBusy(true);
    const ok = await attempt(() => dispatch('expense.stock', {
      expenseId: id,
      items: chosen.map((r) => ({ itemId: r.line._id, productId: r.target === NEW ? r.ids.product : r.target, batchId: r.ids.batch, quantity: r.quantity, unit: r.unit, expiry: r.expiry, locationId: r.locationId })),
    }));
    setBusy(false);
    if (ok) setDone(chosen.length);
  };

  if (done !== null) {
    return (
      <Screen scroll={false}>
        <SuccessAnimation title={t('All put away')} message={t('{n} products are in your inventory.', { n: done })}>
          <PrimaryButton label={t('Done')} onPress={leave} />
          <SecondaryButton label={t('See inventory')} onPress={() => router.dismissTo('/inventory')} />
        </SuccessAnimation>
      </Screen>
    );
  }
  if (!rows.length || !allowed('inventory')) return <Screen title={t('Put away shopping')}><EmptyState illustration="list" title={t('Nothing to put away')} message={t('Everything on this bill is already in your inventory.')} /></Screen>;

  return (
    <Screen title={t('Put away shopping')} footer={(
      <>
        <PrimaryButton label={t('Put {n} in the inventory', { n: chosen.length })} disabled={!chosen.length || chosen.some((r) => r.quantity <= 0)} loading={busy} onPress={() => void save()} />
        {scanned ? <TextButton label={t('Not now')} onPress={leave} /> : null}
      </>
    )}>
      <Text tone="muted">{t('The bill is saved in your expenses. Turn off what you do not keep at home, such as bags.')}</Text>
      {rows.map((r) => (
        <Surface key={r.line._id}>
          <ToggleRow first title={r.line.name} value={r.include} onChange={(include) => change(r.line._id, { include })}
            subtitle={r.include ? [formatQty(r.quantity, t(r.unit)), locations.label(r.locationId), r.expiry ? formatFlexible(r.expiry) : t('No expiry date')].join('  ·  ') : t('Stays out of the inventory')} />
          {r.include && r.known.length ? (
            <View className="gap-2 border-t border-line p-4">
              <Text variant="label">{t('Already at home?')}</Text>
              <FilterChips inset={false} value={r.target} options={[{ value: NEW, label: t('New product') }, ...r.known.map((p) => ({ value: p._id, label: p.name }))]}
                onChange={(target) => { const p = r.known.find((x) => x._id === target); change(r.line._id, { target, ...(p && { unit: p.unit, locationId: p.defaultLocationId ?? r.locationId }) }); }} />
            </View>
          ) : null}
          {r.include && r.open ? (
            <View className="gap-4 border-t border-line p-4">
              <QuantitySelector label={r.line.name} value={r.quantity} onChange={(quantity) => change(r.line._id, { quantity })} unit={r.unit} step={stepFor(r.unit)} />
              {r.target === NEW ? <FieldFrame label={t('Unit')}><FilterChips inset={false} value={r.unit} onChange={(unit) => change(r.line._id, { unit })} options={UNITS.map((u) => ({ value: u, label: t(u) }))} /></FieldFrame> : null}
              <DatePicker label={t('Expiry date')} optional value={r.expiry} onChange={(expiry) => change(r.line._id, { expiry })} today={today} quick={[{ label: t('In 3 days'), days: 3 }, { label: t('In 1 week'), days: 7 }, { label: t('In 1 month'), months: 1 }, { label: t('In 6 months'), months: 6 }]} />
              <OptionField label={t('Where do you keep it?')} options={locations.options} value={r.locationId} onChange={(locationId) => change(r.line._id, { locationId })} onCreate={locations.create} />
            </View>
          ) : null}
          {r.include && !r.open ? <View className="items-start border-t border-line px-2"><TextButton compact label={t('Set expiry date, amount and place')} onPress={() => change(r.line._id, { open: true })} /></View> : null}
        </Surface>
      ))}
    </Screen>
  );
}
