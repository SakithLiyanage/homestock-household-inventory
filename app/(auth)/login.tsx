import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useForm } from 'react-hook-form';
import { View } from 'react-native';
import { loginSchema } from '@shared/schemas';
import { FormField, PrimaryButton, SecondaryButton, TextButton } from '@/components';
import { AuthShell } from '@/features/auth/AuthShell';
import { PasswordField } from '@/features/auth/PasswordField';
import { useT } from '@/i18n';
import { login } from '@/stores/session';
import { attempt } from '@/utils/attempt';

export default function Login() {
  const t = useT();
  const router = useRouter();
  const { control, handleSubmit, setError, formState } = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });
  const submit = handleSubmit(({ email, password }) => attempt(() => login(email, password), undefined, (message) => setError('password', { message })));
  return (
    <AuthShell title={t('Welcome back')} subtitle={t('Log in to see what your family has at home.')}>
      <View className="gap-4">
        <FormField control={control} name="email" label={t('Email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" returnKeyType="next" />
        <PasswordField control={control} name="password" label={t('Password')} onSubmit={submit} />
        <View className="self-end"><TextButton compact label={t('Forgot password?')} onPress={() => router.push('/forgot')} /></View>
      </View>
      <View className="gap-3">
        <PrimaryButton label={t('Log in')} onPress={submit} loading={formState.isSubmitting} />
        <SecondaryButton label={t('Create an account')} onPress={() => router.push('/register')} />
      </View>
    </AuthShell>
  );
}
