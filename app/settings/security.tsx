import { zodResolver } from '@hookform/resolvers/zod';
import { Smartphone } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { View } from 'react-native';
import { z } from 'zod';
import { formatDay } from '@shared/dates';
import { zPassword } from '@shared/schemas';
import { ErrorState, ListRow, LoadingSkeleton, PrimaryButton, Screen, Section, Surface, Text } from '@/components';
import { PasswordField } from '@/features/auth/PasswordField';
import { useT } from '@/i18n';
import { api } from '@/services/api';
import { confirm } from '@/stores/ui';
import { attempt } from '@/utils/attempt';

interface Device { _id: string; deviceName: string; lastUsedAt: string; current: boolean }
const schema = z.object({ current: z.string().min(1, 'Enter your password'), next: zPassword });

export default function Security() {
  const t = useT();
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [failed, setFailed] = useState(false);
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { current: '', next: '' } });
  const load = useCallback(() => {
    api<{ sessions: Device[] }>('/users/me/sessions').then((r) => { setDevices(r.sessions); setFailed(false); }, () => setFailed(true));
  }, []);
  useEffect(load, [load]);
  const save = form.handleSubmit(async (v) => { if (await attempt(() => api('/users/me/password', { method: 'POST', body: v }), t('Password changed. Other devices are logged out'), (message) => form.setError('current', { message }))) { form.reset(); load(); } });
  const end = async (d: Device) => {
    if (await confirm({ title: t('Log out {name}?', { name: d.deviceName }), message: t('That device has to log in again.'), confirm: t('Log out'), danger: true })) if (await attempt(() => api(`/users/me/sessions/${d._id}`, { method: 'DELETE' }), t('Logged out'))) load();
  };
  return (
    <Screen title={t('Password and devices')}>
      <Section title={t('Change password')}>
        <View className="gap-4">
          <PasswordField control={form.control} name="current" label={t('Current password')} />
          <PasswordField control={form.control} name="next" label={t('New password')} isNew onSubmit={() => void save()} />
          <PrimaryButton label={t('Change password')} loading={form.formState.isSubmitting} onPress={() => void save()} />
        </View>
      </Section>
      <Section title={t('Where you are logged in')}>
        {devices ? <Surface>{devices.map((d, i) => <ListRow key={d._id} first={i === 0} icon={Smartphone} title={d.deviceName} subtitle={d.current ? t('This phone') : t('Last used {date}', { date: formatDay(d.lastUsedAt.slice(0, 10)) })} chevron={false} right={d.current ? undefined : <Text variant="strong" tone="danger">{t('Log out')}</Text>} onPress={d.current ? undefined : () => void end(d)} />)}</Surface>
          : failed ? <ErrorState onRetry={load} /> : <LoadingSkeleton count={2} height={60} />}
      </Section>
    </Screen>
  );
}
