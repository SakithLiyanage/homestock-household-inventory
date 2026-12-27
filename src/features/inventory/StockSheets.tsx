import { useState } from 'react';
import { View } from 'react-native';
import { daysUntilExpiry } from '@shared/inventory';
import { formatMoney, formatQty, proportionalValue } from '@shared/numbers';
import { WASTE_REASONS, type Batch, type Product, type WasteReason } from '@shared/types';
import { BottomSheet, DangerButton, FilterChips, OptionField, PrimaryButton, QuantitySelector, SecondaryButton, stepFor, Text } from '@/components';
import { useHousehold, useLocations, useToday } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { consume, discard, moveBatch } from './actions';

export const REASON_LABEL: Record<WasteReason, string> = {
  expired: 'Expired', spoiled: 'Went bad early', damaged: 'Damaged', disliked: 'Nobody liked it', excess: 'Too much', other: 'Other reason',
};

/** Takes stock from one batch, or from whatever expires first when no batch is given. */
export function ConsumeSheet({ product, batch, available, onClose }: { product: Product; batch?: Batch; available: number; onClose: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [quantity, setQuantity] = useState(Math.min(stepFor(product.unit), available));
  const close = () => { setOpen(false); setTimeout(onClose, 220); };
  const go = async (amount: number) => { setBusy(true); const ok = await consume(product, amount, batch?._id); setBusy(false); if (ok) close(); };
  return (
    <BottomSheet open={open} onClose={close} title={t('How much did you use?')} footer={(
      <View className="gap-2">
        <PrimaryButton label={t('Use {amount}', { amount: formatQty(quantity, t(product.unit)) })} disabled={quantity <= 0} loading={busy} onPress={() => void go(quantity)} />
        {quantity < available ? <SecondaryButton label={t('We finished it')} disabled={busy} onPress={() => void go(available)} /> : null}
      </View>
    )}>
      <Text tone="muted">{product.name}  ·  {t('{amount} at home', { amount: formatQty(available, t(product.unit)) })}</Text>
      <QuantitySelector label={product.name} value={quantity} onChange={setQuantity} unit={product.unit} step={stepFor(product.unit)} max={available} />
      {batch ? null : <Text variant="caption" tone="muted">{t('Taken from the packet that expires first.')}</Text>}
    </BottomSheet>
  );
}

export function DiscardSheet({ product, batch, onClose }: { product: Product; batch: Batch; onClose: () => void }) {
  const t = useT();
  const { currency } = useHousehold();
  const left = daysUntilExpiry(batch.expiry, useToday());
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [quantity, setQuantity] = useState(batch.quantity);
  const [reason, setReason] = useState<WasteReason>(left !== null && left < 0 ? 'expired' : 'spoiled');
  const close = () => { setOpen(false); setTimeout(onClose, 220); };
  const value = proportionalValue(batch.purchasePrice, batch.initialQuantity, quantity);
  return (
    <BottomSheet open={open} onClose={close} title={t('Throw away')} footer={(
      <DangerButton label={t('Discard {amount}', { amount: formatQty(quantity, t(product.unit)) })} disabled={quantity <= 0} loading={busy} onPress={async () => { setBusy(true); const ok = await discard(product, batch, quantity, reason); setBusy(false); if (ok) close(); }} />
    )}>
      <Text tone="muted">{product.name}{batch.purchasePrice !== null ? `  ·  ${t('worth {amount}', { amount: formatMoney(value, currency) })}` : ''}</Text>
      <QuantitySelector label={product.name} value={quantity} onChange={setQuantity} unit={product.unit} step={stepFor(product.unit)} max={batch.quantity} />
      <View className="gap-2">
        <Text variant="label">{t('Why?')}</Text>
        <FilterChips inset={false} value={reason} onChange={setReason} options={WASTE_REASONS.map((r) => ({ value: r, label: t(REASON_LABEL[r]) }))} />
      </View>
    </BottomSheet>
  );
}

export function MoveSheet({ product, batch, onClose }: { product: Product; batch: Batch; onClose: () => void }) {
  const t = useT();
  const locations = useLocations();
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [quantity, setQuantity] = useState(batch.quantity);
  const [target, setTarget] = useState<string | null>(null);
  const close = () => { setOpen(false); setTimeout(onClose, 220); };
  return (
    <BottomSheet open={open} onClose={close} title={t('Move to another place')} footer={(
      <PrimaryButton label={t('Move')} disabled={!target || quantity <= 0} loading={busy} onPress={async () => { if (!target) return; setBusy(true); const ok = await moveBatch(batch, quantity, target); setBusy(false); if (ok) close(); }} />
    )}>
      <Text tone="muted">{product.name}  ·  {t('now in {place}', { place: locations.label(batch.locationId) })}</Text>
      <OptionField label={t('New place')} options={locations.options.filter((o) => o.value !== batch.locationId)} value={target} onChange={setTarget} onCreate={locations.create} />
      <QuantitySelector label={t('Amount')} value={quantity} onChange={setQuantity} unit={product.unit} step={stepFor(product.unit)} max={batch.quantity} />
    </BottomSheet>
  );
}
