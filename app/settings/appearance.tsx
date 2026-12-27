import { FieldFrame, FilterChips, Screen, Text } from '@/components';
import { LanguageChips } from '@/features/household/HouseholdForms';
import { useT } from '@/i18n';
import { changeSettings, useSettings } from '@/stores/settings';

export default function Appearance() {
  const t = useT();
  const theme = useSettings((s) => s.theme);
  return (
    <Screen title={t('Language and appearance')}>
      <FieldFrame label={t('Language')}><LanguageChips /></FieldFrame>
      <FieldFrame label={t('Colours')}><FilterChips inset={false} value={theme} onChange={(v) => changeSettings({ theme: v })} options={[{ value: 'system', label: t('Same as phone') }, { value: 'light', label: t('Light') }, { value: 'dark', label: t('Dark') }]} /></FieldFrame>
      <Text tone="muted">{t('Gedara follows the text size and the “reduce motion” setting of your phone.')}</Text>
    </Screen>
  );
}
