import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { outbox } from '../src/integrations/mailer';
import { DeviceSession, User } from '../src/models/index';
import { addMember, api, app, connect, home, person, pullAll, reset } from './helpers';

beforeAll(connect);
beforeEach(reset);
const post = (path: string, body: object) => request(app).post(`/api/v1/auth${path}`).send(body);

describe('accounts', () => {
  it('registers, never stores or returns the password, and rejects duplicates', async () => {
    const res = await post('/register', { name: 'Nimal', email: 'Nimal@Example.com ', password: 'secret-123' }).expect(201);
    expect(JSON.stringify(res.body)).not.toContain('assword');
    const user = await User.findOne({ email: 'nimal@example.com' });
    expect(user!.passwordHash).toMatch(/^scrypt\$/);
    const again = await post('/register', { name: 'X', email: 'nimal@example.com', password: 'secret-123' }).expect(409);
    expect(again.body.error.code).toBe('EMAIL_TAKEN');
  });
  it('validates input', async () => {
    await post('/register', { name: 'N', email: 'nope', password: 'secret-123' }).expect(400);
    await post('/register', { name: 'N', email: 'a@b.co', password: 'short1' }).expect(400);
    await post('/register', { name: 'N', email: 'a@b.co', password: 'onlyletters' }).expect(400);
    await post('/login', { email: { $gt: '' }, password: 'x' }).expect(400);
  });
  it('gives the same answer for an unknown email and a wrong password', async () => {
    const p = await person();
    const a = await post('/login', { email: p.email, password: 'wrong-pass-1' }).expect(401);
    const b = await post('/login', { email: 'nobody@example.com', password: 'wrong-pass-1' }).expect(401);
    expect(a.body).toEqual(b.body);
  });
  it('protects routes', async () => {
    await request(app).get('/api/v1/users/me').expect(401);
    await request(app).get('/api/v1/users/me').set('Authorization', 'Bearer nonsense').expect(401);
  });
});

describe('refresh tokens', () => {
  it('rotates, tolerates one lost reply, and revokes the session when a token is replayed later', async () => {
    const p = await person();
    const first = await post('/refresh', { refreshToken: p.refresh }).expect(200);
    expect(first.body.tokens.refreshToken).not.toBe(p.refresh);
    const latest = (await post('/refresh', { refreshToken: p.refresh }).expect(200)).body.tokens;
    await DeviceSession.updateMany({}, { $set: { rotatedAt: new Date(Date.now() - 120_000) } });
    await post('/refresh', { refreshToken: p.refresh }).expect(401);
    // The thief and the owner are both out.
    await post('/refresh', { refreshToken: latest.refreshToken }).expect(401);
    await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${latest.accessToken}`).expect(401);
  });
  it('logs out immediately', async () => {
    const p = await person();
    await api(p).post('/auth/logout').expect(204);
    await api(p).get('/users/me').expect(401);
    await post('/refresh', { refreshToken: p.refresh }).expect(401);
  });
  it('lets nobody revoke someone else’s device', async () => {
    const [a, b] = [await person(), await person()];
    const { body } = await api(a).get('/users/me/sessions').expect(200);
    await api(b).delete(`/users/me/sessions/${body.sessions[0]._id}`).expect(204);
    await api(a).get('/users/me').expect(200);
  });
});

describe('account deletion', () => {
  it('needs the password and leaves nothing personal behind', async () => {
    const p = await person();
    const { _id } = (await api(p).get('/users/me').expect(200)).body.user;
    expect(await DeviceSession.countDocuments({ userId: _id })).toBe(1);
    await api(p).delete('/users/me').send({ password: 'not-my-pass-1' }).expect(400);
    await api(p).delete('/users/me').send({ password: 'correct-horse-1' }).expect(204);
    expect(await DeviceSession.countDocuments({ userId: _id })).toBe(0);
    expect(await User.countDocuments({ _id })).toBe(0);
    await api(p).get('/users/me').expect(401);
  });
});

describe('password reset', () => {
  const requestCode = async (email: string) => {
    outbox.length = 0;
    await post('/forgot-password', { email }).expect(204);
    return /\d{6}/.exec(outbox[0]?.text ?? '')?.[0];
  };
  it('works once, logs out every device and does not reveal accounts', async () => {
    const p = await person();
    expect(await requestCode('nobody@example.com')).toBeUndefined();
    const code = await requestCode(p.email);
    await post('/reset-password', { email: p.email, code, password: 'brand-new-1' }).expect(204);
    await api(p).get('/users/me').expect(401);
    await post('/login', { email: p.email, password: 'brand-new-1' }).expect(200);
    await post('/reset-password', { email: p.email, code, password: 'brand-new-2' }).expect(400);
  });
  it('stops guessing after five attempts', async () => {
    const p = await person();
    const code = await requestCode(p.email);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await post('/reset-password', { email: p.email, code: wrong, password: 'brand-new-1' }).expect(400);
    await post('/reset-password', { email: p.email, code, password: 'brand-new-1' }).expect(400);
  });
});

describe('account deletion', () => {
  it('erases a private household but hands a shared one to the family', async () => {
    const owner = await person('Owner');
    const solo = await home(owner);
    const shared = await home(owner);
    const other = await addMember(owner, shared);
    await api(owner).delete('/users/me').send({ password: 'wrong-pass-1' }).expect(400);
    await api(owner).delete('/users/me').send({ password: 'correct-horse-1' }).expect(204);
    await api(owner).get('/users/me').expect(401);
    const mine = await api(other).get('/households').expect(200);
    expect(mine.body.households.map((h: any) => [h.household._id, h.role])).toEqual([[shared, 'owner']]);
    await api(other, solo).get('/products').expect(403);
    const { changes } = await pullAll(other, shared);
    expect(changes['householdMembers']).toHaveLength(1);
  });
});
