import { X } from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { SPRING } from '@/animations/presets';
import { useT } from '@/i18n';
import { IconButton } from './Button';
import { ToastNotification } from './Feedback';
import { Text } from './Text';

interface Props { open: boolean; onClose: () => void; title?: string; children: ReactNode; footer?: ReactNode }

/** Slides up, can be dragged or tapped away, and closes with the Android back button. */
export function BottomSheet({ open, onClose, title, children, footer }: Props) {
  const [mounted, setMounted] = useState(open);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const t = useT();
  const y = useSharedValue(height);

  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open) y.set(withSpring(0, SPRING.sheet));
    else y.set(withTiming(height, { duration: 200 }, () => { scheduleOnRN(setMounted, false); }));
  }, [open, height, y]);

  const pan = usePanGesture({
    onUpdate: (e) => { 'worklet'; y.set(Math.max(0, e.translationY)); },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > 120 || e.velocityY > 900) scheduleOnRN(onClose);
      else y.set(withSpring(0, SPRING.sheet));
    },
  });
  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  const backdrop = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - y.get() / (height * 0.6)) }));

  if (!mounted) return null;
  return (
    <Modal transparent visible statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={onClose}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Animated.View style={backdrop} className="absolute inset-0 bg-black/50">
          <Pressable className="flex-1" onPress={onClose} accessibilityLabel={t('Close')} accessibilityRole="button" />
        </Animated.View>
        <KeyboardAvoidingView behavior="padding" className="flex-1 justify-end" pointerEvents="box-none">
          <Animated.View style={[sheet, { maxHeight: height * 0.88 }]} className="rounded-t-[28px] bg-bg" accessibilityViewIsModal>
            <GestureDetector gesture={pan}>
              <View className="px-5 pb-2 pt-3">
                <View className="mb-3 h-1.5 w-11 self-center rounded-full bg-line" />
                {title ? (
                  <View className="flex-row items-center justify-between gap-3">
                    <Text variant="heading" className="flex-1">{title}</Text>
                    <IconButton icon={X} label={t('Close')} onPress={onClose} />
                  </View>
                ) : null}
              </View>
            </GestureDetector>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: footer ? 16 : insets.bottom + 20, gap: 16 }}>
              {children}
            </ScrollView>
            {footer ? <View className="px-5 pt-2" style={{ paddingBottom: insets.bottom + 14 }}>{footer}</View> : null}
          </Animated.View>
        </KeyboardAvoidingView>
        <ToastNotification inSheet />
      </GestureHandlerRootView>
    </Modal>
  );
}
