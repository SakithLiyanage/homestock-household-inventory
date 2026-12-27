import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { api } from './api';

/**
 * Family updates need an EAS project id and FCM credentials (see docs/DEPLOYMENT.md).
 * Without them the app still works: expiry reminders are local and the in-app inbox is live.
 */
export async function registerPush(householdId: string): Promise<void> {
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  if (!Device.isDevice || !projectId) return;
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api('/notifications/push-token', { method: 'PUT', body: { token }, householdId });
  } catch { /* tried again on the next start */ }
}
