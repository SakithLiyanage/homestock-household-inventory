import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ellipsis, PackageCheck, Pencil, Plus, Trash2 } from 'lucide-react-native';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { guessCategory } from '@shared/goods';
import { formatQty } from '@shared/numbers';
import { UNITS, type Product, type ShoppingListItem } from '@shared/types';
import { enterFade, exitFade, listLayout } from '@/animations/presets';
import { BottomSheet, CheckMark, EmptyState, FilterChips, IconButton, ListRow, OptionField, Press, PrimaryButton, QuantitySelector, Screen, Section, stepFor, Surface, SwipeRow, Text, TextButton, TextField } from '@/components';
import { useCategories, useHousehold, useInventory } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { confirm } from '@/stores/ui';
import { useColors } from '@/theme/colors';
import { attempt } from '@/utils/attempt';
import { haptic } from '@/utils/haptics';
import { newId } from '@/utils/ids';

export default function ShoppingListScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const c = useColors();
  const router = useRouter();
  const { allowed, nameOf } = useHousehold();
  const categories = useCategories();
  const inventory = useInventory();
  const list = useData((s) => s.view.shoppingLists[id]);
  const all = useData((s) => s.view.shoppingListItems);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<ShoppingListItem | null>(null);
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const canEdit = allowed('shopping');

  const items = useMemo(() => Object.values(all).filter((i) => i.listId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [all, id]);
  const stockOf = (i: Pick<ShoppingListItem, 'productId' | 'name'>) => inventory.find((s) => s.product._id === i.productId) ?? inventory.find((s) => s.product.name.toLowerCase() === i.name.trim().toLowerCase());
  const open = items.filter((i) => !i.purchased);
  const bought = items.filter((i) => i.purchased && !i.batchId);
  const stored = items.filter((i) => i.batchId);
  const groups = useMemo(() => {
    const map = new Map<string, ShoppingListItem[]>();
    for (const i of open) { const key = i.categoryId ?? ''; map.set(key, [...(map.get(key) ?? []), i]); }
    return [...map];
  }, [open]);

  const q = name.trim().toLowerCase();
  const suggestions = q.length >= 2 ? inventory.filter((s) => s.product.name.toLowerCase().includes(q) && !open.some((i) => i.productId === s.product._id)).slice(0, 3) : [];

  if (!list) return <Screen title={t('Shopping list')}><EmptyState illustration="list" title={t('This list is gone')} message={t('Someone in your family may have deleted it.')} /></Screen>;

  const add = async (product?: Product) => {
    const label = product?.name ?? name.trim();
    if (!label) return;
    const known = product ?? inventory.find((s) => s.product.name.toLowerCase() === label.toLowerCase())?.product;
    setName('');
    input.current?.focus();
    await attempt(() => dispatch('item.add', { _id: newId(), listId: list._id, name: known?.name ?? label, quantity: 1, unit: known?.unit ?? 'pcs', categoryId: known?.categoryId ?? categories.byKey(guessCategory(label)), productId: known?._id ?? null }));
  };
  const toggle = (i: ShoppingListItem) => { haptic.tap(); void attempt(() => dispatch('item.setPurchased', { itemId: i._id, purchased: !i.purchased })); };
  const remove = (i: ShoppingListItem) => void attempt(() => dispatch('item.remove', { itemId: i._id }));
  const deleteList = async () => {
    setMenu(false);
    if (await confirm({ title: t('Delete {name}?', { name: list.name }), message: t('Everyone in the home loses this list.'), confirm: t('Delete'), danger: true })) if (await attempt(() => dispatch('list.delete', { listId: list._id }), t('Deleted'))) router.back();
  };

  const row = (i: ShoppingListItem, n: number) => {
    const stock = stockOf(i);
    const buyer = i.purchasedBy ? nameOf(i.purchasedBy) : null;
    const by = i.purchased ? (buyer ? t('Bought by {name}', { name: buyer }) : t('Bought by you')) : null;
    const body = (
      <View className={`min-h-[60px] flex-row items-center bg-surface ${n ? 'border-t border-line' : ''}`}>
        <Press onPress={canEdit ? () => toggle(i) : undefined} accessibilityRole="checkbox" accessibilityState={{ checked: i.purchased }} accessibilityLabel={i.name} className="h-[60px] w-14 items-center justify-center"><CheckMark checked={i.purchased} /></Press>
        <View className="flex-1">
          <Press scale={0.99} onPress={canEdit ? () => setEditing(i) : undefined} accessibilityLabel={canEdit ? t('Edit {name}', { name: i.name }) : i.name} className="flex-row items-center gap-3 py-2.5 pr-4">
            <View className="flex-1">
              <Text variant="strong" tone={i.purchased ? 'muted' : 'ink'} className={i.purchased ? 'line-through' : ''}>{i.name}</Text>
              {by ? <Text variant="caption" tone="muted">{by}</Text> : stock && stock.total > 0 ? <Text variant="captionStrong" tone={stock.low ? 'warn' : 'accent'}>{t('{amount} at home', { amount: formatQty(stock.total, t(stock.product.unit)) })}</Text> : null}
            </View>
            <Text tone="muted">{formatQty(i.quantity, t(i.unit))}</Text>
          </Press>
        </View>
      </View>
    );
    return (
      <Animated.View key={i._id} layout={listLayout} entering={enterFade} exiting={exitFade}>
        {canEdit ? <SwipeRow right={{ label: t('Remove'), icon: Trash2, tone: 'bad', onPress: () => remove(i) }}>{body}</SwipeRow> : body}
      </Animated.View>
    );
  };

  return (
    <Screen title={list.name} subtitle={items.length ? t('{done} of {total} bought', { done: items.length - open.length, total: items.length }) : undefined} refresh actions={canEdit ? <IconButton icon={Ellipsis} label={t('List options')} onPress={() => setMenu(true)} /> : undefined}
      footer={canEdit && bought.length ? <PrimaryButton icon={PackageCheck} label={t('Put {n} in the inventory', { n: bought.length })} onPress={() => router.push(`/shopping/checkout?listId=${list._id}`)} /> : undefined}>
      {canEdit ? (
        <View className="gap-2">
          <View className="min-h-[54px] flex-row items-center gap-2 rounded-field bg-surface pl-4 pr-1.5">
            <TextInput ref={input} value={name} onChangeText={setName} onSubmitEditing={() => void add()} submitBehavior="submit" returnKeyType="done" placeholder={t('What do you need?')} placeholderTextColor={c.faint} accessibilityLabel={t('What do you need?')} maxLength={80} className="flex-1 py-3 font-sans text-base text-ink" />
            <Press onPress={() => void add()} disabled={!q} accessibilityLabel={t('Add')} className="h-11 w-11 items-center justify-center rounded-full bg-primary"><Plus size={22} color={c.onPrimary} /></Press>
          </View>
          {suggestions.length ? (
            <Surface>
              {suggestions.map((s, n) => <ListRow key={s.product._id} first={n === 0} title={s.product.name} subtitle={s.total > 0 ? t('{amount} at home', { amount: formatQty(s.total, t(s.product.unit)) }) : t('Finished')} chevron={false} right={<Plus size={20} color={c.accent} />} onPress={() => void add(s.product)} />)}
            </Surface>
          ) : null}
        </View>
      ) : null}
      {groups.map(([key, own]) => <Section key={key} title={groups.length > 1 ? categories.label(key) : undefined}><Surface>{own.map(row)}</Surface></Section>)}
      {bought.length ? <Section title={t('In the basket')}><Surface>{bought.map(row)}</Surface></Section> : null}
      {stored.length ? (
        <Section title={t('Already in the inventory')}>
          <Surface>{stored.map((i, n) => <ListRow key={i._id} first={n === 0} title={i.name} right={<Text tone="muted">{formatQty(i.quantity, t(i.unit))}</Text>} onPress={i.productId ? () => router.push(`/products/${i.productId}`) : undefined} />)}</Surface>
        </Section>
      ) : null}
      {!items.length ? <EmptyState illustration="list" title={t('What do you need?')} message={t('Type the first item above. We tell you if you still have some at home.')} /> : null}

      <BottomSheet open={menu} onClose={() => { setMenu(false); setRenaming(null); }} title={t('List options')} footer={renaming !== null ? <PrimaryButton label={t('Save')} disabled={!renaming.trim()} onPress={async () => { if (await attempt(() => dispatch('list.rename', { listId: list._id, name: renaming.trim() }))) { setMenu(false); setRenaming(null); } }} /> : undefined}>
        {renaming !== null ? <TextField label={t('Name')} value={renaming} onChangeText={setRenaming} maxLength={80} autoFocus /> : (
          <Surface>
            <ListRow first icon={Pencil} title={t('Rename')} chevron={false} onPress={() => setRenaming(list.name)} />
            <ListRow icon={Trash2} tone="danger" title={t('Delete list')} chevron={false} onPress={() => void deleteList()} />
          </Surface>
        )}
      </BottomSheet>
      {editing ? <EditItem key={editing._id} item={editing} onClose={() => setEditing(null)} onRemove={() => remove(editing)} /> : null}
    </Screen>
  );
}

