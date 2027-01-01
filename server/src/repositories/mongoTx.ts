import mongoose, { type ClientSession } from 'mongoose';
import type { NewDoc, Tx } from '@shared/commands';
import type { CollectionName, Collections } from '@shared/types';
import { Household, MODELS } from '../models/index';
import { plain } from '../utils/plain';
import { withLock } from '../utils/lock';

/** Server-side `Tx`: every query is pinned to one household and one MongoDB session. */
export class MongoTx implements Tx {
  constructor(readonly householdId: string, readonly seq: number, readonly session: ClientSession) {}

  async get<C extends CollectionName>(collection: C, id: string): Promise<Collections[C] | null> {
    const doc = await MODELS[collection].findOne({ _id: id, householdId: this.householdId, deleted: false }).session(this.session).lean();
    return doc ? plain<Collections[C]>(doc) : null;
  }
  async find<C extends CollectionName>(collection: C, where: Partial<Collections[C]>): Promise<Collections[C][]> {
    const docs = await MODELS[collection].find({ ...where, householdId: this.householdId, deleted: false }).session(this.session).lean();
    return plain<Collections[C][]>(docs);
  }
  async insert<C extends CollectionName>(collection: C, doc: NewDoc<C>): Promise<Collections[C]> {
    const created = await MODELS[collection].create([{ ...doc, householdId: this.householdId, seq: this.seq, version: 1, deleted: false }], { session: this.session });
    return plain<Collections[C]>(created[0]!.toObject());
  }
  async update<C extends CollectionName>(collection: C, id: string, changes: Partial<Collections[C]>): Promise<void> {
    await MODELS[collection].updateOne(
      { _id: id, householdId: this.householdId, deleted: false },
      { $set: { ...changes, seq: this.seq }, $inc: { version: 1 } },
      { session: this.session, runValidators: true },
    );
  }
  async remove(collection: CollectionName, id: string): Promise<void> {
    await this.update(collection, id, { deleted: true } as Partial<Collections[typeof collection]>);
  }
  async wasDeleted(collection: CollectionName, id: string): Promise<boolean> {
    return !!(await MODELS[collection].exists({ _id: id, householdId: this.householdId, deleted: true }).session(this.session));
  }
  newId(): string {
    return new mongoose.Types.ObjectId().toHexString();
  }
}

/**
 * Runs `work` in a transaction that owns the household's next change number.
 * Because the counter is written first, transactions on one household commit in
 * `seq` order and a client that has pulled up to N has seen everything ≤ N.
 */
export function householdTransaction<T>(householdId: string, work: (tx: MongoTx, household: Collections['households']) => Promise<T>): Promise<T> {
  return withLock(householdId, () =>
    mongoose.connection.transaction(async (session) => {
      const doc = await Household.findOneAndUpdate({ _id: householdId, deleted: false }, { $inc: { syncSeq: 1 } }, { returnDocument: 'after', session, timestamps: false }).lean();
      if (!doc) throw new HouseholdGone();
      return work(new MongoTx(householdId, doc.syncSeq, session), plain<Collections['households']>(doc));
    }),
  ) as Promise<T>;
}
export class HouseholdGone extends Error {}
