import { z } from 'zod';
import { COMMAND_PERMISSION, CommandError, runCommand, type OperationResult } from '@shared/commands';
import { todayIn } from '@shared/dates';
import { commandSchemas, type CommandName } from '@shared/schemas';
import { can, type Household, type Role } from '@shared/types';
import { SyncOperation } from '../models/index';
import { householdTransaction } from '../repositories/mongoTx';
import { logger } from '../utils/logger';
import { emitChange } from '../sockets/hub';
import { afterCommand } from './notificationService';

export interface Actor { userId: string; householdId: string; role: Role }

export const operationSchema = z.object({
  opId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  type: z.enum(Object.keys(commandSchemas) as [CommandName, ...CommandName[]]),
  payload: z.unknown(),
  createdAt: z.iso.datetime(),
});
export type IncomingOperation = z.infer<typeof operationSchema>;

const MAX_BACKDATE = 90 * 86_400_000;
/** Trust the phone's clock only within reason: never the future, at most 90 days back. */
function clampTime(createdAt: string): string {
  const now = Date.now();
  return new Date(Math.min(now, Math.max(now - MAX_BACKDATE, Date.parse(createdAt)))).toISOString();
}

const isDuplicateKey = (e: unknown): e is { keyPattern?: Record<string, unknown> } =>
  typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 11000;

/**
 * The only way household data is changed, for both REST and offline sync:
 * validate → authorise → apply once in a transaction → tell the family.
 */
export async function execute(actor: Actor, op: IncomingOperation): Promise<OperationResult> {
  const reject = (code: string, message: string, details?: Record<string, unknown>): OperationResult =>
    ({ opId: op.opId, status: 'rejected', code, message, details });

  if (!can(actor.role, COMMAND_PERMISSION[op.type])) return reject('FORBIDDEN', 'Your role does not allow this change');
  const parsed = commandSchemas[op.type].safeParse(op.payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return reject('VALIDATION', issue?.message ?? 'Invalid data', { field: issue?.path.join('.') });
  }

  const at = clampTime(op.createdAt);
  let applied: { seq: number; household: Household } | null;
  try {
    applied = await householdTransaction(actor.householdId, async (tx, household) => {
      if (await SyncOperation.exists({ householdId: actor.householdId, opId: op.opId }).session(tx.session)) return null;
      await SyncOperation.create([{ householdId: actor.householdId, opId: op.opId, userId: actor.userId, type: op.type, seq: tx.seq }], { session: tx.session });
      await runCommand(op.type, tx, parsed.data as never, {
        opId: op.opId, householdId: actor.householdId, userId: actor.userId, at, day: todayIn(household.timezone, new Date(at)),
      });
      return { seq: tx.seq, household };
    });
  } catch (error) {
    if (error instanceof CommandError) return reject(error.code, error.message, error.details);
    if (isDuplicateKey(error)) {
      if (error.keyPattern && 'opId' in error.keyPattern) return { opId: op.opId, status: 'duplicate' };
      return reject('INVALID', 'This record already exists');
    }
    throw error;
  }
  if (!applied) return { opId: op.opId, status: 'duplicate' };

  emitChange(actor.householdId, applied.seq);
  afterCommand(actor, op.type, parsed.data, op.opId, applied.household).catch((error) => logger.error({ error }, 'notification hook failed'));
  return { opId: op.opId, status: 'applied' };
}
