import { env } from '../config/env';
import { DeviceSession } from '../models/index';
import { logger } from '../utils/logger';

/** Family updates via Expo push. Expiry reminders are scheduled on the phone itself, so they also work offline. */
export async function pushToUsers(userIds: readonly string[], message: { title: string; body: string; route: string | null }): Promise<void> {
  if (!userIds.length || env.NODE_ENV === 'test') return;
  const sessions = await DeviceSession.find({ userId: { $in: userIds }, revokedAt: null, pushToken: { $ne: null } }, { pushToken: 1 }).lean();
  for (let i = 0; i < sessions.length; i += 100) {
    const chunk = sessions.slice(i, i + 100);
    try {
      const response = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST', signal: AbortSignal.timeout(10_000),
        headers: { 'Content-Type': 'application/json', ...(env.EXPO_ACCESS_TOKEN && { Authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` }) },
        body: JSON.stringify(chunk.map((s) => ({ to: s.pushToken, title: message.title, body: message.body, data: { route: message.route }, channelId: 'household' }))),
      });
      const { data = [] } = (await response.json()) as { data?: { status: string; details?: { error?: string } }[] };
      const dead = chunk.filter((_, n) => data[n]?.details?.error === 'DeviceNotRegistered').map((s) => s._id);
      if (dead.length) await DeviceSession.updateMany({ _id: { $in: dead } }, { $set: { pushToken: null } });
    } catch (error) {
      logger.warn({ error }, 'push delivery failed');
    }
  }
}
