import type { z } from 'zod';
import type { loginSchema, registerSchema, resetSchema } from '@shared/schemas';
import { User } from '../models/index';
import { sendMail } from '../integrations/mailer';
import { background } from '../utils/background';
import { burnPasswordCheck, hashPassword, newResetCode, sha256, verifyPassword } from '../utils/crypto';
import { badRequest, conflict, HttpError, unauthorized } from '../utils/errors';
import { revokeAll, startSession, type TokenPair } from './tokenService';

const RESET_MINUTES = 15;
const MAX_ATTEMPTS = 5;

export interface PublicUser { _id: string; name: string; email: string }
const publicUser = (u: { _id: unknown; name: string; email: string }): PublicUser => ({ _id: String(u._id), name: u.name, email: u.email });

export async function register(input: z.infer<typeof registerSchema>, deviceName: string): Promise<{ user: PublicUser; tokens: TokenPair }> {
  if (await User.exists({ email: input.email })) throw conflict('An account with this email already exists. Try logging in', 'EMAIL_TAKEN');
  const passwordHash = await hashPassword(input.password);
  const user = await User.create({ name: input.name, email: input.email, passwordHash }).catch((e: { code?: number }) => {
    throw e.code === 11000 ? conflict('An account with this email already exists. Try logging in', 'EMAIL_TAKEN') : e;
  });
  return { user: publicUser(user), tokens: await startSession(String(user._id), deviceName) };
}

export async function login(input: z.infer<typeof loginSchema>, deviceName: string): Promise<{ user: PublicUser; tokens: TokenPair }> {
  const user = await User.findOne({ email: input.email });
  if (!user) {
    await burnPasswordCheck(input.password);
    throw unauthorized('Wrong email or password', 'BAD_CREDENTIALS');
  }
  if (!(await verifyPassword(input.password, user.passwordHash))) throw unauthorized('Wrong email or password', 'BAD_CREDENTIALS');
  return { user: publicUser(user), tokens: await startSession(String(user._id), deviceName) };
}

/** Always succeeds from the caller's view, so it cannot be used to find out who has an account. */
export async function requestReset(email: string): Promise<void> {
  const user = await User.findOne({ email });
  if (!user) return;
  const code = newResetCode();
  user.reset = { codeHash: sha256(`${user._id}:${code}`), expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000), attempts: 0 };
  await user.save();
  // Not waited for: a slower answer would give away that the account exists.
  background(sendMail(email, 'Your Gedara reset code', `Your password reset code is ${code}.\n\nIt works for ${RESET_MINUTES} minutes. If you did not ask for it, you can ignore this email.`), 'reset email failed');
}

export async function resetPassword(input: z.infer<typeof resetSchema>): Promise<void> {
  const wrong = badRequest('This code is wrong or has expired');
  // Count the attempt before checking it, so parallel guesses cannot exceed the limit.
  const user = await User.findOneAndUpdate(
    { email: input.email, 'reset.expiresAt': { $gt: new Date() }, 'reset.attempts': { $lt: MAX_ATTEMPTS } },
    { $inc: { 'reset.attempts': 1 } },
  );
  if (!user?.reset || user.reset.codeHash !== sha256(`${user._id}:${input.code}`)) throw wrong;
  await User.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(input.password), reset: null } });
  await revokeAll(String(user._id));
}

export async function changePassword(userId: string, sessionId: string, current: string, next: string): Promise<void> {
  await requirePassword(userId, current);
  await User.updateOne({ _id: userId }, { $set: { passwordHash: await hashPassword(next) } });
  await revokeAll(userId, sessionId);
}

export async function requirePassword(userId: string, password: string): Promise<void> {
  const user = await User.findById(userId);
  if (!user || !(await verifyPassword(password, user.passwordHash))) throw new HttpError(400, 'BAD_CREDENTIALS', 'Wrong password');
}

export async function getUser(userId: string): Promise<PublicUser> {
  const user = await User.findById(userId).lean();
  if (!user) throw unauthorized();
  return publicUser(user);
}
