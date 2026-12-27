import { useFocusEffect, useRouter } from 'expo-router';
import { Crown, Pencil, Ticket, Trash2, UserMinus, UserPlus } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { formatDay } from '@shared/dates';
import type { Member, Role } from '@shared/types';
import { Avatar, BottomSheet, DangerButton, ListRow, OptionSheet, PrimaryButton, Screen, Section, Surface, Text, TextField } from '@/components';
import { ROLE_DETAIL, ROLE_LABEL } from '@/features/household/roles';
import { useHousehold } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { api } from '@/services/api';
import { useData } from '@/stores/data';
import { deleteHousehold, leaveHousehold, unsyncedCount } from '@/stores/session';
import { syncNow } from '@/stores/sync';
import { confirm } from '@/stores/ui';
import { attempt } from '@/utils/attempt';

interface Invitation { _id: string; role: Role; expiresAt: string }
const RANK: Record<Role, number> = { owner: 0, admin: 1, member: 2, viewer: 3 };

export default function Family() {
  const t = useT();
  const router = useRouter();
  const { household, me, role, allowed } = useHousehold();
  const members = useData((s) => s.view.householdMembers);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [chosen, setChosen] = useState<Member | null>(null);
  const [roleOpen, setRoleOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const id = household?._id;
  const manage = allowed('members');

  const load = useCallback(() => {
    if (!id || !manage) return;
    api<{ invitations: Invitation[] }>('/households/current/invitations', { householdId: id }).then((r) => setInvitations(r.invitations), () => undefined);
  }, [id, manage]);
  useFocusEffect(load);
  if (!household || !id) return null;

  const list = Object.values(members).sort((a, b) => RANK[a.role] - RANK[b.role] || a.name.localeCompare(b.name));
  /** Owners manage everyone; managers manage members and viewers. */
  const canManage = (m: Member) => manage && m.userId !== me?.userId && m.role !== 'owner' && (role === 'owner' || m.role !== 'admin');
  const call = async (work: () => Promise<unknown>, done: string) => { setChosen(null); if (await attempt(work, done)) await syncNow(); };
  const remove = async (m: Member) => {
    setChosen(null);
    if (await confirm({ title: t('Remove {name}?', { name: m.name }), message: t('They can no longer see this home. What they added stays.'), confirm: t('Remove'), danger: true })) await call(() => api(`/households/current/members/${m._id}`, { method: 'DELETE', householdId: id }), t('{name} was removed', { name: m.name }));
  };
  const transfer = async (m: Member) => {
    setChosen(null);
    if (await confirm({ title: t('Make {name} the owner?', { name: m.name }), message: t('You become a manager. Only the new owner can change this back.'), confirm: t('Make owner'), danger: true })) await call(() => api('/households/current/transfer', { method: 'POST', householdId: id, body: { memberId: m._id } }), t('{name} is now the owner', { name: m.name }));
  };
  const leave = async () => {
    const unsent = await unsyncedCount();
    if (await confirm({ title: t('Leave {name}?', { name: household.name }), message: unsent ? t('{n} changes have not been sent yet and will be lost. Connect to the internet first to keep them.', { n: unsent }) : t('You need a new invitation to come back.'), confirm: t('Leave'), danger: true })) await attempt(() => leaveHousehold(id), t('You left {name}', { name: household.name }));
  };
  const destroy = async () => { setBusy(true); const ok = await attempt(() => deleteHousehold(id, password), t('Home deleted')); setBusy(false); if (ok) setDeleting(false); };

  return (
    <Screen title={t('Family')} subtitle={household.name} refresh footer={manage ? <PrimaryButton icon={UserPlus} label={t('Invite someone')} onPress={() => router.push('/household/invite')} /> : undefined}>
      <Surface>
        {list.map((m, i) => <ListRow key={m._id} first={i === 0} left={<Avatar name={m.name} id={m.userId} size={42} />} title={m.userId === me?.userId ? `${m.name} (${t('you')})` : m.name} subtitle={t(ROLE_LABEL[m.role])} onPress={canManage(m) ? () => setChosen(m) : undefined} />)}
      </Surface>
      {manage && invitations.length ? (
        <Section title={t('Open invitations')}>
          <Surface>{invitations.map((i, n) => <ListRow key={i._id} first={n === 0} icon={Ticket} title={t(ROLE_LABEL[i.role])} subtitle={t('Works until {date}', { date: formatDay(i.expiresAt.slice(0, 10), { year: false }) })} chevron={false} right={<Text variant="strong" tone="danger">{t('Cancel')}</Text>} onPress={() => void attempt(() => api(`/households/current/invitations/${i._id}`, { method: 'DELETE', householdId: id }), t('Invitation cancelled')).then(load)} />)}</Surface>
        </Section>
      ) : null}
      {allowed('household') ? <Surface><ListRow first icon={Pencil} title={t('Name, place and currency')} onPress={() => router.push('/household/edit')} /></Surface> : null}
      {role === 'owner' ? <DangerButton label={t('Delete this home')} onPress={() => { setPassword(''); setDeleting(true); }} /> : <DangerButton label={t('Leave this home')} onPress={() => void leave()} />}

      <BottomSheet open={!!chosen && !roleOpen} onClose={() => setChosen(null)} title={chosen?.name}>
        {chosen ? (
          <Surface>
            <ListRow first icon={Pencil} title={t('Change role')} subtitle={t(ROLE_LABEL[chosen.role])} onPress={() => setRoleOpen(true)} />
            {role === 'owner' ? <ListRow icon={Crown} title={t('Make owner')} onPress={() => void transfer(chosen)} /> : null}
            <ListRow icon={UserMinus} tone="danger" title={t('Remove from this home')} onPress={() => void remove(chosen)} />
          </Surface>
        ) : null}
      </BottomSheet>
      <OptionSheet open={roleOpen} onClose={() => setRoleOpen(false)} title={t('Change role')} value={chosen?.role ?? 'member'} options={(Object.keys(ROLE_DETAIL) as (keyof typeof ROLE_DETAIL)[]).filter((r) => r !== 'admin' || role === 'owner').map((r) => ({ value: r as Role, label: t(ROLE_LABEL[r]), detail: t(ROLE_DETAIL[r]) }))}
        onSelect={(next) => { if (chosen) void call(() => api(`/households/current/members/${chosen._id}`, { method: 'PATCH', householdId: id, body: { role: next } }), t('Role changed')); }} />
      <BottomSheet open={deleting} onClose={() => setDeleting(false)} title={t('Delete {name}?', { name: household.name })} footer={<DangerButton label={t('Delete for everyone')} disabled={!password} loading={busy} onPress={() => void destroy()} />}>
        <Text>{t('The inventory, expenses and lists are deleted for all {n} members. This cannot be undone.', { n: list.length })}</Text>
        <ListRow first icon={Trash2} title={t('Want a copy first?')} subtitle={t('Export it under Your data')} onPress={() => { setDeleting(false); router.push('/settings/privacy'); }} />
        <TextField label={t('Your password')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" />
      </BottomSheet>
    </Screen>
  );
}
