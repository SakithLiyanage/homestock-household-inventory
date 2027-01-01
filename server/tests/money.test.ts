import type { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import { io as connectSocket } from 'socket.io-client';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, monthOf, todayIn } from '@shared/dates';
import { Household, Notification } from '../src/models/index';
import { runDigests } from '../src/services/notificationService';
import { attachSockets } from '../src/sockets/index';
import { addMember, api, app, connect, eventually, home, id, milk, op, person, pullAll, push, reset, type Person } from './helpers';

beforeAll(connect);
let a: Person, h: string;
beforeEach(async () => { await reset(); a = await person(); h = await home(a, { monthlyBudget: 1_000_00 }); });
const today = todayIn('Asia/Colombo');
const item = (unitPrice: number, quantity = 1, discount = 0) => ({ _id: id(), name: 'Rice', quantity, unitPrice, discount });

describe('expenses and budgets', () => {
  it('recomputes totals and refuses a wrong one', async () => {
    const create = (total: number) => op('expense.create', { _id: id(), date: today, items: [item(333_33, 1.5), item(100_00, 2, 50_00)], discount: 10_00, total });
    const right = Math.round(33333 * 1.5) + 15000 - 1000;
    const res = await push(a, h, create(right), create(right + 1));
    expect(res.map((r) => r.status)).toEqual(['applied', 'rejected']);
    expect(res[1]!.details).toEqual({ expected: right });
    const { body } = await api(a, h).get('/budgets').expect(200);
    expect(body.current).toMatchObject({ limit: 100000, spent: right, remaining: 100000 - right, level: 'ok' });
  });
  it('edits and deletes expenses', async () => {
    const _id = id();
    const items = [item(100_00)];
    await push(a, h, op('expense.create', { _id, date: today, items, total: 100_00 }));
    const next = [{ ...items[0]!, unitPrice: 250_00 }];
    const [r] = await push(a, h, op('expense.update', { expenseId: _id, changes: { items: next, store: 'Keells' }, base: { items, store: '' } }));
    expect(r!.status).toBe('applied');
    expect((await api(a, h).get(`/expenses/${_id}`).expect(200)).body.expense).toMatchObject({ total: 250_00, store: 'Keells' });
    await push(a, h, op('expense.delete', { expenseId: _id }));
    expect((await api(a, h).get('/analytics/spending').expect(200)).body.summary.total).toBe(0);
  });
  it('warns once at 80% and once when over budget', async () => {
    for (const amount of [850_00, 1_00, 500_00]) await push(a, h, op('expense.create', { _id: id(), date: today, items: [item(amount)], total: amount }));
    await eventually(async () => expect((await Notification.find({ type: 'budget' })).map((n) => n.dedupeKey.split(':')[1]).sort()).toEqual(['near', 'over']));
  });
  it('keeps one budget per month', async () => {
    const month = monthOf(today);
    await push(a, h, op('budget.set', { _id: id(), month, amount: 5 }), op('budget.set', { _id: id(), month, amount: 7 }));
    expect((await pullAll(a, h)).changes['budgets']!.map((b) => b.amount)).toEqual([7]);
  });
  it('records a scanned product and its expense together, or not at all', async () => {
    const expense = { _id: id(), itemId: id(), store: 'Cargills' };
    await push(a, h, op('inventory.add', { ...milk({ price: 480_00 }).payload, expense }));
    const { changes } = await pullAll(a, h);
    expect(changes['expenses']![0]).toMatchObject({ total: 480_00, store: 'Cargills' });
    expect(changes['inventoryBatches']![0].expenseId).toBe(expense._id);
    // Same expense id again: the whole operation must roll back.
    const [r] = await push(a, h, op('inventory.add', { ...milk({ price: 1_00 }).payload, expense: { ...expense, itemId: id() } }));
    expect(r!.status).toBe('rejected');
    expect((await pullAll(a, h)).changes['products']).toHaveLength(1);
  });
});

