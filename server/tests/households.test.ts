import { Photo } from '../src/models/index';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addMember, api, app, connect, home, id, milk, op, person, pullAll, push, reset } from './helpers';

beforeAll(connect);
beforeEach(reset);

describe('household isolation', () => {
  it('hides everything from people outside the household', async () => {
    const [a, b] = [await person(), await person()];
    const [ha, hb] = [await home(a), await home(b)];
    const m = milk();
    await push(a, ha, op('inventory.add', m.payload));

    for (const path of ['/products', '/inventory', '/batches', '/expenses', '/shopping-lists', '/budgets', '/analytics/spending', '/analytics/waste', '/waste', '/consumption', '/notifications', '/sync/pull', `/products/${m.productId}`]) {
      const res = await api(b, ha).get(path).expect(403);
      expect(res.body.error.code).toBe('NOT_A_MEMBER');
    }
    await api(b, ha).post('/sync/push').send({ operations: [op('stock.consume', { productId: m.productId, quantity: 1 })] }).expect(403);
    // Knowing an id is not enough: from another household it simply does not exist.
    await api(b, hb).get(`/products/${m.productId}`).expect(404);
    const results = await push(b, hb,
      op('stock.consume', { productId: m.productId, quantity: 1 }),
      op('product.delete', { productId: m.productId }),
      op('batch.discard', { batchId: m.batchId, quantity: 1, reason: 'other' }),
      op('inventory.add', { productId: m.productId, batch: { _id: id(), quantity: 1 } }),
      // Re-using a foreign id on insert must fail rather than overwrite it.
      op('inventory.add', m.payload),
    );
    expect(results.map((r) => r.status)).toEqual(Array(5).fill('rejected'));
    expect((await pullAll(b, hb)).changes['products']).toBeUndefined();
    expect((await pullAll(a, ha)).changes['inventoryBatches']![0].quantity).toBe(2);
  });
  it('refuses references to another household’s categories', async () => {
    const [a, b] = [await person(), await person()];
    const [ha, hb] = [await home(a), await home(b)];
    const foreign = (await pullAll(a, ha)).changes['categories']![0]._id;
    const productId = id();
    const [r] = await push(b, hb, op('inventory.add', { productId, product: { _id: productId, name: 'X', unit: 'pcs', categoryId: foreign }, batch: { _id: id(), quantity: 1 } }));
    expect(r).toMatchObject({ status: 'rejected', code: 'NOT_FOUND' });
  });
  it('requires a valid household header', async () => {
    const a = await person();
    await api(a).get('/products').expect(400);
    await api(a, '{"$gt":""}').get('/products').expect(400);
  });
  it('serves images only to members and accepts only real images', async () => {
    const [a, b] = [await person(), await person()];
    const ha = await home(a);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
    const { body } = await api(a, ha).post('/files').attach('file', png, 'milk.png').expect(201);
    const path = body.url.replace('/api/v1', '');
    await api(a).get(path).expect(200).expect('Content-Type', 'image/png');
    await api(b).get(path).expect(403);
    await request(app).get(body.url).expect(401);
    await api(a, ha).post('/files').attach('file', Buffer.from('<script>alert(1)</script>'), 'x.png').expect(400);
    await api(a, ha).post('/files').attach('file', Buffer.alloc(9 * 1024 * 1024), 'x.png').expect(413);
    expect(await Photo.countDocuments({ householdId: ha })).toBe(1);
    await api(a).delete('/users/me').send({ password: 'correct-horse-1' }).expect(204);
    expect(await Photo.countDocuments({ householdId: ha })).toBe(0);
  });
});

describe('invitations and roles', () => {
  it('uses a code once, even when submitted twice at the same moment', async () => {
    const owner = await person();
    const h = await home(owner);
    const { body } = await api(owner, h).post('/households/current/invitations').send({ role: 'member' }).expect(201);
    const [x, y] = [await person(), await person()];
    const code = `${body.code.slice(0, 4).toLowerCase()}-${body.code.slice(4)}`;
    const res = await Promise.all([x, y].map((p) => api(p).post('/households/join').send({ code })));
    expect(res.map((r) => r.status).sort()).toEqual([200, 400]);
  });
  it('enforces roles on the server', async () => {
    const owner = await person();
    const h = await home(owner);
    const [viewer, member, admin] = [await addMember(owner, h, 'viewer'), await addMember(owner, h, 'member'), await addMember(owner, h, 'admin')];
    const m = milk();
    expect((await push(viewer, h, op('inventory.add', m.payload)))[0]).toMatchObject({ code: 'FORBIDDEN' });
    expect((await push(member, h, op('inventory.add', m.payload)))[0]!.status).toBe('applied');
    expect((await push(member, h, op('budget.set', { _id: id(), month: '2026-12', amount: 100 })))[0]).toMatchObject({ code: 'FORBIDDEN' });
    await api(member, h).post('/households/current/invitations').send({ role: 'member' }).expect(403);
    await api(admin, h).post('/households/current/invitations').send({ role: 'admin' }).expect(403);
    const ownerRow = (await pullAll(owner, h)).changes['householdMembers']!.find((x) => x.userId === owner.userId)._id;
    await api(admin, h).patch(`/households/current/members/${ownerRow}`).send({ role: 'viewer' }).expect(403);
    await api(admin, h).delete(`/households/current/members/${ownerRow}`).expect(403);
    await api(member, h).delete('/households/current').send({ password: 'correct-horse-1' }).expect(403);
  });
  it('cuts off a removed member at once and lets them return with a new invitation', async () => {
    const owner = await person();
    const h = await home(owner);
    const p = await addMember(owner, h);
    const row = (await pullAll(p, h)).changes['householdMembers']!.find((x) => x.userId === p.userId)._id;
    await api(owner, h).delete(`/households/current/members/${row}`).expect(204);
    await api(p, h).get('/sync/pull').expect(403);
    const { body } = await api(owner, h).post('/households/current/invitations').send({ role: 'viewer' }).expect(201);
    await api(p).post('/households/join').send({ code: body.code }).expect(200);
    await api(p, h).get('/sync/pull').expect(200);
  });
});
