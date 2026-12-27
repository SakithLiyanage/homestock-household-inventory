import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const CHECK = 60;

/** Continues the native splash without a jump. It leaves as soon as the app is ready; it never holds the app back for show. */
export function AnimatedSplash({ ready }: { ready: boolean }) {
  const still = useReducedMotion();
  const [gone, setGone] = useState(false);
  const draw = useSharedValue(0);
  const out = useSharedValue(0);
  useEffect(() => { draw.set(withDelay(80, withTiming(1, { duration: still ? 0 : 420, easing: Easing.out(Easing.cubic) }))); }, [draw, still]);
  useEffect(() => {
    if (ready) out.set(withDelay(still ? 0 : 380, withTiming(1, { duration: 280, easing: Easing.inOut(Easing.quad) }, () => { scheduleOnRN(setGone, true); })));
  }, [out, ready, still]);
  const cover = useAnimatedStyle(() => ({ opacity: 1 - out.get() }));
  const logo = useAnimatedStyle(() => ({ transform: [{ scale: 0.94 + draw.get() * 0.06 + out.get() * 0.35 }] }));
  const check = useAnimatedProps(() => ({ strokeDashoffset: CHECK * (1 - draw.get()) }));
  const name = useAnimatedStyle(() => ({ opacity: draw.get(), transform: [{ translateY: 10 * (1 - draw.get()) }] }));
  if (gone) return null;
  return (
    <Animated.View style={cover} pointerEvents={ready ? 'none' : 'auto'} className="absolute inset-0 items-center justify-center bg-forest" onLayout={() => SplashScreen.hide()}>
      <Animated.View style={logo}>
        <Svg width={120} height={120} viewBox="0 0 100 100">
          <Path d="M50 14 86 44H80V84H20V44H14Z" fill="#F4F4E9" stroke="#F4F4E9" strokeWidth={7} strokeLinejoin="round" />
          <AnimatedPath animatedProps={check} d="M35.5 58.5 46.5 69.5 66.5 46.5" stroke="#183D32" strokeWidth={7.5} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={CHECK} />
        </Svg>
      </Animated.View>
      <View className="absolute inset-x-0 top-1/2 mt-20 items-center"><Animated.Text style={name} className="font-bold text-2xl text-ivory">HomeStock</Animated.Text></View>
    </Animated.View>
  );
}
