import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { build } from 'esbuild';
import { rateLimit } from 'express-rate-limit';
import express from 'express';
import request from 'supertest';
import { io as connectSocket, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseStore } from '../src/middleware/rateStore';
import { HouseholdMember, Notification, RateLimit } from '../src/models/index';
import { app, connect, eventually, id, milk, op, person, home, api, push, reset } from './helpers';

beforeAll(connect);
beforeEach(reset);

describe('limits kept in the database', () => {
  const limited = () => express().use(rateLimit({ windowMs: 60_000, limit: 3, store: new DatabaseStore('t') })).get('/', (_q, r) => { r.send('ok'); });
  it('are shared by every copy of the server, also for simultaneous first attempts', async () => {
    const [a, b] = [limited(), limited()];
    const codes = (await Promise.all([a, b, a, b, a].map((x) => request(x).get('/')))).map((r) => r.status).sort();
    expect(codes).toEqual([200, 200, 200, 429, 429]);
  });
  it('end with the window and do not store the address', async () => {
    const x = limited();
    for (let i = 0; i < 4; i++) await request(x).get('/');
    await request(x).get('/').expect(429);
    const [doc] = await RateLimit.find().lean();
    expect(JSON.stringify(doc)).not.toMatch(/127\.0\.0\.1|::/);
    await RateLimit.updateMany({}, { $set: { resetAt: new Date(Date.now() - 1000) } });
    await request(x).get('/').expect(200);
  });
});

describe('daily digest', () => {
  it('can only be started with the secret', async () => {
    await request(app).get('/internal/digest').expect(401);
    await request(app).get('/internal/digest').set('Authorization', 'Bearer test-cron-secret-1235').expect(401);
    await request(app).get('/internal/digest').set('Authorization', 'Bearer test-cron-secret-1234').expect(200);
  });
  it('is caught up when the notifications are opened, once', async () => {
    const owner = await person();
    // A place where it is past 7 in the morning right now.
    const offset = (12 - new Date().getUTCHours() + 24) % 24;
    const timezone = offset <= 12 ? `Etc/GMT-${offset}` : `Etc/GMT+${24 - offset}`;
    const h = await home(owner, { timezone: timezone.replace(/[+-]0$/, '') });
    const local = new Date(Date.now() + (offset <= 12 ? offset : offset - 24) * 3600_000 + 86400_000).toISOString().slice(0, 10);
    await push(owner, h, op('inventory.add', milk({ expiry: local }).payload));
    for (let i = 0; i < 2; i++) await api(owner, h).get('/notifications').expect(200);
    expect(await Notification.countDocuments({ type: 'expiry' })).toBe(1);
  });
});

describe('two copies of the server, packaged as for Vercel', () => {
  const running: ChildProcess[] = [];
  const urls: string[] = [];
  const freePort = () => new Promise<number>((resolve) => { const s = createServer().listen(0, () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); }); });

  beforeAll(async () => {
    const outfile = 'node_modules/.cache/vercel-test/vercel.mjs';
    await build({ entryPoints: ['src/vercel.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile });
    for (let i = 0; i < 2; i++) {
      const port = await freePort();
      const child = spawn(process.execPath, ['--input-type=module', '-e', `const { default: http } = await import('./${outfile}'); http.listen(${port}, () => console.log('up'));`], { env: { ...process.env, RATE_LIMIT: 'on' }, stdio: ['ignore', 'pipe', 'inherit'] });
      running.push(child);
      await new Promise<void>((resolve, reject) => { child.stdout!.once('data', () => resolve()); child.once('exit', () => reject(new Error('did not start'))); });
      urls.push(`http://127.0.0.1:${port}`);
    }
  });
  afterAll(() => { for (const child of running) child.kill(); });

  const listen = async (url: string, token: string) => {
    const socket: Socket = connectSocket(url, { auth: { token }, transports: ['websocket'], reconnection: false });
    const seen: string[] = [];
    socket.onAny((name) => seen.push(name));
    socket.on('disconnect', () => seen.push('closed'));
    await eventually(() => { expect(seen).toContain('ready'); });
    return { socket, seen };
  };

  it('tells phones on one copy what happened on the other', async () => {
    const [owner, other] = [await person(), await person('Kamala')];
    const h = await home(owner);
    const invite = await api(owner, h).post('/households/current/invitations').send({ role: 'member' }).expect(201);
    await api(other).post('/households/join').send({ code: invite.body.code }).expect(200);
    const phone = await listen(urls[0]!, other.token);
    const via = (path: string, body: object) => request(urls[1]!).post(`/api/v1${path}`).set('Authorization', `Bearer ${owner.token}`).set('X-Household-Id', h).send(body);

    await via('/sync/push', { operations: [op('inventory.add', milk().payload)] }).expect(200);
    await eventually(() => { expect(phone.seen).toContain('household:changed'); });
    await via('/sync/push', { operations: [op('list.create', { _id: id(), name: 'Weekly' })] }).expect(200);

    // A removed member stops hearing about the household on every copy.
    const member = (await HouseholdMember.findOne({ householdId: h, userId: other.userId }).lean())!;
    await request(urls[1]!).delete(`/api/v1/households/current/members/${String(member._id)}`).set('Authorization', `Bearer ${owner.token}`).set('X-Household-Id', h).expect(204);
    await eventually(() => { expect(phone.seen).toContain('household:removed'); });
    phone.seen.length = 0;
    await via('/sync/push', { operations: [op('inventory.add', milk().payload)] }).expect(200);
    await new Promise((r) => setTimeout(r, 700));
    expect(phone.seen).not.toContain('household:changed');
    phone.socket.close();
  });

  it('closes the live connection when the session is signed out on another copy', async () => {
    const owner = await person();
    const phone = await listen(urls[0]!, owner.token);
    await request(urls[1]!).post('/api/v1/auth/logout').set('Authorization', `Bearer ${owner.token}`).expect(204);
    await eventually(() => { expect(phone.seen).toContain('closed'); });
  });

  it('counts wrong passwords across copies', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await request(urls[i % 2]!).post('/api/v1/auth/login').send({ email: 'nobody@example.com', password: 'wrong-pass-1' })).status);
    expect(codes.slice(0, 20).every((c) => c === 401)).toBe(true);
    expect(codes.slice(20)).toEqual([429, 429]);
  });
});
