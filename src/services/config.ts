import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Set EXPO_PUBLIC_API_URL for real builds (https). During development it falls
 * back to port 4000 on the computer that is running Metro.
 */
function resolveApiUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  if (host && host !== 'localhost' && host !== '127.0.0.1') return `http://${host}:4000`;
  return Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000';
}
export const API_URL = resolveApiUrl();
