import { X } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useT } from '@/i18n';
import { IconButton } from './Button';
import { Press } from './Press';
import { FullImage } from './RemoteImage';

const MAX = 5;
const clamp = (v: number, low: number, high: number) => { 'worklet'; return Math.min(high, Math.max(low, v)); };

/** Fills the screen. Pinch or double-tap to read small print, drag to move around. */
function Viewer({ url, onClose }: { url: string; onClose: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const from = useSharedValue({ scale: 1, x: 0, y: 0 });
  const remember = () => { 'worklet'; from.set({ scale: scale.get(), x: x.get(), y: y.get() }); };
  /** The picture can never be dragged completely off the screen. */
  const place = (toX: number, toY: number, s: number) => {
    'worklet';
    x.set(clamp(toX, (-width * (s - 1)) / 2, (width * (s - 1)) / 2));
    y.set(clamp(toY, (-height * (s - 1)) / 2, (height * (s - 1)) / 2));
  };
  const pinch = usePinchGesture({
    onActivate: remember,
    onUpdate: (e) => {
      'worklet';
      const start = from.get();
      const s = clamp(start.scale * e.scale, 1, MAX);
      scale.set(s);
      place((start.x * s) / start.scale, (start.y * s) / start.scale, s);
    },
  });
  const pan = usePanGesture({
    maxPointers: 1,
    onActivate: remember,
    onUpdate: (e) => { 'worklet'; place(from.get().x + e.translationX, from.get().y + e.translationY, scale.get()); },
  });
  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: (e) => {
      'worklet';
      const s = scale.get() > 1.05 ? 1 : 2.5;
      const edgeX = (width * (s - 1)) / 2;
      const edgeY = (height * (s - 1)) / 2;
      scale.set(withTiming(s, { duration: 200 }));
      x.set(withTiming(clamp((width / 2 - e.x) * (s - 1), -edgeX, edgeX), { duration: 200 }));
      y.set(withTiming(clamp((height / 2 - e.y) * (s - 1), -edgeY, edgeY), { duration: 200 }));
    },
  });
  const gesture = useSimultaneousGestures(pinch, pan, doubleTap);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }] }));
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#000000F2' }}>
      <GestureDetector gesture={gesture}>
        <View className="flex-1 justify-center" collapsable={false}><Animated.View style={style}><FullImage url={url} height={height} /></Animated.View></View>
      </GestureDetector>
      <View className="absolute right-4" style={{ top: insets.top + 8 }}><IconButton onDark icon={X} label={t('Close')} onPress={onClose} /></View>
    </GestureHandlerRootView>
  );
}

/** A photo that opens large when tapped. `label` says what the tap does, for screen readers. */
export function ZoomableImage({ url, height, label }: { url: string; height: number; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Press onPress={() => setOpen(true)} accessibilityLabel={label}><FullImage url={url} height={height} /></Press>
      <Modal visible={open} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setOpen(false)}>
        {open ? <Viewer url={url} onClose={() => setOpen(false)} /> : null}
      </Modal>
    </>
  );
}
