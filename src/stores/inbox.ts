import { create } from 'zustand';
import type { AppNotification } from '@shared/types';
import { api } from '@/services/api';
import { useData } from './data';

interface InboxState {
  items: AppNotification[];
  unread: number;
  loading: boolean;
  failed: boolean;
  refresh: () => Promise<void>;
  markRead: (ids?: string[]) => Promise<void>;
}
export const useInbox = create<InboxState>((set, get) => ({
  items: [], unread: 0, loading: false, failed: false,
  async refresh() {
    const { householdId } = useData.getState();
    if (!householdId) return;
    set({ loading: true });
    try {
      const { notifications, unread } = await api<{ notifications: AppNotification[]; unread: number }>('/notifications', { householdId });
      set({ items: notifications, unread, failed: false });
    } catch {
      set({ failed: true });
    } finally {
      set({ loading: false });
    }
  },
  async markRead(ids) {
    const { householdId } = useData.getState();
    const { items } = get();
    const hit = (n: AppNotification) => !ids || ids.includes(n._id);
    const next = items.map((n) => (hit(n) ? { ...n, read: true } : n));
    set({ items: next, unread: next.filter((n) => !n.read).length });
    await api('/notifications/read', { method: 'POST', body: ids ? { ids } : {}, householdId }).catch(() => undefined);
  },
}));
