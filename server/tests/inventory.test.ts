import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayIn } from '@shared/dates';
import { MODELS } from '../src/models/index';
import { addMember, api, connect, home, id, milk, op, person, pullAll, push, reset, type Person } from './helpers';

beforeAll(connect);
let a: Person, h: string;
beforeEach(async () => { await reset(); a = await person(); h = await home(a); });
const today = todayIn('Asia/Colombo');
const batches = async () => (await pullAll(a, h)).changes['inventoryBatches'] ?? [];
const qty = async (batchId: string) => (await batches()).find((b) => b._id === batchId)?.quantity;

describe('batches', () => {
  it('keeps every batch, its own expiry date and month-only precision', async () => {
    const one = milk({ expiry: addDays(today, 9) });
    const second = id();
    await push(a, h, op('inventory.add', one.payload), op('inventory.add', { productId: one.productId, batch: { _id: second, quantity: 3, expiry: { value: '2099-03', precision: 'month' } } }));
    const all = await batches();
    expect(all).toHaveLength(2);
    expect(all.find((b) => b._id === second).expiry).toEqual({ value: '2099-03', precision: 'month' });
  });
  it('consumes the earliest expiry first, across batches', async () => {
    const late = milk({ quantity: 1, expiry: addDays(today, 20), price: 50000 });
    const soon = id();
    await push(a, h, op('inventory.add', late.payload), op('inventory.add', { productId: late.productId, batch: { _id: soon, quantity: 0.7, expiry: { value: addDays(today, 2), precision: 'day' } } }));
    const [r] = await push(a, h, op('stock.consume', { productId: late.productId, quantity: 1.2 }));
    expect(r!.status).toBe('applied');
    expect(await qty(soon)).toBe(0);
    expect(await qty(late.batchId)).toBe(0.5);
    const records = (await pullAll(a, h)).changes['consumptionRecords']!;
    expect(records).toHaveLength(2);
    expect(records.find((c) => c.batchId === late.batchId)).toMatchObject({ quantity: 0.5, value: 25000, beforeExpiry: true });
  });
  it('never goes below zero and says what is left', async () => {
    const m = milk({ quantity: 1 });
    await push(a, h, op('inventory.add', m.payload));
    const [r] = await push(a, h, op('stock.consume', { productId: m.productId, quantity: 2 }));
    expect(r).toMatchObject({ status: 'rejected', code: 'INSUFFICIENT_STOCK', details: { available: 1 } });
    expect(await qty(m.batchId)).toBe(1);
  });
  it('rejects impossible dates and quantities', async () => {
    const m = milk();
    const bad = (batch: object) => op('inventory.add', { ...m.payload, batch: { ...m.payload.batch, ...batch } });
    const results = await push(a, h, bad({ expiry: { value: '2027-02-30', precision: 'day' } }), bad({ quantity: 0 }), bad({ quantity: 0.0001 }),
      bad({ expiry: { value: '2027-01-01', precision: 'day' }, manufactureDate: { value: '2027-02', precision: 'month' } }));
    expect(results.map((r) => r.code)).toEqual(['VALIDATION', 'VALIDATION', 'VALIDATION', 'VALIDATION']);
    expect(await batches()).toHaveLength(0);
  });
  it('moves part of a batch without losing value or expiry', async () => {
    const m = milk({ quantity: 3, price: 10000 });
    await push(a, h, op('inventory.add', m.payload));
    const freezer = (await pullAll(a, h)).changes['storageLocations']!.find((l) => l.key === 'freezer')._id;
    const newBatchId = id();
    await push(a, h, op('batch.transfer', { batchId: m.batchId, quantity: 1, locationId: freezer, newBatchId }));
    const all = await batches();
    expect(all.reduce((s, b) => s + b.purchasePrice, 0)).toBe(10000);
    expect(all.reduce((s, b) => s + b.quantity, 0)).toBe(3);
    expect(all.find((b) => b._id === newBatchId)).toMatchObject({ locationId: freezer, expiry: { value: '2099-01-10' } });
  });
  it('merges the same new barcode scanned by two people into one product', async () => {
    const b = await addMember(a, h);
    const res = await Promise.all([a, b].map((p) => push(p, h, op('inventory.add', milk({ barcode: '4791234567890' }).payload))));
    expect(res.flat().map((r) => r.status)).toEqual(['applied', 'applied']);
    const { changes } = await pullAll(a, h);
    expect(changes['products']).toHaveLength(1);
    expect(new Set(changes['inventoryBatches']!.map((z) => z.productId)).size).toBe(1);
  });
});

