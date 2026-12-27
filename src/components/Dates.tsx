import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { addDays, addMonths, daysInMonth, formatFlexible, formatMonth, monthOf, monthStart, weekday, type FlexibleDate } from '@shared/dates';
import { useT } from '@/i18n';
import { useColors } from '@/theme/colors';
import { BottomSheet } from './BottomSheet';
import { IconButton, PrimaryButton, TextButton } from './Button';
import { FieldFrame } from './Field';
import { FilterChips } from './Inputs';
import { Press } from './Press';
import { Text } from './Text';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Month calendar used both for picking dates and for the expiry overview. */
export function Calendar({ month, onMonth, selected, onSelect, today, min, max, renderDay }: {
  month: string; onMonth: (m: string) => void; selected?: string | null; onSelect: (day: string) => void; today: string; min?: string; max?: string; renderDay?: (day: string) => ReactNode;
}) {
  const t = useT();
  const first = `${month}-01`;
  const [y = 0, m = 1] = month.split('-').map(Number);
  const cells = useMemo(() => [...Array<null>(weekday(first)).fill(null), ...Array.from({ length: daysInMonth(y, m) }, (_, i) => addDays(first, i))], [first, m, y]);
  while (cells.length % 7) cells.push(null);
  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between">
        <IconButton icon={ChevronLeft} label={t('Previous month')} onPress={() => onMonth(monthOf(addMonths(first, -1)))} />
        <Text variant="subheading">{formatMonth(month)}</Text>
        <IconButton icon={ChevronRight} label={t('Next month')} onPress={() => onMonth(monthOf(addMonths(first, 1)))} />
      </View>
      <View className="flex-row">{WEEK.map((d) => <Text key={d} variant="caption" tone="muted" maxFontSizeMultiplier={1.2} className="flex-1 text-center">{t(d)}</Text>)}</View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} className="flex-row">
          {cells.slice(r * 7, r * 7 + 7).map((day, i) => {
            if (!day) return <View key={i} className="h-12 flex-1" />;
            const on = day === selected;
            const off = (!!min && day < min) || (!!max && day > max);
            return (
              <View key={i} className="flex-1">
                <Press disabled={off} onPress={() => onSelect(day)} accessibilityLabel={formatFlexible({ value: day, precision: 'day' })} accessibilityState={{ selected: on, disabled: off }} hitSlop={0}
                  className={`h-12 items-center justify-center rounded-xl ${on ? 'bg-primary' : day === today ? 'bg-tint' : ''}`}>
                  <Text variant={on || day === today ? 'strong' : 'body'} tone={on ? 'onPrimary' : 'ink'} maxFontSizeMultiplier={1.2}>{Number(day.slice(8))}</Text>
                  {renderDay?.(day)}
                </Press>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function MonthGrid({ value, onSelect }: { value: string; onSelect: (m: string) => void }) {
  const t = useT();
  const [year, setYear] = useState(Number(value.slice(0, 4)));
  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between">
        <IconButton icon={ChevronLeft} label={t('Previous year')} onPress={() => setYear(year - 1)} />
        <Text variant="subheading">{year}</Text>
        <IconButton icon={ChevronRight} label={t('Next year')} onPress={() => setYear(year + 1)} />
      </View>
      {[0, 1, 2, 3].map((r) => (
        <View key={r} className="flex-row gap-2">
          {[1, 2, 3].map((i) => {
            const m = `${year}-${String(r * 3 + i).padStart(2, '0')}`;
            const on = m === value;
            return <View key={m} className="flex-1"><Press onPress={() => onSelect(m)} accessibilityLabel={formatMonth(m)} accessibilityState={{ selected: on }} className={`h-13 min-h-[52px] items-center justify-center rounded-field ${on ? 'bg-primary' : 'bg-surface'}`}><Text variant="strong" tone={on ? 'onPrimary' : 'ink'}>{formatMonth(m, { year: false })}</Text></Press></View>;
          })}
        </View>
      ))}
    </View>
  );
}

interface FlexibleProps {
  label: string; value: FlexibleDate | null; onChange: (d: FlexibleDate | null) => void; today: string; optional?: boolean; error?: string; hint?: ReactNode;
  /** Only real calendar days, e.g. for purchase dates. */
  dayOnly?: boolean; min?: string; max?: string; quick?: { label: string; days?: number; months?: number }[];
}

/** Date picker that can also keep "month and year only", exactly as printed on many packets. */
export function DatePicker({ label, value, onChange, today, optional, error, hint, dayOnly, min, max, quick }: FlexibleProps) {
  const t = useT();
  const c = useColors();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FlexibleDate>({ value: today, precision: 'day' });
  const [month, setMonth] = useState(monthOf(today));
  const start = () => {
    const from = value ?? { value: today, precision: 'day' as const };
    setDraft(from);
    setMonth(from.value.slice(0, 7));
    setOpen(true);
  };
  const setPrecision = (precision: 'day' | 'month') => {
    if (precision === draft.precision) return;
    setDraft(precision === 'month' ? { value: monthOf(draft.value), precision } : { value: monthStart(`${draft.value}-01`), precision });
    setMonth(draft.value.slice(0, 7));
  };
  return (
    <FieldFrame label={label} optional={optional} error={error} hint={hint}>
      <Press scale={0.99} onPress={start} accessibilityLabel={`${label}: ${value ? formatFlexible(value) : t('Not set')}`} className={`min-h-[54px] flex-row items-center gap-3 rounded-field border-[1.5px] bg-surface px-4 ${error ? 'border-danger' : 'border-line'}`}>
        <CalendarDays size={20} color={c.accent} />
        <Text tone={value ? 'ink' : 'muted'} className="flex-1">{value ? formatFlexible(value) : t('Choose a date')}</Text>
        {value?.precision === 'month' ? <Text variant="caption" tone="muted">{t('month only')}</Text> : null}
      </Press>
      <BottomSheet open={open} onClose={() => setOpen(false)} title={label}
        footer={(
          <View className="gap-1">
            <PrimaryButton label={t('Use {date}', { date: formatFlexible(draft) })} onPress={() => { onChange(draft); setOpen(false); }} />
            {optional && value ? <TextButton compact label={t('Remove date')} onPress={() => { onChange(null); setOpen(false); }} /> : null}
          </View>
        )}>
        {!dayOnly ? <FilterChips inset={false} value={draft.precision} onChange={setPrecision} options={[{ value: 'day', label: t('Day, month, year') }, { value: 'month', label: t('Month and year only') }]} /> : null}
        {draft.precision === 'month' ? <MonthGrid key={draft.value.slice(0, 4)} value={draft.value} onSelect={(m) => setDraft({ value: m, precision: 'month' })} /> : (
          <>
            {quick ? (
              <View className="flex-row flex-wrap gap-2">
                {quick.map((q) => {
                  const day = q.months ? addMonths(today, q.months) : addDays(today, q.days ?? 0);
                  return <Press key={q.label} onPress={() => { setDraft({ value: day, precision: 'day' }); setMonth(monthOf(day)); }} className="min-h-[44px] justify-center rounded-full bg-surface px-4" accessibilityLabel={q.label}><Text variant="label">{q.label}</Text></Press>;
                })}
              </View>
            ) : null}
            <Calendar month={month} onMonth={setMonth} selected={draft.value} onSelect={(day) => setDraft({ value: day, precision: 'day' })} today={today} min={min} max={max} />
          </>
        )}
      </BottomSheet>
    </FieldFrame>
  );
}
