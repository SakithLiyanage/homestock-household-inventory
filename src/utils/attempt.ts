import { t } from '@/i18n';
import { ApiError } from '@/services/api';
import { toast } from '@/stores/ui';

/**
 * Runs an action and turns any failure into a message. Returns false when it failed.
 * With `atField`, what the server rejects (a wrong code, a used email) is shown at that field, where it stays.
 */
export async function attempt(work: () => Promise<unknown>, success?: string, atField?: (message: string) => void): Promise<boolean> {
  try {
    await work();
    if (success) toast(success, 'success');
    return true;
  } catch (error) {
    if (atField && error instanceof ApiError && !error.retryable) { atField(error.message); return false; }
    toast(error instanceof Error && error.message ? t(error.message) : t('Something went wrong. Please try again'), 'error');
    return false;
  }
}
