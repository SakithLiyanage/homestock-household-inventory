import { create } from 'zustand';
import { DEFAULT_PREFERENCES, type Household, type NotificationPreferences, type Role } from '@shared/types';
import { docs, meta, outbox } from '@/database/db';
import { t } from '@/i18n';
import { api, ApiError, setSessionExpiredHandler } from '@/services/api';
import { tokens, type TokenPair } from '@/services/tokens';
import { cancelReminders } from '@/services/reminders';
import { closeHousehold, openHousehold, useData } from './data';
import { setSyncHooks, startSync, syncNow } from './sync';
import { toast } from './ui';
import { useInbox } from './inbox';

export interface User { _id: string; name: string; email: string }
export interface Membership { household: Household; role: Role }
interface SessionState {
  status: 'loading' | 'signedOut' | 'signedIn';
  user: User | null;
  households: Membership[];
  householdId: string | null;
  preferences: NotificationPreferences;
}
export const useSession = create<SessionState>(() => ({ status: 'loading', user: null, households: [], householdId: null, preferences: DEFAULT_PREFERENCES }));

interface Saved { user: User; households: Membership[]; householdId: string | null }
const persist = () => {
  const { user, households, householdId } = useSession.getState();
  return user ? meta.set('session', { user, households, householdId } satisfies Saved) : Promise.resolve();
};

let stopSync: (() => void) | null = null;
const stop = () => { stopSync?.(); stopSync = null; };

/** Opens a household from the phone's own storage first, so this also works offline. */
export async function selectHousehold(householdId: string | null): Promise<void> {
  stop();
  const user = useSession.getState().user;
  if (!householdId || !user) {
    await closeHousehold();
    useSession.setState({ householdId: null });
    await persist();
    return;
  }
  await openHousehold(householdId, user._id);
  const preferences = (await meta.get<NotificationPreferences>(`preferences:${householdId}`)) ?? DEFAULT_PREFERENCES;
  useSession.setState({ householdId, preferences });
  await persist();
  stopSync = startSync();
  void loadPreferences(householdId);
  void useInbox.getState().refresh();
}

async function loadPreferences(householdId: string) {
  try {
    const { preferences } = await api<{ preferences: NotificationPreferences }>('/notifications/preferences', { householdId });
    await meta.set(`preferences:${householdId}`, preferences);
    if (useSession.getState().householdId === householdId) useSession.setState({ preferences });
  } catch { /* the saved ones stay in use */ }
}
export async function savePreferences(preferences: NotificationPreferences): Promise<void> {
  const { householdId } = useSession.getState();
  if (!householdId) return;
  await api('/notifications/preferences', { method: 'PUT', body: preferences, householdId });
  await meta.set(`preferences:${householdId}`, preferences);
  useSession.setState({ preferences });
}

/** Restores the last session without waiting for the network. */
export async function restoreSession(): Promise<void> {
  try {
    const [pair, saved] = await Promise.all([tokens.load(), meta.get<Saved>('session')]);
    if (!pair) { useSession.setState({ status: 'signedOut' }); return; }
    if (saved) {
      useSession.setState({ user: saved.user, households: saved.households });
      const known = saved.households.some((h) => h.household._id === saved.householdId);
      await selectHousehold(known ? saved.householdId : (saved.households[0]?.household._id ?? null));
      useSession.setState({ status: 'signedIn' });
      void refreshMe();
      return;
    }
    await refreshMe(true);
    useSession.setState({ status: 'signedIn' });
  } catch {
    useSession.setState({ status: 'signedOut' });
  }
}

export async function refreshMe(select = false): Promise<void> {
  try {
    const me = await api<{ user: User; households: Membership[] }>('/users/me');
    useSession.setState({ user: me.user, households: me.households });
    const current = useSession.getState().householdId;
    if (select || !current || !me.households.some((h) => h.household._id === current)) await selectHousehold(me.households[0]?.household._id ?? null);
    else await persist();
  } catch (error) {
    if (select) throw error;
  }
}

async function enter(result: { user: User; tokens: TokenPair }): Promise<void> {
  const previous = await meta.get<Saved>('session');
  // Someone else's data must never be visible to, or be synced by, the next person on this phone.
  if (previous && previous.user._id !== result.user._id) await docs.wipeEverything();
  await tokens.save(result.tokens);
  useSession.setState({ user: result.user });
  await refreshMe(true);
  useSession.setState({ status: 'signedIn' });
}
export const login = async (email: string, password: string) => enter(await api('/auth/login', { method: 'POST', body: { email, password }, public: true }));
export const register = async (name: string, email: string, password: string) => enter(await api('/auth/register', { method: 'POST', body: { name, email, password }, public: true }));

export const unsyncedCount = (): Promise<number> => outbox.countAll();

/** Removes everything from this phone. Call unsyncedCount() first and warn the user. */
export async function logout(options: { remote?: boolean } = {}): Promise<void> {
  if (options.remote !== false) await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
  stop();
  await tokens.clear();
  await closeHousehold();
  await docs.wipeEverything();
  await cancelReminders();
  useInbox.setState({ items: [], unread: 0 });
  useSession.setState({ status: 'signedOut', user: null, households: [], householdId: null, preferences: DEFAULT_PREFERENCES });
}

export async function addHousehold(input: { name: string; location: string; currency: string; monthlyBudget: number | null }): Promise<void> {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Colombo';
  const created = await api<Membership>('/households', { method: 'POST', body: { ...input, timezone } });
  useSession.setState((s) => ({ households: [...s.households, created] }));
  await selectHousehold(created.household._id);
}
export async function joinHousehold(code: string): Promise<void> {
  const joined = await api<Membership>('/households/join', { method: 'POST', body: { code } });
  useSession.setState((s) => ({ households: [...s.households.filter((h) => h.household._id !== joined.household._id), joined] }));
  await selectHousehold(joined.household._id);
}

async function forgetHousehold(householdId: string): Promise<void> {
  const { households, householdId: current } = useSession.getState();
  if (!households.some((h) => h.household._id === householdId)) return;
  const left = households.filter((h) => h.household._id !== householdId);
  useSession.setState({ households: left });
  if (current === householdId) await selectHousehold(left[0]?.household._id ?? null);
  await docs.wipeHousehold(householdId);
  await persist();
}
export const leaveHousehold = async (householdId: string) => {
  await api('/households/current/leave', { method: 'POST', householdId });
  await forgetHousehold(householdId);
};
export const deleteHousehold = async (householdId: string, password: string) => {
  await api('/households/current', { method: 'DELETE', householdId, body: { password } });
  await forgetHousehold(householdId);
};

setSessionExpiredHandler(() => {
  if (useSession.getState().status !== 'signedIn') return;
  stop();
  // Data and unsent changes stay on the phone until the same person logs in again.
  useSession.setState({ status: 'signedOut' });
  void closeHousehold();
  toast(t('Your session has expired. Please log in again'), 'info');
});
setSyncHooks({
  removed: (householdId) => {
    const name = useSession.getState().households.find((h) => h.household._id === householdId)?.household.name;
    if (name) toast(t('You are no longer a member of {name}', { name }), 'info');
    void forgetHousehold(householdId);
  },
  notifications: () => void useInbox.getState().refresh(),
});

/** Pull-to-refresh: tries now and says so when it did not work. */
export async function refreshAll(): Promise<void> {
  await Promise.all([syncNow(), useInbox.getState().refresh()]);
}
export { ApiError, useData };