describe('safe retries and simultaneous use', () => {
  it('applies an operation once no matter how often it is sent', async () => {
    const m = milk({ quantity: 5 });
    await push(a, h, op('inventory.add', m.payload));
    const consume = op('stock.consume', { productId: m.productId, quantity: 1 });
    const results = (await Promise.all(Array.from({ length: 6 }, () => push(a, h, consume)))).flat();
    expect(results.filter((r) => r.status === 'applied')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'duplicate')).toHaveLength(5);
    expect(await qty(m.batchId)).toBe(4);
  });
  it('honours Idempotency-Key on REST calls', async () => {
    const m = milk({ quantity: 5 });
    await api(a, h).post('/inventory').send(m.payload).expect(200);
    const key = randomUUID();
    for (let i = 0; i < 3; i++) await api(a, h).post('/consumption').set('Idempotency-Key', key).send({ productId: m.productId, quantity: 1 }).expect(200);
    expect(await qty(m.batchId)).toBe(4);
  });
  it('lets two people take the last item only once', async () => {
    const b = await addMember(a, h);
    const m = milk({ quantity: 1 });
    await push(a, h, op('inventory.add', m.payload));
    const res = await Promise.all([a, b].map((p) => push(p, h, op('stock.consume', { productId: m.productId, quantity: 1 }))));
    expect(res.flat().map((r) => r.status).sort()).toEqual(['applied', 'rejected']);
    expect(await qty(m.batchId)).toBe(0);
  });
  it('adds up twenty simultaneous changes exactly', async () => {
    const m = milk({ quantity: 10 });
    await push(a, h, op('inventory.add', m.payload));
    await Promise.all(Array.from({ length: 20 }, () => push(a, h, op('stock.consume', { productId: m.productId, quantity: 0.1 }))));
    expect(await qty(m.batchId)).toBe(8);
    expect(await MODELS.inventoryTransactions.countDocuments({ batchId: m.batchId })).toBe(21);
  });
  it('merges edits to different fields and reports a clash on the same one', async () => {
    const m = milk();
    await push(a, h, op('inventory.add', m.payload));
    const edit = (changes: object, base: object) => op('product.update', { productId: m.productId, changes, base });
    const res = await push(a, h, edit({ name: 'Fresh milk' }, { name: 'Milk' }), edit({ brand: 'Highland' }, { brand: '' }), edit({ name: 'Milk 1L' }, { name: 'Milk' }));
    expect(res.map((r) => r.status)).toEqual(['applied', 'applied', 'rejected']);
    expect(res[2]).toMatchObject({ code: 'CONFLICT', details: { fields: [{ field: 'name', mine: 'Milk 1L', theirs: 'Fresh milk' }] } });
  });
  it('undoes a consumption exactly once', async () => {
    const m = milk({ quantity: 2 });
    const consume = op('stock.consume', { productId: m.productId, quantity: 1 });
    await push(a, h, op('inventory.add', m.payload), consume);
    const res = await push(a, h, op('stock.undo', { targetOpId: consume.opId }), op('stock.undo', { targetOpId: consume.opId }));
    expect(res.map((r) => r.status)).toEqual(['applied', 'rejected']);
    expect(await qty(m.batchId)).toBe(2);
    expect((await pullAll(a, h)).changes['consumptionRecords']).toBeUndefined();
  });
  it('dates offline work by when it happened, within reason', async () => {
    const m = milk({ quantity: 3 });
    const consumeAt = (days: number) => op('stock.consume', { productId: m.productId, quantity: 1 }, randomUUID(), new Date(Date.now() + days * 86_400_000).toISOString());
    await push(a, h, op('inventory.add', m.payload), consumeAt(-3), consumeAt(30));
    const days = (await pullAll(a, h)).changes['consumptionRecords']!.map((c) => c.day).sort();
    expect(days).toEqual([addDays(today, -3), today]);
  });
});

describe('incremental sync', () => {
  it('sends only what changed, including deletions', async () => {
    const m = milk();
    await push(a, h, op('inventory.add', m.payload));
    const first = await pullAll(a, h);
    expect((await pullAll(a, h, first.cursor)).changes).toEqual({});
    await push(a, h, op('product.delete', { productId: m.productId }));
    const next = await pullAll(a, h, first.cursor);
    expect(next.changes['products']).toEqual([{ _id: m.productId, deleted: true, seq: expect.any(Number) }]);
    expect(next.changes['inventoryBatches']![0].deleted).toBe(true);
    expect(next.changes['categories']).toBeUndefined();
  });
});

