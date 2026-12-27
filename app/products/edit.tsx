import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { parseQty } from '@shared/numbers';
import { UNITS, type Product } from '@shared/types';
import { DangerButton, OptionField, PrimaryButton, Screen, TextField } from '@/components';
import { PhotoField, type Photo } from '@/features/inventory/PhotoField';
import { useCategories, useLocations } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { confirm } from '@/stores/ui';
import { attempt } from '@/utils/attempt';

const EDITABLE = ['name', 'brand', 'barcode', 'categoryId', 'unit', 'defaultLocationId', 'lowStockThreshold', 'imageUrl', 'notes'] as const;
type Draft = Pick<Product, (typeof EDITABLE)[number]>;

export default function EditProduct() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Snapshot: what the user started from decides whether someone else changed the same field meanwhile.
  const [product] = useState(() => useData.getState().view.products[id ?? '']);
  return product ? <Form product={product} /> : <Screen title={useT()('Product')}>{null}</Screen>;
}

function Form({ product }: { product: Product }) {
  const t = useT();
  const router = useRouter();
  const categories = useCategories();
  const locations = useLocations();
  const [d, setD] = useState<Draft>(() => Object.fromEntries(EDITABLE.map((k) => [k, product[k]])) as unknown as Draft);
  const [threshold, setThreshold] = useState(product.lowStockThreshold === null ? '' : String(product.lowStockThreshold));
  const [photo, setPhoto] = useState<Photo>(product.imageUrl ? { url: product.imageUrl } : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ name?: string; threshold?: string }>({});
  const set = (change: Partial<Draft>) => setD((p) => ({ ...p, ...change }));

  const save = async () => {
    const low = threshold.trim() ? parseQty(threshold) : null;
    const found = { name: d.name.trim() ? undefined : t('Enter a name'), threshold: threshold.trim() && low === null ? t('Enter a number') : undefined };
    setError(found);
    if (found.name || found.threshold) return;
    const next: Draft = { ...d, name: d.name.trim(), brand: d.brand.trim(), notes: d.notes.trim(), barcode: d.barcode?.trim() || null, lowStockThreshold: low, imageUrl: photo && 'url' in photo ? photo.url : null };
    const changed = EDITABLE.filter((k) => next[k] !== product[k]);
    const local = photo && 'uri' in photo ? photo.uri : null;
    if (local && !changed.includes('imageUrl')) changed.push('imageUrl');
    if (!changed.length) { router.back(); return; }
    setBusy(true);
    const pick = (from: Draft) => Object.fromEntries(changed.map((k) => [k, from[k]]));
    const ok = await attempt(() => dispatch('product.update', { productId: product._id, changes: pick(next), base: pick(product) }, local ? [{ path: 'changes.imageUrl', uri: local }] : []), t('Saved'));
    setBusy(false);
    if (ok) router.back();
  };
  const remove = async () => {
    if (!(await confirm({ title: t('Delete {name}?', { name: product.name }), message: t('All its packets are removed from the inventory. Expenses stay as they are.'), confirm: t('Delete'), danger: true }))) return;
    if (await attempt(() => dispatch('product.delete', { productId: product._id }), t('Deleted'))) router.dismissTo('/inventory');
  };

  return (
    <Screen title={t('Edit product')} footer={<PrimaryButton label={t('Save')} onPress={() => void save()} loading={busy} />}>
      <PhotoField photo={photo} onChange={setPhoto} icon={categories.map[d.categoryId ?? '']?.icon} />
      <View className="gap-4">
        <TextField label={t('Name')} value={d.name} onChangeText={(name) => set({ name })} maxLength={80} error={error.name} />
        <TextField label={t('Brand')} optional value={d.brand} onChangeText={(brand) => set({ brand })} maxLength={60} />
        <OptionField label={t('Category')} optional options={categories.options} value={d.categoryId} onChange={(categoryId) => set({ categoryId })} onCreate={categories.create} />
        <OptionField label={t('Unit')} options={UNITS.map((u) => ({ value: u, label: t(u) }))} value={d.unit} onChange={(unit) => set({ unit })} />
        <OptionField label={t('Usual place')} optional options={locations.options} value={d.defaultLocationId} onChange={(defaultLocationId) => set({ defaultLocationId })} onCreate={locations.create} />
        <TextField label={t('Tell me when less than this is left')} optional keyboardType="decimal-pad" value={threshold} onChangeText={setThreshold} suffix={undefined} error={error.threshold} hint={t('The product is then shown as running low')} />
        <TextField label={t('Barcode')} optional value={d.barcode ?? ''} onChangeText={(barcode) => set({ barcode })} maxLength={48} autoCapitalize="none" />
        <TextField label={t('Notes')} optional value={d.notes} onChangeText={(notes) => set({ notes })} multiline maxLength={500} />
      </View>
      <DangerButton label={t('Delete product')} onPress={() => void remove()} />
    </Screen>
  );
}
