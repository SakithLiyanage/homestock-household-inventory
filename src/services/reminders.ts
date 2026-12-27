import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { todayIn } from '@shared/dates';
import type { NotificationPreferences } from '@shared/types';
import type { View } from '@/database/replica';
import { planReminders } from './reminderPlan';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export async function setupChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('expiry', { name: 'Expiry reminders', importance: Notifications.AndroidImportance.HIGH });
  await Notifications.setNotificationChannelAsync('household', { name: 'Family updates', importance: Notifications.AndroidImportance.DEFAULT });
}

let lastPlan = '';
/** Scheduled on the phone itself, so reminders arrive without internet and without a push service. */
export async function scheduleReminders(view: View, prefs: NotificationPreferences, timezone: string): Promise<void> {
  const plan = planReminders(view, prefs, todayIn(timezone));
  const key = JSON.stringify([plan, prefs.reminderTime]);
  if (key === lastPlan) return;
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  await Notifications.cancelAllScheduledNotificationsAsync();
  const [hour = 8, minute = 30] = prefs.reminderTime.split(':').map(Number);
  for (const r of plan) {
    const [y = 0, m = 1, d = 1] = r.day.split('-').map(Number);
    const date = new Date(y, m - 1, d, hour, minute);
    if (date.getTime() <= Date.now()) continue;
    await Notifications.scheduleNotificationAsync({
      content: { title: r.title, body: r.body, data: { route: r.route } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: 'expiry' },
    });
  }
  lastPlan = key;
}
export async function cancelReminders(): Promise<void> {
  lastPlan = '';
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => undefined);
}

export async function reminderPermission(): Promise<'granted' | 'ask' | 'blocked'> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'blocked';
}
export async function requestReminders(): Promise<boolean> {
  await setupChannels();
  return (await Notifications.requestPermissionsAsync()).granted;
}
