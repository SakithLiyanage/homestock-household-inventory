import { Plus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { BottomSheet, DangerButton, FilterChips, ListRow, OptionField, PrimaryButton, Screen, Surface, Text, TextButton, TextField, type Option } from '@/components';
import { useCategories, useHousehold, useLocations } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { useData } from '@/stores/data';
import { useColors } from '@/theme/colors';
import { attempt } from '@/utils/attempt';

type Kind = 'categories' | 'places';

/** Rename, delete and add the groups that products are sorted into. */
export default function Groups() {
  const t = useT();
  const c = useColors();
  const { allowed } = useHousehold();
  const categories = useCategories();
  const locations = useLocations();
  const products = useData((s) => s.view.products);
  const batches = useData((s) => s.view.inventoryBatches);
  const [kind, setKind] = useState<Kind>('categories');
  const [editing, setEditing] = useState<Option<string> | 'new' | null>(null);
  const source = kind === 'categories' ? categories : locations;
  const counts = useMemo(() => {
    const inside = new Map<string, Set<string>>();
    const add = (id: string | null, product: string) => { if (id) inside.set(id, (inside.get(id) ?? new Set()).add(product)); };
    for (const p of Object.values(products)) { add(p.categoryId, p._id); add(p.defaultLocationId, p._id); }
    for (const b of Object.values(batches)) if (b.quantity > 0) add(b.locationId, b.productId);
    return inside;
  }, [products, batches]);
  const edit = allowed('inventory');
  return (
    <Screen title={t('Categories and places')}>
      <FilterChips inset={false} value={kind} onChange={setKind} options={[{ value: 'categories', label: t('Categories') }, { value: 'places', label: t('Places') }]} />
      <Surface>
        {source.options.map((o, i) => (
          <ListRow key={o.value} first={i === 0} icon={o.icon} title={o.label} subtitle={t('{n} products', { n: counts.get(o.value)?.size ?? 0 })} onPress={edit ? () => setEditing(o) : undefined} />
        ))}
        {edit ? <ListRow first={!source.options.length} left={<Plus size={22} color={c.accent} />} title={t('Add a new one')} chevron={false} onPress={() => setEditing('new')} /> : null}
      </Surface>
      {editing ? <GroupSheet key={editing === 'new' ? 'new' : editing.value} kind={kind} group={editing === 'new' ? null : editing} source={source} count={editing === 'new' ? 0 : (counts.get(editing.value)?.size ?? 0)} onClose={() => setEditing(null)} /> : null}
    </Screen>
  );
}

function GroupSheet({ kind, group, source, count, onClose }: { kind: Kind; group: Option<string> | null; source: ReturnType<typeof useCategories> | ReturnType<typeof useLocations>; count: number; onClose: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(true);
  const [name, setName] = useState(group?.label ?? '');
  const [error, setError] = useState<string>();
  const [deleting, setDeleting] = useState(false);
  const [moveTo, setMoveTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => { setOpen(false); setTimeout(onClose, 220); };
  const run = async (work: () => Promise<unknown>, message: string) => {
    setBusy(true);
    const ok = await attempt(work, message);
    setBusy(false);
    if (ok) close();
  };
  const save = () => {
    const next = name.trim();
    if (!next) { setError(t('Enter a name')); return; }
    if (next === group?.label) { close(); return; }
    // The names on screen are translated, so a duplicate has to be looked for here as well.
    if (source.options.some((o) => o.value !== group?.value && o.label.toLowerCase() === next.toLowerCase())) {
      setError(kind === 'categories' ? t('This category already exists') : t('This location already exists'));
      return;
    }
    void run(() => (group ? source.rename(group.value, next) : source.create(next)), t('Saved'));
  };
  if (group && deleting) {
    return (
      <BottomSheet open={open} onClose={close} title={t('Delete {name}?', { name: group.label })} footer={(
        <View className="gap-1">
          <DangerButton label={t('Delete')} loading={busy} onPress={() => void run(() => source.remove(group.value, moveTo), t('Deleted'))} />
          <TextButton label={t('Cancel')} onPress={() => setDeleting(false)} />
        </View>
      )}>
        <Text tone="muted">{count ? t('Your products stay. Choose where they go.') : t('No products are in it.')}</Text>
        {/* Past purchases can still belong to a category without products, so the choice is always offered there. */}
        {count || kind === 'categories' ? <OptionField label={t('Move to')} optional placeholder={kind === 'categories' ? t('No category') : t('No location')} options={source.options.filter((o) => o.value !== group.value)} value={moveTo} onChange={setMoveTo} /> : null}
      </BottomSheet>
    );
  }
  const title = group ? (kind === 'categories' ? t('Rename category') : t('Rename place')) : kind === 'categories' ? t('New category') : t('New place');
  return (
    <BottomSheet open={open} onClose={close} title={title} footer={(
      <View className="gap-1">
        <PrimaryButton label={t('Save')} loading={busy} onPress={save} />
        {group ? <TextButton label={t('Delete')} onPress={() => setDeleting(true)} /> : null}
      </View>
    )}>
      <TextField label={t('Name')} value={name} onChangeText={(v) => { setName(v); setError(undefined); }} maxLength={80} error={error} autoFocus={!group} />
    </BottomSheet>
  );
}
