import Constants from 'expo-constants';
import { File, UploadType } from 'expo-file-system';
import { API_URL } from './config';
import { tokens, type TokenPair } from './tokens';

export class ApiError extends Error {
  constructor(readonly code: string, message: string, readonly status = 0, readonly details?: unknown) {
    super(message);
    this.name = 'ApiError';
  }
  /** The server could not be reached or is temporarily failing: worth trying again later. */
  get retryable(): boolean {
    return this.code === 'NETWORK' || this.status >= 500 || this.status === 429 || this.status === 408;
  }
}

/** Long, because a server on a free plan sleeps and needs about a minute to wake up. Without internet, requests fail at once anyway. */
const TIMEOUT_MS = 90_000;
const SLOW_MS = 7_000;
const offline = () => new ApiError('NETWORK', 'No connection to HomeStock. Check your internet and try again');

let onSessionExpired: () => void = () => undefined;
export const setSessionExpiredHandler = (handler: () => void) => { onSessionExpired = handler; };

/** Called when the app opens, so that a sleeping server is awake by the time somebody has typed a password. */
export const wakeServer = () => { fetch(`${API_URL}/health`).catch(() => undefined); };

let onSlow: () => void = () => undefined;
export const setSlowHandler = (handler: () => void) => { onSlow = handler; };

async function send(path: string, init: { method: string; headers: Record<string, string>; body?: string }): Promise<unknown> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${API_URL}/api/v1${path}`, { ...init, signal: abort.signal });
    text = await response.text();
  } catch {
    throw offline();
  } finally {
    clearTimeout(timer);
  }
  return unwrap(response.status, text);
}

function unwrap(status: number, text: string): unknown {
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* a proxy's HTML error page */ }
  if (status >= 200 && status < 300) return body;
  const error = (body as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
  throw new ApiError(error?.code ?? 'SERVER', error?.message ?? 'Something went wrong. Please try again', status, error?.details);
}

const deviceName = Constants.deviceName ?? 'Phone';
let refreshing: Promise<TokenPair> | null = null;

/** Single-flight: ten requests failing at once cause one refresh, not ten. */
export function refreshTokens(): Promise<TokenPair> {
  refreshing ??= (async () => {
    const current = await tokens.load();
    if (!current) throw new ApiError('SESSION_EXPIRED', 'Please log in again', 401);
    try {
      const body = (await send('/auth/refresh', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: current.refreshToken }),
      })) as { tokens: TokenPair };
      await tokens.save(body.tokens);
      return body.tokens;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await tokens.clear();
        onSessionExpired();
        throw new ApiError('SESSION_EXPIRED', 'Your session has expired. Please log in again', 401);
      }
      throw error;
    }
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export async function accessToken(): Promise<string> {
  const current = await tokens.load();
  if (current && Date.parse(current.accessExpiresAt) - Date.now() > 30_000) return current.accessToken;
  return (await refreshTokens()).accessToken;
}

interface Options { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; householdId?: string | null; public?: boolean }

export async function api<T = void>(path: string, options: Options = {}): Promise<T> {
  const attempt = async (token: string | null) =>
    (await send(path, {
      method: options.method ?? 'GET',
      headers: {
        'X-Device-Name': deviceName.replace(/[^\x20-\x7e]/g, '').slice(0, 60) || 'Phone',
        ...(options.body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(options.householdId && { 'X-Household-Id': options.householdId }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })) as T;
  if (options.public) {
    const slow = setTimeout(onSlow, SLOW_MS);
    try { return await attempt(null); } finally { clearTimeout(slow); }
  }
  try {
    return await attempt(await accessToken());
  } catch (error) {
    if (error instanceof ApiError && error.code === 'TOKEN_EXPIRED') return attempt((await refreshTokens()).accessToken);
    if (error instanceof ApiError && error.code === 'SESSION_EXPIRED' && error.status === 401) {
      await tokens.clear();
      onSessionExpired();
    }
    throw error;
  }
}

/** Uploads a local image and returns the address to store with the record. */
export async function uploadImage(uri: string, householdId: string): Promise<string> {
  const file = new File(uri);
  if (!file.exists) throw new ApiError('FILE_MISSING', 'The photo is no longer on this phone', 400);
  const token = await accessToken();
  let result: { status: number; body: string };
  try {
    result = await file.upload(`${API_URL}/api/v1/files`, {
      httpMethod: 'POST', uploadType: UploadType.MULTIPART, fieldName: 'file', mimeType: 'image/jpeg',
      headers: { Authorization: `Bearer ${token}`, 'X-Household-Id': householdId },
    });
  } catch {
    throw offline();
  }
  return (unwrap(result.status, result.body) as { url: string }).url;
}
