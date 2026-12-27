import { logger } from './logger';

let keepAlive: (work: Promise<unknown>) => void = () => undefined;
/** Hosts that pause the server between requests need to be told about work that outlives the response. */
export const setKeepAlive = (hook: typeof keepAlive) => { keepAlive = hook; };

/** Runs after the response. A failure is logged and never reaches the user. */
export function background(work: Promise<unknown>, failure: string): void {
  keepAlive(work.catch((error) => logger.error({ error }, failure)));
}
