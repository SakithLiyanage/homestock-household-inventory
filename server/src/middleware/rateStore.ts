import { createHash } from 'node:crypto';
import type { ClientRateLimitInfo, Options, Store } from 'express-rate-limit';
import { RateLimit } from '../models/index';

/** Counts attempts in the database, so that restarts and extra copies of the server do not reset them. */
export class DatabaseStore implements Store {
  private windowMs = 60_000;
  constructor(readonly prefix: string) {}
  init(options: Options): void { this.windowMs = options.windowMs; }

  /** Addresses are personal data: only a hash is stored, and it expires with the window. */
  private id = (key: string) => `${this.prefix}:${createHash('sha256').update(key).digest('base64url')}`;

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const now = new Date();
    const active = { $gt: ['$resetAt', now] };
    const count = () => RateLimit.collection.findOneAndUpdate(
      { _id: this.id(key) as never },
      [{ $set: { hits: { $cond: [active, { $add: ['$hits', 1] }, 1] }, resetAt: { $cond: [active, '$resetAt', new Date(now.getTime() + this.windowMs)] } } }],
      { upsert: true, returnDocument: 'after' },
    );
    // Two first attempts at the same moment: one creates the counter, the other finds it on the second try.
    const doc = await count().catch((error: { code?: number }) => { if (error.code === 11000) return count(); throw error; });
    return { totalHits: doc!['hits'], resetTime: doc!['resetAt'] };
  }
  async decrement(key: string): Promise<void> { await RateLimit.updateOne({ _id: this.id(key), hits: { $gt: 0 } }, { $inc: { hits: -1 } }); }
  async resetKey(key: string): Promise<void> { await RateLimit.deleteOne({ _id: this.id(key) }); }
}
