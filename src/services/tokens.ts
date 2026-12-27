import * as SecureStore from 'expo-secure-store';

export interface TokenPair { accessToken: string; refreshToken: string; accessExpiresAt: string }

const KEY = 'homestock.tokens';
let cache: TokenPair | null | undefined;

/** Kept in the Android Keystore / iOS Keychain, never in the app database. */
export const tokens = {
  async load(): Promise<TokenPair | null> {
    if (cache !== undefined) return cache;
    try {
      const raw = await SecureStore.getItemAsync(KEY);
      cache = raw ? (JSON.parse(raw) as TokenPair) : null;
    } catch {
      // A restored backup can leave an undecryptable entry behind.
      cache = null;
    }
    return cache;
  },
  peek: (): TokenPair | null => cache ?? null,
  async save(next: TokenPair): Promise<void> {
    cache = next;
    await SecureStore.setItemAsync(KEY, JSON.stringify(next));
  },
  async clear(): Promise<void> {
    cache = null;
    await SecureStore.deleteItemAsync(KEY).catch(() => undefined);
  },
};
