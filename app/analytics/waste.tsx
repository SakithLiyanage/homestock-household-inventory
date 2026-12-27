import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { wasteSummary } from '@shared/analytics';
import { formatMonth } from '@shared/dates';
import { formatMoney, formatQty } from '@shared/numbers';
import { AnimatedCounter, BarChart, EmptyState, ListRow, LoadingSkeleton, ProgressIndicator, Screen, Section, ShareBars, Surface, Text } from '@/components';
import { RangePicker, resolveRange, useRange } from '@/features/expenses/RangePicker';
import { REASON_LABEL } from '@/features/inventory/StockSheets';
import { useHousehold, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { useData } from '@/stores/data';

export default function WasteAnalytics() {
  const t = useT();
  const router = useRouter();
  const today = useToday();
  const { currency } = useHousehold();
  const waste = useData((s) => s.view.wasteRecords);
  const consumption = useData((s) => s.view.consumptionRecords);
  const products = useData((s) => s.view.products);
  const downloaded = useData((s) => s.downloaded);
  const [range, setRange] = useRange(today, 'threeMonths');
  const { from, to } = resolveRange(range, today);
  const s = useMemo(() => wasteSummary(Object.values(waste), Object.values(consumption), Object.values(products), { from, to }), [waste, consumption, products, from, to]);
  const money = (v: number) => formatMoney(v, currency);
  const reasons = s.byReason.map((r) => ({ key: r.reason, label: t(REASON_LABEL[r.reason]), value: r.count, share: s.count ? r.count / s.count : 0 }));
  const dated = s.consumedBeforeExpiry + s.consumedAfterExpiry + s.count;

  return (
    <Screen title={t('Waste')} refresh>
      <RangePicker state={range} onChange={setRange} today={today} />
      {!downloaded ? <LoadingSkeleton count={3} height={130} /> : !s.count && !s.consumedBeforeExpiry ? (
        <EmptyState illustration="leaf" title={t('Nothing thrown away')} message={t('When you discard something, we show here what it cost and why, so it happens less often.')} />
      ) : (
        <>
          <View className="gap-1">
            <Text variant="label" tone="muted">{t('Value of what was thrown away')}</Text>
            <AnimatedCounter value={s.value} currency={currency} className="font-bold text-4xl" />
            <Text tone="muted">{t('Discarded {n} times', { n: s.count })}{s.unpriced ? `  ·  ${t('{n} without a price are not counted', { n: s.unpriced })}` : ''}</Text>
          </View>
          {s.usedInTimeRate !== null && dated ? (
            <Surface className="gap-2.5 p-4">
              <Text variant="strong">{t('{percent}% used before the expiry date', { percent: Math.round(s.usedInTimeRate * 100) })}</Text>
              <ProgressIndicator ratio={s.usedInTimeRate} label={t('Used in time')} />
            </Surface>
          ) : null}
          {s.estimatedSavings !== null ? (
            <View className="gap-1 rounded-card bg-tint p-4">
              <Text variant="strong">{s.estimatedSavings > 0 ? t('About {amount} less wasted than in the period before', { amount: money(s.estimatedSavings) }) : s.estimatedSavings < 0 ? t('About {amount} more wasted than in the period before', { amount: money(-s.estimatedSavings) }) : t('The same as in the period before')}</Text>
              <Text variant="caption" tone="muted">{t('An estimate from the prices you entered, not a guaranteed saving.')}</Text>
            </View>
          ) : null}
          {s.trend.length > 1 ? <Section title={t('Value each month')}><Surface className="p-4"><BarChart key={`${from}${to}`} title={t('Value each month')} format={money} points={s.trend.map((p, i) => ({ key: p.key, value: p.total, tick: s.trend.length > 9 && i % 3 ? '' : formatMonth(p.key, { year: false }), name: formatMonth(p.key) }))} /></Surface></Section> : null}
          {s.topProducts.length ? (
            <Section title={t('Wasted most')}>
              <Surface>{s.topProducts.slice(0, 6).map((p, i) => <ListRow key={p.productId} first={i === 0} title={p.name} subtitle={`${formatQty(p.quantity, t(p.unit))}  ·  ${t('{n} times', { n: p.count })}`} right={p.value ? <Text variant="strong">{money(p.value)}</Text> : undefined} onPress={products[p.productId] ? () => router.push(`/products/${p.productId}`) : undefined} />)}</Surface>
            </Section>
          ) : null}
          {reasons.length ? <Section title={t('Why')}><Surface className="p-4"><ShareBars rows={reasons} format={(v) => t('{n} times', { n: v })} /></Surface></Section> : null}
        </>
      )}
    </Screen>
  );
}
