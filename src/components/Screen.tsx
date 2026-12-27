import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useT } from '@/i18n';
import { refreshAll } from '@/stores/session';
import { useColors } from '@/theme/colors';
import { IconButton } from './Button';
import { SyncBanner } from './SyncBanner';
import { Text } from './Text';

export function Header({ title, subtitle, actions, back = true }: { title: string; subtitle?: string; actions?: ReactNode; back?: boolean }) {
  const router = useRouter();
  const t = useT();
  return (
    <View className="flex-row items-center gap-3 px-5 pb-3 pt-2">
      {back ? <IconButton icon={ChevronLeft} label={t('Back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} /> : null}
      <View className="flex-1">
        <Text variant="title" numberOfLines={2}>{title}</Text>
        {subtitle ? <Text variant="label" tone="muted" numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      {actions}
    </View>
  );
}

export function useRefresh() {
  const [refreshing, setRefreshing] = useState(false);
  const c = useColors();
  const onRefresh = () => {
    setRefreshing(true);
    refreshAll().finally(() => setRefreshing(false));
  };
  return <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[c.accent]} tintColor={c.accent} progressBackgroundColor={c.surface} />;
}

interface Props {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  back?: boolean;
  children: ReactNode;
  /** Stays visible above the keyboard. */
  footer?: ReactNode;
  scroll?: boolean;
  refresh?: boolean;
  /** Leaves room for the floating tab bar. */
  tabs?: boolean;
}

export function Screen({ title, subtitle, actions, back, children, footer, scroll = true, refresh = false, tabs = false }: Props) {
  const insets = useSafeAreaInsets();
  const control = useRefresh();
  const bottom = tabs ? insets.bottom + 104 : footer ? 24 : insets.bottom + 32;
  return (
    <View className="flex-1 bg-bg" style={{ paddingTop: insets.top }}>
      <SyncBanner />
      {title ? <Header title={title} subtitle={subtitle} actions={actions} back={back} /> : null}
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        {scroll ? (
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} refreshControl={refresh ? control : undefined} contentContainerStyle={{ paddingBottom: bottom, paddingHorizontal: 20, gap: 20, paddingTop: 4 }}>
            {children}
          </ScrollView>
        ) : <View className="flex-1">{children}</View>}
        {footer ? <View className="gap-3 border-t border-line bg-bg px-5 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </View>
  );
}

/** A titled block. Rows inside sit on one surface, separated by hairlines rather than boxes in boxes. */
export function Section({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View className="gap-2.5">
      {title || action ? (
        <View className="min-h-[32px] flex-row flex-wrap items-center justify-between gap-x-3">
          {title ? <Text variant="subheading" className="shrink">{title}</Text> : <View />}
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
}
export const Surface = ({ children, className = '' }: { children: ReactNode; className?: string }) => <View className={`overflow-hidden rounded-card bg-surface ${className}`}>{children}</View>;
export const Divider = () => <View className="ml-5 h-px bg-line" />;
