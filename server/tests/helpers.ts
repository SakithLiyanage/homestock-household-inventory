import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import type { CommandInput, CommandName } from '@shared/schemas';
import { newId } from '@shared/id';
import { createApp } from '../src/app';
import { initModels } from '../src/models/index';

export const app = createApp();
export const id = () => newId((n) => randomBytes(n));

export async function connect() {
  if (mongoose.connection.readyState !== 1) await mongoose.connect(process.env['MONGODB_URI']!);
  await initModels();
}
export async function reset() {
  for (const model of Object.values(mongoose.models)) await model.deleteMany({});
}
/** For work that happens after the response, such as notifications. */
export async function eventually(check: () => Promise<void> | void) {
  for (let i = 0; ; i++) {
    try { return await check(); } catch (e) { if (i > 40) throw e; await new Promise((r) => setTimeout(r, 50)); }
  }
}

export interface Person { token: string; refresh: string; userId: string; email: string }
let n = 0;
export async function person(name = 'Nimal'): Promise<Person> {
  const email = `user${++n}@example.com`;
  const res = await request(app).post('/api/v1/auth/register').send({ name, email, password: 'correct-horse-1' }).expect(201);
  return { token: res.body.tokens.accessToken, refresh: res.body.tokens.refreshToken, userId: res.body.user._id, email };
}

export function api(p: Person, householdId?: string) {
  const call = (method: 'get' | 'post' | 'patch' | 'put' | 'delete') => (path: string) => {
    const r = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${p.token}`);
    return householdId ? r.set('X-Household-Id', householdId) : r;
  };
  return { get: call('get'), post: call('post'), patch: call('patch'), put: call('put'), delete: call('delete') };
}

export async function home(owner: Person, extra: object = {}): Promise<string> {
  const res = await api(owner).post('/households').send({ name: 'Perera family', ...extra }).expect(201);
  return res.body.household._id;
}
export async function addMember(owner: Person, householdId: string, role = 'member', name = 'Kamala'): Promise<Person> {
  const invite = await api(owner, householdId).post('/households/current/invitations').send({ role }).expect(201);
  const p = await person(name);
  await api(p).post('/households/join').send({ code: invite.body.code }).expect(200);
  return p;
}

export function op<N extends CommandName>(type: N, payload: CommandInput<N>, opId: string = randomUUID(), createdAt = new Date().toISOString()) {
  return { opId, type, payload, createdAt };
}
export interface Result { opId: string; status: string; code?: string; message?: string; details?: any }
export async function push(p: Person, householdId: string, ...operations: object[]): Promise<Result[]> {
  const res = await api(p, householdId).post('/sync/push').send({ operations }).expect(200);
  return res.body.results;
}
export async function pullAll(p: Person, householdId: string, cursor = 0): Promise<{ cursor: number; changes: Record<string, any[]> }> {
  const changes: Record<string, any[]> = {};
  for (;;) {
    const { body } = await api(p, householdId).get(`/sync/pull?cursor=${cursor}`).expect(200);
    for (const [k, v] of Object.entries(body.changes)) (changes[k] ??= []).push(...(v as any[]));
    cursor = body.cursor;
    if (!body.hasMore) return { cursor, changes };
  }
}
export function milk(over: { quantity?: number; expiry?: string; price?: number; barcode?: string; lowStockThreshold?: number } = {}) {
  const productId = id();
  const batchId = id();
  const payload: CommandInput<'inventory.add'> = {
    productId, product: { _id: productId, name: 'Milk', unit: 'l', barcode: over.barcode ?? null, lowStockThreshold: over.lowStockThreshold ?? null },
    batch: { _id: batchId, quantity: over.quantity ?? 2, expiry: { value: over.expiry ?? '2099-01-10', precision: 'day' }, purchasePrice: over.price ?? null },
  };
  return { productId, batchId, payload };
}
