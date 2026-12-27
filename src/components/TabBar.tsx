import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { House, LayoutGrid, Menu, ScanLine, WalletCards, type LucideIcon } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SPRING } from '@/animations/presets';
import { useT } from '@/i18n';
import { useColors } from '@/theme/colors';
import { Press } from './Press';
import { Text } from './Text';

const TABS: Record<string, { label: string; icon: LucideIcon }> = {
  index: { label: 'Home', icon: House }, inventory: { label: 'Inventory', icon: LayoutGrid }, scan: { label: 'Scan', icon: ScanLine }, expenses: { label: 'Expenses', icon: WalletCards }, more: { label: 'More', icon: Menu },
};
const PILL = 56;

export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const t = useT();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState(0);
  const slot = width / state.routes.length;
  const x = useSharedValue(0);
  const visible = state.routes[state.index]?.name !== 'scan';
  useEffect(() => { if (slot) x.set(withSpring(state.index * slot + (slot - PILL) / 2, SPRING.gentle)); }, [slot, state.index, x]);
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  // The camera uses the whole screen.
  if (!visible) return null;
  return (
    <View className="absolute inset-x-0 bottom-0 border-t border-line bg-surface" style={{ paddingBottom: insets.bottom }}>
      <View className="flex-row" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityRole="tablist">
        {slot ? <Animated.View style={[pill, { width: PILL }]} className="absolute top-2 h-9 rounded-full bg-tint" /> : null}
        {state.routes.map((route, i) => {
          const tab = TABS[route.name];
          if (!tab) return null;
          const on = state.index === i;
          const scan = route.name === 'scan';
          const Icon = tab.icon;
          return (
            <View key={route.key} className="flex-1">
              <Press feedback scale={0.92} hitSlop={0} accessibilityRole="tab" accessibilityLabel={t(tab.label)} accessibilityState={{ selected: on }} className="min-h-[68px] items-center gap-1 pt-2"
                onPress={() => {
                  const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                  if (!on && !event.defaultPrevented) navigateToTab(route.key);
                }}>
                <View className={`h-9 w-14 items-center justify-center rounded-full ${scan ? 'bg-primary' : ''}`}><Icon size={23} color={scan ? c.onPrimary : on ? c.accent : c.muted} strokeWidth={on || scan ? 2.4 : 2} /></View>
                <Text variant={on ? 'captionStrong' : 'caption'} tone={on ? 'accent' : 'muted'} fit maxFontSizeMultiplier={1.15} className="px-0.5">{t(tab.label)}</Text>
              </Press>
            </View>
          );
        })}
      </View>
    </View>
  );
}
