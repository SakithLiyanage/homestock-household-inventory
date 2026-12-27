import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { View } from 'react-native';
import { forgotSchema, resetSchema } from '@shared/schemas';
import { FormField, PrimaryButton, TextButton } from '@/components';
import { AuthShell } from '@/features/auth/AuthShell';
import { PasswordField } from '@/features/auth/PasswordField';
import { useT } from '@/i18n';
import { api } from '@/services/api';
import { attempt } from '@/utils/attempt';

export default function Forgot() {
  const t = useT();
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const ask = useForm({ resolver: zodResolver(forgotSchema), defaultValues: { email: '' } });
  const reset = useForm({ resolver: zodResolver(resetSchema), defaultValues: { email: '', code: '', password: '' } });

  const send = ask.handleSubmit((v) => attempt(async () => {
    await api('/auth/forgot-password', { method: 'POST', body: v, public: true });
    reset.setValue('email', v.email);
    setEmail(v.email);
  }));
  const save = reset.handleSubmit((v) => attempt(async () => {
    await api('/auth/reset-password', { method: 'POST', body: v, public: true });
    router.dismissTo('/login');
  }, t('Password changed. You can log in now'), (message) => reset.setError('code', { message })));

  if (!email) {
    return (
      <AuthShell title={t('Reset your password')} subtitle={t('We will send a 6-digit code to your email.')}>
        <FormField control={ask.control} name="email" label={t('Email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" onSubmitEditing={() => void send()} />
        <View className="gap-2"><PrimaryButton label={t('Send code')} onPress={send} loading={ask.formState.isSubmitting} /><TextButton label={t('Back to log in')} onPress={() => router.back()} /></View>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={t('Check your email')} subtitle={t('If {email} has an account, a code is on its way. It works for 15 minutes.', { email })}>
      <View className="gap-4">
        <FormField control={reset.control} name="code" label={t('6-digit code')} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" />
        <PasswordField control={reset.control} name="password" label={t('New password')} isNew onSubmit={save} />
      </View>
      <View className="gap-2"><PrimaryButton label={t('Save new password')} onPress={save} loading={reset.formState.isSubmitting} /><TextButton label={t('Send a new code')} onPress={() => setEmail(null)} /></View>
    </AuthShell>
  );
}