describe('shopping', () => {
  it('turns purchases into stock and one expense, only once', async () => {
    const b = await addMember(a, h);
    const [listId, i1, i2] = [id(), id(), id()];
    await push(a, h, op('list.create', { _id: listId, name: 'Weekly' }), op('item.add', { _id: i1, listId, name: 'Onions', quantity: 1.5, unit: 'kg' }), op('item.add', { _id: i2, listId, name: 'Soap' }));
    await push(b, h, op('item.setPurchased', { itemId: i1, purchased: true }));
    const line = (itemId: string, quantity: number, price: number) => ({ itemId, productId: id(), batchId: id(), expenseItemId: id(), quantity, price });
    const checkout = () => op('list.checkout', { listId, date: today, store: 'Food City', expenseId: id(), total: 900_00, items: [line(i1, 1.5, 600_00), line(i2, 1, 300_00)] });
    const res = await Promise.all([a, b].map((p) => push(p, h, checkout())));
    expect(res.flat().map((r) => r.status).sort()).toEqual(['applied', 'rejected']);
    const { changes } = await pullAll(a, h);
    expect(changes['expenses']).toHaveLength(1);
    expect(changes['inventoryBatches']).toHaveLength(2);
    expect(changes['inventoryBatches']!.every((x) => x.expenseId === changes['expenses']![0]._id)).toBe(true);
    expect(changes['shoppingListItems']!.find((x) => x._id === i1).purchasedBy).toBe(b.userId);
  });
});

describe('a bill put into stock', () => {
  const line = (name: string, unitPrice: number, quantity = 1) => ({ _id: id(), name, quantity, unitPrice });
  const put = (itemId: string, quantity = 1, productId = id()) => ({ itemId, productId, batchId: id(), quantity });

  it('adds the chosen items once, at the price paid after the discount, without counting the money again', async () => {
    const b = await addMember(a, h);
    const expenseId = id();
    const [rice, soap, bag] = [line('Red rice', 300_00, 2), line('Soap', 200_00), line('Bag', 200_00)];
    await push(a, h, op('expense.create', { _id: expenseId, date: today, store: 'Keells', items: [rice, soap, bag], discount: 100_00, total: 900_00 }));
    const stock = () => op('expense.stock', { expenseId, items: [put(rice._id, 2), put(soap._id)] });
    const res = await Promise.all([a, b].map((p) => push(p, h, stock())));
    expect(res.flat().map((r) => r.status).sort()).toEqual(['applied', 'rejected']);
    const { changes } = await pullAll(a, h);
    expect(changes['expenses']).toHaveLength(1);
    expect(changes['expenses']![0]).toMatchObject({ total: 900_00, discount: 100_00 });
    expect(changes['inventoryBatches']!.map((x) => [x.quantity, x.purchasePrice, x.purchaseDate, x.expenseId]).sort()).toEqual([[1, 180_00, today, expenseId], [2, 540_00, today, expenseId]]);
    // What was left out can still be added later; what is in stock cannot be added twice.
    const again = await push(a, h, op('expense.stock', { expenseId, items: [put(bag._id)] }), op('expense.stock', { expenseId, items: [put(rice._id)] }));
    expect(again.map((r) => r.status)).toEqual(['applied', 'rejected']);
    expect((await pullAll(a, h)).changes['products']).toHaveLength(3);
  });

  it('adds to a product the family already has, and changes nothing when one line is wrong', async () => {
    const m = milk({ quantity: 1 });
    const expenseId = id();
    const fresh = line('MILK 1L', 450_00);
    await push(a, h, op('inventory.add', m.payload), op('expense.create', { _id: expenseId, date: today, items: [fresh], total: 450_00 }));
    const res = await push(a, h, op('expense.stock', { expenseId, items: [put(fresh._id, 1, m.productId), put(fresh._id, 1, m.productId)] }), op('expense.stock', { expenseId, items: [put(fresh._id, 1, m.productId), put(id())] }));
    expect(res.map((r) => r.code)).toEqual(['CONFLICT', 'NOT_FOUND']);
    expect((await pullAll(a, h)).changes['inventoryBatches']).toHaveLength(1);
    await api(a, h).post(`/expenses/${expenseId}/stock`).send({ items: [put(fresh._id, 1, m.productId)] }).expect(200);
    const { changes } = await pullAll(a, h);
    expect(changes['products']).toHaveLength(1);
    expect(changes['inventoryBatches']).toHaveLength(2);
    expect(changes['expenses']![0].items[0].productId).toBe(m.productId);
  });
});

