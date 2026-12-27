import { useRouter } from 'expo-router';
import { BadgeCheck, CircleSlash, Clock, type LucideIcon } from 'lucide-react-native';
import { View } from 'react-native';
import { formatDay } from '@shared/dates';
import type { Warranty } from '@shared/types';
import { warrantyDaysLeft, warrantyState, type WarrantyState } from '@shared/warranty';
import { Press, ProductImage, Text } from '@/components';
import { useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { useData } from '@/stores/data';
import { useColors } from '@/theme/colors';
import { warrantyPhoto } from './photos';

const LOOK: Record<WarrantyState, { box: string; tone: 'accent' | 'warn' | 'muted'; icon: LucideIcon }> = {
  covered: { box: 'bg-tint', tone: 'accent', icon: BadgeCheck }, ending: { box: 'bg-warn-tint', tone: 'warn', icon: Clock }, ended: { box: 'bg-sunken', tone: 'muted', icon: CircleSlash },
};

/** Says it in words and with an icon; colour only supports it. */
export function WarrantyTag({ warranty }: { warranty: Warranty }) {
  const t = useT();
  const c = useColors();
  const today = useToday();
  const state = warrantyState(warranty, today);
  const days = warrantyDaysLeft(warranty, today);
  const date = formatDay(warranty.endsOn);
  const { box, tone, icon: Icon } = LOOK[state];
  const text = state === 'ended' ? t('Ended {date}', { date }) : state === 'covered' ? t('Until {date}', { date }) : days === 0 ? t('Last day today') : t('{n} days left', { n: days });
  return (
    <View className={`max-w-full flex-row items-center gap-1.5 self-start rounded-2xl px-2.5 py-1 ${box}`}>
      <Icon size={14} color={tone === 'accent' ? c.accent : tone === 'warn' ? c.warnInk : c.muted} />
      <Text variant="captionStrong" tone={tone} className="shrink">{text}</Text>
    </View>
  );
}

export function WarrantyCard({ warranty: w }: { warranty: Warranty }) {
  const t = useT();
  const router = useRouter();
  const pending = useData((s) => s.pending);
  const bought = t('bought {date}', { date: formatDay(w.boughtOn) });
  return (
    <Press scale={0.985} onPress={() => router.push(`/warranties/${w._id}`)} accessibilityLabel={`${w.name}, ${w.shop || bought}`} className="flex-row items-center gap-3.5 rounded-card bg-surface p-3.5">
      <ProductImage url={warrantyPhoto(w, 'imageUrl', pending) ?? warrantyPhoto(w, 'billUrl', pending)} icon="warranty" size={64} />
      <View className="flex-1 gap-1">
        <Text variant="strong" numberOfLines={2}>{w.name}</Text>
        <Text variant="caption" tone="muted" numberOfLines={2}>{[w.shop, bought].filter(Boolean).join('  ·  ')}</Text>
        <WarrantyTag warranty={w} />
      </View>
    </Press>
  );
}
