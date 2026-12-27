import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { SPRING } from '@/animations/presets';

const CORNERS = ['left-0 top-0 rounded-tl-3xl border-l-4 border-t-4', 'right-0 top-0 rounded-tr-3xl border-r-4 border-t-4', 'bottom-0 left-0 rounded-bl-3xl border-b-4 border-l-4', 'bottom-0 right-0 rounded-br-3xl border-b-4 border-r-4'];

/** Shows where to hold the packet. The laser runs only while the camera is actually searching. */
export function ScanFrame({ width, height, searching, found }: { width: number; height: number; searching: boolean; found: boolean }) {
  const still = useReducedMotion();
  const w = useSharedValue(width);
  const h = useSharedValue(height);
  const beam = useSharedValue(0);
  const hit = useSharedValue(0);
  useEffect(() => { w.set(withSpring(width, SPRING.gentle)); h.set(withSpring(height, SPRING.gentle)); }, [width, height, w, h]);
  useEffect(() => {
    if (searching && !still) beam.set(withRepeat(withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration: 1700, easing: Easing.inOut(Easing.quad) })), -1, true));
    else { cancelAnimation(beam); beam.set(0.5); }
    return () => cancelAnimation(beam);
  }, [searching, still, beam]);
  useEffect(() => { hit.set(withSpring(found ? 1 : 0, SPRING.press)); }, [found, hit]);
  const box = useAnimatedStyle(() => ({ width: w.get(), height: h.get(), transform: [{ scale: 1 - hit.get() * 0.06 }] }));
  const laser = useAnimatedStyle(() => ({ transform: [{ translateY: 12 + beam.get() * (h.get() - 26) }], opacity: 1 - hit.get() }));
  const fill = useAnimatedStyle(() => ({ opacity: hit.get() * 0.3 }));
  return (
    <Animated.View style={box} pointerEvents="none">
      {CORNERS.map((corner) => <View key={corner} className={`absolute h-11 w-11 ${corner} ${found ? 'border-leaf' : 'border-ivory'}`} />)}
      <Animated.View style={fill} className="absolute inset-1 rounded-3xl bg-leaf" />
      {searching ? <Animated.View style={[laser, { shadowColor: '#8FBF8A', shadowOpacity: 0.9, shadowRadius: 8 }]} className="absolute inset-x-4 h-0.5 rounded-full bg-leaf" /> : null}
    </Animated.View>
  );
}
