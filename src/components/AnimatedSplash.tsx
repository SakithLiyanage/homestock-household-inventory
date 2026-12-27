import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

/** The logo, also in assets/logo.svg: one line that is both a house and a G, with a fresh leaf above its shelf. */
const HOUSE = 'M83 42 50 15 17 42V76a9 9 0 0 0 9 9H74a9 9 0 0 0 9-9V66H54';
const LEAF = 'M39 58C32 44 41 33 60 34.5 62.5 51 54 61 39 58Z';

/** Continues the native splash without a jump. Once the app is ready the leaf grows, and in under a second the screen is gone. */
export function AnimatedSplash({ ready }: { ready: boolean }) {
  const still = useReducedMotion();
  const [gone, setGone] = useState(false);
  const draw = useSharedValue(0);
  const out = useSharedValue(0);
  useEffect(() => {
    if (!ready) return;
    // The second step starts from the first one's end, so a slow phone never cuts the leaf off.
    draw.set(withDelay(60, withTiming(1, { duration: still ? 0 : 400, easing: Easing.out(Easing.cubic) }, () => {
      out.set(withDelay(still ? 400 : 200, withTiming(1, { duration: still ? 0 : 260, easing: Easing.inOut(Easing.quad) }, () => { scheduleOnRN(setGone, true); })));
    })));
  }, [draw, out, ready, still]);
  const cover = useAnimatedStyle(() => ({ opacity: 1 - out.get() }));
  const logo = useAnimatedStyle(() => ({ transform: [{ scale: 1 + out.get() * 0.35 }] }));
  const leaf = useAnimatedStyle(() => ({ opacity: Math.min(1, draw.get() * 3), transform: [{ rotate: `${-35 * (1 - draw.get())}deg` }, { scale: draw.get() }] }));
  const name = useAnimatedStyle(() => ({ opacity: draw.get(), transform: [{ translateY: 10 * (1 - draw.get()) }] }));
  if (gone) return null;
  return (
    <Animated.View style={cover} pointerEvents={ready ? 'none' : 'auto'} className="absolute inset-0 items-center justify-center bg-forest" onLayout={() => SplashScreen.hide()}>
      <Animated.View style={logo}>
        <Svg width={120} height={120} viewBox="0 0 100 100">
          <Path d={HOUSE} stroke="#F4F4E9" strokeWidth={10.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
        {/* Grows from its stem. */}
        <Animated.View style={[{ position: 'absolute', transformOrigin: '39% 58%' }, leaf]}>
          <Svg width={120} height={120} viewBox="0 0 100 100"><Path d={LEAF} fill="#8FBF8A" /></Svg>
        </Animated.View>
      </Animated.View>
      <View className="absolute inset-x-0 top-1/2 mt-20"><Animated.Text style={name} className="text-center font-bold text-2xl text-ivory">Gedara</Animated.Text></View>
    </Animated.View>
  );
}
