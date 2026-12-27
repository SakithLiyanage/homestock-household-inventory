import { Eye, EyeOff } from 'lucide-react-native';
import { useState } from 'react';
import type { Control, FieldPath, FieldValues } from 'react-hook-form';
import { FormField, Press } from '@/components';
import { useT } from '@/i18n';
import { useColors } from '@/theme/colors';

export function PasswordField<T extends FieldValues>({ control, name, label, isNew, onSubmit }: { control: Control<T>; name: FieldPath<T>; label: string; isNew?: boolean; onSubmit?: () => void }) {
  const [visible, setVisible] = useState(false);
  const c = useColors();
  const t = useT();
  const Icon = visible ? EyeOff : Eye;
  return (
    <FormField control={control} name={name} label={label} secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false} autoComplete={isNew ? 'new-password' : 'current-password'} textContentType={isNew ? 'newPassword' : 'password'}
      returnKeyType="done" onSubmitEditing={onSubmit} hint={isNew ? t('At least 8 characters, with a number or symbol') : undefined}
      suffix={<Press onPress={() => setVisible(!visible)} accessibilityLabel={visible ? t('Hide password') : t('Show password')} className="h-11 w-11 items-center justify-center"><Icon size={20} color={c.muted} /></Press>} />
  );
}
