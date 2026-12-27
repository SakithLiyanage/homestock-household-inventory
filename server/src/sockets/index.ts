import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { HouseholdMember } from '../models/index';
import { verifyAccessToken } from '../services/tokenService';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { roomOf, sessionRoom, setHub, userRoom, watchEvents } from './hub';

export function attachSockets(http: HttpServer): Server {
  const origins = env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  const io = new Server(http, { cors: { origin: origins.length ? origins : false }, maxHttpBufferSize: 1e4 });
  io.use(async (socket, next) => {
    try {
      const auth = await verifyAccessToken(String(socket.handshake.auth['token'] ?? ''));
      socket.data = auth;
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });
  io.on('connection', async (socket) => {
    const { userId, sessionId, expiresAt } = socket.data as { userId: string; sessionId: string; expiresAt: number };
    try {
      // Watching starts first, so that a removal cannot slip in between.
      await watchEvents();
      // Rooms come from the database, never from the client.
      const memberships = await HouseholdMember.find({ userId, deleted: false }, { householdId: 1 }).lean();
      await socket.join([userRoom(userId), sessionRoom(sessionId), ...memberships.map((m) => roomOf(String(m.householdId)))]);
    } catch (error) {
      logger.error({ error }, 'live connection failed');
      return void socket.disconnect(true);
    }
    socket.emit('ready');
    // The app reconnects with a fresh token; a stolen one stops working here too.
    const timer = setTimeout(() => socket.disconnect(true), Math.max(0, expiresAt - Date.now()));
    socket.on('disconnect', () => clearTimeout(timer));
  });
  setHub(io);
  return io;
}
