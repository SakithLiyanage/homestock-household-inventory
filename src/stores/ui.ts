import { create } from 'zustand';
import { haptic } from '@/utils/haptics';

export type Tone = 'success' | 'error' | 'info';
export interface Toast { id: number; tone: Tone; message: string; action?: { label: string; onPress: () => void } }
export interface Dialog { title: string; message?: string; confirm: string; cancel?: string; danger?: boolean; resolve: (ok: boolean) => void }

interface UiState { toast: Toast | null; dialog: Dialog | null }
export const useUi = create<UiState>(() => ({ toast: null, dialog: null }));

let nextId = 1;
export function toast(message: string, tone: Tone = 'info', action?: Toast['action']): void {
  useUi.setState({ toast: { id: nextId++, tone, message, action } });
  if (tone === 'success') haptic.success();
  if (tone === 'error') haptic.error();
}
export const hideToast = (id: number) => { if (useUi.getState().toast?.id === id) useUi.setState({ toast: null }); };

/** `if (await confirm({...}))` — resolves false when dismissed. */
export const confirm = (options: Omit<Dialog, 'resolve'>): Promise<boolean> =>
  new Promise((resolve) => {
    useUi.getState().dialog?.resolve(false);
    useUi.setState({ dialog: { ...options, resolve: (ok) => { useUi.setState({ dialog: null }); resolve(ok); } } });
  });
