import mongoose from 'mongoose';
import type { z } from 'zod';
import type { ActivityType, Household, Member, Role } from '@shared/types';
import { DEFAULT_CATEGORIES, DEFAULT_LOCATIONS } from '@shared/types';
import { monthOf, todayIn } from '@shared/dates';
import type { createHouseholdSchema } from '@shared/schemas';
import { DeviceSession, Household as HouseholdModel, HouseholdMember, Invitation, MODELS, Notification, NotificationPreference, SyncOperation, User } from '../models/index';
import { householdTransaction, MongoTx } from '../repositories/mongoTx';
import { imageStore } from '../integrations/storage';
import { dropFromHousehold, emitChange } from '../sockets/hub';
import { newInviteCode, normalizeInviteCode, sha256 } from '../utils/crypto';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors';
import { logger } from '../utils/logger';
import { plain } from '../utils/plain';
import { notify } from './notificationService';
import { revokeAll } from './tokenService';

const INVITE_DAYS = 7;
const MAX_HOUSEHOLDS = 10;

export interface HouseholdSummary { household: Household; role: Role }

export async function myHouseholds(userId: string): Promise<HouseholdSummary[]> {
  const members = await HouseholdMember.find({ userId, deleted: false }).lean();
  const households = await HouseholdModel.find({ _id: { $in: members.map((m) => m.householdId) }, deleted: false }).lean();
  return households.map((h) => ({ household: plain<Household>(h), role: members.find((m) => String(m.householdId) === String(h._id))!.role as Role }));
}

async function assertRoom(userId: string) {
  if ((await HouseholdMember.countDocuments({ userId, deleted: false })) >= MAX_HOUSEHOLDS) throw badRequest(`You can belong to at most ${MAX_HOUSEHOLDS} households`);
}

const activity = (tx: MongoTx, userId: string, type: ActivityType, params: Record<string, string>) =>
  tx.insert('auditLogs', { _id: tx.newId(), type, userId, params, entityId: null, at: new Date().toISOString() });

export async function createHousehold(userId: string, input: z.infer<typeof createHouseholdSchema>): Promise<HouseholdSummary> {
  await assertRoom(userId);
  const user = await User.findById(userId).lean();
  const id = new mongoose.Types.ObjectId();
  const householdId = id.toHexString();
  await mongoose.connection.transaction(async (session) => {
    await HouseholdModel.create([{ _id: id, householdId: id, name: input.name, location: input.location, currency: input.currency, timezone: input.timezone, ownerId: userId, seq: 1, syncSeq: 1 }], { session });
    const tx = new MongoTx(householdId, 1, session);
    await tx.insert('householdMembers', { _id: tx.newId(), userId, name: user!.name, role: 'owner' });
    for (const c of DEFAULT_CATEGORIES) await tx.insert('categories', { _id: tx.newId(), ...c });
    for (const l of DEFAULT_LOCATIONS) await tx.insert('storageLocations', { _id: tx.newId(), ...l });
    if (input.monthlyBudget) await tx.insert('budgets', { _id: tx.newId(), month: monthOf(todayIn(input.timezone)), amount: input.monthlyBudget });
  });
  return { household: plain<Household>(await HouseholdModel.findById(id).lean()), role: 'owner' };
}

export async function createInvitation(householdId: string, userId: string, role: Exclude<Role, 'owner'>): Promise<{ code: string; role: Role; expiresAt: string }> {
  const code = newInviteCode();
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
  await Invitation.create({ householdId, codeHash: sha256(code), role, createdBy: userId, expiresAt });
  return { code, role, expiresAt: expiresAt.toISOString() };
}
export async function listInvitations(householdId: string) {
  const docs = await Invitation.find({ householdId, usedBy: null, expiresAt: { $gt: new Date() } }, { role: 1, expiresAt: 1, createdAt: 1 }).sort({ createdAt: -1 }).lean();
  return plain<{ _id: string; role: Role; expiresAt: string; createdAt: string }[]>(docs);
}
export async function revokeInvitation(householdId: string, id: string): Promise<void> {
  await Invitation.deleteOne({ _id: id, householdId, usedBy: null });
}

export async function join(userId: string, rawCode: string): Promise<HouseholdSummary> {
  await assertRoom(userId);
  const codeHash = sha256(normalizeInviteCode(rawCode));
  const invite = await Invitation.findOne({ codeHash, usedBy: null, expiresAt: { $gt: new Date() } }).lean();
  if (!invite) throw badRequest('This invitation code is wrong, used or expired');
  const householdId = String(invite.householdId);
  const user = await User.findById(userId).lean();
  await householdTransaction(householdId, async (tx) => {
    const existing = await HouseholdMember.findOne({ householdId, userId }).session(tx.session);
    if (existing && !existing.deleted) throw conflict('You are already a member of this household', 'ALREADY_MEMBER');
    // Conditional update: a code can be used once even if two phones submit it together.
    const claimed = await Invitation.updateOne({ _id: invite._id, usedBy: null }, { $set: { usedBy: userId } }, { session: tx.session });
    if (!claimed.modifiedCount) throw badRequest('This invitation code is wrong, used or expired');
    if (existing) {
      existing.set({ deleted: false, role: invite.role, name: user!.name, seq: tx.seq, version: existing.version + 1 });
      await existing.save({ session: tx.session });
    } else {
      await tx.insert('householdMembers', { _id: tx.newId(), userId, name: user!.name, role: invite.role as Role });
    }
    await activity(tx, userId, 'member.joined', { name: user!.name });
    return tx.seq;
  }).then((seq) => emitChange(householdId, seq));
  notify(householdId, { type: 'family', title: 'New family member', body: `${user!.name} joined your household.`, route: '/household', dedupeKey: `join:${userId}:${invite._id}` }, { except: userId })
    .catch((error) => logger.error({ error }, 'join notification failed'));
  return (await myHouseholds(userId)).find((h) => h.household._id === householdId)!;
}

