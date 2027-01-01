import { useRouter, type Href } from 'expo-router';
import { BadgeCheck, Bell, CalendarClock, Check, CloudCheck, CloudUpload, History, House, LayoutDashboard, Leaf, Lock, LogOut, Mic, Palette, Plus, ShieldCheck, ShoppingCart, Tags, Users, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { Avatar, BottomSheet, ListRow, Press, Screen, Section, Surface, Text } from '@/components';
import { ROLE_LABEL } from '@/features/household/roles';
import { useHousehold } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { useData } from '@/stores/data';
import { logout, selectHousehold, unsyncedCount, useSession } from '@/stores/session';
import { useSync } from '@/stores/sync';
import { confirm } from '@/stores/ui';

interface Entry { title: string; icon: LucideIcon; to: Href; subtitle?: string }

export default function More() {
  const t = useT();
  const router = useRouter();
  const user = useSession((s) => s.user);
  const households = useSession((s) => s.households);
  const { household, role } = useHousehold();
  const waiting = useData((s) => s.pending.length);
  const lastSyncedAt = useSync((s) => s.lastSyncedAt);
  const [switching, setSwitching] = useState(false);

  const signOut = async () => {
    const unsent = await unsyncedCount();
    const ok = await confirm({
      title: t('Log out?'), confirm: t('Log out'), danger: unsent > 0,
      message: unsent ? t('{n} changes have not been sent yet and will be lost. Connect to the internet first to keep them.', { n: unsent }) : t('Everything is saved. You can log in again at any time.'),
    });
    if (ok) await logout();
  };
  const group = (entries: Entry[]) => <Surface>{entries.map((e, i) => <ListRow key={e.title} first={i === 0} title={e.title} subtitle={e.subtitle} icon={e.icon} onPress={() => router.push(e.to)} />)}</Surface>;

  return (
    <Screen tabs title={t('More')} back={false}>
      <Press scale={0.985} onPress={() => router.push('/settings/profile')} accessibilityLabel={t('Your profile')} className="flex-row items-center gap-4 rounded-card bg-surface p-4">
        <Avatar name={user?.name ?? ''} id={user?._id ?? ''} size={56} />
        <View className="flex-1"><Text variant="subheading">{user?.name}</Text><Text variant="label" tone="muted" numberOfLines={1}>{user?.email}</Text></View>
      </Press>
      <Surface>
        <ListRow first icon={House} title={household?.name ?? ''} subtitle={[role && t(ROLE_LABEL[role]), household?.location].filter(Boolean).join('  ·  ')} onPress={() => setSwitching(true)} right={<Text variant="strong" tone="accent">{households.length > 1 ? t('Switch') : ''}</Text>} />
        <ListRow icon={Users} title={t('Family')} subtitle={t('Members, invitations and roles')} onPress={() => router.push('/household')} />
      </Surface>
      <Section title={t('Tools')}>
        {group([
          { title: t('Shopping lists'), icon: ShoppingCart, to: '/shopping' }, { title: t('Expiry dates'), icon: CalendarClock, to: '/expiry' },
          { title: t('Warranties'), icon: BadgeCheck, to: '/warranties', subtitle: t('Bills and end dates of things you bought') }, { title: t('Waste'), icon: Leaf, to: '/analytics/waste' },
          { title: t('Voice commands'), icon: Mic, to: '/voice' }, { title: t('Activity'), icon: History, to: '/inventory/activity' },
          { title: t('Categories and places'), icon: Tags, to: '/inventory/groups' },
        ])}
      </Section>
      <Section title={t('Settings')}>
        {group([
          { title: t('Notifications'), icon: Bell, to: '/settings/notifications' }, { title: t('Language and appearance'), icon: Palette, to: '/settings/appearance' }, { title: t('Home screen'), icon: LayoutDashboard, to: '/settings/dashboard' },
          { title: t('Password and devices'), icon: Lock, to: '/settings/security' }, { title: t('Your data'), icon: ShieldCheck, to: '/settings/privacy' },
          { title: t('Sync'), icon: waiting ? CloudUpload : CloudCheck, to: '/settings/sync', subtitle: waiting ? t('{n} changes waiting', { n: waiting }) : lastSyncedAt ? t('Everything is up to date') : undefined },
        ])}
      </Section>
      <Surface><ListRow first icon={LogOut} title={t('Log out')} tone="danger" chevron={false} onPress={() => void signOut()} /></Surface>

      <BottomSheet open={switching} onClose={() => setSwitching(false)} title={t('Your homes')}>
        <Surface>
          {households.map((h, i) => <ListRow key={h.household._id} first={i === 0} icon={h.household._id === household?._id ? Check : House} title={h.household._id === household?._id ? household.name : h.household.name} subtitle={t(ROLE_LABEL[h.role])} chevron={false} onPress={() => { setSwitching(false); if (h.household._id !== household?._id) void selectHousehold(h.household._id).then(() => router.navigate('/')); }} />)}
          <ListRow icon={Plus} title={t('Add or join another home')} onPress={() => { setSwitching(false); router.push('/household/add'); }} />
        </Surface>
      </BottomSheet>
    </Screen>
  );
}
