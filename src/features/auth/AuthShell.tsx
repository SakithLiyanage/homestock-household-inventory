import type { ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components';
import { Logo } from '@/components/Logo';
import { useColors } from '@/theme/colors';
import { LanguageSwitch } from './LanguageSwitch';

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const c = useColors();
  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1 bg-bg">
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, gap: 28 }}>
        <View className="gap-5">
          <View className="flex-row items-center justify-between">
            <Logo size={64} house={c.dark ? '#F4F4E9' : '#183D32'} leaf={c.dark ? '#8FBF8A' : '#5FA06B'} />
            <LanguageSwitch />
          </View>
          <View className="gap-1.5"><Text variant="title">{title}</Text><Text tone="muted">{subtitle}</Text></View>
        </View>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
