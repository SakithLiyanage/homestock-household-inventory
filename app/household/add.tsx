import { useLocalSearchParams, useRouter } from 'expo-router';
import { Screen } from '@/components';
import { HouseholdForms } from '@/features/household/HouseholdForms';
import { useT } from '@/i18n';

export default function AddHousehold() {
  const t = useT();
  const router = useRouter();
  const { code } = useLocalSearchParams<{ code?: string }>();
  return <Screen title={t('Another home')}><HouseholdForms initialCode={code} onDone={() => router.dismissTo('/')} /></Screen>;
}
