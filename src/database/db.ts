import * as SQLite from 'expo-sqlite';
import type { CommandName } from '@shared/schemas';
import type { CollectionName } from '@shared/types';

/**
 * Local storage. `docs` mirrors what the server has confirmed; `outbox` holds
 * changes made on this phone that the server has not confirmed yet. What the
 * user sees is always docs + outbox replayed on top (see stores/data.ts).
 */
let opening: Promise<SQLite.SQLiteDatabase> | null = null;

export function database(): Promise<SQLite.SQLiteDatabase> {
  opening ??= (async () => {
    const db = await SQLite.openDatabaseAsync('homestock.db');
    await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    const version = (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version ?? 0;
    if (version < 1) {
      await db.withExclusiveTransactionAsync(async (tx) => {
        await tx.execAsync(`
          CREATE TABLE docs (household TEXT NOT NULL, collection TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (household, collection, id)) WITHOUT ROWID;
          CREATE TABLE outbox (n INTEGER PRIMARY KEY AUTOINCREMENT, opId TEXT NOT NULL UNIQUE, household TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL,
            createdAt TEXT NOT NULL, images TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'pending', error TEXT);
          CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
          PRAGMA user_version = 1;
        `);
      });
    }
    return db;
  })().catch((error) => { opening = null; throw error; });
  return opening;
}

export interface LocalImage { path: string; uri: string }
export type OutboxStatus = 'pending' | 'sent' | 'failed';
export interface OutboxError { code: string; message: string; details?: Record<string, unknown> }
export interface OutboxEntry {
  opId: string;
  household: string;
  type: CommandName;
  payload: Record<string, unknown>;
  createdAt: string;
  images: LocalImage[];
  status: OutboxStatus;
  error: OutboxError | null;
}
interface OutboxRow { opId: string; household: string; type: string; payload: string; createdAt: string; images: string; status: string; error: string | null }
const fromRow = (r: OutboxRow): OutboxEntry => ({
  ...r, type: r.type as CommandName, status: r.status as OutboxStatus, payload: JSON.parse(r.payload), images: JSON.parse(r.images), error: r.error ? JSON.parse(r.error) : null,
});

export const outbox = {
  async list(household: string): Promise<OutboxEntry[]> {
    return (await (await database()).getAllAsync<OutboxRow>('SELECT * FROM outbox WHERE household = ? ORDER BY n', household)).map(fromRow);
  },
  async countAll(): Promise<number> {
    return (await (await database()).getFirstAsync<{ c: number }>("SELECT COUNT(*) c FROM outbox WHERE status != 'sent'"))?.c ?? 0;
  },
  async add(e: Omit<OutboxEntry, 'status' | 'error'>): Promise<void> {
    await (await database()).runAsync('INSERT INTO outbox (opId, household, type, payload, createdAt, images) VALUES (?, ?, ?, ?, ?, ?)', e.opId, e.household, e.type, JSON.stringify(e.payload), e.createdAt, JSON.stringify(e.images));
  },
  async setPayload(opId: string, payload: object, images: LocalImage[]): Promise<void> {
    await (await database()).runAsync('UPDATE outbox SET payload = ?, images = ? WHERE opId = ?', JSON.stringify(payload), JSON.stringify(images), opId);
  },
  async mark(opId: string, status: OutboxStatus, error: OutboxError | null = null): Promise<void> {
    await (await database()).runAsync('UPDATE outbox SET status = ?, error = ? WHERE opId = ?', status, error ? JSON.stringify(error) : null, opId);
  },
  async remove(opId: string): Promise<void> {
    await (await database()).runAsync('DELETE FROM outbox WHERE opId = ?', opId);
  },
};

export const meta = {
  async get<T>(key: string): Promise<T | null> {
    const row = await (await database()).getFirstAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', key);
    return row ? (JSON.parse(row.value) as T) : null;
  },
  async set(key: string, value: unknown): Promise<void> {
    await (await database()).runAsync('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
  },
};

export type ServerDoc = { _id: string; deleted?: boolean };
export const docs = {
  async load(household: string): Promise<{ collection: CollectionName; doc: ServerDoc }[]> {
    const rows = await (await database()).getAllAsync<{ collection: string; json: string }>('SELECT collection, json FROM docs WHERE household = ?', household);
    return rows.map((r) => ({ collection: r.collection as CollectionName, doc: JSON.parse(r.json) }));
  },
  /** Stores a complete pull atomically: new data, the cursor, and dropping changes the data now contains. */
  async applyPull(household: string, changes: { collection: CollectionName; doc: ServerDoc }[], cursor: number, confirmed: string[]): Promise<void> {
    await (await database()).withExclusiveTransactionAsync(async (tx) => {
      const put = await tx.prepareAsync('INSERT INTO docs (household, collection, id, json) VALUES (?, ?, ?, ?) ON CONFLICT(household, collection, id) DO UPDATE SET json = excluded.json');
      const drop = await tx.prepareAsync('DELETE FROM docs WHERE household = ? AND collection = ? AND id = ?');
      try {
        for (const { collection, doc } of changes) {
          if (doc.deleted) await drop.executeAsync(household, collection, doc._id);
          else await put.executeAsync(household, collection, doc._id, JSON.stringify(doc));
        }
      } finally {
        await put.finalizeAsync();
        await drop.finalizeAsync();
      }
      for (const opId of confirmed) await tx.runAsync('DELETE FROM outbox WHERE opId = ?', opId);
      await tx.runAsync('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', `cursor:${household}`, JSON.stringify(cursor));
    });
  },
  async wipeHousehold(household: string): Promise<void> {
    await (await database()).withExclusiveTransactionAsync(async (tx) => {
      await tx.runAsync('DELETE FROM docs WHERE household = ?', household);
      await tx.runAsync('DELETE FROM outbox WHERE household = ?', household);
      await tx.runAsync('DELETE FROM meta WHERE key LIKE ?', `%:${household}`);
    });
  },
  /** Device settings (language, theme) stay; everything belonging to an account goes. */
  async wipeEverything(): Promise<void> {
    await (await database()).execAsync("DELETE FROM docs; DELETE FROM outbox; DELETE FROM meta WHERE key != 'settings';");
  },
};
