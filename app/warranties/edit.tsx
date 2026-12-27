import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { moneyToInput, parseMoney } from '@shared/numbers';
import type { Warranty } from '@shared/types';
import { endOf, termFrom, type Term } from '@shared/warranty';
import { DatePicker, EmptyState, MoneyField, Press, PrimaryButton, Screen, Text, TextField } from '@/components';
import type { LocalImage } from '@/database/db';
import { PhotoField, type Photo } from '@/features/inventory/PhotoField';
import { warrantyPhoto } from '@/features/warranty/photos';
import { TermField } from '@/features/warranty/TermField';
import { useHousehold, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { attempt } from '@/utils/attempt';
import { newId } from '@/utils/ids';

type Start = Pick<Warranty, 'name' | 'productId' | 'shop' | 'boughtOn' | 'price' | 'serial' | 'notes'> & { endsOn: string | null };
const PHOTOS = ['billUrl', 'imageUrl'] as const;
type PhotoKey = (typeof PHOTOS)[number];

export default function EditWarranty() {
  const { id, productId } = useLocalSearchParams<{ id?: string; productId?: string }>();
  const t = useT();
  const today = useToday();
  // Snapshot: what the user started from decides whether someone else changed the same field meanwhile.
  const [{ existing, start }] = useState(() => {
    const { view } = useData.getState();
    const found = id ? view.warranties[id] : undefined;
    const product = productId ? view.products[productId] : undefined;
    const days = Object.values(view.inventoryBatches).filter((b) => b.productId === product?._id).map((b) => b.purchaseDate ?? '').sort();
    const blank: Start = { name: product?.name ?? '', productId: product?._id ?? null, shop: '', boughtOn: days.at(-1) || today, price: null, serial: '', notes: '', endsOn: null };
    return { existing: found, start: found ?? blank };
  });
  if (id && !existing) return <Screen title={t('Warranty')}><EmptyState illustration="warranty" title={t('This warranty is gone')} message={t('Someone in your family may have deleted it.')} /></Screen>;
  return <Form existing={existing} start={start} />;
}

function Form({ existing, start }: { existing?: Warranty; start: Start }) {
  const t = useT();
  const router = useRouter();
  const today = useToday();
  const { currency } = useHousehold();
  const expenses = useData((s) => s.view.expenses);
  const warranties = useData((s) => s.view.warranties);
  // Fixed when the form opens, so pressing Save twice can never record it twice.
  const [_id] = useState(() => existing?._id ?? newId());
  const [before] = useState<Record<PhotoKey, Photo>>(() => {
    const load = (key: PhotoKey): Photo => {
      const url = existing ? warrantyPhoto(existing, key, useData.getState().pending) : null;
      return !url ? null : /^(\/|https:)/.test(url) ? { url } : { uri: url };
    };
    return { billUrl: load('billUrl'), imageUrl: load('imageUrl') };
  });
  const [photos, setPhotos] = useState(before);
  const [name, setName] = useState(start.name);
  const [shop, setShop] = useState(start.shop);
  const [boughtOn, setBoughtOn] = useState(start.boughtOn);
  const [term, setTerm] = useState<Term>(() => (start.endsOn ? termFrom(start.boughtOn, start.endsOn) : { choice: null, other: null }));
  const [price, setPrice] = useState(start.price === null ? '' : moneyToInput(start.price));
  const [serial, setSerial] = useState(start.serial);
  const [notes, setNotes] = useState(start.notes);
  const [error, setError] = useState<{ name?: string; term?: string; price?: string }>({});
  const [busy, setBusy] = useState(false);

  const shops = useMemo(() => {
    const seen = [...Object.values(warranties).map((w) => ({ day: w.boughtOn, shop: w.shop })), ...Object.values(expenses).map((e) => ({ day: e.date, shop: e.store }))];
    return [...new Set(seen.sort((a, b) => b.day.localeCompare(a.day)).map((x) => x.shop).filter(Boolean))].slice(0, 5);
  }, [warranties, expenses]);

  const save = async () => {
    const endsOn = endOf(term, boughtOn);
    const cents = price.trim() ? parseMoney(price) : null;
    const found = {
      name: name.trim() ? undefined : t('Enter a name'), price: price.trim() && cents === null ? t('Enter an amount like 450.00') : undefined,
      term: !endsOn ? (term.choice === 'other' ? t('Choose the last day of the warranty') : t('Choose how long the warranty is')) : endsOn < boughtOn ? t('The warranty cannot end before the day you bought it') : undefined,
    };
    setError(found);
    if (!endsOn || Object.values(found).some(Boolean)) return;
    const values = { name: name.trim(), productId: start.productId, shop: shop.trim(), boughtOn, endsOn, price: cents, serial: serial.trim(), notes: notes.trim() };
    const touched = PHOTOS.filter((k) => photos[k] !== before[k]);
    const images = (prefix: string): LocalImage[] => touched.flatMap((k) => { const p = photos[k]; return p && 'uri' in p ? [{ path: `${prefix}${k}`, uri: p.uri }] : []; });
    setBusy(true);
    const ok = await attempt(async () => {
      if (!existing) { await dispatch('warranty.create', { _id, ...values }, images('')); return; }
      const changed = (Object.keys(values) as (keyof typeof values)[]).filter((k) => values[k] !== existing[k]);
      if (!changed.length && !touched.length) return;
      const pick = (o: typeof values) => Object.fromEntries(changed.map((k) => [k, o[k]]));
      await dispatch('warranty.update', {
        warrantyId: _id,
        changes: { ...pick(values), ...Object.fromEntries(touched.map((k) => [k, null])) },
        base: { ...pick(existing), ...Object.fromEntries(touched.map((k) => [k, existing[k]])) },
      }, images('changes.'));
    }, existing ? t('Saved') : t('Warranty saved'));
    setBusy(false);
    if (ok) router.back();
  };

  return (
    <Screen title={existing ? t('Edit warranty') : t('Add a warranty')} footer={<PrimaryButton label={t('Save')} onPress={() => void save()} loading={busy} />}>
      <TextField label={t('What did you buy?')} value={name} onChangeText={(v) => { setError((e) => ({ ...e, name: undefined })); setName(v); }} placeholder={t('For example: LED bulb')} maxLength={80} error={error.name} />
      <PhotoField label={t('Bill or warranty card')} photo={photos.billUrl} onChange={(billUrl) => setPhotos((p) => ({ ...p, billUrl }))} icon="bill" size={76} />
      <PhotoField label={t('The item')} photo={photos.imageUrl} onChange={(imageUrl) => setPhotos((p) => ({ ...p, imageUrl }))} icon="package" size={76} />
      <DatePicker dayOnly label={t('Bought on')} value={{ value: boughtOn, precision: 'day' }} onChange={(d) => { if (d) setBoughtOn(d.value); }} today={today} max={today} quick={[{ label: t('Today'), days: 0 }, { label: t('Yesterday'), days: -1 }]} />
      <TermField label={t('How long is the warranty?')} term={term} onChange={(v) => { setError((e) => ({ ...e, term: undefined })); setTerm(v); }} from={boughtOn} today={today} error={error.term} />
      <View className="gap-3">
        <TextField label={t('Shop')} optional value={shop} onChangeText={setShop} maxLength={80} autoCapitalize="words" />
        {!shop && shops.length ? <View className="flex-row flex-wrap gap-2">{shops.map((s) => <Press key={s} onPress={() => setShop(s)} accessibilityLabel={s} className="min-h-[44px] justify-center rounded-full bg-surface px-4"><Text variant="label">{s}</Text></Press>)}</View> : null}
      </View>
      <MoneyField label={t('Price')} optional currency={currency} value={price} onChangeText={(v) => { setError((e) => ({ ...e, price: undefined })); setPrice(v); }} error={error.price} />
      <TextField label={t('Serial number')} optional value={serial} onChangeText={setSerial} maxLength={60} autoCapitalize="characters" autoCorrect={false} />
      <TextField label={t('Notes')} optional value={notes} onChangeText={setNotes} multiline maxLength={500} />
    </Screen>
  );
}
