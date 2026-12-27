import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { effectiveDay } from '@shared/dates';
import { moneyToInput, parseMoney, roundQty } from '@shared/numbers';
import type { Batch, Product } from '@shared/types';
import { DangerButton, DatePicker, FieldFrame, MoneyField, PrimaryButton, QuantitySelector, Screen, stepFor, Surface, TextField } from '@/components';
import { useHousehold, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { confirm } from '@/stores/ui';
import { attempt } from '@/utils/attempt';

export default function EditBatch() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const [batch] = useState(() => useData.getState().view.inventoryBatches[id ?? '']);
  const [product] = useState(() => useData.getState().view.products[batch?.productId ?? '']);
  return batch && product ? <Form batch={batch} product={product} /> : <Screen title={t('Edit packet')}>{null}</Screen>;
}

const FIELDS = ['expiry', 'manufactureDate', 'purchaseDate', 'purchasePrice', 'batchNumber', 'notes'] as const;
type Draft = Pick<Batch, (typeof FIELDS)[number]>;

function Form({ batch, product }: { batch: Batch; product: Product }) {
  const t = useT();
  const router = useRouter();
  const today = useToday();
  const { currency } = useHousehold();
  const [d, setD] = useState<Draft>(() => Object.fromEntries(FIELDS.map((k) => [k, batch[k]])) as unknown as Draft);
  const [quantity, setQuantity] = useState(batch.quantity);
  const [price, setPrice] = useState(batch.purchasePrice === null ? '' : moneyToInput(batch.purchasePrice));
  const [errors, setErrors] = useState<{ price?: string; expiry?: string }>({});
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<Draft>) => setD((p) => ({ ...p, ...change }));

  const save = async () => {
    const amount = price.trim() ? parseMoney(price) : null;
    const found = {
      price: price.trim() && amount === null ? t('Enter an amount like 450.00') : undefined,
      expiry: d.expiry && d.manufactureDate && effectiveDay(d.expiry) < effectiveDay(d.manufactureDate) ? t('Expiry date is before the manufacturing date') : undefined,
    };
    setErrors(found);
    if (found.price || found.expiry) return;
    const next: Draft = { ...d, purchasePrice: amount, batchNumber: d.batchNumber.trim(), notes: d.notes.trim() };
    const changed = FIELDS.filter((k) => JSON.stringify(next[k]) !== JSON.stringify(batch[k]));
    const pick = (from: Draft) => Object.fromEntries(changed.map((k) => [k, from[k]]));
    const delta = roundQty(quantity - batch.quantity);
    setBusy(true);
    const ok = await attempt(async () => {
      if (changed.length) await dispatch('batch.update', { batchId: batch._id, changes: pick(next), base: pick(batch) });
      if (delta) await dispatch('batch.adjust', { batchId: batch._id, delta });
    }, changed.length || delta ? t('Saved') : undefined);
    setBusy(false);
    if (ok) router.back();
  };
  const remove = async () => {
    if (!(await confirm({ title: t('Delete this packet?'), message: t('Use this only if it was added by mistake. To record waste, choose Throw away instead.'), confirm: t('Delete'), danger: true }))) return;
    if (await attempt(() => dispatch('batch.delete', { batchId: batch._id }), t('Deleted'))) router.back();
  };

  return (
    <Screen title={t('Edit packet')} subtitle={product.name} footer={<PrimaryButton label={t('Save')} onPress={() => void save()} loading={busy} />}>
      <FieldFrame label={t('Amount left')} hint={t('Correct the count here. When you use something, choose Use instead.')}>
        <Surface className="p-4"><QuantitySelector label={t('Amount left')} value={quantity} onChange={setQuantity} unit={product.unit} step={stepFor(product.unit)} /></Surface>
      </FieldFrame>
      <View className="gap-4">
        <DatePicker label={t('Expiry date')} optional value={d.expiry} onChange={(expiry) => set({ expiry })} today={today} error={errors.expiry} />
        <DatePicker label={t('Manufacturing date')} optional value={d.manufactureDate} onChange={(manufactureDate) => set({ manufactureDate })} today={today} max={today} />
        <DatePicker label={t('Bought on')} optional dayOnly value={d.purchaseDate ? { value: d.purchaseDate, precision: 'day' } : null} onChange={(v) => set({ purchaseDate: v?.value ?? null })} today={today} max={today} />
        <MoneyField label={t('Price paid for this packet')} optional currency={currency} value={price} onChangeText={setPrice} error={errors.price} />
        <TextField label={t('Batch number')} optional value={d.batchNumber} onChangeText={(batchNumber) => set({ batchNumber })} maxLength={40} autoCapitalize="characters" />
        <TextField label={t('Notes')} optional value={d.notes} onChangeText={(notes) => set({ notes })} multiline maxLength={500} />
      </View>
      <DangerButton label={t('Delete packet')} onPress={() => void remove()} />
    </Screen>
  );
}
