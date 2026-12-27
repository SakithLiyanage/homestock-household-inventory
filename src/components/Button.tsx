import { Children, type ReactNode } from 'react';
import { ActivityIndicator, useWindowDimensions, View } from 'react-native';
import { useColors } from '@/theme/colors';
import { NotificationBadge } from './NotificationBadge';
import type { LucideIcon } from './Icon';
import { Press } from './Press';
import { Text } from './Text';

interface ButtonProps {
  label: string;
  onPress: () => void;
  icon?: LucideIcon;
  loading?: boolean;
  disabled?: boolean;
  compact?: boolean;
  accessibilityHint?: string;
}
type Kind = 'primary' | 'secondary' | 'danger' | 'plain';
const BOX: Record<Kind, string> = { primary: 'bg-primary', secondary: 'bg-tint', danger: 'bg-danger-tint', plain: '' };
const TONE = { primary: 'onPrimary', secondary: 'accent', danger: 'danger', plain: 'accent' } as const;

function Base({ kind, label, onPress, icon: Icon, loading, disabled, compact, ...props }: ButtonProps & { kind: Kind }) {
  const c = useColors();
  const color = { primary: c.onPrimary, secondary: c.accent, danger: c.dangerInk, plain: c.accent }[kind];
  return (
    <Press
      onPress={onPress} disabled={disabled || loading} feedback accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, busy: !!loading }} {...props}
      className={`flex-row items-center justify-center gap-2 rounded-field ${BOX[kind]} ${compact ? 'min-h-[44px] px-4 py-2' : 'min-h-[54px] px-5 py-3'}`}
    >
      {loading ? <ActivityIndicator color={color} /> : Icon ? <Icon size={compact ? 18 : 20} color={color} /> : null}
      <Text variant="strong" tone={TONE[kind]} className="shrink text-center">{label}</Text>
    </Press>
  );
}
export const PrimaryButton = (p: ButtonProps) => <Base kind="primary" {...p} />;
export const SecondaryButton = (p: ButtonProps) => <Base kind="secondary" {...p} />;
export const DangerButton = (p: ButtonProps) => <Base kind="danger" {...p} />;
export const TextButton = (p: ButtonProps) => <Base kind="plain" {...p} />;

/** Two buttons side by side, or one above the other when the phone's text is large. */
export function ButtonPair({ children }: { children: ReactNode }) {
  const stacked = useWindowDimensions().fontScale > 1.25;
  return <View className={stacked ? 'gap-2' : 'flex-row gap-2.5'}>{Children.map(children, (child) => (child ? <View className={stacked ? '' : 'flex-1'}>{child}</View> : null))}</View>;
}

interface IconButtonProps { icon: LucideIcon; label: string; onPress: () => void; badge?: number; active?: boolean; onDark?: boolean; disabled?: boolean }
/** `label` is read aloud by screen readers; icons alone are never enough. */
export function IconButton({ icon: Icon, label, onPress, badge, active, onDark, disabled }: IconButtonProps) {
  const c = useColors();
  const box = onDark ? (active ? 'bg-ivory' : 'bg-black/40') : active ? 'bg-primary' : 'bg-surface';
  const color = onDark ? (active ? '#183D32' : '#FFFFFF') : active ? c.onPrimary : c.ink;
  return (
    <Press onPress={onPress} disabled={disabled} feedback accessibilityLabel={badge ? `${label}, ${badge}` : label} accessibilityState={{ selected: active, disabled }} className={`h-12 w-12 items-center justify-center rounded-full ${box}`}>
      <Icon size={22} color={color} />
      {badge ? <View className="absolute -right-0.5 -top-0.5"><NotificationBadge count={badge} /></View> : null}
    </Press>
  );
}
