import { runCommand, type CommandContext, type NewDoc, type Tx } from '@shared/commands';
import { todayIn } from '@shared/dates';
import { commandSchemas, type CommandName } from '@shared/schemas';
import { SYNCED, type Base, type CollectionName, type Collections } from '@shared/types';

export type Table<C extends CollectionName> = Readonly<Record<string, Collections[C]>>;
export type View = { readonly [C in CollectionName]: Table<C> };

export const emptyView = (): View => Object.fromEntries(SYNCED.map((c) => [c, {}])) as unknown as View;

/** Copy-on-write `Tx` over an in-memory view: untouched tables keep their identity, so screens reading them do not re-render. */
class LocalTx implements Tx {
  private copied = new Set<CollectionName>();
  private tables: Record<string, Record<string, Base>>;
  constructor(view: View, private ctx: CommandContext, private makeId: () => string) {
    this.tables = { ...(view as unknown as Record<string, Record<string, Base>>) };
  }
  result(): View { return this.tables as unknown as View; }

  private writable(c: CollectionName): Record<string, Base> {
    if (!this.copied.has(c)) {
      this.tables[c] = { ...this.tables[c] };
      this.copied.add(c);
    }
    return this.tables[c]!;
  }
  async get<C extends CollectionName>(c: C, id: string): Promise<Collections[C] | null> {
    return (this.tables[c]?.[id] as Collections[C] | undefined) ?? null;
  }
  async find<C extends CollectionName>(c: C, where: Partial<Collections[C]>): Promise<Collections[C][]> {
    const conditions = Object.entries(where);
    return (Object.values(this.tables[c] ?? {}) as Collections[C][]).filter((d) => conditions.every(([k, v]) => (d as unknown as Record<string, unknown>)[k] === v));
  }
  async insert<C extends CollectionName>(c: C, doc: NewDoc<C>): Promise<Collections[C]> {
    const at = this.ctx.at;
    const full = { ...doc, householdId: this.ctx.householdId, seq: Number.MAX_SAFE_INTEGER, version: 0, deleted: false, createdAt: at, updatedAt: at } as unknown as Collections[C];
    this.writable(c)[doc._id] = full;
    return full;
  }
  async update<C extends CollectionName>(c: C, id: string, changes: Partial<Collections[C]>): Promise<void> {
    const current = this.tables[c]?.[id];
    if (current) this.writable(c)[id] = { ...current, ...changes, updatedAt: this.ctx.at };
  }
  async remove(c: CollectionName, id: string): Promise<void> {
    delete this.writable(c)[id];
  }
  /** Ids used on this phone always came from its own data, so one that is missing was deleted. */
  async wasDeleted(c: CollectionName, id: string): Promise<boolean> { return !this.tables[c]?.[id]; }
  newId(): string { return this.makeId(); }
}

export interface LocalOperation { opId: string; type: CommandName; payload: unknown; createdAt: string }

export async function applyOperation(view: View, op: LocalOperation, who: { householdId: string; userId: string }, makeId: () => string): Promise<View> {
  const timezone = view.households[who.householdId]?.timezone ?? 'Asia/Colombo';
  const payload = commandSchemas[op.type].parse(op.payload);
  const ctx: CommandContext = { opId: op.opId, ...who, at: op.createdAt, day: todayIn(timezone, new Date(op.createdAt)) };
  const tx = new LocalTx(view, ctx, makeId);
  await runCommand(op.type, tx, payload as never, ctx);
  return tx.result();
}

/**
 * confirmed server state + unconfirmed local changes = what the user sees.
 * A change that no longer makes sense on top of newer data is skipped here; the
 * server will reject it with a reason, which is then shown to the user.
 */
export async function rebase(server: View, pending: readonly LocalOperation[], who: { householdId: string; userId: string }, makeId: () => string): Promise<View> {
  let view = server;
  for (const op of pending) {
    try { view = await applyOperation(view, op, who, makeId); } catch { /* reported by the server */ }
  }
  return view;
}

export function mergeServerChanges(view: View, changes: readonly { collection: CollectionName; doc: { _id: string; deleted?: boolean } }[]): View {
  const next = { ...view } as unknown as Record<string, Record<string, unknown>>;
  const copied = new Set<string>();
  for (const { collection, doc } of changes) {
    if (!copied.has(collection)) { next[collection] = { ...next[collection] }; copied.add(collection); }
    if (doc.deleted) delete next[collection]![doc._id];
    else next[collection]![doc._id] = doc;
  }
  return next as unknown as View;
}
