import { useEffect, useState } from 'react';
import { AppState, Linking, View } from 'react-native';
import { ButtonPair, PrimaryButton, SecondaryButton, Text } from '@/components';
import { useExpiring, useHousehold } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { reminderPermission, requestReminders, scheduleReminders } from '@/services/reminders';
import { useData } from '@/stores/data';
import { useSession } from '@/stores/session';
import { toast } from '@/stores/ui';

/** Asks only once there is something to be reminded about, and explains why. */
export function ReminderPrompt({ always = false }: { always?: boolean }) {
  const t = useT();
  const { timezone } = useHousehold();
  const dated = useExpiring().length > 0;
  const [state, setState] = useState<'granted' | 'ask' | 'blocked' | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const check = () => { reminderPermission().then(setState, () => undefined); };
    check();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    return () => sub.remove();
  }, []);
  if (hidden || !state || state === 'granted' || (!always && (!dated || state === 'blocked'))) return null;
  const allow = async () => {
    if (state === 'blocked') { await Linking.openSettings(); return; }
    const ok = await requestReminders();
    setState(await reminderPermission());
    if (!ok) { toast(t('Reminders stay off. You can turn them on in Settings'), 'info'); return; }
    await scheduleReminders(useData.getState().view, useSession.getState().preferences, timezone);
    toast(t('Reminders are on'), 'success');
  };
  return (
    <View className="gap-3 rounded-card bg-tint p-5">
      <Text variant="subheading">{t('Get reminded before food expires')}</Text>
      <Text>{state === 'blocked' ? t('Notifications are blocked for HomeStock. Open the phone settings to allow them.') : t('One short message in the morning, only when something needs to be used. It works without internet.')}</Text>
      <ButtonPair>
        <PrimaryButton compact label={state === 'blocked' ? t('Open settings') : t('Turn on')} onPress={() => void allow()} />
        {always ? null : <SecondaryButton compact label={t('Not now')} onPress={() => setHidden(true)} />}
      </ButtonPair>
    </View>
  );
}