describe('categories and places', () => {
  const byKey = async (collection: string, key: string) => (await pullAll(a, h)).changes[collection]!.find((c) => c.key === key)._id as string;
  const all = async (collection: string) => ((await pullAll(a, h)).changes[collection] ?? []).filter((x) => !x.deleted);

  it('renames, keeps the built-in key, and refuses a name that is taken', async () => {
    const snacks = await byKey('categories', 'snacks');
    const other = (await all('categories')).find((c) => c._id !== snacks);
    const res = await push(a, h, op('category.rename', { categoryId: snacks, name: 'Treats' }), op('category.rename', { categoryId: snacks, name: 'TREATS' }), op('category.rename', { categoryId: snacks, name: other.name.toUpperCase() }));
    expect(res.map((r) => r.status)).toEqual(['applied', 'applied', 'rejected']);
    expect((await all('categories')).find((c) => c._id === snacks)).toMatchObject({ name: 'TREATS', key: 'snacks' });
    const fridge = await byKey('storageLocations', 'fridge');
    await api(a, h).patch(`/inventory/locations/${fridge}`).send({ name: 'Big fridge' }).expect(200);
    expect((await all('storageLocations')).find((l) => l._id === fridge).name).toBe('Big fridge');
  });

  it('moves products, shopping items and past purchases when a category is deleted', async () => {
    const [snacks, dairy] = [await byKey('categories', 'snacks'), await byKey('categories', 'dairy')];
    const m = milk();
    const [listId, itemId, expenseId] = [id(), id(), id()];
    const line = (categoryId: string | null) => ({ _id: id(), name: 'Biscuits', categoryId, quantity: 1, unitPrice: 100_00 });
    await push(a, h, op('inventory.add', { ...m.payload, product: { ...m.payload.product!, categoryId: snacks } }), op('list.create', { _id: listId, name: 'Weekly' }),
      op('item.add', { _id: itemId, listId, name: 'Biscuits', categoryId: snacks }), op('expense.create', { _id: expenseId, date: today, items: [line(snacks), line(null)], total: 200_00 }));
    const [r] = await push(a, h, op('category.delete', { categoryId: snacks, moveTo: dairy }));
    expect(r!.status).toBe('applied');
    expect((await all('products'))[0].categoryId).toBe(dairy);
    expect((await all('shoppingListItems'))[0].categoryId).toBe(dairy);
    expect((await all('expenses'))[0]).toMatchObject({ total: 200_00, items: [{ categoryId: dairy }, { categoryId: null }] });
    await api(a, h).delete(`/inventory/categories/${dairy}`).expect(200);
    expect((await all('products'))[0].categoryId).toBeNull();
    expect((await all('expenses'))[0].items[0].categoryId).toBeNull();
    expect(await all('products')).toHaveLength(1);
  });

  it('keeps stock when its place is deleted, and refuses to move it to the same place', async () => {
    const [fridge, pantry] = [await byKey('storageLocations', 'fridge'), await byKey('storageLocations', 'pantry')];
    const m = milk({ quantity: 2 });
    await push(a, h, op('inventory.add', { ...m.payload, product: { ...m.payload.product!, defaultLocationId: fridge }, batch: { ...m.payload.batch, locationId: fridge } }));
    const res = await push(a, h, op('location.delete', { locationId: fridge, moveTo: fridge }), op('location.delete', { locationId: fridge, moveTo: pantry }));
    expect(res.map((r) => r.status)).toEqual(['rejected', 'applied']);
    expect((await batches())[0]).toMatchObject({ quantity: 2, locationId: pantry });
    expect((await all('products'))[0].defaultLocationId).toBe(pantry);
  });

  it('accepts what someone added offline to a place that was deleted meanwhile, but not ids from elsewhere', async () => {
    const [fridge, snacks] = [await byKey('storageLocations', 'fridge'), await byKey('categories', 'snacks')];
    await push(a, h, op('location.delete', { locationId: fridge }), op('category.delete', { categoryId: snacks }));
    const late = milk();
    const [ok] = await push(a, h, op('inventory.add', { ...late.payload, product: { ...late.payload.product!, categoryId: snacks, defaultLocationId: fridge }, batch: { ...late.payload.batch, locationId: fridge } }));
    expect(ok!.status).toBe('applied');
    expect((await batches())[0].locationId).toBeNull();
    expect((await all('products'))[0]).toMatchObject({ categoryId: null, defaultLocationId: null });
    const other = await person();
    const otherHome = await home(other);
    const foreign = (await pullAll(other, otherHome)).changes['storageLocations']![0]._id;
    const m = milk();
    const res = await push(a, h, op('inventory.add', { ...m.payload, batch: { ...m.payload.batch, locationId: foreign } }), op('location.delete', { locationId: foreign }), op('location.rename', { locationId: foreign, name: 'Mine' }));
    expect(res.map((r) => r.code)).toEqual(['NOT_FOUND', 'NOT_FOUND', 'NOT_FOUND']);
  });

  it('is not for people who may only look', async () => {
    const viewer = await addMember(a, h, 'viewer');
    const [r] = await push(viewer, h, op('category.delete', { categoryId: await byKey('categories', 'snacks') }));
    expect(r!.code).toBe('FORBIDDEN');
  });
});
