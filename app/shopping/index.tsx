import { useRouter } from 'expo-router';
import { ShoppingCart } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { BottomSheet, EmptyState, LoadingSkeleton, Press, PrimaryButton, ProgressIndicator, Screen, Text, TextField } from '@/components';
import { useHousehold } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { useColors } from '@/theme/colors';
import { attempt } from '@/utils/attempt';
import { newId } from '@/utils/ids';

export default function ShoppingLists() {
  const t = useT();
  const c = useColors();
  const router = useRouter();
  const { allowed } = useHousehold();
  const lists = useData((s) => s.view.shoppingLists);
  const items = useData((s) => s.view.shoppingListItems);
  const downloaded = useData((s) => s.downloaded);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const canEdit = allowed('shopping');
  const rows = Object.values(lists).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((list) => {
    const own = Object.values(items).filter((i) => i.listId === list._id);
    return { list, total: own.length, done: own.filter((i) => i.purchased).length, next: own.filter((i) => !i.purchased).slice(0, 4).map((i) => i.name) };
  });
  const create = async () => {
    const _id = newId();
    if (!(await attempt(() => dispatch('list.create', { _id, name: name.trim() || t('Shopping list') })))) return;
    setOpen(false);
    setName('');
    router.push(`/shopping/${_id}`);
  };
  return (
    <Screen title={t('Shopping lists')} refresh footer={canEdit && rows.length ? <PrimaryButton label={t('New list')} onPress={() => setOpen(true)} /> : undefined}>
      {!downloaded ? <LoadingSkeleton count={3} height={104} /> : rows.length ? rows.map(({ list, total, done, next }) => (
        <Press key={list._id} scale={0.985} onPress={() => router.push(`/shopping/${list._id}`)} accessibilityLabel={`${list.name}, ${t('{done} of {total} bought', { done, total })}`} className="gap-3 rounded-card bg-surface p-4">
          <View className="flex-row items-center gap-3">
            <ShoppingCart size={22} color={c.accent} />
            <Text variant="subheading" className="flex-1">{list.name}</Text>
            <Text variant="label" tone="muted">{total ? t('{done} of {total} bought', { done, total }) : t('Empty')}</Text>
          </View>
          {next.length ? <Text tone="muted" numberOfLines={2}>{next.join(', ')}</Text> : null}
          {total ? <ProgressIndicator ratio={done / total} label={list.name} height={6} /> : null}
        </Press>
      )) : <EmptyState illustration="list" title={t('No lists yet')} message={t('Make a list the whole family can see. When you are back home, move everything to the inventory in one go.')} action={canEdit ? <PrimaryButton label={t('New list')} onPress={() => setOpen(true)} /> : undefined} />}
      <BottomSheet open={open} onClose={() => setOpen(false)} title={t('New list')} footer={<PrimaryButton label={t('Create list')} onPress={() => void create()} />}>
        <TextField label={t('Name')} value={name} onChangeText={setName} placeholder={t('Shopping list')} maxLength={80} autoFocus onSubmitEditing={() => void create()} />
      </BottomSheet>
    </Screen>
  );
}
