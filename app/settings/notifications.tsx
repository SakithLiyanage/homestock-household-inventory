import { useState } from 'react';
import { View } from 'react-native';
import type { NotificationPreferences } from '@shared/types';
import { FieldFrame, OptionField, Press, Screen, Section, Surface, Text, ToggleRow } from '@/components';
import { ReminderPrompt } from '@/features/notifications/ReminderPrompt';
import { useT } from '@/i18n';
import { savePreferences, useSession } from '@/stores/session';
import { attempt } from '@/utils/attempt';

const DAYS = [0, 1, 2, 3, 5, 7, 14, 30];
const TIMES = Array.from({ length: 33 }, (_, i) => `${String(6 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

export default function NotificationSettings() {
  const t = useT();
  const saved = useSession((s) => s.preferences);
  const [p, setP] = useState(saved);
  const change = async (part: Partial<NotificationPreferences>) => {
    const next = { ...p, ...part };
    setP(next);
    if (!(await attempt(() => savePreferences(next)))) setP(p);
  };
  const toggleDay = (d: number) => void change({ expiryDays: p.expiryDays.includes(d) ? p.expiryDays.filter((x) => x !== d) : [...p.expiryDays, d].sort((a, b) => a - b) });
  const label = (d: number) => (d === 0 ? t('Same day') : d === 1 ? t('1 day before') : t('{n} days before', { n: d }));
  return (
    <Screen title={t('Notifications')}>
      <ReminderPrompt always />
      <Surface><ToggleRow first title={t('Expiry reminders')} subtitle={t('For food, and a week before a warranty ends. They also come without internet.')} value={p.enabled} onChange={(enabled) => void change({ enabled })} /></Surface>
      {p.enabled ? (
        <>
          <FieldFrame label={t('Remind me')} hint={p.expiryDays.length ? undefined : t('Choose at least one day to get reminders')}>
            <View className="flex-row flex-wrap gap-2">
              {DAYS.map((d) => { const on = p.expiryDays.includes(d); return <Press key={d} feedback disabled={!on && p.expiryDays.length >= 8} onPress={() => toggleDay(d)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label(d)} className={`min-h-[44px] justify-center rounded-full px-4 ${on ? 'bg-primary' : 'bg-surface'}`}><Text variant="label" tone={on ? 'onPrimary' : 'ink'}>{label(d)}</Text></Press>; })}
            </View>
          </FieldFrame>
          <OptionField label={t('At what time?')} options={(TIMES.includes(p.reminderTime) ? TIMES : [p.reminderTime, ...TIMES]).map((v) => ({ value: v, label: v }))} value={p.reminderTime} onChange={(reminderTime) => void change({ reminderTime })} />
        </>
      ) : null}
      <Section title={t('Also tell me when')}>
        <Surface>
          <ToggleRow first title={t('Something is running low')} value={p.lowStock} onChange={(lowStock) => void change({ lowStock })} />
          <ToggleRow title={t('The budget is almost used up')} value={p.budget} onChange={(budget) => void change({ budget })} />
          <ToggleRow title={t('Someone joins or leaves the home')} value={p.family} onChange={(family) => void change({ family })} />
        </Surface>
      </Section>
    </Screen>
  );
}
