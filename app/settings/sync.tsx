import { CircleAlert, CloudCheck, CloudOff, CloudUpload } from 'lucide-react-native';
import { View } from 'react-native';
import type { CommandName } from '@shared/schemas';
import { formatDay, isValidDay } from '@shared/dates';
import { formatMoney } from '@shared/numbers';
import { ListRow, PrimaryButton, Screen, SecondaryButton, Section, Surface, Text, TextButton } from '@/components';
import { useHousehold } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { discardFailed, keepMine, retryFailed, useData, type OutboxEntry } from '@/stores/data';
import { syncNow, useSync } from '@/stores/sync';
import { useColors } from '@/theme/colors';
import { attempt } from '@/utils/attempt';

const TITLE: Record<CommandName, string> = {
  'inventory.add': 'Add stock', 'product.update': 'Edit product', 'product.delete': 'Delete product', 'batch.update': 'Edit packet', 'batch.adjust': 'Correct amount', 'batch.discard': 'Discard', 'batch.transfer': 'Move',
  'batch.delete': 'Delete packet', 'stock.consume': 'Use', 'stock.undo': 'Undo', 'expense.create': 'Add expense', 'expense.update': 'Edit expense', 'expense.delete': 'Delete expense', 'expense.stock': 'Put away shopping', 'budget.set': 'Set budget',
  'list.create': 'New list', 'list.rename': 'Rename list', 'list.delete': 'Delete list', 'list.checkout': 'Put away shopping', 'item.add': 'Add item', 'item.update': 'Edit item', 'item.setPurchased': 'Tick item', 'item.remove': 'Remove item',
  'category.create': 'New category', 'location.create': 'New place', 'category.rename': 'Rename category', 'category.delete': 'Delete category', 'location.rename': 'Rename place', 'location.delete': 'Delete place',
  'household.update': 'Edit home',
  'warranty.create': 'Add a warranty', 'warranty.update': 'Edit warranty', 'warranty.replace': 'Got a replacement', 'warranty.delete': 'Delete warranty',
};
const FIELD: Record<string, string> = { name: 'Name', brand: 'Brand', notes: 'Notes', expiry: 'Expiry date', purchasePrice: 'Price', store: 'Shop', unit: 'Unit', items: 'Items', date: 'Date', location: 'Town or address', currency: 'Currency',
  shop: 'Shop', price: 'Price', serial: 'Serial number', boughtOn: 'Bought on', endsOn: 'Last day of the warranty', billUrl: 'Bill or warranty card', imageUrl: 'Photo',
};

export default function SyncScreen() {
  const t = useT();
  const c = useColors();
  const { online, syncing, lastSyncedAt, problem } = useSync();
  const pending = useData((s) => s.pending);
  const failed = pending.filter((e) => e.status === 'failed');
  const waiting = pending.filter((e) => e.status !== 'failed');
  const Icon = failed.length ? CircleAlert : !online ? CloudOff : waiting.length ? CloudUpload : CloudCheck;
  const time = lastSyncedAt ? new Date(lastSyncedAt) : null;
  const headline = failed.length ? t('{n} changes need your attention', { n: failed.length }) : !online ? t('You are offline') : waiting.length ? t('{n} changes waiting', { n: waiting.length }) : t('Everything is up to date');
  return (
    <Screen title={t('Sync')}>
      <View className="items-center gap-2 rounded-card bg-surface px-6 py-8">
        <Icon size={44} color={failed.length ? c.dangerInk : online ? c.accent : c.warnInk} />
        <Text variant="heading" className="text-center">{headline}</Text>
        <Text tone="muted" className="text-center">{!online ? t('You can keep working. Changes are kept on this phone and sent when you are back online.') : problem ? t(problem) : time ? t('Last checked at {time}', { time: `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}` }) : ''}</Text>
      </View>
      <PrimaryButton label={t('Sync now')} loading={syncing} onPress={() => void syncNow()} />
      {failed.map((e) => <Failed key={e.opId} entry={e} />)}
      {waiting.length ? <Section title={t('Waiting to be sent')}><Surface>{waiting.map((e, i) => <ListRow key={e.opId} first={i === 0} title={t(TITLE[e.type])} subtitle={nameIn(e)} />)}</Surface></Section> : null}
    </Screen>
  );
}

const nameIn = (e: OutboxEntry): string | undefined => {
  const p = e.payload as { name?: string; product?: { name?: string }; productId?: string; warrantyId?: string; expenseId?: string; categoryId?: string; locationId?: string; changes?: { name?: string }; store?: string };
  const id = p.productId;
  const { view } = useData.getState();
  return p.product?.name ?? p.name ?? p.changes?.name ?? (id ? view.products[id]?.name : undefined) ?? (p.warrantyId ? view.warranties[p.warrantyId]?.name : undefined) ?? (e.type.startsWith('category.') ? view.categories[p.categoryId ?? '']?.name : undefined)
    ?? (e.type.startsWith('location.') ? view.storageLocations[p.locationId ?? '']?.name : undefined) ?? (p.store || view.expenses[p.expenseId ?? '']?.store || undefined);
};

/** Someone else changed the same thing, or it is no longer possible. The user decides; nothing is overwritten silently. */
function Failed({ entry }: { entry: OutboxEntry }) {
  const t = useT();
  const { currency } = useHousehold();
  const conflict = entry.error?.code === 'CONFLICT';
  const fields = (entry.error?.details?.['fields'] ?? []) as { field: string; mine?: unknown; theirs: unknown }[];
  const mine = (entry.payload['changes'] ?? {}) as Record<string, unknown>;
  const show = (field: string, v: unknown): string => {
    if (v === null || v === undefined || v === '') return t('empty');
    if (field.endsWith('Url')) return t('changed');
    if (typeof v === 'string' && isValidDay(v)) return formatDay(v);
    if (field === 'price' || field === 'purchasePrice' || field === 'discount') return formatMoney(Number(v), currency);
    if (typeof v === 'object') return 'value' in v ? String((v as { value: unknown }).value) : Array.isArray(v) ? t('{n} items', { n: v.length }) : t('changed');
    return String(v);
  };
  return (
    <Surface className="gap-3 p-4">
      <View className="gap-1">
        <Text variant="subheading">{t(TITLE[entry.type])}{nameIn(entry) ? `: ${nameIn(entry)}` : ''}</Text>
        <Text tone="muted">{fields.length ? t('Someone in your family changed the same thing.') : t(entry.error?.message ?? 'The change was not accepted')}</Text>
      </View>
      {fields.map((f) => (
        <View key={f.field} className="gap-1 rounded-field bg-bg p-3">
          <Text variant="label">{t(FIELD[f.field] ?? 'Details')}</Text>
          <Text>{t('Yours: {value}', { value: show(f.field, mine[f.field]) })}</Text>
          <Text>{t('Theirs: {value}', { value: show(f.field, f.theirs) })}</Text>
        </View>
      ))}
      {conflict && fields.length ? (
        <View className="gap-2">
          <PrimaryButton compact label={t('Keep mine')} onPress={() => void attempt(() => keepMine(entry), t('Your version is kept'))} />
          <SecondaryButton compact label={t('Use theirs')} onPress={() => void discardFailed(entry.opId)} />
        </View>
      ) : (
        <View className="gap-1">
          <PrimaryButton compact label={t('Try again')} onPress={() => void attempt(() => retryFailed(entry))} />
          <TextButton compact label={t('Drop this change')} onPress={() => void discardFailed(entry.opId)} />
        </View>
      )}
    </Surface>
  );
}
