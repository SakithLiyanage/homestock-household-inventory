import * as Haptics from 'expo-haptics';

const quietly = (p: Promise<void>) => { p.catch(() => undefined); };
export const haptic = {
  tap: () => quietly(Haptics.selectionAsync()),
  press: () => quietly(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  success: () => quietly(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  warning: () => quietly(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  error: () => quietly(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