describe('waste', () => {
  it('values what was thrown away and admits when the price is unknown', async () => {
    const [priced, unpriced] = [milk({ quantity: 4, price: 1000_00 }), milk({ quantity: 1 })];
    await push(a, h, op('inventory.add', priced.payload), op('inventory.add', unpriced.payload),
      op('batch.discard', { batchId: priced.batchId, quantity: 1, reason: 'spoiled' }), op('batch.discard', { batchId: unpriced.batchId, quantity: 1, reason: 'expired' }));
    const { body } = await api(a, h).get('/analytics/waste').expect(200);
    expect(body.summary).toMatchObject({ value: 250_00, count: 2, unpriced: 1, estimatedSavings: null });
  });
});

describe('notifications', () => {
  it('reminds each member once, according to their own preferences', async () => {
    const b = await addMember(a, h);
    await api(b, h).put('/notifications/preferences').send({ enabled: true, expiryDays: [7], reminderTime: '08:00', lowStock: true, budget: true, family: true }).expect(204);
    await push(a, h, op('inventory.add', milk({ expiry: addDays(today, 3) }).payload));
    const noon = new Date(`${today}T06:30:00Z`); // 12:00 in Colombo
    expect(await runDigests(noon)).toBe(1);
    expect(await runDigests(noon)).toBe(0);
    const expiry = async (p: Person) => (await api(p, h).get('/notifications').expect(200)).body.notifications.filter((n: any) => n.type === 'expiry');
    expect(await expiry(a)).toMatchObject([{ title: 'Milk expires in 3 days' }]);
    expect(await expiry(b)).toHaveLength(0);
    await api(a, h).post('/notifications/read').send({}).expect(204);
    expect((await api(a, h).get('/notifications')).body.unread).toBe(0);
  });
  it('waits until morning in the household’s timezone', async () => {
    await Household.updateMany({}, { $set: { lastDigestDay: '' } });
    expect(await runDigests(new Date('2026-06-01T00:30:00Z'))).toBe(0); // 06:00 in Colombo
    expect(await runDigests(new Date('2026-06-01T01:35:00Z'))).toBe(1); // 07:05
  });
  it('warns about low stock', async () => {
    const m = milk({ quantity: 3, lowStockThreshold: 1 });
    await push(a, h, op('inventory.add', m.payload), op('stock.consume', { productId: m.productId, quantity: 2 }));
    await eventually(async () => expect((await Notification.find({ type: 'lowStock' })).map((n) => n.title)).toEqual(['Milk is running low']));
  });
});

describe('live updates', () => {
  it('tells members, and nobody else, that something changed', async () => {
    const http = createServer(app);
    const io = attachSockets(http);
    await new Promise<void>((r) => http.listen(0, r));
    const url = `http://localhost:${(http.address() as AddressInfo).port}`;
    const [member, stranger] = [await addMember(a, h), await person()];
    const open = async (token: string) => {
      const s = connectSocket(url, { auth: { token }, transports: ['websocket'], reconnection: false });
      const seen: object[] = [];
      s.on('household:changed', (m) => seen.push(m));
      await new Promise<void>((r, j) => { s.once('ready', () => r()); s.once('connect_error', j); });
      return { s, seen };
    };
    const [m, x] = [await open(member.token), await open(stranger.token)];
    await expect(open('bad')).rejects.toThrow('UNAUTHORIZED');
    await push(a, h, op('inventory.add', milk().payload));
    await eventually(() => expect(m.seen).toHaveLength(1));
    expect(x.seen).toHaveLength(0);
    // A removed member stops hearing about the household.
    const row = (await pullAll(a, h)).changes['householdMembers']!.find((r) => r.userId === member.userId)._id;
    await api(a, h).delete(`/households/current/members/${row}`).expect(204);
    const count = m.seen.length;
    await push(a, h, op('inventory.add', milk().payload));
    await new Promise((r) => setTimeout(r, 150));
    expect(m.seen).toHaveLength(count);
    m.s.close(); x.s.close();
    await io.close();
  });
});
