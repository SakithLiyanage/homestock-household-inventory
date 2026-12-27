const tails = new Map<string, Promise<unknown>>();

/**
 * Queues work per key inside this process. MongoDB transactions already guarantee
 * correctness across processes; this only avoids needless write-conflict retries.
 */
export function withLock<T>(key: string, work: () => Promise<T>): Promise<T> {
  const run = (tails.get(key) ?? Promise.resolve()).then(work, work);
  const tail = run.catch(() => undefined).finally(() => { if (tails.get(key) === tail) tails.delete(key); });
  tails.set(key, tail);
  return run;
}
