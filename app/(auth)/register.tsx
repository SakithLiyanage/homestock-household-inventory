import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useForm } from 'react-hook-form';
import { View } from 'react-native';
import { registerSchema } from '@shared/schemas';
import { FormField, PrimaryButton, TextButton } from '@/components';
import { AuthShell } from '@/features/auth/AuthShell';
import { PasswordField } from '@/features/auth/PasswordField';
import { useT } from '@/i18n';
import { register } from '@/stores/session';
import { attempt } from '@/utils/attempt';

export default function Register() {
  const t = useT();
  const router = useRouter();
  const { control, handleSubmit, setError, formState } = useForm({ resolver: zodResolver(registerSchema), defaultValues: { name: '', email: '', password: '' } });
  const submit = handleSubmit(({ name, email, password }) => attempt(() => register(name, email, password), undefined, (message) => setError('email', { message })));
  return (
    <AuthShell title={t('Create your account')} subtitle={t('Then set up your home, or join your family’s.')}>
      <View className="gap-4">
        <FormField control={control} name="name" label={t('Your name')} autoComplete="name" autoCapitalize="words" returnKeyType="next" />
        <FormField control={control} name="email" label={t('Email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" returnKeyType="next" />
        <PasswordField control={control} name="password" label={t('Password')} isNew onSubmit={submit} />
      </View>
      <View className="gap-2">
        <PrimaryButton label={t('Create account')} onPress={submit} loading={formState.isSubmitting} />
        <TextButton label={t('I already have an account')} onPress={() => router.back()} />
      </View>
    </AuthShell>
  );
}
