import type { Server } from 'socket.io';

let io: Server | null = null;
export const setHub = (server: Server | null) => { io = server; };
export const roomOf = (householdId: string) => `household:${householdId}`;
export const userRoom = (userId: string) => `user:${userId}`;

/** Only a change number is broadcast; phones then pull what they are allowed to see. */
export const emitChange = (householdId: string, seq: number) => { io?.to(roomOf(householdId)).emit('household:changed', { householdId, seq }); };
export const emitNotification = (userId: string) => { io?.to(userRoom(userId)).emit('notifications:changed'); };
export const dropFromHousehold = (userId: string, householdId: string) => {
  io?.to(userRoom(userId)).emit('household:removed', { householdId });
  io?.in(userRoom(userId)).socketsLeave(roomOf(householdId));
};
export const disconnectSession = (sessionId: string) => { io?.in(`session:${sessionId}`).disconnectSockets(true); };
