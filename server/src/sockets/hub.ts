import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import type { Server } from 'socket.io';
import { LiveEvent } from '../models/index';
import { background } from '../utils/background';
import { logger } from '../utils/logger';

type Event =
  | { kind: 'change'; householdId: string; seq: number }
  | { kind: 'notification'; userId: string }
  | { kind: 'removed'; userId: string; householdId: string }
  | { kind: 'signedOut'; sessionId: string };

let io: Server | null = null;
export const setHub = (server: Server | null) => { io = server; };
export const roomOf = (householdId: string) => `household:${householdId}`;
export const userRoom = (userId: string) => `user:${userId}`;
export const sessionRoom = (sessionId: string) => `session:${sessionId}`;

/** Tells the phones connected to this copy of the server. */
function deliver(event: Event): void {
  if (!io) return;
  switch (event.kind) {
    // Only a change number is broadcast; phones then pull what they are allowed to see.
    case 'change': io.to(roomOf(event.householdId)).emit('household:changed', { householdId: event.householdId, seq: event.seq }); break;
    case 'notification': io.to(userRoom(event.userId)).emit('notifications:changed'); break;
    case 'removed':
      io.to(userRoom(event.userId)).emit('household:removed', { householdId: event.householdId });
      io.in(userRoom(event.userId)).socketsLeave(roomOf(event.householdId));
      break;
    case 'signedOut': io.in(sessionRoom(event.sessionId)).disconnectSockets(true); break;
  }
}

/*
 * Several copies of the server: each event also goes through the database, and
 * every copy that has phones connected watches for the others' events.
 */
const origin = randomUUID();
let shared = false;
export const shareEvents = (on = true) => { shared = on; };

let watching: Promise<void> | null = null;
let stop: (() => Promise<void>) | null = null;

/** Resolves once no later event can be missed. */
export function watchEvents(): Promise<void> {
  if (!shared) return Promise.resolve();
  watching ??= open().catch((error) => { watching = null; throw error; });
  return watching;
}
async function open(): Promise<void> {
  const { operationTime } = await mongoose.connection.db!.command({ ping: 1 });
  const stream = LiveEvent.collection.watch([{ $match: { operationType: 'insert', 'fullDocument.origin': { $ne: origin } } }], { startAtOperationTime: operationTime });
  stop = () => stream.close();
  stream.on('change', (change) => { if (change.operationType === 'insert') deliver(change.fullDocument['event'] as Event); });
  stream.once('error', (error) => {
    logger.warn({ error }, 'live events interrupted');
    watching = null;
    stream.close().catch(() => undefined);
    // Phones reconnect at once, which reads their memberships again and syncs whatever was missed.
    io?.local.disconnectSockets(true);
  });
}
export async function stopWatching(): Promise<void> {
  watching = null;
  await stop?.();
  stop = null;
}

function emit(event: Event): void {
  deliver(event);
  if (shared) background(LiveEvent.create({ origin, event }), 'live event not shared');
}
export const emitChange = (householdId: string, seq: number) => emit({ kind: 'change', householdId, seq });
export const emitNotification = (userId: string) => emit({ kind: 'notification', userId });
export const dropFromHousehold = (userId: string, householdId: string) => emit({ kind: 'removed', userId, householdId });
export const disconnectSession = (sessionId: string) => emit({ kind: 'signedOut', sessionId });
