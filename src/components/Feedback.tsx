import LottieView from 'lottie-react-native';
import { CircleAlert, CircleCheck, Info } from 'lucide-react-native';
import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, Modal, View } from 'react-native';
import Animated, { FadeIn, FadeOutUp, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { calm, enterPop, enterDrop } from '@/animations/presets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import success from '@assets/lottie/success.json';
import { useT } from '@/i18n';
import { hideToast, useUi } from '@/stores/ui';
import { useColors } from '@/theme/colors';
import { DangerButton, PrimaryButton, SecondaryButton } from './Button';
import { Illustration, type IllustrationName } from './Illustration';
import { Press } from './Press';
import { Text } from './Text';

/** `inSheet` draws the same message above an open sheet, which otherwise covers it. The main one keeps the time. */
export function ToastNotification({ inSheet = false }: { inSheet?: boolean }) {
  const toast = useUi((s) => s.toast);
  const insets = useSafeAreaInsets();
  const c = useColors();
  useEffect(() => {
    if (!toast || inSheet) return;
    AccessibilityInfo.announceForAccessibility(toast.message);
    // Undo needs time to be read and reached.
    const timer = setTimeout(() => hideToast(toast.id), toast.action || toast.tone === 'error' ? 7000 : 3800);
    return () => clearTimeout(timer);
  }, [toast, inSheet]);
  if (!toast) return null;
  const Icon = { success: CircleCheck, error: CircleAlert, info: Info }[toast.tone];
  return (
    <Animated.View key={toast.id} entering={enterDrop} exiting={calm(FadeOutUp.duration(160))} style={{ top: insets.top + 8 }} className="absolute inset-x-5 z-50">
      <View className="flex-row items-center gap-3 rounded-card bg-forest px-4 py-3" style={{ elevation: 8, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } }}>
        <Icon size={22} color={toast.tone === 'error' ? '#F4A49F' : '#8FBF8A'} />
        <Text variant="label" tone="ivory" className="flex-1">{toast.message}</Text>
        {toast.action ? (
          <Press onPress={() => { hideToast(toast.id); toast.action?.onPress(); }} accessibilityLabel={toast.action.label} className="min-h-[44px] justify-center rounded-field bg-white/15 px-4">
            <Text variant="strong" tone="none" style={{ color: c.dark ? '#8FBF8A' : '#C9E4C5' }}>{toast.action.label}</Text>
          </Press>
        ) : null}
      </View>
    </Animated.View>
  );
}

export function ConfirmationDialog() {
  const dialog = useUi((s) => s.dialog);
  const t = useT();
  if (!dialog) return null;
  const Confirm = dialog.danger ? DangerButton : PrimaryButton;
  return (
    <Modal transparent visible statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={() => dialog.resolve(false)}>
      <View className="flex-1 items-center justify-center bg-black/50 px-6">
        <Animated.View entering={enterPop} className="w-full max-w-[420px] gap-5 rounded-[28px] bg-bg p-6" accessibilityViewIsModal>
          <View className="gap-2">
            <Text variant="heading">{dialog.title}</Text>
            {dialog.message ? <Text tone="muted">{dialog.message}</Text> : null}
          </View>
          <View className="gap-2.5">
            <Confirm label={dialog.confirm} onPress={() => dialog.resolve(true)} />
            <SecondaryButton label={dialog.cancel ?? t('Cancel')} onPress={() => dialog.resolve(false)} />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

interface StateProps { illustration?: IllustrationName; title: string; message?: string; action?: ReactNode }
export function EmptyState({ illustration = 'shelf', title, message, action }: StateProps) {
  return (
    <Animated.View entering={calm(FadeIn.duration(260))} className="items-center gap-3 px-6 py-8">
      <Illustration name={illustration} size={150} />
      <Text variant="heading" className="text-center">{title}</Text>
      {message ? <Text tone="muted" className="text-center">{message}</Text> : null}
      {action ? <View className="mt-2 self-stretch">{action}</View> : null}
    </Animated.View>
  );
}
export function ErrorState({ title, message, onRetry }: { title?: string; message?: string; onRetry?: () => void }) {
  const t = useT();
  return <EmptyState illustration="offline" title={title ?? t('This did not load')} message={message ?? t('Check your internet connection and try again.')} action={onRetry ? <SecondaryButton label={t('Try again')} onPress={onRetry} /> : undefined} />;
}

/** Pulses only while something is really loading, and stays still with reduced motion. */
export function LoadingSkeleton({ height = 76, count = 1, radius = 20 }: { height?: number; count?: number; radius?: number }) {
  const still = useReducedMotion();
  const t = useT();
  const opacity = useSharedValue(1);
  useEffect(() => { if (!still) opacity.set(withRepeat(withTiming(0.45, { duration: 750 }), -1, true)); }, [opacity, still]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <View className="gap-3" accessible accessibilityLabel={t('Loading')}>
      {Array.from({ length: count }, (_, i) => <Animated.View key={i} style={[style, { height, borderRadius: radius }]} className="bg-sunken" />)}
    </View>
  );
}

/** Plays once after something important was saved. */
export function SuccessAnimation({ title, message, children }: { title: string; message?: string; children?: ReactNode }) {
  const still = useReducedMotion();
  return (
    <View className="flex-1 items-center justify-center gap-3 px-8">
      <LottieView source={success} autoPlay={!still} progress={still ? 1 : undefined} loop={false} style={{ width: 170, height: 170 }} />
      <Animated.View entering={calm(FadeIn.delay(280))} className="items-center gap-2">
        <Text variant="title" className="text-center">{title}</Text>
        {message ? <Text tone="muted" className="text-center">{message}</Text> : null}
      </Animated.View>
      <Animated.View entering={calm(FadeIn.delay(480))} className="mt-6 gap-3 self-stretch">{children}</Animated.View>
    </View>
  );
}
