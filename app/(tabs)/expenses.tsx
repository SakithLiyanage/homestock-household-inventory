import { useRouter } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { spendingSummary } from '@shared/analytics';
import { addDays, diffDays, formatDay, formatMonth, inRange, monthOf } from '@shared/dates';
import { formatMoney } from '@shared/numbers';
import { AnimatedCounter, BarChart, BudgetCard, EmptyState, ExpenseCard, FilterChips, IconButton, LoadingSkeleton, PrimaryButton, Screen, SearchBar, Section, ShareBars, Surface, Text, TextButton } from '@/components';
import { RangePicker, resolveRange, useRange } from '@/features/expenses/RangePicker';
import { useBudget, useCategories, useHousehold, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { useData } from '@/stores/data';

export default function Expenses() {
  const t = useT();
  const router = useRouter();
  const today = useToday();
  const { currency, allowed } = useHousehold();
  const categories = useCategories();
  const all = useData((s) => s.view.expenses);
  const downloaded = useData((s) => s.downloaded);
  const budget = useBudget();
  const [range, setRange] = useRange(today);
  const [by, setBy] = useState<'category' | 'store'>('category');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(25);

  const dates = resolveRange(range, today);
  const { from, to } = dates;
  const list = useMemo(() => Object.values(all), [all]);
  const summary = useMemo(() => spendingSummary(list, { from, to }), [list, from, to]);
  const length = diffDays(from, to) + 1;
  // Compared with the same number of days directly before, up to today, so a half-finished month is not compared with a whole one.
  const compare = useMemo(() => {
    const until = to > today ? today : to;
    const days = diffDays(from, until) + 1;
    if (days <= 0) return null;
    const now = spendingSummary(list, { from, to: until }).total;
    const before = spendingSummary(list, { from: addDays(from, -length), to: addDays(from, -length + days - 1) }).total;
    return before > 0 ? now - before : null;
  }, [list, from, to, today, length]);
  const week = useMemo(() => spendingSummary(list, { from: addDays(today, -6), to: today }).total, [list, today]);

  const q = query.trim().toLowerCase();
  const history = useMemo(() => list.filter((e) => inRange(e.date, { from, to }) && (!q || e.store.toLowerCase().includes(q) || e.items.some((i) => i.name.toLowerCase().includes(q))))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)), [list, from, to, q]);

  const money = (v: number) => formatMoney(v, currency);
  const { unit, points } = summary.trend;
  const step = unit === 'day' ? (points.length > 14 ? 7 : points.length > 7 ? 2 : 1) : points.length > 9 ? 3 : 1;
  const bars = points.map((p, i) => ({
    key: p.key, value: p.total,
    tick: i % step ? '' : unit === 'month' ? formatMonth(p.key, { year: false }) : unit === 'week' ? formatDay(p.key, { year: false }) : String(Number(p.key.slice(8))),
    name: unit === 'month' ? formatMonth(p.key) : unit === 'week' ? t('Week of {date}', { date: formatDay(p.key, { year: false }) }) : formatDay(p.key, { year: false }),
  }));
  const rows = (by === 'category' ? summary.byCategory : summary.byStore).map((s) => ({ key: s.key || '-', label: by === 'category' ? categories.label(s.key) : s.key || t('No shop'), value: s.total, share: s.share }));
  const thisMonth = range.preset === 'month' && monthOf(from) === budget.month;

  return (
    <Screen tabs refresh title={t('Expenses')} back={false} actions={allowed('expenses') ? <IconButton icon={Plus} label={t('Add expense')} active onPress={() => router.push('/expenses/new')} /> : undefined}>
      <RangePicker state={range} onChange={(s) => { setRange(s); setLimit(25); }} today={today} />
      {!downloaded ? <LoadingSkeleton count={3} height={140} /> : !list.length ? (
        <EmptyState illustration="wallet" title={t('No expenses yet')} message={t('Photograph a bill, or type in what you spent.')} action={allowed('expenses') ? <PrimaryButton label={t('Add expense')} onPress={() => router.push('/expenses/new')} /> : undefined} />
      ) : (
        <>
          <View className="gap-1">
            <AnimatedCounter value={summary.total} currency={currency} className="font-bold text-4xl" />
            <Text tone="muted">{t('{n} purchases', { n: summary.count })}{compare !== null && compare !== 0 ? `  ·  ${compare > 0 ? t('{amount} more than the period before', { amount: money(compare) }) : t('{amount} less than the period before', { amount: money(-compare) })}` : ''}</Text>
            {thisMonth ? <Text tone="muted">{t('Last 7 days: {amount}', { amount: money(week) })}</Text> : null}
          </View>
          {thisMonth ? <BudgetCard spent={budget.spent} limit={budget.limit} ratio={budget.ratio} level={budget.level} currency={currency} onPress={allowed('budget') ? () => router.push('/expenses/budget') : undefined} /> : null}
          <Section title={unit === 'day' ? t('Spent each day') : unit === 'week' ? t('Spent each week') : t('Spent each month')}>
            <Surface className="p-4"><BarChart key={`${from}${to}`} points={bars} format={money} title={t('Spending over time')} /></Surface>
          </Section>
          {rows.length ? (
            <Section title={t('Where it went')}>
              <FilterChips value={by} onChange={setBy} options={[{ value: 'category', label: t('By category') }, { value: 'store', label: t('By shop') }]} />
              <Surface className="p-4"><ShareBars rows={rows} format={money} /></Surface>
            </Section>
          ) : null}
          <Section title={t('Purchases')}>
            <SearchBar value={query} onChange={setQuery} placeholder={t('Search shop or product')} />
            {history.length ? <Surface>{history.slice(0, limit).map((e, i) => <ExpenseCard key={e._id} expense={e} currency={currency} first={i === 0} />)}</Surface> : <Text tone="muted" className="py-4 text-center">{t('No purchases found in this period.')}</Text>}
            {history.length > limit ? <TextButton label={t('Show more')} onPress={() => setLimit(limit + 25)} /> : null}
          </Section>
        </>
      )}
    </Screen>
  );
}
