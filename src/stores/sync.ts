import * as Network from 'expo-network';
import { AppState } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { create } from 'zustand';
import type { OperationResult } from '@shared/commands';
import type { CollectionName } from '@shared/types';
import { meta, type ServerDoc } from '@/database/db';
import { accessToken, api, ApiError, refreshTokens, uploadImage } from '@/services/api';
import { API_URL } from '@/services/config';
import { t } from '@/i18n';
import { applyPull, setSyncTrigger, updateEntry, useData, type OutboxEntry } from './data';
import { toast } from './ui';

interface SyncState { online: boolean; syncing: boolean; lastSyncedAt: number | null; problem: string | null }
export const useSync = create<SyncState>(() => ({ online: true, syncing: false, lastSyncedAt: null, problem: null }));

const BATCH = 20;
let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let failures = 0;
let onRemoved: (householdId: string) => void = () => undefined;
let onNotifications: () => void = () => undefined;
export const setSyncHooks = (hooks: { removed: (householdId: string) => void; notifications: () => void }) => { onRemoved = hooks.removed; onNotifications = hooks.notifications; };

function setPath(target: Record<string, unknown>, path: string, value: string): Record<string, unknown> {
  const [head = '', ...rest] = path.split('.');
  return { ...target, [head]: rest.length ? setPath((target[head] ?? {}) as Record<string, unknown>, rest.join('.'), value) : value };
}

/** Photos go first. A photo that can never be uploaded does not hold back the record it belongs to. */
async function uploadPhotos(entry: OutboxEntry): Promise<OutboxEntry> {
  let current = entry;
  for (const image of entry.images) {
    let payload = current.payload;
    try {
      payload = setPath(payload, image.path, await uploadImage(image.uri, entry.household));
    } catch (error) {
      if (!(error instanceof ApiError) || error.retryable || error.status === 401) throw error;
      toast(t('A photo could not be uploaded. Everything else was saved'), 'error');
    }
    current = { ...current, payload, images: current.images.filter((i) => i !== image) };
    await updateEntry(entry.opId, { payload: current.payload, images: current.images });
  }
  return current;
}

async function pushAll(householdId: string): Promise<void> {
  for (;;) {
    const waiting = useData.getState().pending.filter((e) => e.status === 'pending').slice(0, BATCH);
    if (!waiting.length || useData.getState().householdId !== householdId) return;
    const ready: OutboxEntry[] = [];
    for (const entry of waiting) ready.push(await uploadPhotos(entry));
    const { results } = await api<{ results: OperationResult[] }>('/sync/push', {
      method: 'POST', householdId, body: { operations: ready.map(({ opId, type, payload, createdAt }) => ({ opId, type, payload, createdAt })) },
    });
    let rejected = 0;
    for (const r of results) {
      if (r.status === 'rejected') {
        rejected += 1;
        await updateEntry(r.opId, { status: 'failed', error: { code: r.code, message: r.message, details: r.details } });
      } else await updateEntry(r.opId, { status: 'sent' });
    }
    if (rejected) toast(rejected === 1 ? t('1 change could not be saved. See Sync status') : t('{n} changes could not be saved. See Sync status', { n: rejected }), 'error');
  }
}

interface PullPage { cursor: number; hasMore: boolean; changes: Partial<Record<CollectionName, ServerDoc[]>> }

async function pullAll(householdId: string): Promise<void> {
  // Taken before pulling: only these are certain to be contained in the pulled data.
  const confirmed = useData.getState().pending.filter((e) => e.status === 'sent').map((e) => e.opId);
  let cursor = (await meta.get<number>(`cursor:${householdId}`)) ?? 0;
  const changes: { collection: CollectionName; doc: ServerDoc }[] = [];
  for (;;) {
    const page = await api<PullPage>(`/sync/pull?cursor=${cursor}`, { householdId });
    for (const [collection, list] of Object.entries(page.changes)) for (const doc of list ?? []) changes.push({ collection: collection as CollectionName, doc });
    cursor = page.cursor;
    if (!page.hasMore) break;
  }
  await applyPull(householdId, changes, cursor, confirmed);
}

async function cycle(): Promise<void> {
  const { householdId, ready } = useData.getState();
  if (!householdId || !ready) return;
  useSync.setState({ syncing: true });
  try {
    // Push before pull: a pull must never show our own change while it is still queued here.
    await pushAll(householdId);
    await pullAll(householdId);
    failures = 0;
    useSync.setState({ online: true, lastSyncedAt: Date.now(), problem: null });
  } catch (error) {
    if (error instanceof ApiError && error.code === 'NOT_A_MEMBER') { onRemoved(householdId); return; }
    if (error instanceof ApiError && error.code === 'SESSION_EXPIRED') return;
    failures += 1;
    const offline = error instanceof ApiError && error.code === 'NETWORK';
    useSync.setState({ online: !offline, problem: offline ? null : error instanceof Error ? error.message : String(error) });
    const delay = Math.min(300_000, 2_000 * 2 ** Math.min(failures, 8)) * (0.75 + Math.random() / 2);
    schedule(delay);
  } finally {
    useSync.setState({ syncing: false });
  }
}

function schedule(delay: number): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void syncNow(); }, delay);
}

/** Runs one cycle at a time; a request made meanwhile causes exactly one more. */
export function syncNow(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null; }
  if (running) { again = true; return running; }
  running = cycle().finally(() => {
    running = null;
    if (again) { again = false; schedule(50); }
  });
  return running;
}

let socket: Socket | null = null;
export function connectLive(): void {
  if (socket) return;
  socket = io(API_URL, {
    transports: ['websocket'], reconnectionDelay: 2_000, reconnectionDelayMax: 60_000,
    auth: (send) => { accessToken().then((token) => send({ token }), () => send({ token: '' })); },
  });
  socket.on('ready', () => { useSync.setState({ online: true }); schedule(0); });
  socket.on('household:changed', ({ householdId }: { householdId: string }) => { if (householdId === useData.getState().householdId) schedule(120); });
  socket.on('household:removed', ({ householdId }: { householdId: string }) => onRemoved(householdId));
  socket.on('notifications:changed', () => onNotifications());
  socket.on('connect_error', (error) => { if (error.message === 'UNAUTHORIZED') refreshTokens().then(() => socket?.connect(), () => undefined); });
  // The server closes the socket when the access token expires; come back with a new one.
  socket.on('disconnect', (reason) => { if (reason === 'io server disconnect') setTimeout(() => socket?.connect(), 500); });
}
export function disconnectLive(): void {
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
}

/** Starts the triggers that keep the household in sync. Returns a stop function. */
export function startSync(): () => void {
  setSyncTrigger(() => schedule(60));
  const network = Network.addNetworkStateListener(({ isConnected }) => {
    if (isConnected === false) useSync.setState({ online: false });
    else { failures = 0; schedule(300); }
  });
  const app = AppState.addEventListener('change', (state) => {
    if (state === 'active') { failures = 0; connectLive(); schedule(0); }
    else if (state === 'background') disconnectLive();
  });
  connectLive();
  void syncNow();
  return () => {
    setSyncTrigger(() => undefined);
    network.remove();
    app.remove();
    disconnectLive();
    if (timer) clearTimeout(timer);
    timer = null;
  };
}
