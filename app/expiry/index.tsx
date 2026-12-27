import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check, Trash2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { effectiveDay, formatDay, monthOf } from '@shared/dates';
import type { ExpiryBucket } from '@shared/inventory';
import { formatQty } from '@shared/numbers';
import type { Batch, Product } from '@shared/types';
import { enterFade, listLayout } from '@/animations/presets';
import { Calendar, EmptyState, ExpiryCard, FilterChips, LoadingSkeleton, PrimaryButton, Screen, Section, Surface, SwipeRow, Text } from '@/components';
import { ConsumeSheet, DiscardSheet } from '@/features/inventory/StockSheets';
import { ReminderPrompt } from '@/features/notifications/ReminderPrompt';
import { useExpiring, useHousehold, useToday, type ExpiringBatch } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { useData } from '@/stores/data';

type View_ = 'list' | 'calendar';
type Priority = 'all' | 'urgent' | 'week' | 'month';
const GROUPS: { bucket: ExpiryBucket; title: string }[] = [
  { bucket: 'expired', title: 'Expired' }, { bucket: 'today', title: 'Today' }, { bucket: 'soon', title: 'In 1 to 3 days' }, { bucket: 'week', title: 'In 4 to 7 days' }, { bucket: 'month', title: 'In 8 to 30 days' }, { bucket: 'later', title: 'Later' },
];
const SHOW: Record<Priority, ExpiryBucket[]> = {
  all: ['expired', 'today', 'soon', 'week', 'month'], urgent: ['expired', 'today', 'soon'], week: ['today', 'soon', 'week'], month: ['today', 'soon', 'week', 'month'],
};

export default function ExpiryCenter() {
  const params = useLocalSearchParams<{ view?: string }>();
  const t = useT();
  const router = useRouter();
  const today = useToday();
  const items = useExpiring();
  const downloaded = useData((s) => s.downloaded);
  const { allowed } = useHousehold();
  const [view, setView] = useState<View_>(params.view === 'calendar' ? 'calendar' : 'list');
  const [priority, setPriority] = useState<Priority>('all');
  const [month, setMonth] = useState(monthOf(today));
  const [day, setDay] = useState(today);
  const [sheet, setSheet] = useState<{ kind: 'use' | 'discard'; product: Product; batch: Batch } | null>(null);
  const canEdit = allowed('inventory');

  const byDay = useMemo(() => {
    const map = new Map<string, ExpiringBatch[]>();
    for (const i of items) { const d = effectiveDay(i.batch.expiry!); map.set(d, [...(map.get(d) ?? []), i]); }
    return map;
  }, [items]);
  const count = (p: Priority) => items.filter((i) => SHOW[p].includes(i.bucket)).length;

  const row = (item: ExpiringBatch) => {
    const { product, batch } = item;
    const card = <ExpiryCard item={item} onUse={canEdit && item.days >= 0 ? () => setSheet({ kind: 'use', product, batch }) : undefined} />;
    return (
      <Animated.View key={batch._id} layout={listLayout} entering={enterFade}>
        {canEdit ? (
          <SwipeRow left={{ label: t('Use'), icon: Check, tone: 'good', onPress: () => setSheet({ kind: 'use', product, batch }) }} right={{ label: t('Discard'), icon: Trash2, tone: 'bad', onPress: () => setSheet({ kind: 'discard', product, batch }) }}>{card}</SwipeRow>
        ) : card}
      </Animated.View>
    );
  };

  const groups = GROUPS.filter((g) => SHOW[priority].includes(g.bucket)).map((g) => ({ ...g, items: items.filter((i) => i.bucket === g.bucket) })).filter((g) => g.items.length);
  const next = items.find((i) => i.days >= 0);
  // Several packets of one product: say which to open first.
  const twin = next && items.find((i) => i.product._id === next.product._id && i.batch._id !== next.batch._id && i.days > next.days);

  return (
    <Screen title={t('Expiry dates')} refresh>
      <FilterChips value={view} onChange={setView} options={[{ value: 'list', label: t('List') }, { value: 'calendar', label: t('Calendar') }]} />
      <ReminderPrompt />
      {!downloaded ? <LoadingSkeleton count={5} height={84} /> : view === 'calendar' ? (
        <>
          <Surface className="p-3">
            <Calendar month={month} onMonth={setMonth} today={today} selected={day} onSelect={setDay}
              renderDay={(d) => { const n = byDay.get(d)?.length ?? 0; return n ? <View className={`absolute bottom-1 h-1.5 rounded-full ${d < today ? 'bg-danger' : 'bg-warn'}`} style={{ width: Math.min(6 + (n - 1) * 5, 22) }} accessible accessibilityLabel={t('{n} products', { n })} /> : null; }} />
          </Surface>
          <Section title={formatDay(day)}>
            {byDay.get(day)?.map(row) ?? <Text tone="muted">{t('Nothing expires on this day.')}</Text>}
          </Section>
        </>
      ) : (
        <>
          <FilterChips value={priority} onChange={setPriority} options={[
            { value: 'all', label: t('All'), count: count('all') }, { value: 'urgent', label: t('Urgent'), count: count('urgent') }, { value: 'week', label: t('Next 7 days'), count: count('week') }, { value: 'month', label: t('Next 30 days'), count: count('month') },
          ]} />
          {next && twin ? (
            <View className="gap-1 rounded-card bg-tint p-4">
              <Text variant="strong">{t('Open the older {name} first', { name: next.product.name })}</Text>
              <Text>{t('Use the packet with {amount} before {date}.', { amount: formatQty(next.batch.quantity, t(next.product.unit)), date: formatDay(effectiveDay(next.batch.expiry!)) })}</Text>
            </View>
          ) : null}
          {groups.map((g) => <Section key={g.bucket} title={t(g.title)}>{g.items.map(row)}</Section>)}
          {!groups.length ? (items.length ? <EmptyState illustration="leaf" title={t('All good')} message={t('Nothing to use up in this period.')} /> : (
            <EmptyState illustration="calendar" title={t('No expiry dates yet')} message={t('Scan the date on a packet and it appears here.')} action={canEdit ? <PrimaryButton label={t('Scan a product')} onPress={() => router.push('/scan')} /> : undefined} />
          )) : null}
        </>
      )}
      {sheet?.kind === 'use' ? <ConsumeSheet product={sheet.product} batch={sheet.batch} available={sheet.batch.quantity} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'discard' ? <DiscardSheet product={sheet.product} batch={sheet.batch} onClose={() => setSheet(null)} /> : null}
    </Screen>
  );
}
