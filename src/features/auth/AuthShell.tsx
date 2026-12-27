import type { ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Text } from '@/components';

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1 bg-bg">
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, gap: 28 }}>
        <View className="gap-5">
          <Svg width={60} height={60} viewBox="0 0 100 100">
            <Path d="M50 14 86 44H80V84H20V44H14Z" fill="#367B58" stroke="#367B58" strokeWidth={7} strokeLinejoin="round" />
            <Path d="M35.5 58.5 46.5 69.5 66.5 46.5" stroke="#F4F4E9" strokeWidth={7.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
          <View className="gap-1.5"><Text variant="title">{title}</Text><Text tone="muted">{subtitle}</Text></View>
        </View>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
