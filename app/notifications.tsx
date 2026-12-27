import { useRouter, type Href } from 'expo-router';
import { CalendarClock, PackageOpen, Settings2, Users, WalletCards, type LucideIcon } from 'lucide-react-native';
import { useEffect } from 'react';
import { View } from 'react-native';
import type { AppNotification } from '@shared/types';
import { EmptyState, ErrorState, IconButton, LoadingSkeleton, Press, Screen, Surface, Text, TextButton } from '@/components';
import { ReminderPrompt } from '@/features/notifications/ReminderPrompt';
import { useT } from '@/i18n';
import { useInbox } from '@/stores/inbox';
import { useColors } from '@/theme/colors';

const ICON: Record<AppNotification['type'], LucideIcon> = { expiry: CalendarClock, lowStock: PackageOpen, budget: WalletCards, family: Users };

export default function Notifications() {
  const t = useT();
  const c = useColors();
  const router = useRouter();
  const { items, unread, loading, failed, refresh, markRead } = useInbox();
  useEffect(() => { void refresh(); }, [refresh]);
  const ago = (iso: string) => {
    const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
    if (minutes < 1) return t('just now');
    if (minutes < 60) return t('{n} min ago', { n: minutes });
    if (minutes < 1440) return t('{n} h ago', { n: Math.floor(minutes / 60) });
    return t('{n} days ago', { n: Math.floor(minutes / 1440) });
  };
  const open = (n: AppNotification) => { if (!n.read) void markRead([n._id]); if (n.route?.startsWith('/')) router.push(n.route as Href); };
  return (
    <Screen title={t('Notifications')} refresh actions={<IconButton icon={Settings2} label={t('Notification settings')} onPress={() => router.push('/settings/notifications')} />}>
      <ReminderPrompt />
      {unread ? <View className="items-end"><TextButton compact label={t('Mark all as read')} onPress={() => void markRead()} /></View> : null}
      {items.length ? (
        <Surface>
          {items.map((n, i) => {
            const Icon = ICON[n.type];
            return (
              <Press key={n._id} scale={0.99} onPress={() => open(n)} accessibilityLabel={`${n.read ? '' : `${t('New')}. `}${t(n.title)}. ${t(n.body)}`} className={`flex-row gap-3.5 px-4 py-3.5 ${i ? 'border-t border-line' : ''}`}>
                <View className="h-10 w-10 items-center justify-center rounded-full bg-tint"><Icon size={20} color={c.accent} /></View>
                <View className="flex-1 gap-0.5"><Text variant={n.read ? 'body' : 'strong'}>{t(n.title)}</Text>{n.body ? <Text variant="label" tone="muted">{t(n.body)}</Text> : null}<Text variant="caption" tone="muted">{ago(n.createdAt)}</Text></View>
                {n.read ? null : <View className="mt-2 h-2.5 w-2.5 rounded-full bg-accent" />}
              </Press>
            );
          })}
        </Surface>
      ) : loading ? <LoadingSkeleton count={4} /> : failed ? <ErrorState onRetry={() => void refresh()} /> : <EmptyState illustration="bell" title={t('No notifications')} message={t('News about expiring food, your budget and your family appears here.')} />}
    </Screen>
  );
}
