import { useLocalSearchParams, useRouter } from 'expo-router';
import { PackagePlus, Pencil } from 'lucide-react-native';
import { formatDay } from '@shared/dates';
import { notInStock } from '@shared/inventory';
import { formatMoney, formatQty } from '@shared/numbers';
import { DangerButton, EmptyState, IconButton, ListRow, Screen, SecondaryButton, Section, Surface, Text, ZoomableImage } from '@/components';
import { useCategories, useHousehold } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { confirm } from '@/stores/ui';
import { attempt } from '@/utils/attempt';
import { PAYMENT_LABEL } from './new';

export default function ExpenseDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const router = useRouter();
  const { currency, allowed, nameOf } = useHousehold();
  const categories = useCategories();
  const products = useData((s) => s.view.products);
  const batches = useData((s) => s.view.inventoryBatches);
  const expense = useData((s) => s.view.expenses[id ?? '']);
  if (!expense) return <Screen title={t('Expense')}><EmptyState illustration="wallet" title={t('This expense is gone')} message={t('Someone in your family may have deleted it.')} /></Screen>;
  const money = (v: number) => formatMoney(v, currency);
  // A single amount such as the electricity bill has nothing to put away.
  const canStock = allowed('inventory') && (expense.items.length > 1 || !!expense.receiptUrl) && notInStock(expense, Object.values(batches)).length > 0;
  const remove = async () => {
    if (!(await confirm({ title: t('Delete this expense?'), message: t('{amount} is taken out of your spending. Products in the inventory stay.', { amount: money(expense.total) }), confirm: t('Delete'), danger: true }))) return;
    if (await attempt(() => dispatch('expense.delete', { expenseId: expense._id }), t('Deleted'))) router.back();
  };
  return (
    <Screen title={expense.store || t('Expense')} subtitle={formatDay(expense.date)} actions={allowed('expenses') ? <IconButton icon={Pencil} label={t('Edit expense')} onPress={() => router.push(`/expenses/new?id=${expense._id}`)} /> : undefined}>
      <Text variant="display">{money(expense.total)}</Text>
      <Section title={t('Items')}>
        <Surface>
          {expense.items.map((i, n) => (
            <ListRow key={i._id} first={n === 0} title={i.name} subtitle={`${formatQty(i.quantity)} × ${money(i.unitPrice)}${i.discount ? `  −${money(i.discount)}` : ''}  ·  ${categories.label(i.categoryId)}`} right={<Text variant="strong">{money(i.total)}</Text>}
              onPress={i.productId && products[i.productId] ? () => router.push(`/products/${i.productId}`) : undefined} />
          ))}
          {expense.discount ? <ListRow title={t('Discount')} right={<Text variant="strong">−{money(expense.discount)}</Text>} /> : null}
        </Surface>
        {canStock ? <SecondaryButton icon={PackagePlus} label={t('Put these in the inventory')} onPress={() => router.push(`/expenses/stock?id=${expense._id}`)} /> : null}
      </Section>
      <Surface>
        <ListRow first title={t(PAYMENT_LABEL[expense.paymentMethod])} subtitle={t('Paid with')} />
        <ListRow title={nameOf(expense.createdBy) ?? t('You')} subtitle={t('Added by')} />
        {expense.notes ? <ListRow title={expense.notes} subtitle={t('Notes')} /> : null}
      </Surface>
      {expense.receiptUrl ? (
        <Section title={t('Bill')}>
          <ZoomableImage url={expense.receiptUrl} height={260} label={t('Show the bill larger')} />
        </Section>
      ) : null}
      {allowed('expenses') ? <DangerButton label={t('Delete expense')} onPress={() => void remove()} /> : null}
    </Screen>
  );
}
