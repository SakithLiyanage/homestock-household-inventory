import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { Plus, ReceiptText, TriangleAlert, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { guessCategory } from '@shared/goods';
import { formatMoney, formatQty, lineTotal, moneyToInput, parseMoney, parseQty } from '@shared/numbers';
import { PAYMENT_METHODS, type Expense, type PaymentMethod } from '@shared/types';
import {
  BottomSheet, DatePicker, FieldFrame, FilterChips, FullImage, IconButton, LoadingSkeleton, MoneyField, OptionField, Press, PrimaryButton, Screen, SecondaryButton, Surface, Text, TextButton, TextField,
} from '@/components';
import { useDraft } from '@/features/scanner/draft';
import { useCategories, useHousehold, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { useColors } from '@/theme/colors';
import { attempt } from '@/utils/attempt';
import { newId } from '@/utils/ids';
import { Image } from 'expo-image';

interface Line { _id: string; name: string; productId: string | null; categoryId: string | null; quantity: number; unitPrice: number; discount: number }
export const PAYMENT_LABEL: Record<PaymentMethod, string> = { cash: 'Cash', card: 'Card', online: 'Online', other: 'Other' };

export default function ExpenseScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [existing] = useState(() => (id ? useData.getState().view.expenses[id] : undefined));
  const t = useT();
  if (id && !existing) return <Screen title={t('Expense')}><LoadingSkeleton count={3} /></Screen>;
  return <Form existing={existing} />;
}

function Form({ existing }: { existing?: Expense }) {
  const t = useT();
  const c = useColors();
  const router = useRouter();
  const today = useToday();
  const { currency, allowed } = useHousehold();
  const categories = useCategories();
  const expenses = useData((s) => s.view.expenses);
  const receipt = useDraft((s) => s.receipt);
  const { receipt: fromReceipt } = useLocalSearchParams<{ receipt?: string }>();
  // Ids are fixed when the form opens, so pressing Save twice can never record the bill twice.
  const [ids] = useState(() => ({ expense: existing?._id ?? newId(), single: newId() }));

  const [mode, setMode] = useState<'single' | 'items'>(existing ? 'items' : 'single');
  const [amount, setAmount] = useState('');
  const [what, setWhat] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>(() => existing?.items.map(({ total: _total, ...i }) => i) ?? []);
  const [store, setStore] = useState(existing?.store ?? '');
  const [date, setDate] = useState(existing?.date ?? today);
  const [discount, setDiscount] = useState(existing?.discount ? moneyToInput(existing.discount) : '');
  const [payment, setPayment] = useState<PaymentMethod>(existing?.paymentMethod ?? 'cash');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [printed, setPrinted] = useState<number | null>(null);
  const [editing, setEditing] = useState<Line | null>(null);
  const [error, setError] = useState<{ amount?: string; items?: string; discount?: string }>({});
  const [busy, setBusy] = useState(false);

  // A scanned bill arrives here from the scanner. Applied during render, once per scan, by the form on screen.
  const focused = useIsFocused();
  const [applied, setApplied] = useState<typeof receipt>(null);
  if (receipt && receipt !== applied && focused) {
    setApplied(receipt);
    const { scan, uri } = receipt;
    setPhoto(uri);
    if (scan.store) setStore(scan.store.slice(0, 80));
    if (scan.date && scan.date <= today) setDate(scan.date);
    if (scan.items.length) {
      setMode('items');
      setLines(scan.items.map((i) => ({ _id: newId(), name: i.name.slice(0, 80), productId: null, categoryId: categories.byKey(guessCategory(i.name)), quantity: i.quantity, unitPrice: i.unitPrice, discount: Math.max(0, lineTotal(i.unitPrice, i.quantity) - i.total) })));
      if (scan.discount) setDiscount(moneyToInput(scan.discount));
      setPrinted(scan.total);
    } else if (scan.total) setAmount(moneyToInput(scan.total));
    queueMicrotask(() => useDraft.setState({ receipt: null }));
  }

  const stores = useMemo(() => [...new Set(Object.values(expenses).sort((a, b) => b.date.localeCompare(a.date)).map((e) => e.store).filter(Boolean))].slice(0, 6), [expenses]);
  const minus = discount.trim() ? parseMoney(discount) : 0;
  const sum = lines.reduce((s, l) => s + lineTotal(l.unitPrice, l.quantity, l.discount), 0);
  const total = mode === 'items' ? Math.max(0, sum - (minus ?? 0)) : (parseMoney(amount) ?? 0);
  const off = mode === 'items' && printed !== null ? printed - total : 0;

  const save = async () => {
    const found = {
      amount: mode === 'single' && !parseMoney(amount) ? t('Enter how much you paid') : undefined,
      items: mode === 'items' && !lines.length ? t('Add at least one item') : undefined,
      discount: minus === null ? t('Enter an amount like 450.00') : mode === 'items' && (minus ?? 0) > sum ? t('The discount is more than the bill') : undefined,
    };
    setError(found);
    if (Object.values(found).some(Boolean)) return;
    const items = mode === 'items' ? lines : [{ _id: ids.single, name: what.trim() || (category ? categories.label(category) : t('Shopping')), productId: null, categoryId: category, quantity: 1, unitPrice: total, discount: 0 }];
    const values = { store: store.trim(), date, items, discount: mode === 'items' ? (minus ?? 0) : 0, paymentMethod: payment, notes: notes.trim() };
    setBusy(true);
    const ok = await attempt(async () => {
      if (!existing) {
        await dispatch('expense.create', { _id: ids.expense, ...values, total, receiptUrl: null }, photo ? [{ path: 'receiptUrl', uri: photo }] : []);
        return;
      }
      const before = { ...existing, items: existing.items.map(({ total: _t, ...i }) => i) };
      const changed = (Object.keys(values) as (keyof typeof values)[]).filter((k) => JSON.stringify(values[k]) !== JSON.stringify(before[k]));
      const pick = (o: object) => Object.fromEntries(changed.map((k) => [k, o[k as never]]));
      const changePhoto = !!photo || photoRemoved;
      if (!changed.length && !changePhoto) return;
      await dispatch('expense.update', { expenseId: existing._id, changes: { ...pick(values), ...(changePhoto && { receiptUrl: null }) }, base: { ...pick(before), ...(changePhoto && { receiptUrl: existing.receiptUrl }) } }, photo ? [{ path: 'changes.receiptUrl', uri: photo }] : []);
    }, existing ? t('Saved') : t('{amount} added to expenses', { amount: formatMoney(total, currency) }));
    setBusy(false);
    if (!ok) return;
    // The food on a scanned bill usually goes into the kitchen, so that is the next step.
    if (!existing && applied?.scan.items.length && mode === 'items' && allowed('inventory')) { router.replace(`/expenses/stock?id=${ids.expense}&scanned=1`); return; }
    if (router.canGoBack()) router.back(); else router.replace('/expenses');
  };

  const shownPhoto = photo ?? (photoRemoved ? null : (existing?.receiptUrl ?? null));
  return (
    <Screen title={existing ? t('Edit expense') : t('Add expense')} footer={(
      <>
        <View className="flex-row items-baseline justify-between"><Text tone="muted">{t('Total')}</Text><Text variant="title">{formatMoney(total, currency)}</Text></View>
        <PrimaryButton label={t('Save expense')} onPress={() => void save()} loading={busy} />
      </>
    )}>
      {shownPhoto ? (
        <View>
          {photo ? <Image source={{ uri: photo }} style={{ width: '100%', height: 200, borderRadius: 20 }} contentFit="cover" /> : <FullImage url={shownPhoto} height={200} />}
          <View className="absolute right-3 top-3"><IconButton onDark icon={X} label={t('Remove photo')} onPress={() => { setPhoto(null); setPhotoRemoved(true); }} /></View>
        </View>
      ) : <SecondaryButton icon={ReceiptText} label={t('Photograph the bill')} onPress={() => router.push('/capture?mode=receipt')} />}

      <FilterChips inset={false} value={mode} onChange={(m) => {
        if (m === 'items' && !lines.length && parseMoney(amount)) setLines([{ _id: ids.single, name: what.trim() || t('Shopping'), productId: null, categoryId: category, quantity: 1, unitPrice: parseMoney(amount)!, discount: 0 }]);
        setMode(m);
      }} options={[{ value: 'single', label: t('One amount') }, { value: 'items', label: t('List of items') }]} />

      {mode === 'single' ? (
        <View className="gap-4">
          <MoneyField label={t('How much did you pay?')} currency={currency} value={amount} onChangeText={setAmount} error={error.amount} autoFocus={!existing && !receipt && !fromReceipt} />
          <OptionField label={t('Category')} optional options={categories.options} value={category} onChange={setCategory} onCreate={categories.create} />
          <TextField label={t('What was it for?')} optional value={what} onChangeText={setWhat} maxLength={80} />
        </View>
      ) : (
        <FieldFrame label={t('Items')} error={error.items}>
          {off !== 0 ? (
            <View className="flex-row items-start gap-3 rounded-field bg-warn-tint p-4">
              <TriangleAlert size={20} color={c.warnInk} />
              <Text variant="label" className="flex-1">{t('The bill says {printed}, but the items add up to {sum}. Please check them.', { printed: formatMoney(printed ?? 0, currency), sum: formatMoney(total, currency) })}</Text>
            </View>
          ) : null}
          <Surface>
            {lines.map((l, i) => (
              <Press key={l._id} scale={0.99} onPress={() => setEditing(l)} accessibilityLabel={`${l.name}, ${formatMoney(lineTotal(l.unitPrice, l.quantity, l.discount), currency)}`} className={`min-h-[60px] flex-row items-center gap-3 px-4 py-2.5 ${i ? 'border-t border-line' : ''}`}>
                <View className="flex-1">
                  <Text variant="strong" numberOfLines={2}>{l.name}</Text>
                  <Text variant="caption" tone="muted">{formatQty(l.quantity)} × {formatMoney(l.unitPrice, currency)}{l.discount ? `  −${formatMoney(l.discount, currency)}` : ''}{l.categoryId ? `  ·  ${categories.label(l.categoryId)}` : ''}</Text>
                </View>
                <Text variant="strong">{formatMoney(lineTotal(l.unitPrice, l.quantity, l.discount), currency)}</Text>
              </Press>
            ))}
            <Press scale={0.99} onPress={() => setEditing({ _id: newId(), name: '', productId: null, categoryId: null, quantity: 1, unitPrice: 0, discount: 0 })} accessibilityLabel={t('Add item')} className={`min-h-[56px] flex-row items-center gap-3 px-4 ${lines.length ? 'border-t border-line' : ''}`}>
              <Plus size={20} color={c.accent} /><Text variant="strong" tone="accent">{t('Add item')}</Text>
            </Press>
          </Surface>
        </FieldFrame>
      )}

      <View className="gap-3">
        <TextField label={t('Shop')} optional value={store} onChangeText={setStore} maxLength={80} autoCapitalize="words" />
        {!store && stores.length ? <View className="flex-row flex-wrap gap-2">{stores.map((s) => <Press key={s} onPress={() => setStore(s)} accessibilityLabel={s} className="min-h-[44px] justify-center rounded-full bg-surface px-4"><Text variant="label">{s}</Text></Press>)}</View> : null}
      </View>
      <DatePicker dayOnly label={t('Date')} value={{ value: date, precision: 'day' }} onChange={(d) => { if (d) setDate(d.value); }} today={today} max={today} quick={[{ label: t('Today'), days: 0 }, { label: t('Yesterday'), days: -1 }]} />
      {mode === 'items' ? <MoneyField label={t('Discount on the whole bill')} optional currency={currency} value={discount} onChangeText={setDiscount} error={error.discount} /> : null}
      <FieldFrame label={t('Paid with')}><FilterChips inset={false} value={payment} onChange={setPayment} options={PAYMENT_METHODS.map((p) => ({ value: p, label: t(PAYMENT_LABEL[p]) }))} /></FieldFrame>
      <TextField label={t('Notes')} optional value={notes} onChangeText={setNotes} multiline maxLength={500} />

      {editing ? (
        <ItemSheet key={editing._id} line={editing} currency={currency} isNew={!lines.some((l) => l._id === editing._id)} onClose={() => setEditing(null)}
          onSave={(l) => { setError({}); setLines((all) => (all.some((x) => x._id === l._id) ? all.map((x) => (x._id === l._id ? l : x)) : [...all, l])); }} onRemove={() => setLines((all) => all.filter((x) => x._id !== editing._id))} />
      ) : null}
    </Screen>
  );
}

function ItemSheet({ line, currency, isNew, onSave, onRemove, onClose }: { line: Line; currency: string; isNew: boolean; onSave: (l: Line) => void; onRemove: () => void; onClose: () => void }) {
  const t = useT();
  const categories = useCategories();
  const products = useData((s) => s.view.products);
  const [open, setOpen] = useState(true);
  const [name, setName] = useState(line.name);
  const [productId, setProductId] = useState(line.productId);
  const [categoryId, setCategoryId] = useState(line.categoryId);
  const [quantity, setQuantity] = useState(String(line.quantity));
  const [price, setPrice] = useState(line.unitPrice ? moneyToInput(line.unitPrice) : '');
  const [less, setLess] = useState(line.discount ? moneyToInput(line.discount) : '');
  const [error, setError] = useState<{ name?: string; quantity?: string; price?: string; less?: string }>({});
  const close = () => { setOpen(false); setTimeout(onClose, 220); };
  const q = name.trim().toLowerCase();
  const matches = !productId && q.length >= 2 ? Object.values(products).filter((p) => p.name.toLowerCase().includes(q)).slice(0, 4) : [];
  const save = () => {
    const qty = parseQty(quantity);
    const unitPrice = parseMoney(price);
    const discount = less.trim() ? parseMoney(less) : 0;
    const found = {
      name: name.trim() ? undefined : t('Enter a name'), quantity: qty ? undefined : t('Must be more than 0'), price: unitPrice === null ? t('Enter an amount like 450.00') : undefined,
      less: discount === null || (qty && unitPrice !== null && discount > lineTotal(unitPrice, qty)) ? t('The discount is more than the price') : undefined,
    };
    setError(found);
    if (Object.values(found).some(Boolean)) return;
    onSave({ ...line, name: name.trim(), productId, categoryId, quantity: qty!, unitPrice: unitPrice!, discount: discount! });
    close();
  };
  return (
    <BottomSheet open={open} onClose={close} title={isNew ? t('Add item') : t('Edit item')} footer={<View className="gap-1"><PrimaryButton label={t('Done')} onPress={save} />{isNew ? null : <TextButton label={t('Remove item')} onPress={() => { onRemove(); close(); }} />}</View>}>
      <TextField label={t('Name')} value={name} onChangeText={(v) => { setName(v); setProductId(null); }} maxLength={80} error={error.name} autoFocus={isNew} />
      {matches.length ? <View className="flex-row flex-wrap gap-2">{matches.map((p) => <Press key={p._id} onPress={() => { setName(p.name); setProductId(p._id); setCategoryId(p.categoryId); }} accessibilityLabel={p.name} className="min-h-[44px] justify-center rounded-full bg-surface px-4"><Text variant="label">{p.name}</Text></Press>)}</View> : null}
      <View className="flex-row gap-3">
        <View className="w-28"><TextField label={t('Quantity')} value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" error={error.quantity} selectTextOnFocus /></View>
        <View className="flex-1"><MoneyField label={t('Price for one')} currency={currency} value={price} onChangeText={setPrice} error={error.price} /></View>
      </View>
      <OptionField label={t('Category')} optional options={categories.options} value={categoryId} onChange={setCategoryId} onCreate={categories.create} />
      <MoneyField label={t('Discount')} optional currency={currency} value={less} onChangeText={setLess} error={error.less} />
    </BottomSheet>
  );
}
