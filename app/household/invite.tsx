import { useState } from 'react';
import { Share, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { enterPop } from '@/animations/presets';
import { formatDay } from '@shared/dates';
import { ListRow, PrimaryButton, Screen, SecondaryButton, Surface, Text } from '@/components';
import { ROLE_DETAIL, ROLE_LABEL } from '@/features/household/roles';
import { useHousehold } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { api } from '@/services/api';
import { useColors } from '@/theme/colors';
import { attempt } from '@/utils/attempt';
import { Check } from 'lucide-react-native';

type Invitable = keyof typeof ROLE_DETAIL;

export default function Invite() {
  const t = useT();
  const c = useColors();
  const { household, role: mine } = useHousehold();
  const [role, setRole] = useState<Invitable>('member');
  const [invite, setInvite] = useState<{ code: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const pretty = invite ? `${invite.code.slice(0, 4)}-${invite.code.slice(4)}` : '';

  const create = async () => {
    setBusy(true);
    await attempt(async () => setInvite(await api<{ code: string; expiresAt: string }>('/households/current/invitations', { method: 'POST', householdId: household?._id, body: { role } })));
    setBusy(false);
  };
  const share = () => void attempt(() => Share.share({ message: t('Join {home} on HomeStock. Install the app, choose “Join my family” and enter this code: {code}', { home: household?.name ?? '', code: pretty }) }));

  if (invite) {
    return (
      <Screen title={t('Invitation')} footer={<><PrimaryButton label={t('Send the code')} onPress={share} /><SecondaryButton label={t('Invite someone else')} onPress={() => setInvite(null)} /></>}>
        <Animated.View entering={enterPop} className="items-center gap-3 rounded-[26px] bg-forest px-6 py-10">
          <Text variant="label" tone="none" className="text-leaf">{t(ROLE_LABEL[role])}</Text>
          <Text variant="display" tone="ivory" selectable adjustsFontSizeToFit numberOfLines={1} style={{ letterSpacing: 4 }} accessibilityLabel={pretty.split('').join(' ')}>{pretty}</Text>
          <Text variant="label" tone="ivory">{t('Works once, until {date}', { date: formatDay(invite.expiresAt.slice(0, 10), { year: false }) })}</Text>
        </Animated.View>
        <Text tone="muted">{t('Send it only to the person you want to invite. For safety, the code is not shown again later.')}</Text>
      </Screen>
    );
  }
  return (
    <Screen title={t('Invite someone')} footer={<PrimaryButton label={t('Create code')} loading={busy} onPress={() => void create()} />}>
      <Text tone="muted">{t('What may this person do?')}</Text>
      <Surface>
        {(Object.keys(ROLE_DETAIL) as Invitable[]).filter((r) => r !== 'admin' || mine === 'owner').map((r, i) => (
          <ListRow key={r} first={i === 0} title={t(ROLE_LABEL[r])} subtitle={t(ROLE_DETAIL[r])} chevron={false} right={<View className="w-6">{role === r ? <Check size={22} color={c.accent} /> : null}</View>} onPress={() => setRole(r)} />
        ))}
      </Surface>
    </Screen>
  );
}
