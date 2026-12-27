import { useRouter } from 'expo-router';
import { Bell, Mic } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { enterItem } from '@/animations/presets';
import { Avatar, EmptyState, IconButton, LoadingSkeleton, Press, PrimaryButton, Screen, SecondaryButton, Text, TextButton } from '@/components';
import { BudgetHero, ExpiringSoon, Overview, QuickActions, RecentActivity, Suggestions } from '@/features/dashboard/widgets';
import { ReminderPrompt } from '@/features/notifications/ReminderPrompt';
import { useHousehold } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { useData } from '@/stores/data';
import { useInbox } from '@/stores/inbox';
import { useSession } from '@/stores/session';
import { useSettings, type Widget } from '@/stores/settings';

const WIDGET: Record<Widget, () => ReactNode> = {
  budget: () => <BudgetHero />, overview: () => <Overview />, expiring: () => <ExpiringSoon />, suggestions: () => <Suggestions />, activity: () => <RecentActivity />,
};

export default function Home() {
  const t = useT();
  const router = useRouter();
  const user = useSession((s) => s.user);
  const { household, allowed } = useHousehold();
  const unread = useInbox((s) => s.unread);
  const widgets = useSettings((s) => s.widgets);
  const downloaded = useData((s) => s.downloaded);
  const empty = useData((s) => !Object.keys(s.view.products).length && !Object.keys(s.view.expenses).length);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('Good morning') : hour < 17 ? t('Good afternoon') : t('Good evening');
  const first = user?.name.split(' ')[0] ?? '';

  return (
    <Screen tabs refresh>
      <View className="flex-row items-center gap-3 pt-3">
        <Press onPress={() => router.push('/settings/profile')} accessibilityLabel={t('Your profile')}><Avatar name={user?.name ?? ''} id={user?._id ?? ''} size={48} /></Press>
        <View className="flex-1">
          <Text variant="label" tone="muted" numberOfLines={1}>{greeting}, {first}</Text>
          <Text variant="heading" numberOfLines={1}>{household?.name ?? ''}</Text>
        </View>
        <IconButton icon={Mic} label={t('Voice commands')} onPress={() => router.push('/voice')} />
        <IconButton icon={Bell} label={t('Notifications')} badge={unread} onPress={() => router.push('/notifications')} />
      </View>
      {!downloaded ? <LoadingSkeleton count={4} height={110} /> : empty ? (
        <>
          <BudgetHero />
          <EmptyState title={allowed('inventory') ? t('What is in your kitchen?') : t('No products yet')} message={allowed('inventory') ? t('Start with something you use every day. Scan its barcode and we fill in the rest.') : t('You will see products here as soon as your family adds them.')}
            action={!allowed('inventory') ? undefined : <View className="gap-2.5"><PrimaryButton label={t('Scan a product')} onPress={() => router.push('/scan')} /><SecondaryButton label={t('Type it in')} onPress={() => router.push('/products/confirm?manual=1')} /></View>} />
        </>
      ) : (
        <>
          {widgets.slice(0, 1).map((w) => <Animated.View key={w} entering={enterItem(0)}>{WIDGET[w]()}</Animated.View>)}
          <QuickActions />
          <ReminderPrompt />
          {widgets.slice(1).map((w, i) => <Animated.View key={w} entering={enterItem(i + 1)}>{WIDGET[w]()}</Animated.View>)}
          <TextButton label={t('Change what is shown here')} onPress={() => router.push('/settings/dashboard')} />
        </>
      )}
    </Screen>
  );
}
