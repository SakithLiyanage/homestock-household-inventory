import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pencil, RefreshCw } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { formatDay } from '@shared/dates';
import { formatMoney } from '@shared/numbers';
import { warrantyDaysLeft, warrantyState } from '@shared/warranty';
import { DangerButton, EmptyState, IconButton, ListRow, Screen, SecondaryButton, Section, Surface, Text, ZoomableImage } from '@/components';
import { warrantyPhoto } from '@/features/warranty/photos';
import { ReplaceSheet } from '@/features/warranty/ReplaceSheet';
import { useHousehold, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { confirm } from '@/stores/ui';
import { attempt } from '@/utils/attempt';

/** Made to be shown at the shop counter: the answer first, then the bill. */
export default function WarrantyDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const router = useRouter();
  const today = useToday();
  const { currency, allowed, nameOf } = useHousehold();
  const warranty = useData((s) => s.view.warranties[id ?? '']);
  const products = useData((s) => s.view.products);
  const pending = useData((s) => s.pending);
  const [replacing, setReplacing] = useState(false);
  if (!warranty) return <Screen title={t('Warranty')}><EmptyState illustration="warranty" title={t('This warranty is gone')} message={t('Someone in your family may have deleted it.')} /></Screen>;
  const canEdit = allowed('inventory');
  const state = warrantyState(warranty, today);
  const days = warrantyDaysLeft(warranty, today);
  const date = formatDay(warranty.endsOn);
  const bill = warrantyPhoto(warranty, 'billUrl', pending);
  const photo = warrantyPhoto(warranty, 'imageUrl', pending);
  const product = warranty.productId ? products[warranty.productId] : undefined;
  const headline = state === 'ended' ? t('The warranty has ended') : state === 'covered' ? t('Still under warranty') : days === 0 ? t('Last day today') : t('{n} days left', { n: days });
  const remove = async () => {
    if (!(await confirm({ title: t('Delete this warranty?'), message: t('Its photos and details will no longer be shown to your family.'), confirm: t('Delete'), danger: true }))) return;
    if (await attempt(() => dispatch('warranty.delete', { warrantyId: warranty._id }), t('Deleted'))) router.back();
  };
  return (
    <Screen title={warranty.name} subtitle={warranty.shop || undefined} refresh actions={canEdit ? <IconButton icon={Pencil} label={t('Edit warranty')} onPress={() => router.push(`/warranties/edit?id=${warranty._id}`)} /> : undefined}>
      <View className={`gap-1 rounded-card p-5 ${state === 'ended' ? 'bg-sunken' : state === 'ending' ? 'bg-warn-tint' : 'bg-tint'}`}>
        <Text variant="title" tone={state === 'ended' ? 'muted' : state === 'ending' ? 'warn' : 'accent'}>{headline}</Text>
        <Text>{state === 'ended' ? t('Ended {date}', { date }) : t('Covered until {date}', { date })}</Text>
      </View>
      {bill ? <Section title={t('Bill or warranty card')}><ZoomableImage url={bill} height={300} label={t('Show the bill larger')} /></Section> : null}
      {photo ? <Section title={t('The item')}><ZoomableImage url={photo} height={240} label={t('Show the photo larger')} /></Section> : null}
      <Surface>
        <ListRow first title={formatDay(warranty.boughtOn)} subtitle={t('Bought on')} />
        {warranty.shop ? <ListRow title={warranty.shop} subtitle={t('Shop')} /> : null}
        {warranty.price !== null ? <ListRow title={formatMoney(warranty.price, currency)} subtitle={t('Price')} /> : null}
        {warranty.serial ? <ListRow title={warranty.serial} subtitle={t('Serial number')} /> : null}
        {warranty.replacedOn.length ? <ListRow title={warranty.replacedOn.map((d) => formatDay(d)).join(', ')} subtitle={t('Replaced by the shop')} /> : null}
        {warranty.notes ? <ListRow title={warranty.notes} subtitle={t('Notes')} /> : null}
        {product ? <ListRow title={product.name} subtitle={t('In the inventory')} onPress={() => router.push(`/products/${product._id}`)} /> : null}
        <ListRow title={nameOf(warranty.createdBy) ?? t('You')} subtitle={t('Added by')} />
      </Surface>
      {canEdit ? <View className="gap-2.5"><SecondaryButton icon={RefreshCw} label={t('Got a replacement')} onPress={() => setReplacing(true)} /><DangerButton label={t('Delete warranty')} onPress={() => void remove()} /></View> : null}
      {replacing ? <ReplaceSheet warranty={warranty} onClose={() => setReplacing(false)} /> : null}
    </Screen>
  );
}
