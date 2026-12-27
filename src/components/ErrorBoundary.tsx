import type { ErrorBoundaryProps } from 'expo-router';
import { View } from 'react-native';
import { t } from '@/i18n';
import { ErrorState } from './Feedback';

export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return <View className="flex-1 justify-center bg-bg"><ErrorState title={t('Something went wrong')} message={t('Your information is safe. Please try again.')} onRetry={retry} /></View>;
}
