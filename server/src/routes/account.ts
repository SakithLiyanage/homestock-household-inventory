import { Router } from 'express';
import { z } from 'zod';
import { createHouseholdSchema, forgotSchema, loginSchema, registerSchema, resetSchema, zId, zPassword } from '@shared/schemas';
import { SYNCED } from '@shared/types';
import { DeviceSession, HouseholdMember, MODELS, User } from '../models/index';
import { householdTransaction } from '../repositories/mongoTx';
import { allow, authenticate, authLimit, household, parse } from '../middleware/index';
import * as auth from '../services/authService';
import * as households from '../services/householdService';
import { revokeSession, rotate } from '../services/tokenService';
import { emitChange } from '../sockets/hub';
import { forbidden } from '../utils/errors';
import { plain } from '../utils/plain';

const device = (req: { header(name: string): string | undefined }) => (req.header('x-device-name') ?? 'Unknown device').slice(0, 60);

export const authRoutes = Router();
authRoutes.post('/register', authLimit(20), async (req, res) => {
  res.status(201).json(await auth.register(parse(registerSchema, req.body), device(req)));
});
authRoutes.post('/login', authLimit(20), async (req, res) => {
  res.json(await auth.login(parse(loginSchema, req.body), device(req)));
});
authRoutes.post('/refresh', authLimit(120), async (req, res) => {
  const { refreshToken } = parse(z.object({ refreshToken: z.string().min(20).max(200) }), req.body);
  res.json({ tokens: await rotate(refreshToken) });
});
authRoutes.post('/logout', authenticate, async (req, res) => {
  await revokeSession(req.auth.sessionId);
  res.status(204).end();
});
authRoutes.post('/forgot-password', authLimit(8), async (req, res) => {
  await auth.requestReset(parse(forgotSchema, req.body).email);
  res.status(204).end();
});
authRoutes.post('/reset-password', authLimit(15), async (req, res) => {
  await auth.resetPassword(parse(resetSchema, req.body));
  res.status(204).end();
});

export const userRoutes = Router();
userRoutes.use(authenticate);
userRoutes.get('/me', async (req, res) => {
  res.json({ user: await auth.getUser(req.auth.userId), households: await households.myHouseholds(req.auth.userId) });
});
userRoutes.patch('/me', async (req, res) => {
  const { name } = parse(registerSchema.pick({ name: true }), req.body);
  const { userId } = req.auth;
  await User.updateOne({ _id: userId }, { $set: { name } });
  for (const m of await HouseholdMember.find({ userId, deleted: false }).lean()) {
    const householdId = String(m.householdId);
    const seq = await householdTransaction(householdId, async (tx) => {
      await tx.update('householdMembers', String(m._id), { name });
      return tx.seq;
    });
    emitChange(householdId, seq);
  }
  res.json({ user: await auth.getUser(userId) });
});
userRoutes.post('/me/password', authLimit(15), async (req, res) => {
  const { current, next } = parse(z.object({ current: z.string().min(1).max(128), next: zPassword }), req.body);
  await auth.changePassword(req.auth.userId, req.auth.sessionId, current, next);
  res.status(204).end();
});
userRoutes.get('/me/sessions', async (req, res) => {
  const sessions = await DeviceSession.find({ userId: req.auth.userId, revokedAt: null, expiresAt: { $gt: new Date() } }, { deviceName: 1, lastUsedAt: 1, createdAt: 1 }).sort({ lastUsedAt: -1 }).lean();
  res.json({ sessions: sessions.map((s) => ({ ...plain<object>(s), current: String(s._id) === req.auth.sessionId })) });
});
userRoutes.delete('/me/sessions/:id', async (req, res) => {
  const id = parse(zId, req.params['id']);
  if (await DeviceSession.exists({ _id: id, userId: req.auth.userId })) await revokeSession(id);
  res.status(204).end();
});
/** Everything we hold about the person, plus the data of the households they belong to. */
userRoutes.get('/me/export', authLimit(10), async (req, res) => {
  const { userId } = req.auth;
  const mine = await households.myHouseholds(userId);
  const data = [];
  for (const { household: h, role } of mine) {
    const collections: Record<string, unknown> = {};
    for (const name of SYNCED) collections[name] = plain(await MODELS[name].find({ householdId: h._id, deleted: false }).lean());
    data.push({ role, ...collections });
  }
  res.json({ exportedAt: new Date().toISOString(), user: await auth.getUser(userId), households: data });
});
userRoutes.delete('/me', authLimit(10), async (req, res) => {
  const { password } = parse(z.object({ password: z.string().min(1).max(128) }), req.body);
  await auth.requirePassword(req.auth.userId, password);
  await households.deleteAccount(req.auth.userId);
  res.status(204).end();
});

const inviteRole = z.object({ role: z.enum(['admin', 'member', 'viewer']) });
export const householdRoutes = Router();
householdRoutes.use(authenticate);
householdRoutes.get('/', async (req, res) => { res.json({ households: await households.myHouseholds(req.auth.userId) }); });
householdRoutes.post('/', async (req, res) => { res.status(201).json(await households.createHousehold(req.auth.userId, parse(createHouseholdSchema, req.body))); });
householdRoutes.post('/join', authLimit(20), async (req, res) => {
  const { code } = parse(z.object({ code: z.string().min(8).max(20) }), req.body);
  res.json(await households.join(req.auth.userId, code));
});
// Everything below acts on the household named in X-Household-Id.
householdRoutes.use('/current', household);
householdRoutes.get('/current/invitations', allow('members'), async (req, res) => { res.json({ invitations: await households.listInvitations(req.member.householdId) }); });
householdRoutes.post('/current/invitations', allow('members'), authLimit(60), async (req, res) => {
  const { role } = parse(inviteRole, req.body);
  if (role === 'admin' && req.member.role !== 'owner') throw forbidden('Only the owner can invite admins');
  res.status(201).json(await households.createInvitation(req.member.householdId, req.auth.userId, role));
});
householdRoutes.delete('/current/invitations/:id', allow('members'), async (req, res) => {
  await households.revokeInvitation(req.member.householdId, parse(zId, req.params['id']));
  res.status(204).end();
});
householdRoutes.patch('/current/members/:id', allow('members'), async (req, res) => {
  await households.setRole(req.member.householdId, { userId: req.auth.userId, role: req.member.role }, parse(zId, req.params['id']), parse(inviteRole, req.body).role);
  res.status(204).end();
});
householdRoutes.delete('/current/members/:id', allow('members'), async (req, res) => {
  await households.removeMember(req.member.householdId, { userId: req.auth.userId, role: req.member.role }, parse(zId, req.params['id']));
  res.status(204).end();
});
householdRoutes.post('/current/leave', async (req, res) => {
  await households.removeMember(req.member.householdId, { userId: req.auth.userId, role: req.member.role }, req.member.memberId);
  res.status(204).end();
});
householdRoutes.post('/current/transfer', async (req, res) => {
  if (req.member.role !== 'owner') throw forbidden();
  await households.transferOwnership(req.member.householdId, req.auth.userId, parse(z.object({ memberId: zId }), req.body).memberId);
  res.status(204).end();
});
householdRoutes.delete('/current', authLimit(10), async (req, res) => {
  if (req.member.role !== 'owner') throw forbidden('Only the owner can delete the household');
  await auth.requirePassword(req.auth.userId, parse(z.object({ password: z.string().min(1).max(128) }), req.body).password);
  await households.deleteHousehold(req.member.householdId);
  res.status(204).end();
});
