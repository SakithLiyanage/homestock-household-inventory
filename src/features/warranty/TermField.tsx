import { View } from 'react-native';
import { formatDay } from '@shared/dates';
import { endOf, WARRANTY_TERMS, type Term } from '@shared/warranty';
import { DatePicker, FieldFrame, FilterChips, Text } from '@/components';
import { useT } from '@/i18n';

interface Props { label: string; term: Term; onChange: (t: Term) => void; from: string; keep?: string; today: string; error?: string }
/** People know "six months", not the end date, so they pick a length and the date is worked out and shown. */
export function TermField({ label, term, onChange, from, keep, today, error }: Props) {
  const t = useT();
  const end = endOf(term, from, keep);
  const length = (m: number) => (m < 12 ? t('{n} months', { n: m }) : m === 12 ? t('1 year') : t('{n} years', { n: m / 12 }));
  const options = [...(keep ? [{ value: 'keep', label: t('Same as before') }] : []), ...WARRANTY_TERMS.map((m) => ({ value: String(m), label: length(m) })), { value: 'other', label: t('Other date') }];
  return (
    <View className="gap-3">
      <FieldFrame label={label} error={error} hint={end ? <Text variant="label" tone={end < today ? 'warn' : 'accent'}>{end < today ? t('Ended {date}', { date: formatDay(end) }) : t('Covered until {date}', { date: formatDay(end) })}</Text> : undefined}>
        <FilterChips<string> inset={false} value={term.choice ?? ''} onChange={(choice) => onChange({ choice, other: term.other ?? end })} options={options} />
      </FieldFrame>
      {term.choice === 'other' ? <DatePicker dayOnly label={t('Last day of the warranty')} value={term.other ? { value: term.other, precision: 'day' } : null} onChange={(d) => onChange({ choice: 'other', other: d?.value ?? null })} today={today} min={from} /> : null}
    </View>
  );
}
