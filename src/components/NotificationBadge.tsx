import Animated, { ZoomOut } from 'react-native-reanimated';
import { calm, enterPop } from '@/animations/presets';
import { Text } from './Text';

export function NotificationBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <Animated.View entering={enterPop} exiting={calm(ZoomOut.duration(120))} className="h-5 min-w-[20px] items-center justify-center rounded-full bg-danger px-1">
      <Text variant="captionStrong" tone="none" maxFontSizeMultiplier={1} className="text-[11px] leading-[14px] text-white">{count > 99 ? '99+' : count}</Text>
    </Animated.View>
  );
}
