import { Check, ChevronDown, ChevronRight, Minus, Plus, Search, X } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, Switch, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { addQty, formatQty, parseQty, subQty } from '@shared/numbers';
import { SPRING } from '@/animations/presets';
import { useT } from '@/i18n';
import { useColors } from '@/theme/colors';
import { haptic } from '@/utils/haptics';
import { BottomSheet } from './BottomSheet';
import { FieldFrame } from './Field';
import type { LucideIcon } from './Icon';
import { Press } from './Press';
import { Surface } from './Screen';
import { Text } from './Text';

export function SearchBar({ value, onChange, placeholder, action }: { value: string; onChange: (v: string) => void; placeholder: string; action?: ReactNode }) {
  const c = useColors();
  const t = useT();
  return (
    <View className="min-h-[52px] flex-row items-center gap-3 rounded-field bg-surface pl-4 pr-2">
      <Search size={20} color={c.faint} />
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={c.faint} accessibilityLabel={placeholder} returnKeyType="search" autoCorrect={false}
        maxFontSizeMultiplier={1.5} selectionColor={c.accent} className="flex-1 py-3 font-sans text-base text-ink" />
      {value ? <Press onPress={() => onChange('')} accessibilityLabel={t('Clear')} className="h-10 w-10 items-center justify-center"><X size={18} color={c.muted} /></Press> : action}
    </View>
  );
}

export interface Option<T extends string> { value: T; label: string; icon?: LucideIcon; count?: number; detail?: string }

export function FilterChips<T extends string>({ options, value, onChange, inset = true }: { options: Option<T>[]; value: T; onChange: (v: T) => void; inset?: boolean }) {
  const c = useColors();
  const row = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const placed = useRef(false);
  // The chosen filter may start beyond the edge of a small screen, so bring it into view once.
  const place = (x: number) => { if (placed.current) return; placed.current = true; row.current?.scrollTo({ x: Math.max(0, x - 20), animated: false }); };
  const chips = options.map(({ value: v, label, icon: Icon, count }) => {
    const on = v === value;
    return (
      <Press key={v} feedback onLayout={on && inset ? (e) => place(e.nativeEvent.layout.x) : undefined} onPress={() => onChange(v)} accessibilityLabel={count === undefined ? label : `${label}, ${count}`} accessibilityState={{ selected: on }}
        className={`min-h-[44px] flex-row items-center gap-2 rounded-full px-4 ${on ? 'bg-primary' : 'bg-surface'}`}>
        {Icon ? <Icon size={16} color={on ? c.onPrimary : c.muted} /> : null}
        <Text variant="label" tone={on ? 'onPrimary' : 'ink'} maxFontSizeMultiplier={1.4}>{label}</Text>
        {count !== undefined ? <Text variant="captionStrong" tone={on ? 'onPrimary' : 'muted'} maxFontSizeMultiplier={1.4}>{count}</Text> : null}
      </Press>
    );
  });
  // Inside a form every choice stays visible; only the full-width filter rows scroll sideways.
  if (!inset) return <View className="flex-row flex-wrap gap-2">{chips}</View>;
  return <ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" className="-mx-5 grow-0" contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>{chips}</ScrollView>;
}

/** Big plus and minus, and the number can also be typed. */
export function QuantitySelector({ value, onChange, unit, step = 1, min = 0, max, label }: { value: number; onChange: (v: number) => void; unit?: string; step?: number; min?: number; max?: number; label: string }) {
  const c = useColors();
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const bump = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: bump.get() }] }));
  const clamp = (v: number) => Math.max(min, max === undefined ? v : Math.min(max, v));
  const change = (next: number) => {
    const v = clamp(next);
    if (v === value) { haptic.warning(); return; }
    haptic.tap();
    bump.set(withSequence(withTiming(1.12, { duration: 70 }), withSpring(1, SPRING.press)));
    onChange(v);
  };
  const button = (Icon: LucideIcon, name: string, next: number, off: boolean) => (
    <Press onPress={() => change(next)} disabled={off} accessibilityLabel={`${name} ${label}`} className="h-14 w-14 items-center justify-center rounded-full bg-tint">
      <Icon size={24} color={c.accent} strokeWidth={2.4} />
    </Press>
  );
  return (
    <View className="flex-row items-center justify-between gap-4" accessibilityLabel={`${label}: ${formatQty(value, unit && t(unit))}`}>
      {button(Minus, t('Less'), subQty(value, step), value <= min)}
      <Animated.View style={style} className="flex-1 flex-row items-baseline justify-center gap-1.5">
        <TextInput
          value={draft ?? formatQty(value)} onFocus={() => setDraft(String(value))} onChangeText={setDraft} keyboardType="decimal-pad" selectTextOnFocus accessibilityLabel={label} maxFontSizeMultiplier={1.3}
          onBlur={() => { const parsed = draft === null ? null : parseQty(draft); if (parsed !== null) onChange(clamp(parsed)); setDraft(null); }}
          className="min-w-[56px] py-0 text-center font-bold text-3xl text-ink"
        />
        {unit ? <Text tone="muted">{t(unit)}</Text> : null}
      </Animated.View>
      {button(Plus, t('More'), addQty(value, step), max !== undefined && value >= max)}
    </View>
  );
}
/** Steps that make sense for the unit: 0.25 kg, 50 g, 1 piece. */
export const stepFor = (unit: string): number => ({ kg: 0.25, l: 0.25, g: 50, ml: 50 })[unit] ?? 1;

