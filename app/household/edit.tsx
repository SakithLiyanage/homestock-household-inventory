import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { CURRENCIES } from '@shared/numbers';
import { ListRow, OptionField, PrimaryButton, Screen, Surface, Text, TextField } from '@/components';
import { useHousehold } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { attempt } from '@/utils/attempt';

export default function EditHousehold() {
  const t = useT();
  const router = useRouter();
  const { allowed } = useHousehold();
  const [base] = useState(() => { const { view, householdId } = useData.getState(); const h = view.households[householdId ?? '']; return { name: h?.name ?? '', location: h?.location ?? '', currency: h?.currency ?? 'LKR', timezone: h?.timezone ?? 'Asia/Colombo' }; });
  const [d, setD] = useState(base);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const phoneZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const save = async () => {
    if (!d.name.trim()) { setError(t('Enter a name')); return; }
    const next = { ...d, name: d.name.trim(), location: d.location.trim() };
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter((k) => next[k] !== base[k]);
    if (!changed.length) { router.back(); return; }
    const pick = (o: typeof next) => Object.fromEntries(changed.map((k) => [k, o[k]]));
    setBusy(true);
    const ok = await attempt(() => dispatch('household.update', { changes: pick(next), base: pick(base) }), t('Saved'));
    setBusy(false);
    if (ok) router.back();
  };
  return (
    <Screen title={t('Your home')} footer={allowed('household') ? <PrimaryButton label={t('Save')} onPress={() => void save()} loading={busy} /> : undefined}>
      <View className="gap-4">
        <TextField label={t('Name of your home')} value={d.name} onChangeText={(name) => { setD({ ...d, name }); setError(undefined); }} maxLength={80} error={error} autoCapitalize="words" />
        <TextField label={t('Town or address')} optional value={d.location} onChangeText={(location) => setD({ ...d, location })} maxLength={120} />
        <OptionField label={t('Currency')} options={CURRENCIES.map((c) => ({ value: c, label: c }))} value={d.currency} onChange={(currency) => setD({ ...d, currency })} />
        {d.currency !== base.currency ? <Text variant="caption" tone="warn">{t('Amounts are not converted. Only the symbol changes.')}</Text> : null}
        <Surface>
          <ListRow first title={d.timezone} subtitle={t('Time zone. It decides when a new day starts')} chevron={false} right={phoneZone && phoneZone !== d.timezone ? <Text variant="strong" tone="accent">{t('Use this phone’s')}</Text> : undefined} onPress={phoneZone && phoneZone !== d.timezone ? () => setD({ ...d, timezone: phoneZone }) : undefined} />
        </Surface>
      </View>
    </Screen>
  );
}
