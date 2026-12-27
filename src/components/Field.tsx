import { useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { TextInput, View, type TextInputProps } from 'react-native';
import { currencySymbol } from '@shared/numbers';
import { useT } from '@/i18n';
import { useColors } from '@/theme/colors';
import { Text } from './Text';

export function FieldFrame({ label, error, hint, optional, children }: { label: string; error?: string; hint?: ReactNode; optional?: boolean; children: ReactNode }) {
  const t = useT();
  return (
    <View className="gap-1.5">
      <Text variant="label">{label}{optional ? <Text variant="label" tone="muted">{`  ${t('optional')}`}</Text> : null}</Text>
      {children}
      {error ? <Text variant="caption" tone="danger" accessibilityLiveRegion="polite">{t(error)}</Text> : typeof hint === 'string' ? <Text variant="caption" tone="muted">{hint}</Text> : hint}
    </View>
  );
}

export interface TextFieldProps extends TextInputProps { label: string; error?: string; hint?: ReactNode; optional?: boolean; prefix?: string; suffix?: ReactNode; ref?: Ref<ComponentRef<typeof TextInput>> }
export function TextField({ label, error, hint, optional, prefix, suffix, onFocus, onBlur, ref, ...props }: TextFieldProps) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <FieldFrame label={label} error={error} hint={hint} optional={optional}>
      <View className={`min-h-[54px] flex-row items-center gap-2 rounded-field border-[1.5px] px-4 ${props.editable === false ? 'opacity-70' : 'bg-surface'} ${error ? 'border-danger' : focused ? 'border-accent' : 'border-line'}`}>
        {prefix ? <Text tone="muted">{prefix}</Text> : null}
        <TextInput
          ref={ref} accessibilityLabel={label} placeholderTextColor={c.faint} selectionColor={c.accent} cursorColor={c.accent} maxFontSizeMultiplier={1.6}
          className={`flex-1 py-3 font-sans text-base text-ink ${props.multiline ? 'min-h-[88px]' : ''}`} textAlignVertical={props.multiline ? 'top' : 'center'}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }} onBlur={(e) => { setFocused(false); onBlur?.(e); }} {...props}
        />
        {suffix}
      </View>
    </FieldFrame>
  );
}

type FormFieldProps<T extends FieldValues> = Omit<TextFieldProps, 'value' | 'onChangeText' | 'error'> & { control: Control<T>; name: FieldPath<T> };
export function FormField<T extends FieldValues>({ control, name, ...props }: FormFieldProps<T>) {
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => (
      <TextField {...props} ref={field.ref} value={field.value ?? ''} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />
    )} />
  );
}

/** Text while typing; parse with parseMoney() on submit. */
export const MoneyField = ({ currency, ...props }: TextFieldProps & { currency: string }) => (
  <TextField keyboardType="decimal-pad" placeholder="0.00" prefix={currencySymbol(currency)} {...props} />
);