export async function setRole(householdId: string, actor: { userId: string; role: Role }, memberId: string, role: Exclude<Role, 'owner'>): Promise<void> {
  const seq = await householdTransaction(householdId, async (tx) => {
    const target = await tx.get('householdMembers', memberId);
    if (!target) throw notFound('This person is no longer a member');
    if (target.role === 'owner') throw forbidden('The owner’s role cannot be changed');
    if (actor.role !== 'owner' && (target.role === 'admin' || role === 'admin')) throw forbidden('Only the owner can manage admins');
    await tx.update('householdMembers', memberId, { role });
    await activity(tx, actor.userId, 'member.role', { name: target.name, role });
    return tx.seq;
  });
  emitChange(householdId, seq);
}

export async function removeMember(householdId: string, actor: { userId: string; role: Role }, memberId: string): Promise<void> {
  const { seq, removed } = await householdTransaction(householdId, async (tx) => {
    const target = await tx.get('householdMembers', memberId);
    if (!target) throw notFound('This person is no longer a member');
    const self = target.userId === actor.userId;
    if (target.role === 'owner') throw forbidden(self ? 'Delete the household or transfer it first' : 'The owner cannot be removed');
    if (!self && actor.role !== 'owner' && target.role === 'admin') throw forbidden('Only the owner can remove admins');
    await tx.remove('householdMembers', memberId);
    await activity(tx, actor.userId, 'member.left', { name: target.name });
    return { seq: tx.seq, removed: target.userId };
  });
  await forget(removed, householdId);
  dropFromHousehold(removed, householdId);
  emitChange(householdId, seq);
}

export async function transferOwnership(householdId: string, userId: string, memberId: string): Promise<void> {
  const seq = await householdTransaction(householdId, async (tx) => {
    const target = await tx.get('householdMembers', memberId);
    const [owner] = await tx.find('householdMembers', { userId, role: 'owner' });
    if (!target || !owner) throw notFound('This person is no longer a member');
    if (target._id === owner._id) throw badRequest('You are already the owner');
    await tx.update('householdMembers', owner._id, { role: 'admin' });
    await tx.update('householdMembers', target._id, { role: 'owner' });
    await tx.update('households', householdId, { ownerId: target.userId });
    await activity(tx, userId, 'member.role', { name: target.name, role: 'owner' });
    return tx.seq;
  });
  emitChange(householdId, seq);
}

const forget = (userId: string, householdId: string) =>
  Promise.all([Notification.deleteMany({ userId, householdId }), NotificationPreference.deleteMany({ userId, householdId })]);

/** Permanently erases a household and everything in it. */
export async function deleteHousehold(householdId: string): Promise<void> {
  const members = plain<Member[]>(await HouseholdMember.find({ householdId, deleted: false }).lean());
  await HouseholdModel.updateOne({ _id: householdId }, { $set: { deleted: true } });
  for (const model of Object.values(MODELS)) await model.deleteMany({ householdId });
  await Promise.all([Invitation.deleteMany({ householdId }), Notification.deleteMany({ householdId }), NotificationPreference.deleteMany({ householdId }), SyncOperation.deleteMany({ householdId })]);
  await imageStore.removeHousehold(householdId).catch((error) => logger.error({ error }, 'could not remove images'));
  for (const m of members) dropFromHousehold(m.userId, householdId);
}

/** Households with other members live on under a new owner; private ones are erased. */
export async function deleteAccount(userId: string): Promise<void> {
  const mine = plain<Member[]>(await HouseholdMember.find({ userId, deleted: false }).lean());
  for (const member of mine) {
    const others = plain<Member[]>(await HouseholdMember.find({ householdId: member.householdId, userId: { $ne: userId }, deleted: false }).sort({ createdAt: 1 }).lean());
    if (!others.length) { await deleteHousehold(member.householdId); continue; }
    if (member.role === 'owner') {
      const heir = others.find((o) => o.role === 'admin') ?? others.find((o) => o.role === 'member') ?? others[0]!;
      await transferOwnership(member.householdId, userId, heir._id);
    }
    await removeMember(member.householdId, { userId, role: 'admin' }, member._id);
  }
  // Tombstones keep shared history consistent but no longer carry the person's name.
  await HouseholdMember.updateMany({ userId }, { $set: { name: 'Former member' } });
  await revokeAll(userId);
  await Promise.all([DeviceSession.deleteMany({ userId }), Notification.deleteMany({ userId }), NotificationPreference.deleteMany({ userId })]);
  await User.deleteOne({ _id: userId });
}
