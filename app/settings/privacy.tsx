import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { View } from 'react-native';
import { BottomSheet, DangerButton, PrimaryButton, Screen, Section, Text, TextField } from '@/components';
import { useT } from '@/i18n';
import { api } from '@/services/api';
import { logout } from '@/stores/session';
import { attempt } from '@/utils/attempt';

export default function Privacy() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const [wrong, setWrong] = useState<string>();

  const exportData = async () => {
    setBusy(true);
    await attempt(async () => {
      const data = await api<object>('/users/me/export');
      const file = new File(Paths.cache, 'homestock-export.json');
      if (file.exists) file.delete();
      file.create();
      file.write(JSON.stringify(data, null, 2));
      await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: t('Save your data') });
    });
    setBusy(false);
  };
  const remove = async () => {
    setBusy(true);
    const ok = await attempt(() => api('/users/me', { method: 'DELETE', body: { password } }), t('Your account was deleted'), setWrong);
    setBusy(false);
    if (ok) { setDeleting(false); await logout({ remote: false }); }
  };
  return (
    <Screen title={t('Your data')}>
      <Section title={t('What we keep')}>
        <View className="gap-2">
          <Text>{t('Your name and email, and what your family enters: products, expenses, lists and photos you save.')}</Text>
          <Text>{t('Only members of your home can see it. Text on packets and bills is read on this phone.')}</Text>
          <Text>{t('When you scan a barcode, only the number is sent to Open Food Facts to find the name.')}</Text>
        </View>
      </Section>
      <Section title={t('Take a copy')}>
        <Text tone="muted">{t('One file with everything in your homes. Keep it somewhere safe.')}</Text>
        <PrimaryButton label={t('Export my data')} loading={busy && !deleting} onPress={() => void exportData()} />
      </Section>
      <Section title={t('Delete account')}>
        <Text tone="muted">{t('Your account is removed. Homes where you are the only member are deleted with everything in them.')}</Text>
        <DangerButton label={t('Delete my account')} onPress={() => { setPassword(''); setDeleting(true); }} />
      </Section>
      <BottomSheet open={deleting} onClose={() => setDeleting(false)} title={t('Delete your account?')} footer={<DangerButton label={t('Delete forever')} disabled={!password} loading={busy} onPress={() => void remove()} />}>
        <Text>{t('This cannot be undone. If you own a home with other members, one of them becomes the owner.')}</Text>
        <TextField label={t('Your password')} value={password} error={wrong} onChangeText={(v) => { setPassword(v); setWrong(undefined); }} secureTextEntry autoCapitalize="none" />
      </BottomSheet>
    </Screen>
  );
}
