import { useRouter } from 'expo-router';
import { BadgeCheck, CircleAlert, Leaf, PackagePlus, ReceiptText, ScanLine, ShoppingCart, TrendingDown, type LucideIcon } from 'lucide-react-native';
import { useMemo } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { addDays, formatDay, formatMonth, weekday } from '@shared/dates';
import { formatMoney, formatQty } from '@shared/numbers';
import type { Activity } from '@shared/types';
import { sortWarranties, warrantyDaysLeft } from '@shared/warranty';
import { enterItem } from '@/animations/presets';
import { AnimatedCounter, Avatar, ExpiryCard, Press, ProgressIndicator, Section, stepFor, Surface, Text, TextButton } from '@/components';
import { addToShoppingList, consume } from '@/features/inventory/actions';
import { useBudget, useExpiring, useHousehold, useInventory, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { useData } from '@/stores/data';
import { useColors } from '@/theme/colors';

/** The one dark surface on the screen: this month's money, readable at arm's length. */
export function BudgetHero() {
  const t = useT();
  const router = useRouter();
  const { currency, allowed } = useHousehold();
  const { spent, limit, remaining, ratio, level } = useBudget();
  const money = (v: number) => formatMoney(v, currency);
  const note = limit === null ? t('No budget set for this month') : level === 'over' ? t('{amount} over budget', { amount: money(-(remaining ?? 0)) }) : t('{amount} left of {limit}', { amount: money(remaining ?? 0), limit: money(limit) });
  return (
    <Press scale={0.985} onPress={() => router.push(limit === null && allowed('budget') ? '/expenses/budget' : '/expenses')} accessibilityLabel={`${t('Spent this month')}: ${money(spent)}. ${note}`} className="gap-4 rounded-[26px] bg-forest p-6">
      <View className="gap-0.5">
        <Text variant="label" tone="none" className="text-leaf">{t('Spent this month')}</Text>
        <AnimatedCounter value={spent} currency={currency} className="font-bold text-4xl text-ivory" />
      </View>
      {limit !== null ? <ProgressIndicator ratio={ratio} label={t('Budget used')} track="bg-white/15" fill={level === 'over' ? 'bg-danger' : level === 'near' ? 'bg-warn' : 'bg-leaf'} height={12} /> : null}
      <View className="flex-row items-center gap-2">
        {level === 'over' ? <CircleAlert size={18} color="#F4A49F" /> : null}
        <Text variant="strong" tone="ivory" className="flex-1">{note}</Text>
        {limit === null && allowed('budget') ? <Text variant="strong" tone="none" className="text-leaf">{t('Set budget')}</Text> : null}
      </View>
    </Press>
  );
}

export function QuickActions() {
  const t = useT();
  const c = useColors();
  const router = useRouter();
  const { allowed } = useHousehold();
  const actions: { label: string; icon: LucideIcon; go: () => void }[] = [
    { label: t('Scan'), icon: ScanLine, go: () => router.push('/scan') },
    ...(allowed('inventory') ? [{ label: t('Add product'), icon: PackagePlus, go: () => router.push('/products/confirm?manual=1') }] : []),
    ...(allowed('expenses') ? [{ label: t('Add expense'), icon: ReceiptText, go: () => router.push('/expenses/new') }] : []),
    { label: t('Shopping'), icon: ShoppingCart, go: () => router.push('/shopping') },
  ];
  return (
    <View className="flex-row gap-2.5">
      {actions.map(({ label, icon: Icon, go }) => (
        <View key={label} className="flex-1">
          <Press onPress={go} feedback accessibilityLabel={label} className="min-h-[92px] items-center gap-2 pt-1">
            <View className="h-14 w-14 items-center justify-center rounded-full bg-surface"><Icon size={24} color={c.accent} /></View>
            <Text variant="caption" className="text-center" numberOfLines={2} maxFontSizeMultiplier={1.2}>{label}</Text>
          </Press>
        </View>
      ))}
    </View>
  );
}

export function Overview() {
  const t = useT();
  const router = useRouter();
  const inventory = useInventory();
  const stats = [
    { label: t('Products'), value: inventory.filter((i) => i.total > 0).length, go: () => router.push('/inventory') },
    { label: t('Running low'), value: inventory.filter((i) => i.low).length, go: () => router.push('/inventory?filter=low') },
    { label: t('Use this week'), value: inventory.filter((i) => ['today', 'soon', 'week'].includes(i.bucket)).length, go: () => router.push('/expiry') },
  ];
  return (
    <Surface className="flex-row">
      {stats.map((s, i) => (
        <View key={s.label} className={`flex-1 ${i ? 'border-l border-line' : ''}`}>
          <Press onPress={s.go} accessibilityLabel={`${s.label}: ${s.value}`} className="px-3.5 py-4">
            <AnimatedCounter value={s.value} className="font-bold text-3xl" />
            <Text variant="caption" tone="muted" fit maxFontSizeMultiplier={1.3}>{s.label}</Text>
          </Press>
        </View>
      ))}
    </Surface>
  );
}

const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** The next seven days as a strip: how many things run out on each. */
function WeekStrip() {
  const t = useT();
  const today = useToday();
  const router = useRouter();
  const expiring = useExpiring();
  return (
    <Press scale={0.99} onPress={() => router.push('/expiry?view=calendar')} accessibilityLabel={t('Open the expiry calendar')} className="flex-row justify-between rounded-card bg-surface px-2 py-3">
      {Array.from({ length: 7 }, (_, i) => {
        const day = addDays(today, i);
        const n = expiring.filter((e) => e.days === i).length;
        return (
          <View key={day} className="flex-1 items-center gap-1.5" accessible accessibilityLabel={`${formatDay(day)}: ${t('{n} products', { n })}`}>
            <Text variant="caption" tone="muted" fit maxFontSizeMultiplier={1.1}>{i === 0 ? t('Today') : t(DAY[weekday(day)] ?? '')}</Text>
            <View className={`h-9 w-9 items-center justify-center rounded-full ${n === 0 ? '' : i === 0 ? 'bg-danger-tint' : 'bg-warn-tint'}`}>
              <Text variant="strong" tone={n === 0 ? 'muted' : i === 0 ? 'danger' : 'warn'} maxFontSizeMultiplier={1.1}>{n || '·'}</Text>
            </View>
          </View>
        );
      })}
    </Press>
  );
}

export function ExpiringSoon() {
  const t = useT();
  const router = useRouter();
  const { allowed } = useHousehold();
  const soon = useExpiring().filter((e) => e.days <= 7).slice(0, 4);
  return (
    <Section title={t('Use soon')} action={<TextButton compact label={t('See all')} onPress={() => router.push('/expiry')} />}>
      <WeekStrip />
      {soon.length ? soon.map((item, i) => (
        <Animated.View key={item.batch._id} entering={enterItem(i)}>
          <ExpiryCard item={item} onUse={allowed('inventory') && item.days >= 0 ? () => void consume(item.product, Math.min(stepFor(item.product.unit), item.batch.quantity), item.batch._id) : undefined} />
        </Animated.View>
      )) : <Text tone="muted">{t('Nothing expires in the next 7 days.')}</Text>}
    </Section>
  );
}

export function Suggestions() {
  const t = useT();
  const c = useColors();
  const router = useRouter();
  const inventory = useInventory();
  const items = useData((s) => s.view.shoppingListItems);
  const warranties = useData((s) => s.view.warranties);
  const today = useToday();
  const tips: { key: string; icon: LucideIcon; text: string; label: string; go: () => void }[] = [];
  const soon = inventory.filter((i) => i.bucket === 'today' || i.bucket === 'soon');
  if (soon.length) tips.push({ key: 'use', icon: Leaf, text: t('Plan a meal with {names} before it goes to waste.', { names: soon.slice(0, 3).map((i) => i.product.name).join(', ') }), label: t('See products'), go: () => router.push('/expiry') });
  const open = Object.values(items).filter((i) => !i.batchId && !i.purchased);
  const have = open.map((i) => ({ i, stock: inventory.find((s) => s.product._id === i.productId || s.product.name.toLowerCase() === i.name.toLowerCase()) })).find((x) => (x.stock?.total ?? 0) > 0 && !x.stock?.low);
  if (have?.stock) tips.push({ key: 'have', icon: ShoppingCart, text: t('{name} is on your shopping list, but you still have {amount}.', { name: have.i.name, amount: formatQty(have.stock.total, t(have.stock.product.unit)) }), label: t('Open list'), go: () => router.push(`/shopping/${have.i.listId}`) });
  const low = inventory.find((i) => i.low && !open.some((o) => o.productId === i.product._id));
  if (low) tips.push({ key: 'low', icon: TrendingDown, text: t('{name} is running low.', { name: low.product.name }), label: t('Add to shopping list'), go: () => void addToShoppingList(low.product) });
  const ending = sortWarranties(Object.values(warranties), today).find((w) => { const left = warrantyDaysLeft(w, today); return left >= 0 && left <= 14; });
  if (ending) tips.push({ key: 'warranty', icon: BadgeCheck, text: t('The warranty of {name} ends on {date}. Does it still work well?', { name: ending.name, date: formatDay(ending.endsOn) }), label: t('See warranty'), go: () => router.push(`/warranties/${ending._id}`) });
  if (!tips.length) return null;
  return (
    <Section title={t('Good to know')}>
      <Surface>
        {tips.map((tip, i) => (
          <View key={tip.key} className={`flex-row gap-3.5 px-4 py-3.5 ${i ? 'border-t border-line' : ''}`}>
            <tip.icon size={22} color={c.accent} style={{ marginTop: 2 }} />
            <View className="flex-1 items-start gap-1"><Text>{tip.text}</Text><Press onPress={tip.go} accessibilityLabel={tip.label} className="min-h-[44px] justify-center"><Text variant="strong" tone="accent">{tip.label}</Text></Press></View>
          </View>
        ))}
      </Surface>
    </Section>
  );
}

export function useActivityText() {
  const t = useT();
  const { currency } = useHousehold();
  return (a: Activity): string => {
    const p = a.params;
    const name = String(p['name'] ?? '');
    const amount = p['quantity'] === undefined ? '' : formatQty(Math.abs(Number(p['quantity'])), t(String(p['unit'] ?? '')));
    const money = formatMoney(Number(p['amount'] ?? 0), currency);
    const store = String(p['store'] ?? '');
    switch (a.type) {
      case 'product.added': return t('added {amount} of {name}', { amount, name });
      case 'product.updated': return t('changed {name}', { name });
      case 'product.deleted': return t('deleted {name}', { name });
      case 'stock.consumed': return t('used {amount} of {name}', { amount, name });
      case 'stock.discarded': return t('threw away {amount} of {name}', { amount, name });
      case 'stock.adjusted': return t('corrected the amount of {name}', { name });
      case 'stock.moved': return t('moved {name} to {location}', { name, location: t(String(p['location'] ?? '')) });
      case 'stock.undone': return t('undid a change to {name}', { name });
      case 'expense.added': return store ? t('spent {money} at {store}', { money, store }) : t('spent {money}', { money });
      case 'expense.updated': return t('changed an expense of {money}', { money });
      case 'expense.deleted': return t('deleted an expense of {money}', { money });
      case 'budget.set': return t('set the budget for {month} to {money}', { month: /^\d{4}-/.test(String(p['month'])) ? formatMonth(String(p['month'])) : String(p['month'] ?? ''), money });
      case 'list.created': return t('started the list {name}', { name });
      case 'list.updated': return t('put {item} on {name}', { item: String(p['item'] ?? ''), name });
      case 'list.deleted': return t('deleted the list {name}', { name });
      case 'list.checkout': return t('added {count} purchases to the inventory', { count: Number(p['count'] ?? 0) });
      case 'warranty.added': return t('saved the warranty of {name}', { name });
      case 'warranty.updated': return t('changed the warranty of {name}', { name });
      case 'warranty.replaced': return t('got a replacement for {name}', { name });
      case 'warranty.deleted': return t('deleted the warranty of {name}', { name });
      case 'category.deleted': return t('deleted the category {name}', { name: t(name) });
      case 'location.deleted': return t('deleted the place {name}', { name: t(name) });
      case 'household.updated': return t('changed the home settings');
      case 'member.joined': return t('joined the home');
      case 'member.left': return t('{name} left the home', { name });
      case 'member.role': return t('changed the role of {name}', { name });
      default: return t('made a change');
    }
  };
}

export function ActivityRow({ activity, first }: { activity: Activity; first?: boolean }) {
  const t = useT();
  const text = useActivityText();
  const { nameOf, me } = useHousehold();
  const mine = activity.userId === me?.userId;
  const name = mine ? t('You') : (nameOf(activity.userId) ?? t('Former member'));
  const when = new Date(activity.at);
  const today = new Date().toDateString() === when.toDateString();
  const clock = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
  return (
    <View className={`flex-row items-center gap-3 px-4 py-3 ${first ? '' : 'border-t border-line'}`} accessible>
      <Avatar name={mine ? (me?.name ?? '') : name} id={activity.userId} size={36} />
      <Text className="flex-1"><Text variant="strong">{name}</Text> {text(activity)}</Text>
      <Text variant="caption" tone="muted">{today ? clock : `${when.getDate()}/${when.getMonth() + 1}`}</Text>
    </View>
  );
}

export function RecentActivity() {
  const t = useT();
  const router = useRouter();
  const logs = useData((s) => s.view.auditLogs);
  const recent = useMemo(() => Object.values(logs).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5), [logs]);
  if (!recent.length) return null;
  return (
    <Section title={t('Recent activity')} action={<TextButton compact label={t('See all')} onPress={() => router.push('/inventory/activity')} />}>
      <Surface>{recent.map((a, i) => <ActivityRow key={a._id} activity={a} first={i === 0} />)}</Surface>
    </Section>
  );
}
