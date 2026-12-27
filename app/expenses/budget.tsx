import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { addMonths, formatMonth, monthOf } from '@shared/dates';
import { budgetStatus } from '@shared/analytics';
import { formatMoney, moneyToInput, parseMoney } from '@shared/numbers';
import { BudgetCard, MoneyField, PrimaryButton, Screen, Section, Text, TextButton } from '@/components';
import { useBudget, useHousehold } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { attempt } from '@/utils/attempt';
import { newId } from '@/utils/ids';

export default function BudgetScreen() {
  const t = useT();
  const router = useRouter();
  const { currency, allowed } = useHousehold();
  const { month, limit } = useBudget();
  const budgets = useData((s) => s.view.budgets);
  const expenses = useData((s) => s.view.expenses);
  const [value, setValue] = useState(limit === null ? '' : moneyToInput(limit));
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const months = [1, 2, 3].map((n) => monthOf(addMonths(`${month}-01`, -n))).map((m) => ({ month: m, ...budgetStatus(Object.values(budgets), Object.values(expenses), m) }));
  const past = months.filter((m) => m.spent > 0);
  const average = past.length ? Math.round(past.reduce((s, m) => s + m.spent, 0) / past.length) : null;

  const save = async (amount: number | null) => {
    if (amount === null || amount < 0) { setError(t('Enter an amount like 45000')); return; }
    setBusy(true);
    const ok = await attempt(() => dispatch('budget.set', { _id: newId(), month, amount }), amount ? t('Budget saved') : t('Budget removed'));
    setBusy(false);
    if (ok) router.back();
  };
  return (
    <Screen title={t('Monthly budget')} footer={allowed('budget') ? <PrimaryButton label={t('Save budget')} onPress={() => void save(parseMoney(value) || null)} loading={busy} /> : undefined}>
      <Text tone="muted">{t('Starts in {month} and stays the same every month until you change it.', { month: formatMonth(month) })}</Text>
      <MoneyField label={t('How much may the home spend in a month?')} currency={currency} value={value} onChangeText={(v) => { setValue(v); setError(undefined); }} error={error} editable={allowed('budget')} />
      {average !== null ? <Text tone="muted">{t('You spent about {amount} a month recently.', { amount: formatMoney(average, currency, { decimals: 'never' }) })}</Text> : null}
      {limit !== null && allowed('budget') ? <TextButton label={t('Remove budget')} onPress={() => void save(0)} /> : null}
      {past.length ? <Section title={t('Earlier months')}>{past.map((m) => <View key={m.month} className="gap-1.5"><Text variant="label">{formatMonth(m.month)}: {formatMoney(m.spent, currency, { decimals: 'never' })}</Text><BudgetCard spent={m.spent} limit={m.limit} ratio={m.ratio} level={m.level} currency={currency} /></View>)}</Section> : null}
    </Screen>
  );
}
