import { View } from 'react-native';
import { Illustration, Screen, Text, TextButton } from '@/components';
import { HouseholdForms, LanguageChips } from '@/features/household/HouseholdForms';
import { useT } from '@/i18n';
import { logout, useSession } from '@/stores/session';

export default function Setup() {
  const t = useT();
  const name = useSession((s) => s.user?.name.split(' ')[0] ?? '');
  return (
    <Screen>
      <View className="items-center pt-4"><Illustration name="family" size={150} /></View>
      <View className="gap-1.5"><Text variant="title">{t('Hello {name}', { name })}</Text><Text tone="muted">{t('Set up your home. Everyone you invite sees the same things.')}</Text></View>
      <LanguageChips />
      <HouseholdForms />
      <TextButton label={t('Log out')} onPress={() => void logout()} />
    </Screen>
  );
}
