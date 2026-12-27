import { useState } from 'react';
import { View } from 'react-native';
import { CURRENCIES, parseMoney } from '@shared/numbers';
import { FilterChips, MoneyField, OptionField, PrimaryButton, Text, TextField } from '@/components';
import { useT } from '@/i18n';
import type { Language } from '@/i18n/strings';
import { addHousehold, joinHousehold } from '@/stores/session';
import { changeSettings, useSettings } from '@/stores/settings';
import { attempt } from '@/utils/attempt';

export const LANGUAGES: { value: Language; label: string }[] = [{ value: 'en', label: 'English' }, { value: 'si', label: 'සිංහල' }, { value: 'ta', label: 'தமிழ்' }];

export function LanguageChips() {
  const language = useSettings((s) => s.language);
  return <FilterChips inset={false} options={LANGUAGES} value={language} onChange={(v) => changeSettings({ language: v })} />;
}

/** Create a household, or join one with a code. Used after registration and when adding another home. */
export function HouseholdForms({ initialCode, onDone }: { initialCode?: string; onDone?: () => void }) {
  const t = useT();
  const [mode, setMode] = useState<'create' | 'join'>(initialCode ? 'join' : 'create');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [currency, setCurrency] = useState('LKR');
  const [budget, setBudget] = useState('');
  const [code, setCode] = useState(initialCode ?? '');
  const [errors, setErrors] = useState<{ name?: string; budget?: string; code?: string }>({});
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const amount = budget.trim() ? parseMoney(budget) : null;
    const found = mode === 'create'
      ? { name: name.trim() ? undefined : t('Enter a name'), budget: budget.trim() && amount === null ? t('Enter an amount like 45000') : undefined }
      : { code: code.replace(/[^A-Za-z0-9]/g, '').length === 8 ? undefined : t('The code has 8 letters and numbers') };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    setBusy(true);
    const ok = await attempt(() => (mode === 'create' ? addHousehold({ name: name.trim(), location: location.trim(), currency, monthlyBudget: amount }) : joinHousehold(code)), undefined, mode === 'join' ? (message) => setErrors({ code: message }) : undefined);
    setBusy(false);
    if (ok) onDone?.();
  };

  return (
    <View className="gap-6">
      <FilterChips inset={false} value={mode} onChange={setMode} options={[{ value: 'create', label: t('Start a new home') }, { value: 'join', label: t('Join my family') }]} />
      {mode === 'create' ? (
        <View className="gap-4">
          <TextField label={t('Name of your home')} value={name} onChangeText={setName} placeholder={t('Perera family')} maxLength={80} error={errors.name} autoCapitalize="words" />
          <TextField label={t('Town or address')} optional value={location} onChangeText={setLocation} maxLength={120} />
          <OptionField label={t('Currency')} options={CURRENCIES.map((c) => ({ value: c, label: c }))} value={currency} onChange={setCurrency} />
          <MoneyField label={t('Monthly budget')} optional currency={currency} value={budget} onChangeText={setBudget} error={errors.budget} hint={t('You can change this at any time')} />
        </View>
      ) : (
        <View className="gap-4">
          <TextField label={t('Invitation code')} value={code} onChangeText={(v) => setCode(v.toUpperCase())} placeholder="ABCD-EFGH" autoCapitalize="characters" autoCorrect={false} maxLength={12} error={errors.code} />
          <Text tone="muted">{t('Ask someone in your family to open More, then Family, then Invite.')}</Text>
        </View>
      )}
      <PrimaryButton label={mode === 'create' ? t('Create home') : t('Join home')} onPress={submit} loading={busy} />
    </View>
  );
}
