import type { ReactNode } from 'react';
import { Pressable, type PressableProps } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { SPRING } from '@/animations/presets';
import { haptic } from '@/utils/haptics';

interface Props extends Omit<PressableProps, 'children'> { children: ReactNode; className?: string; scale?: number; feedback?: boolean }

/** Touchable with a small spring; everything tappable uses it so the whole app feels the same. Without `onPress` it is plain, readable content. */
export function Press({ children, className = '', scale = 0.97, feedback = false, onPress, disabled, ...props }: Props) {
  const pressed = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 1 - pressed.get() * (1 - scale) }] }));
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={onPress ? { disabled: !!disabled } : undefined}
      disabled={disabled || !onPress}
      hitSlop={6}
      onPressIn={() => pressed.set(withSpring(1, SPRING.press))}
      onPressOut={() => pressed.set(withSpring(0, SPRING.press))}
      onPress={(e) => { if (feedback) haptic.tap(); onPress?.(e); }}
      {...props}
    >
      <Animated.View style={style} className={`${className} ${disabled && onPress ? 'opacity-50' : ''}`}>{children}</Animated.View>
    </Pressable>
  );
}