function EditItem({ item, onClose, onRemove }: { item: ShoppingListItem; onClose: () => void; onRemove: () => void }) {
  const t = useT();
  const categories = useCategories();
  const [open, setOpen] = useState(true);
  const [name, setName] = useState(item.name);
  const [quantity, setQuantity] = useState(item.quantity);
  const [unit, setUnit] = useState(item.unit);
  const [categoryId, setCategoryId] = useState(item.categoryId);
  const close = () => { setOpen(false); setTimeout(onClose, 220); };
  const save = async () => { if (await attempt(() => dispatch('item.update', { itemId: item._id, changes: { name: name.trim(), quantity, unit, categoryId } }))) close(); };
  return (
    <BottomSheet open={open} onClose={close} title={t('Edit item')} footer={<View className="gap-1"><PrimaryButton label={t('Save')} disabled={!name.trim() || quantity <= 0} onPress={() => void save()} /><TextButton label={t('Remove item')} onPress={() => { onRemove(); close(); }} /></View>}>
      <TextField label={t('Name')} value={name} onChangeText={setName} maxLength={80} />
      <QuantitySelector label={t('Quantity')} value={quantity} onChange={setQuantity} unit={unit} step={stepFor(unit)} />
      <FilterChips inset={false} value={unit} onChange={setUnit} options={UNITS.map((u) => ({ value: u, label: t(u) }))} />
      <OptionField label={t('Category')} optional options={categories.options} value={categoryId} onChange={setCategoryId} onCreate={categories.create} />
    </BottomSheet>
  );
}
