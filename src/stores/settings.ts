import { colorScheme } from 'nativewind';
import { create } from 'zustand';
import { meta } from '@/database/db';
import type { Language } from '@/i18n/strings';

export type ThemeChoice = 'system' | 'light' | 'dark';
export const WIDGETS = ['budget', 'overview', 'expiring', 'suggestions', 'activity'] as const;
export type Widget = (typeof WIDGETS)[number];

interface Settings {
  language: Language;
  theme: ThemeChoice;
  onboarded: boolean;
  inventoryLayout: 'list' | 'grid';
  /** Shown widgets in order; missing ones are hidden. */
  widgets: Widget[];
}
/** These survive logout: they belong to the phone, not to the account. */
export const useSettings = create<Settings>(() => ({ language: 'en', theme: 'system', onboarded: false, inventoryLayout: 'list', widgets: [...WIDGETS] }));

const KEY = 'settings';
export async function loadSettings(): Promise<void> {
  const saved = await meta.get<Partial<Settings>>(KEY);
  // Tamil was offered once; a phone that chose it goes back to English.
  if (saved) useSettings.setState({ ...saved, language: saved.language === 'si' ? 'si' : 'en' });
  colorScheme.set(useSettings.getState().theme);
}
export function changeSettings(change: Partial<Settings>): void {
  useSettings.setState(change);
  if (change.theme) colorScheme.set(change.theme);
  void saveSettings();
}
export const saveSettings = (): Promise<void> => meta.set(KEY, useSettings.getState());