export function OptionSheet<T extends string>({ open, onClose, title, options, value, onSelect, footer }: { open: boolean; onClose: () => void; title: string; options: Option<T>[]; value: T | null; onSelect: (v: T) => void; footer?: ReactNode }) {
  const c = useColors();
  return (
    <BottomSheet open={open} onClose={onClose} title={title} footer={footer}>
      <Surface>
        {options.map(({ value: v, label, icon: Icon, detail }, i) => (
          <Press key={v} scale={0.99} feedback onPress={() => { onSelect(v); onClose(); }} accessibilityLabel={label} accessibilityState={{ selected: v === value }} className={`min-h-[56px] flex-row items-center gap-3 px-4 py-2 ${i ? 'border-t border-line' : ''}`}>
            {Icon ? <Icon size={22} color={c.accent} /> : null}
            <View className="flex-1">
              <Text variant={v === value ? 'strong' : 'body'}>{label}</Text>
              {detail ? <Text variant="caption" tone="muted">{detail}</Text> : null}
            </View>
            {v === value ? <Check size={20} color={c.accent} /> : null}
          </Press>
        ))}
      </Surface>
    </BottomSheet>
  );
}

export function OptionField<T extends string>({ label, placeholder, options, value, onChange, optional, onCreate, error }: {
  label: string; placeholder?: string; options: Option<T>[]; value: T | null; onChange: (v: T) => void; optional?: boolean; error?: string; onCreate?: (name: string) => Promise<T>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const c = useColors();
  const t = useT();
  const current = options.find((o) => o.value === value);
  const Icon = current?.icon;
  const create = async () => {
    if (!name.trim() || !onCreate) return;
    const id = await onCreate(name.trim());
    setName('');
    onChange(id);
    setOpen(false);
  };
  return (
    <FieldFrame label={label} optional={optional} error={error}>
      <Press scale={0.99} onPress={() => setOpen(true)} accessibilityLabel={`${label}: ${current?.label ?? placeholder ?? t('Choose')}`} className="min-h-[54px] flex-row items-center gap-3 rounded-field border-[1.5px] border-line bg-surface px-4">
        {Icon ? <Icon size={20} color={c.accent} /> : null}
        <Text tone={current ? 'ink' : 'muted'} className="flex-1" numberOfLines={1}>{current?.label ?? placeholder ?? t('Choose')}</Text>
        <ChevronDown size={20} color={c.muted} />
      </Press>
      <OptionSheet open={open} onClose={() => setOpen(false)} title={label} options={options} value={value} onSelect={onChange}
        footer={onCreate ? (
          <View className="min-h-[52px] flex-row items-center gap-2 rounded-field bg-surface pl-4 pr-2">
            <TextInput value={name} onChangeText={setName} onSubmitEditing={create} placeholder={t('Add a new one')} placeholderTextColor={c.faint} maxLength={80} className="flex-1 py-3 font-sans text-base text-ink" accessibilityLabel={t('Add a new one')} />
            <Press onPress={create} disabled={!name.trim()} accessibilityLabel={t('Add')} className="h-10 w-10 items-center justify-center rounded-full bg-primary"><Plus size={20} color={c.onPrimary} /></Press>
          </View>
        ) : undefined} />
    </FieldFrame>
  );
}

interface RowProps { title: string; subtitle?: string; left?: ReactNode; right?: ReactNode; onPress?: () => void; first?: boolean; tone?: 'ink' | 'danger'; icon?: LucideIcon; chevron?: boolean }
export function ListRow({ title, subtitle, left, right, onPress, first, tone = 'ink', icon: Icon, chevron = !!onPress }: RowProps) {
  const c = useColors();
  const body = (
    <View className={`min-h-[60px] flex-row items-center gap-3.5 px-4 py-3 ${first ? '' : 'border-t border-line'}`}>
      {Icon ? <Icon size={22} color={tone === 'danger' ? c.dangerInk : c.accent} /> : left}
      <View className="flex-1">
        <Text variant="body" tone={tone}>{title}</Text>
        {subtitle ? <Text variant="caption" tone="muted">{subtitle}</Text> : null}
      </View>
      {right}
      {chevron ? <ChevronRight size={18} color={c.faint} /> : null}
    </View>
  );
  return onPress ? <Press scale={0.99} onPress={onPress} accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}>{body}</Press> : body;
}

export function ToggleRow({ title, subtitle, value, onChange, first }: { title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void; first?: boolean }) {
  const c = useColors();
  return (
    <ListRow first={first} title={title} subtitle={subtitle} chevron={false}
      right={<Switch value={value} onValueChange={(v) => { haptic.tap(); onChange(v); }} accessibilityLabel={title} trackColor={{ true: c.leaf, false: c.line }} thumbColor={value ? c.accent : c.faint} />} />
  );
}

export function CheckMark({ checked }: { checked: boolean }) {
  const c = useColors();
  const scale = useSharedValue(checked ? 1 : 0);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    scale.set(withSpring(checked ? 1 : 0, SPRING.press));
  }, [checked, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }], opacity: scale.get() }));
  return (
    <View className={`h-7 w-7 items-center justify-center rounded-lg border-2 ${checked ? 'border-accent' : 'border-faint'}`}>
      <Animated.View style={style} className="absolute -inset-0.5 items-center justify-center rounded-lg bg-accent"><Check size={18} color={c.surface} strokeWidth={3} /></Animated.View>
    </View>
  );
}
