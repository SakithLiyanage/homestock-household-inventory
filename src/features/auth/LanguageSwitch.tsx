import { TextButton } from '@/components';
import { changeSettings, useSettings } from '@/stores/settings';

/** One tap before logging in. Each language is named in its own script, so it can be found without reading the other. */
export function LanguageSwitch() {
  const sinhala = useSettings((s) => s.language === 'si');
  return <TextButton compact label={sinhala ? 'English' : 'සිංහල'} onPress={() => changeSettings({ language: sinhala ? 'en' : 'si' })} />;
}
