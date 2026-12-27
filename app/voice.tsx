import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useRouter } from 'expo-router';
import { ArrowRight, Mic, Square } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';
import Animated, { cancelAnimation, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { calm } from '@/animations/presets';
import { spendingSummary } from '@shared/analytics';
import { rangeFor } from '@shared/dates';
import { formatMoney, formatQty } from '@shared/numbers';
import type { Product } from '@shared/types';
import { convertQty, matchProducts, parseVoice, type VoiceCommand } from '@shared/voice';
import { ExpiryCard, FilterChips, ListRow, Press, PrimaryButton, Screen, SecondaryButton, Surface, Text } from '@/components';
import { addToShoppingList, consume } from '@/features/inventory/actions';
import { draftFromProduct, startDraft } from '@/features/scanner/draft';
import { useExpiring, useHousehold, useInventory, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { useColors } from '@/theme/colors';
import { attempt } from '@/utils/attempt';
import { haptic } from '@/utils/haptics';
import { newId } from '@/utils/ids';

const EXAMPLES = ['Add two kilograms of rice', 'We finished the milk', 'What expires this week?', 'How much did we spend this month?', 'Add onions to the shopping list'];

export default function Voice() {
  const t = useT();
  const c = useColors();
  const still = useReducedMotion();
  const [listening, setListening] = useState(false);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [command, setCommand] = useState<{ said: string; parsed: VoiceCommand } | null>(null);
  const level = useSharedValue(0);

  const understand = (said: string) => { if (said.trim()) setCommand({ said: said.trim(), parsed: parseVoice(said) }); };
  useSpeechRecognitionEvent('result', (e) => {
    const said = e.results[0]?.transcript ?? '';
    setText(said);
    if (e.isFinal) understand(said);
  });
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false);
    if (e.error === 'aborted') return;
    setProblem(e.error === 'no-speech' ? t('We did not hear anything. Try again, or type it below.') : e.error === 'not-allowed' ? t('The microphone is not allowed. You can type below instead.') : t('Voice does not work on this phone right now. You can type below instead.'));
  });
  useEffect(() => () => { ExpoSpeechRecognitionModule.abort(); }, []);
  useEffect(() => {
    if (listening && !still) level.set(withRepeat(withTiming(1, { duration: 700 }), -1, true));
    else { cancelAnimation(level); level.set(withTiming(0)); }
  }, [listening, still, level]);
  const ring = useAnimatedStyle(() => ({ transform: [{ scale: 1 + level.get() * 0.22 }], opacity: 0.25 + level.get() * 0.35 }));

  const start = async () => {
    if (listening) { ExpoSpeechRecognitionModule.stop(); return; }
    setProblem(null);
    setCommand(null);
    setText('');
    try {
      if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) { setProblem(t('Voice does not work on this phone right now. You can type below instead.')); return; }
      if (!(await ExpoSpeechRecognitionModule.requestPermissionsAsync()).granted) { setProblem(t('The microphone is not allowed. You can type below instead.')); return; }
      haptic.press();
      setListening(true);
      ExpoSpeechRecognitionModule.start({ lang: 'en-US', interimResults: true, maxAlternatives: 1, contextualStrings: Object.values(useData.getState().view.products).slice(0, 80).map((p) => p.name) });
    } catch {
      setListening(false);
      setProblem(t('Voice does not work on this phone right now. You can type below instead.'));
    }
  };

  return (
    <Screen title={t('Voice commands')}>
      <View className="items-center gap-5 py-4">
        <View className="h-36 w-36 items-center justify-center">
          <Animated.View style={ring} className="absolute h-32 w-32 rounded-full bg-leaf" />
          <Press onPress={() => void start()} scale={0.93} accessibilityLabel={listening ? t('Stop listening') : t('Start speaking')} className="h-28 w-28 items-center justify-center rounded-full bg-primary">{listening ? <Square size={34} color={c.onPrimary} fill={c.onPrimary} /> : <Mic size={44} color={c.onPrimary} />}</Press>
        </View>
        <Text variant="subheading" className="text-center" accessibilityLiveRegion="polite">{listening ? (text || t('Listening…')) : problem ?? t('Press and speak in English')}</Text>
      </View>
      <View className="min-h-[54px] flex-row items-center gap-2 rounded-field bg-surface pl-4 pr-1.5">
        <TextInput value={text} onChangeText={setText} onSubmitEditing={() => understand(text)} returnKeyType="go" placeholder={t('Or type a command')} placeholderTextColor={c.faint} accessibilityLabel={t('Or type a command')} className="flex-1 py-3 font-sans text-base text-ink" />
        <Press onPress={() => understand(text)} disabled={!text.trim()} accessibilityLabel={t('Go')} className="h-11 w-11 items-center justify-center rounded-full bg-primary"><ArrowRight size={20} color={c.onPrimary} /></Press>
      </View>
      {command ? <Animated.View key={command.said} entering={calm(FadeInDown.duration(240))} className="gap-3"><Text tone="muted">{t('You said: “{text}”', { text: command.said })}</Text><Answer command={command.parsed} said={command.said} onDone={() => { setCommand(null); setText(''); }} /></Animated.View> : (
        <View className="gap-2.5">
          <Text variant="label" tone="muted">{t('You can say')}</Text>
          <Surface>{EXAMPLES.map((e, i) => <ListRow key={e} first={i === 0} title={e} chevron={false} onPress={() => { setText(e); understand(e); }} />)}</Surface>
        </View>
      )}
    </Screen>
  );
}

