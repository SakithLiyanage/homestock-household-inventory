import type { ErrorRequestHandler, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { ZodError, type z } from 'zod';
import { can, type Permission, type Role } from '@shared/types';
import { env } from '../config/env';
import { Household, HouseholdMember } from '../models/index';
import { HouseholdGone } from '../repositories/mongoTx';
import { verifyAccessToken } from '../services/tokenService';
import { badRequest, forbidden, HttpError, notFound, unauthorized } from '../utils/errors';
import { logger } from '../utils/logger';
import { DatabaseStore } from './rateStore';

declare global {
  namespace Express {
    interface Request {
      auth: { userId: string; sessionId: string };
      member: { householdId: string; role: Role; memberId: string; timezone: string };
    }
  }
}

export const authenticate: RequestHandler = async (req, _res, next) => {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) throw unauthorized();
  req.auth = await verifyAccessToken(token);
  next();
};

export async function loadMembership(userId: string, householdId: string | undefined) {
  if (!householdId || !/^[a-f0-9]{24}$/.test(householdId)) throw badRequest('Choose a household first');
  const [member, household] = await Promise.all([
    HouseholdMember.findOne({ userId, householdId, deleted: false }).lean(),
    Household.findOne({ _id: householdId, deleted: false }, { timezone: 1 }).lean(),
  ]);
  // The same answer whether it does not exist or belongs to someone else.
  if (!member || !household) throw new HttpError(403, 'NOT_A_MEMBER', 'You are not a member of this household');
  return { householdId, role: member.role as Role, memberId: String(member._id), timezone: household.timezone as string };
}

/** Applied to every household route: membership and role come from the database on each request. */
export const household: RequestHandler = async (req, _res, next) => {
  req.member = await loadMembership(req.auth.userId, req.header('x-household-id'));
  next();
};

export const allow = (permission: Permission): RequestHandler => (req, _res, next) => {
  if (!can(req.member.role, permission)) throw forbidden();
  next();
};

export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw badRequest(issue?.message ?? 'Invalid data', result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
}

const off = env.RATE_LIMIT === 'off';
const limited = (message: string) => ({ error: { code: 'RATE_LIMITED', message } });
export const generalLimit = rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false, skip: () => off, message: limited('Too many requests. Please wait a moment') });
let limits = 0;
/** For anything that could be used to guess a password or a code. */
export const authLimit = (limit: number) =>
  rateLimit({ store: new DatabaseStore(`auth${++limits}`), windowMs: 15 * 60_000, limit, standardHeaders: 'draft-8', legacyHeaders: false, skip: () => off, message: limited('Too many attempts. Please wait a few minutes and try again') });

export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 5 } }).single('file');

export const missing: RequestHandler = () => { throw notFound('Unknown address'); };

export const onError: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);
  let e = error;
  if (error instanceof multer.MulterError) e = new HttpError(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400, 'UPLOAD', error.code === 'LIMIT_FILE_SIZE' ? 'The image is larger than 8 MB' : 'The upload is not valid');
  else if (error instanceof ZodError) e = badRequest('Invalid data');
  else if (error instanceof HouseholdGone) e = notFound('This household no longer exists');
  else if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large') e = new HttpError(error.status, 'VALIDATION', 'The request is not valid');
  if (e instanceof HttpError) return void res.status(e.status).json({ error: { code: e.code, message: e.message, details: e.details } });
  logger.error({ error, path: req.path }, 'unhandled error');
  res.status(500).json({ error: { code: 'SERVER', message: 'Something went wrong on our side. Please try again' } });
};
