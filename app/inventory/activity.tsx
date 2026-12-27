import { useMemo, useState } from 'react';
import { formatDay } from '@shared/dates';
import { EmptyState, FilterChips, Screen, Section, Surface, TextButton } from '@/components';
import { ActivityRow } from '@/features/dashboard/widgets';
import { useHousehold } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { useData } from '@/stores/data';

const localDay = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export default function ActivityLog() {
  const t = useT();
  const logs = useData((s) => s.view.auditLogs);
  const members = useData((s) => s.view.householdMembers);
  const { me } = useHousehold();
  const [who, setWho] = useState('all');
  const [limit, setLimit] = useState(40);
  const list = useMemo(() => Object.values(logs).filter((a) => who === 'all' || a.userId === who).sort((a, b) => b.at.localeCompare(a.at)), [logs, who]);
  const days = useMemo(() => {
    const map = new Map<string, typeof list>();
    for (const a of list.slice(0, limit)) { const d = localDay(a.at); map.set(d, [...(map.get(d) ?? []), a]); }
    return [...map];
  }, [list, limit]);
  const people = Object.values(members);
  return (
    <Screen title={t('Activity')} refresh>
      {people.length > 1 ? <FilterChips value={who} onChange={setWho} options={[{ value: 'all', label: t('Everyone') }, ...people.map((m) => ({ value: m.userId, label: m.userId === me?.userId ? t('You') : m.name }))]} /> : null}
      {days.map(([day, items]) => <Section key={day} title={formatDay(day)}><Surface>{items.map((a, i) => <ActivityRow key={a._id} activity={a} first={i === 0} />)}</Surface></Section>)}
      {list.length > limit ? <TextButton label={t('Show more')} onPress={() => setLimit(limit + 40)} /> : null}
      {!list.length ? <EmptyState illustration="list" title={t('Nothing here yet')} message={t('What your family adds, uses and buys is listed here.')} /> : null}
    </Screen>
  );
}