/** Shows what was understood. Questions are answered; every change waits for a tap. */
function Answer({ command, said, onDone }: { command: VoiceCommand; said: string; onDone: () => void }) {
  const t = useT();
  const router = useRouter();
  const today = useToday();
  const { currency, allowed } = useHousehold();
  const inventory = useInventory();
  const expiring = useExpiring();
  const expenses = useData((s) => s.view.expenses);
  const items = useData((s) => s.view.shoppingListItems);
  const spoken = 'name' in command ? command.name : '';
  const matches = matchProducts(spoken, inventory.map((i) => i.product));
  // Pre-select only when there is one clear winner; otherwise the user chooses.
  const clear = matches[0] && matches[0].score >= 0.8 && (matches[1]?.score ?? 0) < matches[0].score - 0.08 ? matches[0].product._id : undefined;
  const [picked, setPicked] = useState<string | undefined>(clear);
  const [busy, setBusy] = useState(false);
  const item = inventory.find((i) => i.product._id === picked);
  const money = (v: number) => formatMoney(v, currency);
  const run = async (work: () => Promise<boolean>) => { setBusy(true); const ok = await work(); setBusy(false); if (ok) onDone(); };
  const denied = (p: 'inventory' | 'shopping' | 'expenses') => (allowed(p) ? null : <Text tone="danger">{t('Your role in this household does not allow this')}</Text>);

  const choose = (extra?: { value: string; label: string }) => (matches.length > 1 || (matches.length === 1 && !clear) || extra ? (
    <View className="gap-2"><Text variant="label">{t('Which one do you mean?')}</Text><FilterChips inset={false} value={picked ?? ''} onChange={setPicked} options={[...matches.slice(0, 5).map((m) => ({ value: m.product._id, label: m.product.name })), ...(extra ? [extra] : [])]} /></View>
  ) : null);

  switch (command.kind) {
    case 'askExpiring': {
      const list = expiring.filter((e) => e.days <= command.days);
      return list.length ? <View className="gap-2.5"><Text variant="subheading">{t('{n} products to use soon', { n: list.length })}</Text>{list.slice(0, 6).map((e) => <ExpiryCard key={e.batch._id} item={e} />)}<SecondaryButton label={t('See all')} onPress={() => router.push('/expiry')} /></View> : <Text variant="subheading">{t('Nothing expires in this period.')}</Text>;
    }
    case 'askSpending': {
      const range = command.period === 'today' ? { from: today, to: today } : rangeFor(command.period, today);
      const { total, count } = spendingSummary(Object.values(expenses), range);
      const label = { today: t('Spent today'), week: t('Spent this week'), month: t('Spent this month'), lastMonth: t('Spent last month') }[command.period];
      return <Surface className="gap-1 p-5"><Text tone="muted">{label}</Text><Text variant="display">{money(total)}</Text><Text tone="muted">{t('{n} purchases', { n: count })}</Text></Surface>;
    }
    case 'askStock':
      return matches.length ? <Surface>{matches.slice(0, 5).map((m, i) => { const s = inventory.find((x) => x.product._id === m.product._id)!; return <ListRow key={m.product._id} first={i === 0} title={m.product.name} subtitle={s.total ? t('{amount} at home', { amount: formatQty(s.total, t(m.product.unit)) }) : t('Finished')} onPress={() => router.push(`/products/${m.product._id}`)} />; })}</Surface> : <Text variant="subheading">{t('{name} is not in your inventory.', { name: command.name })}</Text>;
    case 'askShopping': {
      const open = Object.values(items).filter((i) => !i.purchased);
      return <View className="gap-3"><Text variant="subheading">{open.length ? open.slice(0, 12).map((i) => i.name).join(', ') : t('Your shopping lists are empty.')}</Text><SecondaryButton label={t('Open shopping lists')} onPress={() => router.push('/shopping')} /></View>;
    }
    case 'consume': {
      if (!matches.length) return <Text variant="subheading">{t('{name} is not in your inventory.', { name: command.name })}</Text>;
      const wanted = item ? (command.quantity === null ? item.total : convertQty(command.quantity, command.unit, item.product.unit)) : null;
      const enough = item && wanted !== null && wanted > 0 && wanted <= item.total;
      return (
        <View className="gap-3">
          {choose()}
          {item ? <Surface className="gap-1 p-5"><Text variant="heading">{wanted === null ? item.product.name : t('Use {amount} of {name}', { amount: formatQty(wanted, t(item.product.unit)), name: item.product.name })}</Text><Text tone="muted">{t('{amount} at home', { amount: formatQty(item.total, t(item.product.unit)) })}</Text></Surface> : null}
          {item && !enough ? <Text tone="warn">{item.total === 0 ? t('This is already finished.') : wanted === null ? t('This product is counted in {unit}. Please say the amount that way.', { unit: t(item.product.unit) }) : t('There is not that much left.')}</Text> : null}
          {denied('inventory') ?? <PrimaryButton label={t('Yes, do it')} disabled={!enough} loading={busy} onPress={() => void run(() => consume(item!.product, wanted!))} />}
          <SecondaryButton label={t('Cancel')} onPress={onDone} />
        </View>
      );
    }
    case 'add': {
      const known = picked && picked !== 'new' ? item?.product : undefined;
      const quantity = known ? convertQty(command.quantity, command.unit, known.unit) : command.quantity;
      const unit = known?.unit ?? command.unit ?? 'pcs';
      const ready = quantity !== null && (known || picked === 'new' || !matches.length);
      const details = () => { startDraft({ ...(known ? draftFromProduct(known) : { name: command.name, unit }), quantity: quantity ?? command.quantity }); router.push('/products/confirm'); };
      return (
        <View className="gap-3">
          {choose(matches.length && !clear ? { value: 'new', label: t('New: {name}', { name: command.name }) } : undefined)}
          <Surface className="gap-1 p-5"><Text variant="heading">{t('Add {amount} of {name}', { amount: formatQty(quantity ?? command.quantity, t(quantity === null ? (command.unit ?? unit) : unit)), name: known?.name ?? command.name })}</Text><Text tone="muted">{known ? t('{amount} at home', { amount: formatQty(item?.total ?? 0, t(known.unit)) }) : t('New product')}</Text></Surface>
          {quantity === null && known ? <Text tone="warn">{t('This product is counted in {unit}. Please say the amount that way.', { unit: t(known.unit) })}</Text> : null}
          {denied('inventory') ?? (
            <>
              <PrimaryButton label={t('Yes, add it')} disabled={!ready} loading={busy} onPress={() => void run(() => add(known, command.name, quantity!, unit, today, t('Saved')))} />
              <SecondaryButton label={t('Add expiry date or price first')} onPress={details} />
            </>
          )}
        </View>
      );
    }
    case 'shopping': {
      const known = item?.product;
      const quantity = (known && convertQty(command.quantity, command.unit, known.unit)) ?? command.quantity;
      return (
        <View className="gap-3">
          <Surface className="gap-1 p-5"><Text variant="heading">{t('Put {name} on the shopping list', { name: known?.name ?? command.name })}</Text><Text tone="muted">{formatQty(quantity, t(known?.unit ?? command.unit ?? 'pcs'))}{known && item.total > 0 ? `  ·  ${t('{amount} at home', { amount: formatQty(item.total, t(known.unit)) })}` : ''}</Text></Surface>
          {denied('shopping') ?? <PrimaryButton label={t('Yes, add it')} loading={busy} onPress={() => void run(() => addToShoppingList(known ?? { _id: null, name: command.name, unit: command.unit ?? 'pcs', categoryId: null }, quantity))} />}
          <SecondaryButton label={t('Cancel')} onPress={onDone} />
        </View>
      );
    }
    case 'expense':
      return (
        <View className="gap-3">
          <Surface className="gap-1 p-5"><Text variant="heading">{t('Record {amount}', { amount: money(command.amount) })}</Text><Text tone="muted">{[command.what || t('Shopping'), command.store].filter(Boolean).join('  ·  ')}</Text></Surface>
          {denied('expenses') ?? <PrimaryButton label={t('Yes, add it')} loading={busy} onPress={() => void run(() => attempt(() => dispatch('expense.create', { _id: newId(), date: today, store: command.store, total: command.amount, items: [{ _id: newId(), name: command.what || t('Shopping'), quantity: 1, unitPrice: command.amount }] }), t('{amount} added to expenses', { amount: money(command.amount) })))} />}
          <SecondaryButton label={t('Cancel')} onPress={onDone} />
        </View>
      );
    case 'unknown':
      return <View className="gap-3"><Text variant="subheading">{t('We did not understand that.')}</Text><Text tone="muted">{t('Try one of the examples, or do it by hand.')}</Text><SecondaryButton label={t('Add by hand')} onPress={() => { startDraft({ name: said.length <= 40 ? said : '' }); router.push('/products/confirm'); }} /><SecondaryButton label={t('Show examples')} onPress={onDone} /></View>;
  }
}

const add = (known: Product | undefined, name: string, quantity: number, unit: Product['unit'], today: string, message: string) => attempt(() => {
  const productId = known?._id ?? newId();
  return dispatch('inventory.add', { productId, ...(!known && { product: { _id: productId, name, unit } }), batch: { _id: newId(), quantity, purchaseDate: today, locationId: known?.defaultLocationId ?? null } });
}, message);
