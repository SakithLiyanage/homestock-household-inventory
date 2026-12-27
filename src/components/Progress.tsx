import { useEffect } from 'react';
import { TextInput, View, type TextStyle } from 'react-native';
import Animated, { useAnimatedProps, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { formatMoney } from '@shared/numbers';
import { TIMING } from '@/animations/presets';

const AnimatedInput = Animated.createAnimatedComponent(TextInput);

/** Counts to its new value on the UI thread, without re-rendering React for each step. */
export function AnimatedCounter({ value, currency, className = '', style }: { value: number; currency?: string; className?: string; style?: TextStyle }) {
  const shown = useSharedValue(0);
  useEffect(() => { shown.set(withTiming(value, TIMING)); }, [shown, value]);
  const label = currency ? formatMoney(value, currency) : String(value);
  const props = useAnimatedProps(() => {
    const v = Math.round(shown.get());
    // Cents only appear once it has settled, so the number does not jitter while counting.
    return { text: currency ? formatMoney(v, currency, { decimals: v === value ? 'auto' : 'never' }) : String(v) } as object;
  });
  return (
    <View accessible accessibilityLabel={label}>
      <AnimatedInput animatedProps={props} defaultValue={label} editable={false} pointerEvents="none" importantForAccessibility="no" underlineColorAndroid="transparent" maxFontSizeMultiplier={1.3} className={`p-0 text-ink ${className}`} style={[{ includeFontPadding: false }, style]} />
    </View>
  );
}

export function ProgressIndicator({ ratio, label, track = 'bg-sunken', fill = 'bg-accent', height = 10 }: { ratio: number; label: string; track?: string; fill?: string; height?: number }) {
  const width = useSharedValue(0);
  const target = Math.max(0, Math.min(1, ratio));
  useEffect(() => { width.set(withTiming(target, TIMING)); }, [target, width]);
  const style = useAnimatedStyle(() => ({ width: `${width.get() * 100}%` }));
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.round(target * 100) }} className={`w-full overflow-hidden rounded-full ${track}`} style={{ height }}>
      <Animated.View style={style} className={`h-full rounded-full ${fill}`} />
    </View>
  );
}
