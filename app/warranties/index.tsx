import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { searchWarranties, sortWarranties, warrantyState, type WarrantyState } from '@shared/warranty';
import { EmptyState, LoadingSkeleton, PrimaryButton, Screen, SearchBar, Section } from '@/components';
import { WarrantyCard } from '@/features/warranty/WarrantyCard';
import { useHousehold, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { useData } from '@/stores/data';

const GROUPS: { state: WarrantyState; title: string }[] = [{ state: 'ending', title: 'Ending soon' }, { state: 'covered', title: 'Under warranty' }, { state: 'ended', title: 'Ended' }];

export default function Warranties() {
  const t = useT();
  const router = useRouter();
  const today = useToday();
  const { allowed } = useHousehold();
  const all = useData((s) => s.view.warranties);
  const downloaded = useData((s) => s.downloaded);
  const [query, setQuery] = useState('');
  const total = Object.keys(all).length;
  const found = useMemo(() => sortWarranties(searchWarranties(Object.values(all), query), today), [all, query, today]);
  const add = allowed('inventory') ? <PrimaryButton label={t('Add a warranty')} onPress={() => router.push('/warranties/edit')} /> : undefined;
  return (
    <Screen title={t('Warranties')} refresh footer={total ? add : undefined}>
      {!downloaded ? <LoadingSkeleton count={3} height={92} /> : !total ? (
        <EmptyState illustration="warranty" title={t('No warranties yet')} message={t('Bought a bulb, an iron or a phone? Keep a photo of the bill here. If it stops working, you can see at once whether it is still under warranty.')} action={add} />
      ) : (
        <>
          <SearchBar value={query} onChange={setQuery} placeholder={t('Search item or shop')} />
          {GROUPS.map(({ state, title }) => {
            const list = found.filter((w) => warrantyState(w, today) === state);
            return list.length ? <Section key={state} title={t(title)}>{list.map((w) => <WarrantyCard key={w._id} warranty={w} />)}</Section> : null;
          })}
          {!found.length ? <EmptyState illustration="warranty" title={t('Nothing matches')} message={t('Try another word.')} /> : null}
        </>
      )}
    </Screen>
  );
}
