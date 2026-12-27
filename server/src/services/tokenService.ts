import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { DeviceSession } from '../models/index';
import { newToken, sha256 } from '../utils/crypto';
import { unauthorized } from '../utils/errors';
import { disconnectSession } from '../sockets/hub';

export interface Auth { userId: string; sessionId: string; expiresAt: number }
export interface TokenPair { accessToken: string; refreshToken: string; accessExpiresAt: string }

const refreshExpiry = () => new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 86_400_000);
/** If the reply to a refresh is lost on a bad connection, the phone retries with the old token. */
const REUSE_GRACE_MS = 60_000;

function pair(userId: string, sessionId: string, refreshToken: string): TokenPair {
  const accessToken = jwt.sign({ sid: sessionId }, env.JWT_ACCESS_SECRET, { subject: userId, expiresIn: env.ACCESS_TOKEN_MINUTES * 60, algorithm: 'HS256', issuer: 'homestock' });
  return { accessToken, refreshToken, accessExpiresAt: new Date(Date.now() + env.ACCESS_TOKEN_MINUTES * 60_000).toISOString() };
}

export async function startSession(userId: string, deviceName: string): Promise<TokenPair> {
  const token = newToken();
  const session = await DeviceSession.create({ userId, deviceName, tokenHash: sha256(token), lastUsedAt: new Date(), expiresAt: refreshExpiry() });
  return pair(userId, String(session._id), token);
}

/** Every refresh replaces the token. Replaying an old one revokes the whole session. */
export async function rotate(refreshToken: string): Promise<TokenPair> {
  const hash = sha256(refreshToken);
  const next = newToken();
  const now = new Date();
  const live = { revokedAt: null, expiresAt: { $gt: now } };
  const replace = { $set: { tokenHash: sha256(next), previousHash: hash, rotatedAt: now, lastUsedAt: now, expiresAt: refreshExpiry() } };

  const current = await DeviceSession.findOneAndUpdate({ tokenHash: hash, ...live }, replace);
  if (current) return pair(String(current.userId), String(current._id), next);

  const retried = await DeviceSession.findOneAndUpdate({ previousHash: hash, rotatedAt: { $gt: new Date(now.getTime() - REUSE_GRACE_MS) }, ...live }, replace);
  if (retried) return pair(String(retried.userId), String(retried._id), next);

  const stolen = await DeviceSession.findOne({ previousHash: hash, revokedAt: null });
  if (stolen) await revokeSession(String(stolen._id));
  throw unauthorized('Your session has expired. Please log in again', 'SESSION_EXPIRED');
}

export async function revokeSession(sessionId: string): Promise<void> {
  await DeviceSession.updateOne({ _id: sessionId, revokedAt: null }, { $set: { revokedAt: new Date(), pushToken: null } });
  disconnectSession(sessionId);
}
export async function revokeAll(userId: string, exceptSessionId?: string): Promise<void> {
  const sessions = await DeviceSession.find({ userId, revokedAt: null, ...(exceptSessionId && { _id: { $ne: exceptSessionId } }) }, { _id: 1 }).lean();
  for (const s of sessions) await revokeSession(String(s._id));
}

export async function verifyAccessToken(token: string): Promise<Auth> {
  let claims: jwt.JwtPayload;
  try {
    claims = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'], issuer: 'homestock' }) as jwt.JwtPayload;
  } catch {
    throw unauthorized('Your session needs to be refreshed', 'TOKEN_EXPIRED');
  }
  const { sub: userId, sid: sessionId, exp } = claims as { sub?: string; sid?: string; exp?: number };
  if (!userId || !sessionId || !exp) throw unauthorized();
  // Checked on every request so that logging a device out takes effect immediately.
  if (!(await DeviceSession.exists({ _id: sessionId, userId, revokedAt: null }))) throw unauthorized('You were logged out on this device', 'SESSION_EXPIRED');
  return { userId, sessionId, expiresAt: exp * 1000 };
}
