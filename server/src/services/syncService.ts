import { SYNCED, type CollectionName, type Collections } from '@shared/types';
import { Household, MODELS } from '../models/index';
import { notFound } from '../utils/errors';
import { plain } from '../utils/plain';

const WINDOW = 1500;

export interface PullResult {
  cursor: number;
  hasMore: boolean;
  changes: Partial<{ [C in CollectionName]: (Collections[C] | { _id: string; deleted: true; seq: number })[] }>;
}

/** Everything that changed in one household after `cursor`, in bounded windows. */
export async function pull(householdId: string, cursor: number): Promise<PullResult> {
  // Read the head first: every change numbered at or below it is already committed.
  const head = await Household.findOne({ _id: householdId, deleted: false }, { syncSeq: 1 }).lean();
  if (!head) throw notFound('This household no longer exists');
  const to = Math.min(head.syncSeq, cursor + WINDOW);
  const changes: Record<string, unknown[]> = {};
  if (to > cursor) {
    await Promise.all(SYNCED.map(async (name) => {
      const docs = await MODELS[name].find({ householdId, seq: { $gt: cursor, $lte: to }, ...(cursor === 0 && { deleted: false }) }).lean();
      if (docs.length) changes[name] = docs.map((d) => (d.deleted ? { _id: String(d._id), deleted: true, seq: d.seq } : plain(d)));
    }));
  }
  return { cursor: Math.max(cursor, to), hasMore: to < head.syncSeq, changes: changes as PullResult['changes'] };
}
