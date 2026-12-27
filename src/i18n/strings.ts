import { MESSAGES, SINHALA } from './sinhala';

export type Language = 'en' | 'si';

/** English is the key itself, so only the other languages are listed. */
export const STRINGS: Record<Exclude<Language, 'en'>, Record<string, string>> = { si: Object.fromEntries([...SINHALA, ...MESSAGES]) };
