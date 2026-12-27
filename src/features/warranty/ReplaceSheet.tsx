import { useState } from 'react';
import type { Warranty } from '@shared/types';
import { endOf, type Term } from '@shared/warranty';
import { BottomSheet, DatePicker, PrimaryButton, Text } from '@/components';
import { useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { dispatch } from '@/stores/data';
import { attempt } from '@/utils/attempt';
import { TermField } from './TermField';

/** Mounted only while open, so it always starts from the current record. */
export function ReplaceSheet({ warranty, onClose }: { warranty: Warranty; onClose: () => void }) {
  const t = useT();
  const today = useToday();
  const [open, setOpen] = useState(true);
  const [day, setDay] = useState(today);
  const [term, setTerm] = useState<Term>({ choice: 'keep', other: null });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const close = () => { setOpen(false); setTimeout(onClose, 220); };
  const save = async () => {
    const endsOn = endOf(term, day, warranty.endsOn);
    if (!endsOn) { setError(t('Choose the last day of the warranty')); return; }
    setBusy(true);
    const ok = await attempt(() => dispatch('warranty.replace', { warrantyId: warranty._id, day, endsOn }), t('Replacement saved'));
    setBusy(false);
    if (ok) close();
  };
  return (
    <BottomSheet open={open} onClose={close} title={t('Got a replacement')} footer={<PrimaryButton label={t('Save')} loading={busy} onPress={() => void save()} />}>
      <DatePicker dayOnly label={t('When did you get it?')} value={{ value: day, precision: 'day' }} onChange={(d) => { if (d) setDay(d.value); }} today={today} min={warranty.boughtOn} max={today} quick={[{ label: t('Today'), days: 0 }, { label: t('Yesterday'), days: -1 }]} />
      <TermField label={t('Warranty of the new one')} term={term} onChange={(v) => { setError(undefined); setTerm(v); }} from={day} keep={warranty.endsOn} today={today} error={error} />
      <Text variant="caption" tone="muted">{t('Many shops keep the first end date. Ask them, and choose a new length if the warranty starts again.')}</Text>
    </BottomSheet>
  );
}
