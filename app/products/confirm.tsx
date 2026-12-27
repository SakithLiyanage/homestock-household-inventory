import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarSearch, ScanBarcode, ScanText } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { effectiveDay } from '@shared/dates';
import { guessCategory, looksLikeSame } from '@shared/goods';
import { formatMoney, formatQty, parseMoney } from '@shared/numbers';
import { CONFIDENT } from '@shared/ocr/dates';
import { UNITS } from '@shared/types';
import {
  DatePicker, FieldFrame, FilterChips, IconButton, ListRow, MoneyField, OptionField, Press, PrimaryButton, ProductImage, QuantitySelector, Screen, SecondaryButton, Section, stepFor, SuccessAnimation, Surface, Text, TextButton, TextField, ToggleRow,
} from '@/components';
import { PhotoField } from '@/features/inventory/PhotoField';
import { DateChoices } from '@/features/scanner/DateChoices';
import { draftFromProduct, editDraft, setDraft, startDraft, useDraft, type Field } from '@/features/scanner/draft';
import { useCategories, useHousehold, useInventory, useLocations, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { attempt } from '@/utils/attempt';
import { newId } from '@/utils/ids';

/** The step between scanning and saving: everything is visible and can be corrected. */
export default function ConfirmProduct() {
  const params = useLocalSearchParams<{ manual?: string; productId?: string }>();
  const t = useT();
  const router = useRouter();
  const today = useToday();
  const { currency, allowed } = useHousehold();
  const categories = useCategories();
  const locations = useLocations();
  const inventory = useInventory();
  const d = useDraft((s) => s.draft);
  const expenses = useData((s) => s.view.expenses);
  const [errors, setErrors] = useState<{ name?: string; price?: string; expiry?: string; quantity?: string }>({});
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ name: string; amount: string; productId: string } | null>(null);
  const prepared = useRef(false);
  // Suggested from the name until someone picks one; it is shown in the form like any other choice.
  const categoryId = d.categoryId ?? categories.byKey(guessCategory(`${d.name} ${d.brand}`));

  // Runs once per visit: a manual entry starts empty, "Add stock" starts from the product.
  useEffect(() => {
    if (prepared.current) return;
    prepared.current = true;
    if (params.productId) {
      const product = useData.getState().view.products[params.productId];
      if (product) startDraft(draftFromProduct(product));
    } else if (params.manual) startDraft();
    const { draft } = useDraft.getState();
    setDraft({
      purchaseDate: draft.purchaseDate ?? today,
      categoryId: draft.categoryId ?? categories.byKey(draft.categoryKey),
      locationId: draft.locationId ?? locations.byKey('pantry'),
    });
  }, [params, today, categories, locations]);

  const stores = useMemo(() => [...new Set(Object.values(expenses).sort((a, b) => b.date.localeCompare(a.date)).map((e) => e.store).filter(Boolean))].slice(0, 5), [expenses]);
  const existing = d.productId ? inventory.find((i) => i.product._id === d.productId) : undefined;
  // Typing the name of something the family already has should not create it twice.
  const similar = d.productId ? [] : inventory.filter((i) => looksLikeSame(d.name, i.product.name)).slice(0, 2);

  const hint = (field: Field) => {
    const sure = d.confidence[field];
    if (sure === undefined) return undefined;
    return sure >= CONFIDENT ? <Text variant="caption" tone="accent">{t('Filled in for you')}</Text> : <Text variant="captionStrong" tone="warn">{t('Read from the packet. Please check it')}</Text>;
  };

  const save = async () => {
    const price = d.price.trim() ? parseMoney(d.price) : null;
    const found = {
      name: d.name.trim() ? undefined : t('Enter a name'),
      quantity: d.quantity > 0 ? undefined : t('Must be more than 0'),
      price: d.price.trim() && price === null ? t('Enter an amount like 450.00') : undefined,
      expiry: d.dateOptions.length && !d.expiry ? t('Choose one of the dates, or tap “No expiry date”')
        : d.expiry && d.manufactureDate && effectiveDay(d.expiry) < effectiveDay(d.manufactureDate) ? t('Expiry date is before the manufacturing date') : undefined,
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    setBusy(true);
    const productId = d.productId ?? newId();
    const local = d.photo && 'uri' in d.photo ? d.photo.uri : null;
    const isNew = !d.productId;
    const withExpense = !!price && d.recordExpense && allowed('expenses');
    const ok = await attempt(() => dispatch('inventory.add', {
      productId,
      ...(isNew && {
        product: {
          _id: productId, name: d.name.trim(), brand: d.brand.trim(), barcode: d.barcode.trim() || null, categoryId, unit: d.unit, defaultLocationId: d.locationId,
          imageUrl: d.photo && 'url' in d.photo ? d.photo.url : null,
        },
      }),
      batch: { _id: newId(), quantity: d.quantity, expiry: d.expiry, manufactureDate: d.manufactureDate, purchaseDate: d.purchaseDate, purchasePrice: price, locationId: d.locationId, batchNumber: d.batchNumber.trim(), notes: d.notes.trim() },
      ...(withExpense && { expense: { _id: newId(), itemId: newId(), store: d.store.trim() } }),
    }, isNew && local ? [{ path: 'product.imageUrl', uri: local }] : []));
    setBusy(false);
    if (ok) setSaved({ name: d.name.trim(), amount: formatQty(d.quantity, t(d.unit)), productId });
  };

  if (saved) {
    return (
      <Screen scroll={false}>
        <SuccessAnimation title={t('Saved')} message={t('{amount} of {name} is in your inventory.', { amount: saved.amount, name: saved.name })}>
          <PrimaryButton label={t('Scan another')} onPress={() => { startDraft(); router.dismissTo('/scan'); }} />
          <SecondaryButton label={t('See product')} onPress={() => { startDraft(); router.replace(`/products/${saved.productId}`); }} />
          <TextButton label={t('Done')} onPress={() => { startDraft(); router.dismissTo('/'); }} />
        </SuccessAnimation>
      </Screen>
    );
  }

  const price = parseMoney(d.price);
  return (
    <Screen title={existing ? t('Add stock') : params.manual ? t('Add product') : t('Check and save')} footer={<PrimaryButton label={t('Save to inventory')} onPress={() => void save()} loading={busy} />}>
      {existing ? (
        <View className="flex-row items-center gap-4">
          <ProductImage url={existing.product.imageUrl} icon={categories.map[existing.product.categoryId ?? '']?.icon} size={72} radius={18} />
          <View className="flex-1"><Text variant="heading">{existing.product.name}</Text><Text tone="muted">{t('{amount} at home', { amount: formatQty(existing.total, t(existing.product.unit)) })}</Text></View>
        </View>
      ) : (
        <>
          <PhotoField photo={d.photo} onChange={(photo) => setDraft({ photo })} icon={categories.map[categoryId ?? '']?.icon} />
          {!d.name ? <SecondaryButton icon={ScanText} label={t('Read the packet with the camera')} onPress={() => router.push('/capture?mode=label')} /> : null}
          <View className="gap-4">
            <TextField label={t('Name')} value={d.name} onChangeText={(name) => editDraft({ name })} placeholder={t('For example: Red rice')} maxLength={80} error={errors.name} hint={hint('name')} autoCapitalize="sentences" />
            {similar.length ? (
              <Section title={t('Already at home?')}>
                <Surface>
                  {similar.map((i, n) => <ListRow key={i.product._id} first={n === 0} title={i.product.name} subtitle={t('{amount} at home', { amount: formatQty(i.total, t(i.product.unit)) })} right={<Text variant="strong" tone="accent">{t('Add to this')}</Text>} chevron={false} onPress={() => setDraft({ ...draftFromProduct(i.product), quantity: d.quantity })} />)}
                </Surface>
              </Section>
            ) : null}
            <TextField label={t('Brand')} optional value={d.brand} onChangeText={(brand) => editDraft({ brand })} maxLength={60} hint={hint('brand')} />
            <OptionField label={t('Category')} optional options={categories.options} value={categoryId} onChange={(categoryId) => setDraft({ categoryId })} onCreate={categories.create} />
          </View>
        </>
      )}

      <FieldFrame label={t('How much?')} error={errors.quantity}>
        <Surface className="gap-4 p-4">
          <QuantitySelector label={t('Amount')} value={d.quantity} onChange={(quantity) => setDraft({ quantity })} unit={d.unit} step={stepFor(d.unit)} />
          {existing ? null : <FilterChips inset={false} value={d.unit} onChange={(unit) => setDraft({ unit })} options={UNITS.map((u) => ({ value: u, label: t(u) }))} />}
        </Surface>
      </FieldFrame>

      <View className="gap-3">
        {d.dateOptions.length && !d.expiry ? (
          <FieldFrame label={d.dateOptions.length > 1 ? t('Which one is the expiry date?') : t('Is this the expiry date?')} error={errors.expiry}>
            <DateChoices options={d.dateOptions} onChoose={(expiry) => { setErrors({}); editDraft({ expiry, dateOptions: [] }); }} />
            <TextButton compact label={t('No expiry date')} onPress={() => { setErrors({}); setDraft({ dateOptions: [] }); }} />
          </FieldFrame>
        ) : null}
        <View className="flex-row items-end gap-3">
          <View className="flex-1">
            <DatePicker label={t('Expiry date')} optional value={d.expiry} onChange={(expiry) => editDraft({ expiry, dateOptions: [] })} today={today} error={d.dateOptions.length ? undefined : errors.expiry} hint={hint('expiry')}
              quick={[{ label: t('In 3 days'), days: 3 }, { label: t('In 1 week'), days: 7 }, { label: t('In 1 month'), months: 1 }, { label: t('In 6 months'), months: 6 }]} />
          </View>
        </View>
        <SecondaryButton compact icon={CalendarSearch} label={t('Scan the expiry date')} onPress={() => router.push('/capture?mode=expiry')} />
      </View>

      <OptionField label={t('Where do you keep it?')} options={locations.options} value={d.locationId} onChange={(locationId) => setDraft({ locationId })} onCreate={locations.create} />

      <View className="gap-3">
        <MoneyField label={t('Price for all of it')} optional currency={currency} value={d.price} onChangeText={(v) => editDraft({ price: v })} error={errors.price} hint={hint('price')} />
        {price && allowed('expenses') ? (
          <Surface>
            <ToggleRow first title={t('Add to expenses')} subtitle={t('{amount} is counted in this month’s spending', { amount: formatMoney(price, currency) })} value={d.recordExpense} onChange={(recordExpense) => setDraft({ recordExpense })} />
            {d.recordExpense ? (
              <View className="gap-3 border-t border-line p-4">
                <TextField label={t('Shop')} optional value={d.store} onChangeText={(store) => setDraft({ store })} maxLength={80} />
                {!d.store && stores.length ? <View className="flex-row flex-wrap gap-2">{stores.map((s) => <Press key={s} onPress={() => setDraft({ store: s })} accessibilityLabel={s} className="min-h-[44px] justify-center rounded-full bg-tint px-4"><Text variant="label" tone="accent">{s}</Text></Press>)}</View> : null}
              </View>
            ) : null}
          </Surface>
        ) : null}
      </View>

      {more ? (
        <View className="gap-4">
          <DatePicker label={t('Bought on')} optional dayOnly value={d.purchaseDate ? { value: d.purchaseDate, precision: 'day' } : null} onChange={(v) => setDraft({ purchaseDate: v?.value ?? null })} today={today} max={today} />
          <DatePicker label={t('Manufacturing date')} optional value={d.manufactureDate} onChange={(manufactureDate) => editDraft({ manufactureDate })} today={today} max={today} hint={hint('manufactureDate')} />
          {existing ? null : (
            <View className="flex-row items-end gap-3">
              <View className="flex-1"><TextField label={t('Barcode')} optional value={d.barcode} onChangeText={(barcode) => setDraft({ barcode })} maxLength={48} autoCapitalize="none" /></View>
              <IconButton icon={ScanBarcode} label={t('Scan the barcode')} onPress={() => router.push('/capture?mode=barcode')} />
            </View>
          )}
          <TextField label={t('Batch number')} optional value={d.batchNumber} onChangeText={(batchNumber) => editDraft({ batchNumber })} maxLength={40} autoCapitalize="characters" hint={hint('batchNumber')} />
          <TextField label={t('Notes')} optional value={d.notes} onChangeText={(notes) => setDraft({ notes })} multiline maxLength={500} />
        </View>
      ) : <TextButton label={t('More details')} onPress={() => setMore(true)} />}
    </Screen>
  );
}
