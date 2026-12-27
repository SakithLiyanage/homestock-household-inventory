import { useState } from 'react';
import { View } from 'react-native';
import { formatDay, rangeFor, type DateRange, type RangePreset } from '@shared/dates';
import { DatePicker, FilterChips, Text } from '@/components';
import { useT } from '@/i18n';

export type Range = RangePreset | 'custom';
export interface RangeState { preset: Range; custom: DateRange }
export const resolveRange = (s: RangeState, today: string): DateRange => (s.preset === 'custom' ? s.custom : rangeFor(s.preset, today));
export const useRange = (today: string, preset: Range = 'month') => useState<RangeState>(() => ({ preset, custom: rangeFor('month', today) }));

export function RangePicker({ state, onChange, today }: { state: RangeState; onChange: (s: RangeState) => void; today: string }) {
  const t = useT();
  const { custom, preset } = state;
  const setCustom = (change: Partial<DateRange>) => {
    const next = { ...custom, ...change };
    // Picking a start after the end moves the other side along instead of showing nothing.
    if (next.from > next.to) { if (change.from) next.to = next.from; else next.from = next.to; }
    onChange({ preset: 'custom', custom: next });
  };
  const range = resolveRange(state, today);
  return (
    <View className="gap-3">
      <FilterChips value={preset} onChange={(p) => onChange({ ...state, preset: p })} options={[
        { value: 'week', label: t('This week') }, { value: 'month', label: t('This month') }, { value: 'lastMonth', label: t('Last month') }, { value: 'threeMonths', label: t('Last 3 months') }, { value: 'year', label: t('This year') }, { value: 'custom', label: t('Choose dates') },
      ]} />
      {preset === 'custom' ? (
        <View className="flex-row gap-3">
          <View className="flex-1"><DatePicker dayOnly label={t('From')} value={{ value: custom.from, precision: 'day' }} onChange={(d) => { if (d) setCustom({ from: d.value }); }} today={today} max={today} /></View>
          <View className="flex-1"><DatePicker dayOnly label={t('To')} value={{ value: custom.to, precision: 'day' }} onChange={(d) => { if (d) setCustom({ to: d.value }); }} today={today} max={today} /></View>
        </View>
      ) : <Text variant="caption" tone="muted">{formatDay(range.from)} – {formatDay(range.to)}</Text>}
    </View>
  );
}
