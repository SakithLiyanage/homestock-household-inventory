import { CalendarDays, ScanLine } from 'lucide-react-native';
import { View } from 'react-native';
import { formatFlexible, type FlexibleDate } from '@shared/dates';
import { swapDayMonth, type DateCandidate } from '@shared/ocr/dates';
import { Press, Text } from '@/components';
import { useT } from '@/i18n';
import { useColors } from '@/theme/colors';

/** Lists every reading of the dates on a packet. Nothing is chosen for the user. */
export function DateChoices({ options, onChoose }: { options: DateCandidate[]; onChoose: (d: FlexibleDate) => void }) {
  const t = useT();
  const c = useColors();
  const rows = options.flatMap((o) => {
    const other = o.ambiguous ? swapDayMonth(o.date) : null;
    return other && other.value !== o.date.value ? [{ ...o }, { ...o, date: other }] : [o];
  }).filter((o, i, all) => all.findIndex((x) => x.date.value === o.date.value) === i).slice(0, 6);
  const reason = (o: DateCandidate) => (o.derived ? t('Worked out from the packet') : o.kind === 'expiry' ? t('Printed as expiry date') : t('Not labelled on the packet'));
  return (
    <View className="gap-2">
      {rows.map((o) => (
        <Press key={o.date.value} feedback onPress={() => onChoose(o.date)} accessibilityLabel={`${formatFlexible(o.date)}. ${reason(o)}`} className="min-h-[60px] flex-row items-center gap-3 rounded-field bg-surface px-4 py-2.5">
          {o.kind === 'expiry' ? <CalendarDays size={22} color={c.accent} /> : <ScanLine size={22} color={c.muted} />}
          <View className="flex-1"><Text variant="strong">{formatFlexible(o.date)}</Text><Text variant="caption" tone="muted">{reason(o)}  ·  “{o.raw.trim()}”</Text></View>
        </Press>
      ))}
    </View>
  );
}
