import type { ReactNode } from 'react';
import { View } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useColors } from '@/theme/colors';
import { haptic } from '@/utils/haptics';
import type { LucideIcon } from './Icon';
import { Press } from './Press';
import { Text } from './Text';

export interface SwipeAction { label: string; icon: LucideIcon; tone: 'good' | 'bad'; onPress: () => void }

/** A shortcut only: everything behind a swipe can also be reached by opening the row. */
export function SwipeRow({ left, right, children }: { left?: SwipeAction; right?: SwipeAction; children: ReactNode }) {
  const c = useColors();
  const render = (action: SwipeAction | undefined) => action ? (_: unknown, __: unknown, methods: { close: () => void }) => (
    // Always present behind the row, so screen readers would read it before every product.
    <View className="justify-center px-2" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Press onPress={() => { haptic.press(); methods.close(); action.onPress(); }} accessibilityLabel={action.label} className={`h-full min-w-[92px] items-center justify-center gap-1 rounded-card px-3 ${action.tone === 'good' ? 'bg-tint' : 'bg-danger-tint'}`}>
        <action.icon size={22} color={action.tone === 'good' ? c.accent : c.dangerInk} />
        <Text variant="captionStrong" tone={action.tone === 'good' ? 'accent' : 'danger'} maxFontSizeMultiplier={1.2}>{action.label}</Text>
      </Press>
    </View>
  ) : undefined;
  return (
    <ReanimatedSwipeable friction={1.8} overshootLeft={false} overshootRight={false} renderLeftActions={render(left)} renderRightActions={render(right)} onSwipeableWillOpen={() => haptic.tap()}>
      {children}
    </ReanimatedSwipeable>
  );
}
