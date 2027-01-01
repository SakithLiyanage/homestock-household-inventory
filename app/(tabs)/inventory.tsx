import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowDownUp, CalendarX, Check, LayoutGrid, List, MapPin, Plus, ScanBarcode, Trash2 } from 'lucide-react-native';
import { useDeferredValue, useMemo, useState } from 'react';
import { SectionList, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { stepFor, EmptyState, FilterChips, Header, IconButton, InventoryCard, LoadingSkeleton, OptionSheet, Press, PrimaryButton, ProductCard, SearchBar, SecondaryButton, SwipeRow, Text, TextButton, useRefresh, type Option } from '@/components';
import { SyncBanner } from '@/components/SyncBanner';
import { listLayout } from '@/animations/presets';
import { consume } from '@/features/inventory/actions';
import { DiscardSheet } from '@/features/inventory/StockSheets';
import { useCategories, useHousehold, useInventory, useLocations, type StockItem } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { useData } from '@/stores/data';
import { changeSettings, useSettings } from '@/stores/settings';
import { useColors } from '@/theme/colors';

type Filter = 'all' | 'soon' | 'expired' | 'low' | 'finished';
type Sort = 'expiry' | 'name' | 'quantity' | 'recent';
type Group = 'none' | 'category' | 'location';
const FILTERS: Filter[] = ['all', 'soon', 'expired', 'low', 'finished'];

const matches = (i: StockItem, f: Filter): boolean => {
  if (f === 'finished') return i.total === 0;
  if (f === 'soon') return ['today', 'soon', 'week'].includes(i.bucket);
  if (f === 'expired') return i.bucket === 'expired';
  if (f === 'low') return i.low;
  return i.total > 0 || i.low;
};
const COMPARE: Record<Sort, (a: StockItem, b: StockItem) => number> = {
  expiry: (a, b) => (a.days ?? 1e6) - (b.days ?? 1e6) || a.product.name.localeCompare(b.product.name),
  name: (a, b) => a.product.name.localeCompare(b.product.name),
  quantity: (a, b) => a.total - b.total,
  recent: (a, b) => b.product.updatedAt.localeCompare(a.product.updatedAt),
};

export default function Inventory() {
  const t = useT();
  const c = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ filter?: string }>();
  const inventory = useInventory();
  const categories = useCategories();
  const locations = useLocations();
  const { allowed } = useHousehold();
  const downloaded = useData((s) => s.downloaded);
  const layout = useSettings((s) => s.inventoryLayout);
  const refresh = useRefresh();

  const [query, setQuery] = useState('');
  const search = useDeferredValue(query.trim().toLowerCase());
  const [filter, setFilter] = useState<Filter>('all');
  const [category, setCategory] = useState('all');
  const [location, setLocation] = useState('all');
  const [sort, setSort] = useState<Sort>('expiry');
  const [group, setGroup] = useState<Group>('none');
  const [sheet, setSheet] = useState<'view' | 'category' | 'location' | null>(null);
  const [discarding, setDiscarding] = useState<StockItem | null>(null);

  const [seen, setSeen] = useState<string | undefined>();
  if (params.filter !== seen) {
    setSeen(params.filter);
    if (FILTERS.includes(params.filter as Filter)) setFilter(params.filter as Filter);
  }

  // This tab stays open in the background, so what it filters by may have been deleted since.
  if (category !== 'all' && !categories.map[category]) setCategory('all');
  if (location !== 'all' && !locations.map[location]) setLocation('all');

  const shown = useMemo(() => inventory.filter((i) => {
    if (!matches(i, filter)) return false;
    if (category !== 'all' && i.product.categoryId !== category) return false;
    if (location !== 'all' && !i.batches.some((b) => b.locationId === location) && !(i.total === 0 && i.product.defaultLocationId === location)) return false;
    return !search || [i.product.name, i.product.brand, i.product.barcode ?? ''].some((s) => s.toLowerCase().includes(search));
  }).sort(COMPARE[sort]), [inventory, filter, category, location, search, sort]);

  const columns = layout === 'grid' ? Math.max(2, Math.floor((width - 40) / 190)) : 1;
  const tile = (width - 40 - (columns - 1) * 12) / columns;
  const sections = useMemo(() => {
    const groups = new Map<string, StockItem[]>();
    for (const item of shown) {
      const key = group === 'category' ? categories.label(item.product.categoryId) : group === 'location' ? locations.label(item.next?.locationId ?? item.product.defaultLocationId) : '';
      const list = groups.get(key);
      if (list) list.push(item); else groups.set(key, [item]);
    }
    return [...groups].map(([title, items]) => ({ title, data: Array.from({ length: Math.ceil(items.length / columns) }, (_, i) => items.slice(i * columns, (i + 1) * columns)) }));
  }, [shown, group, columns, categories, locations]);

  const count = (f: Filter) => inventory.filter((i) => matches(i, f)).length;
  const filtered = !!search || filter !== 'all' || category !== 'all' || location !== 'all';
  const clear = () => { setQuery(''); setFilter('all'); setCategory('all'); setLocation('all'); };
  const everything: Option<string> = { value: 'all', label: t('All') };
  const canEdit = allowed('inventory');

  return (
    <View className="flex-1 bg-bg" style={{ paddingTop: insets.top }}>
      <SyncBanner />
      <Header title={t('Inventory')} back={false} actions={(
        <View className="flex-row gap-2">
          <IconButton icon={layout === 'grid' ? List : LayoutGrid} label={layout === 'grid' ? t('Show as list') : t('Show as grid')} onPress={() => changeSettings({ inventoryLayout: layout === 'grid' ? 'list' : 'grid' })} />
          <IconButton icon={ArrowDownUp} label={t('Sort and group')} onPress={() => setSheet('view')} />
          {canEdit ? <IconButton icon={Plus} label={t('Add product')} active onPress={() => router.push('/products/confirm?manual=1')} /> : null}
        </View>
      )} />
      <View className="gap-3 px-5 pb-3">
        <SearchBar value={query} onChange={setQuery} placeholder={t('Search name, brand or barcode')} action={(
          <Press onPress={() => router.push('/scan?find=1')} accessibilityLabel={t('Search by barcode')} className="h-10 w-10 items-center justify-center"><ScanBarcode size={22} color={c.accent} /></Press>
        )} />
        <FilterChips value={filter} onChange={setFilter} options={[
          { value: 'all', label: t('All'), count: count('all') }, { value: 'soon', label: t('Use soon'), count: count('soon') }, { value: 'expired', label: t('Expired'), count: count('expired') },
          { value: 'low', label: t('Low'), count: count('low') }, { value: 'finished', label: t('Finished'), count: count('finished') },
        ]} />
        <View className="flex-row gap-2">
          <Pick icon={LayoutGrid} label={category === 'all' ? t('Category') : categories.label(category)} active={category !== 'all'} onPress={() => setSheet('category')} />
          <Pick icon={MapPin} label={location === 'all' ? t('Place') : locations.label(location)} active={location !== 'all'} onPress={() => setSheet('location')} />
        </View>
      </View>
      {!downloaded ? <View className="px-5"><LoadingSkeleton count={6} height={88} /></View> : (
        <SectionList
          sections={sections} keyExtractor={(row) => row.map((i) => i.product._id).join()} stickySectionHeadersEnabled={false} refreshControl={refresh} keyboardShouldPersistTaps="handled"
          initialNumToRender={9} maxToRenderPerBatch={8} windowSize={9} removeClippedSubviews
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 104, flexGrow: 1 }}
          renderSectionHeader={({ section }) => (section.title ? <Text variant="subheading" className="pb-2.5 pt-3">{section.title}</Text> : null)}
          renderItem={({ item: row }) => (columns > 1 ? (
            <View className="mb-3 flex-row gap-3">{row.map((i) => <View key={i.product._id} style={{ width: tile }}><ProductCard item={i} width={tile} /></View>)}</View>
          ) : row.map((i) => (
            <Animated.View key={i.product._id} layout={listLayout} className="mb-2.5">
              {canEdit && i.total > 0 ? (
                <SwipeRow left={{ label: t('Use'), icon: Check, tone: 'good', onPress: () => void consume(i.product, Math.min(stepFor(i.product.unit), i.total)) }} right={{ label: t('Discard'), icon: Trash2, tone: 'bad', onPress: () => setDiscarding(i) }}>
                  <InventoryCard item={i} />
                </SwipeRow>
              ) : <InventoryCard item={i} />}
            </Animated.View>
          )))}
          ListEmptyComponent={filtered ? (
            <EmptyState illustration="list" title={t('Nothing matches')} message={t('Try another word or remove the filters.')} action={<SecondaryButton label={t('Show everything')} onPress={clear} />} />
          ) : (
            <EmptyState title={t('No products yet')} message={t('Scan a packet, or type in what you have.')} action={canEdit ? <View className="gap-2"><PrimaryButton label={t('Scan a product')} onPress={() => router.push('/scan')} /><TextButton label={t('Type it in')} onPress={() => router.push('/products/confirm?manual=1')} /></View> : undefined} />
          )}
          ListFooterComponent={canEdit && columns === 1 && !filtered && sections.length ? <Text variant="caption" tone="muted" className="py-3 text-center">{t('Swipe right to use, left to discard')}</Text> : undefined}
        />
      )}
      <OptionSheet open={sheet === 'category'} onClose={() => setSheet(null)} title={t('Category')} options={[everything, ...categories.options]} value={category} onSelect={setCategory} />
      <OptionSheet open={sheet === 'location'} onClose={() => setSheet(null)} title={t('Place')} options={[everything, ...locations.options]} value={location} onSelect={setLocation} />
      <OptionSheet open={sheet === 'view'} onClose={() => setSheet(null)} title={t('Sort by')} value={sort} onSelect={setSort}
        options={[{ value: 'expiry', label: t('Expires first') }, { value: 'name', label: t('Name') }, { value: 'quantity', label: t('Least left') }, { value: 'recent', label: t('Recently changed') }]}
        footer={<View className="gap-2"><Text variant="label">{t('Group by')}</Text><FilterChips inset={false} value={group} onChange={setGroup} options={[{ value: 'none', label: t('No groups') }, { value: 'category', label: t('Category') }, { value: 'location', label: t('Place') }]} /></View>} />
      {discarding?.next ? <DiscardSheet product={discarding.product} batch={discarding.batches[0]!} onClose={() => setDiscarding(null)} /> : null}
    </View>
  );
}

function Pick({ icon: Icon, label, active, onPress }: { icon: typeof CalendarX; label: string; active: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <View className="flex-1">
      <Press onPress={onPress} accessibilityLabel={label} accessibilityState={{ selected: active }} className={`min-h-[44px] flex-row items-center gap-2 rounded-field px-3.5 ${active ? 'bg-tint' : 'bg-surface'}`}>
        <Icon size={18} color={active ? c.accent : c.muted} /><Text variant="label" tone={active ? 'accent' : 'ink'} numberOfLines={1} className="flex-1">{label}</Text>
      </Press>
    </View>
  );
}
