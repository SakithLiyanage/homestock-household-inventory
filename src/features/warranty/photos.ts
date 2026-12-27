import type { Warranty } from '@shared/types';
import type { OutboxEntry } from '@/database/db';

type PhotoKey = 'billUrl' | 'imageUrl';

/**
 * The photo to show for a warranty. One taken a moment ago, perhaps without internet, is still on this phone
 * and not in the record yet, so waiting changes are looked at first, newest on top.
 */
export function warrantyPhoto(w: Pick<Warranty, '_id' | PhotoKey>, key: PhotoKey, pending: readonly Pick<OutboxEntry, 'type' | 'payload' | 'images' | 'status'>[]): string | null {
  for (const e of [...pending].reverse()) {
    if (e.status === 'failed') continue;
    const created = e.type === 'warranty.create' && e.payload['_id'] === w._id;
    if (!created && !(e.type === 'warranty.update' && e.payload['warrantyId'] === w._id)) continue;
    const local = e.images.find((i) => i.path === (created ? key : `changes.${key}`));
    if (local) return local.uri;
    const values = (created ? e.payload : e.payload['changes']) as Record<string, unknown>;
    if (key in values) return (values[key] as string | null) ?? null;
  }
  return w[key];
}
