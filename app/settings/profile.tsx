import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Avatar, PrimaryButton, Screen, SecondaryButton, TextField } from '@/components';
import { useT } from '@/i18n';
import { api } from '@/services/api';
import { refreshMe, useSession } from '@/stores/session';
import { syncNow } from '@/stores/sync';
import { attempt } from '@/utils/attempt';

export default function Profile() {
  const t = useT();
  const router = useRouter();
  const user = useSession((s) => s.user);
  const [name, setName] = useState(user?.name ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const ok = await attempt(async () => { await api('/users/me', { method: 'PATCH', body: { name: name.trim() } }); await refreshMe(); await syncNow(); }, t('Saved'));
    setBusy(false);
    if (ok) router.back();
  };
  return (
    <Screen title={t('Your profile')} footer={<PrimaryButton label={t('Save')} disabled={!name.trim() || name.trim() === user?.name} loading={busy} onPress={() => void save()} />}>
      <View className="items-center py-2"><Avatar name={name || (user?.name ?? '')} id={user?._id ?? ''} size={96} /></View>
      <TextField label={t('Your name')} value={name} onChangeText={setName} maxLength={60} autoCapitalize="words" />
      <TextField label={t('Email')} value={user?.email ?? ''} editable={false} hint={t('You log in with this address')} />
      <SecondaryButton label={t('Password and devices')} onPress={() => router.push('/settings/security')} />
    </Screen>
  );
}
