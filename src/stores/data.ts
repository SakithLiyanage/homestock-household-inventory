import { create } from 'zustand';
import { COMMAND_PERMISSION, CommandError } from '@shared/commands';
import { commandSchemas, type CommandInput, type CommandName } from '@shared/schemas';
import { can, type CollectionName, type Role } from '@shared/types';
import { docs, meta, outbox, type LocalImage, type OutboxEntry, type OutboxError, type ServerDoc } from '@/database/db';
import { applyOperation, emptyView, mergeServerChanges, rebase, type View } from '@/database/replica';
import { newId, newOpId } from '@/utils/ids';

interface DataState {
  householdId: string | null;
  userId: string | null;
  ready: boolean;
  /** False until this household has been downloaded once. */
  downloaded: boolean;
  view: View;
  pending: OutboxEntry[];
}
export const useData = create<DataState>(() => ({ householdId: null, userId: null, ready: false, downloaded: false, view: emptyView(), pending: [] }));

let server: View = emptyView();

/** Everything that touches the replica runs one after the other. */
let tail: Promise<unknown> = Promise.resolve();
function queue<T>(work: () => Promise<T>): Promise<T> {
  const run = tail.then(work, work);
  tail = run.catch(() => undefined);
  return run;
}

const active = (entries: readonly OutboxEntry[]) => entries.filter((e) => e.status !== 'failed');
const who = () => {
  const { householdId, userId } = useData.getState();
  if (!householdId || !userId) throw new CommandError('INVALID', 'Choose a household first');
  return { householdId, userId };
};
async function rebuild(entries: OutboxEntry[]): Promise<void> {
  useData.setState({ pending: entries, view: await rebase(server, active(entries), who(), newId) });
}

export const openHousehold = (householdId: string, userId: string): Promise<void> =>
  queue(async () => {
    const [stored, entries, cursor] = await Promise.all([docs.load(householdId), outbox.list(householdId), meta.get<number>(`cursor:${householdId}`)]);
    server = mergeServerChanges(emptyView(), stored);
    useData.setState({ householdId, userId, ready: false, downloaded: cursor !== null });
    await rebuild(entries);
    useData.setState({ ready: true });
  });

export const closeHousehold = (): Promise<void> =>
  queue(async () => {
    server = emptyView();
    useData.setState({ householdId: null, userId: null, ready: false, downloaded: false, view: emptyView(), pending: [] });
  });

let requestSync: () => void = () => undefined;
export const setSyncTrigger = (trigger: () => void) => { requestSync = trigger; };

export const myRole = (): Role | undefined => {
  const { view, userId } = useData.getState();
  return Object.values(view.householdMembers).find((m) => m.userId === userId)?.role;
};

/**
 * Makes a change. It is validated and shown immediately, stored on the phone,
 * and sent when there is a connection. Throws CommandError when not possible.
 */
export const dispatch = <N extends CommandName>(type: N, payload: CommandInput<N>, images: LocalImage[] = []): Promise<string> =>
  queue(async () => {
    const parsed = commandSchemas[type].safeParse(payload);
    if (!parsed.success) throw new CommandError('INVALID', parsed.error.issues[0]?.message ?? 'Check the details and try again');
    if (!can(myRole(), COMMAND_PERMISSION[type])) throw new CommandError('INVALID', 'Your role in this household does not allow this');
    const { view, pending, householdId } = useData.getState();
    const entry: OutboxEntry = {
      opId: newOpId(), household: householdId!, type, payload: payload as Record<string, unknown>, createdAt: new Date().toISOString(), images, status: 'pending', error: null,
    };
    const next = await applyOperation(view, entry, who(), newId);
    await outbox.add(entry);
    useData.setState({ view: next, pending: [...pending, entry] });
    requestSync();
    return entry.opId;
  });

/* ---- Used by the sync engine ---- */

export const updateEntry = (opId: string, change: Partial<Pick<OutboxEntry, 'payload' | 'images' | 'status' | 'error'>>): Promise<void> =>
  queue(async () => {
    const { pending } = useData.getState();
    const entry = pending.find((e) => e.opId === opId);
    if (!entry) return;
    const next = { ...entry, ...change };
    if (change.payload || change.images) await outbox.setPayload(opId, next.payload, next.images);
    if (change.status) await outbox.mark(opId, change.status, next.error);
    const entries = pending.map((e) => (e.opId === opId ? next : e));
    // A rejected change must disappear from the screen; others leave the view as it is.
    if (change.status === 'failed') await rebuild(entries);
    else useData.setState({ pending: entries });
  });

export const applyPull = (householdId: string, changes: { collection: CollectionName; doc: ServerDoc }[], cursor: number, confirmed: string[]): Promise<void> =>
  queue(async () => {
    if (useData.getState().householdId !== householdId) return;
    await docs.applyPull(householdId, changes, cursor, confirmed);
    if (changes.length) server = mergeServerChanges(server, changes);
    if (changes.length || confirmed.length) await rebuild(useData.getState().pending.filter((e) => !confirmed.includes(e.opId)));
    if (!useData.getState().downloaded) useData.setState({ downloaded: true });
  });

export const discardFailed = (opId: string): Promise<void> =>
  queue(async () => {
    await outbox.remove(opId);
    useData.setState((s) => ({ pending: s.pending.filter((e) => e.opId !== opId) }));
  });

/** "Keep my version": sends the same edit again, this time based on what the server has now. */
export async function keepMine(entry: OutboxEntry): Promise<void> {
  const fields = (entry.error?.details?.['fields'] ?? []) as { field: string; theirs: unknown }[];
  const base = { ...(entry.payload['base'] as object), ...Object.fromEntries(fields.map((f) => [f.field, f.theirs])) };
  await dispatch(entry.type, { ...entry.payload, base } as never, entry.images);
  await discardFailed(entry.opId);
}
export async function retryFailed(entry: OutboxEntry): Promise<void> {
  await dispatch(entry.type, entry.payload as never, entry.images);
  await discardFailed(entry.opId);
}
export type { OutboxEntry, OutboxError };
