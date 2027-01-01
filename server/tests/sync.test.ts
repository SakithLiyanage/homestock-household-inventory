import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayIn } from '@shared/dates';
import { totalQuantity } from '@shared/inventory';
import type { CommandInput, CommandName } from '@shared/schemas';
import { SYNCED } from '@shared/types';
import { applyOperation, emptyView, mergeServerChanges, rebase, type LocalOperation, type View } from '../../src/database/replica';
import { addMember, connect, home, id, milk, op, person, pullAll, push, reset, type Person } from './helpers';

/** The app's real replica code, talking to the real server, with a network that can be switched off. */
class Phone {
  server: View = emptyView();
  view: View = emptyView();
  cursor = 0;
  outbox: LocalOperation[] = [];
  rejected: { code?: string }[] = [];
  constructor(readonly who: Person, readonly householdId: string) {}
  private me = () => ({ householdId: this.householdId, userId: this.who.userId });
  async do<N extends CommandName>(type: N, payload: CommandInput<N>) {
    const o = op(type, payload);
    this.view = await applyOperation(this.view, o, this.me(), id);
    this.outbox.push(o);
    return o.opId;
  }
  async sync(options: { loseReply?: boolean } = {}) {
    if (this.outbox.length) {
      const results = await push(this.who, this.householdId, ...this.outbox);
      if (options.loseReply) return;
      this.rejected.push(...results.filter((r) => r.status === 'rejected'));
      this.outbox = [];
    }
    const { cursor, changes } = await pullAll(this.who, this.householdId, this.cursor);
    this.server = mergeServerChanges(this.server, SYNCED.flatMap((collection) => (changes[collection] ?? []).map((doc) => ({ collection, doc }))));
    this.cursor = cursor;
    this.view = await rebase(this.server, this.outbox, this.me(), id);
  }
  stock = (productId: string) => totalQuantity(Object.values(this.view.inventoryBatches).filter((b) => b.productId === productId));
}

beforeAll(connect);
let a: Phone, b: Phone;
beforeEach(async () => {
  await reset();
  const owner = await person('Amma');
  const h = await home(owner);
  a = new Phone(owner, h);
  b = new Phone(await addMember(owner, h, 'member', 'Thaththa'), h);
  await a.sync(); await b.sync();
});

describe('phones that were offline', () => {
  it('shows a change at once and agrees with the server afterwards', async () => {
    const m = milk({ quantity: 2 });
    await a.do('inventory.add', m.payload);
    await a.do('stock.consume', { productId: m.productId, quantity: 0.5 });
    expect(a.stock(m.productId)).toBe(1.5);
    await a.sync(); await b.sync();
    expect(a.stock(m.productId)).toBe(1.5);
    expect(b.stock(m.productId)).toBe(1.5);
    expect(b.view).toEqual(a.view);
  });
  it('adds up what both people used while offline', async () => {
    const m = milk({ quantity: 5 });
    await a.do('inventory.add', m.payload); await a.sync(); await b.sync();
    await a.do('stock.consume', { productId: m.productId, quantity: 1 });
    await b.do('stock.consume', { productId: m.productId, quantity: 2 });
    await a.sync(); await b.sync(); await a.sync();
    expect([a.stock(m.productId), b.stock(m.productId)]).toEqual([2, 2]);
  });
  it('tells the second person when the last one was already used', async () => {
    const m = milk({ quantity: 1 });
    await a.do('inventory.add', m.payload); await a.sync(); await b.sync();
    await a.do('stock.consume', { productId: m.productId, quantity: 1 });
    await b.do('stock.consume', { productId: m.productId, quantity: 1 });
    await a.sync(); await b.sync();
    expect(b.rejected).toMatchObject([{ code: 'INSUFFICIENT_STOCK' }]);
    expect(b.stock(m.productId)).toBe(0);
  });
  it('does not repeat work when a reply is lost', async () => {
    const m = milk({ quantity: 3 });
    await a.do('inventory.add', m.payload);
    await a.do('stock.consume', { productId: m.productId, quantity: 1 });
    await a.sync({ loseReply: true });
    await a.sync({ loseReply: true });
    await a.sync();
    expect(a.stock(m.productId)).toBe(2);
    expect(Object.keys(a.view.inventoryTransactions)).toHaveLength(2);
  });
  it('undoes something that was never sent', async () => {
    const m = milk({ quantity: 3 });
    await a.do('inventory.add', m.payload);
    const opId = await a.do('stock.consume', { productId: m.productId, quantity: 1 });
    await a.do('stock.undo', { targetOpId: opId });
    expect(a.stock(m.productId)).toBe(3);
    await a.sync();
    expect(a.stock(m.productId)).toBe(3);
    expect(a.rejected).toHaveLength(0);
  });
  it('agrees with the server after a bill is put away and a place is deleted offline', async () => {
    const pantry = Object.values(a.view.storageLocations).find((l) => l.key === 'pantry')!._id;
    const [expenseId, itemId] = [id(), id()];
    await a.do('expense.create', { _id: expenseId, date: todayIn('Asia/Colombo'), items: [{ _id: itemId, name: 'Dhal', quantity: 1, unitPrice: 400_00 }], total: 400_00 });
    await a.do('expense.stock', { expenseId, items: [{ itemId, productId: id(), batchId: id(), quantity: 1, locationId: pantry }] });
    await a.do('location.delete', { locationId: pantry });
    // Thaththa, also offline, still puts something there.
    const m = milk();
    await b.do('inventory.add', { ...m.payload, batch: { ...m.payload.batch, locationId: pantry } });
    await a.sync(); await b.sync(); await a.sync();
    expect([...a.rejected, ...b.rejected]).toEqual([]);
    expect(b.view).toEqual(a.view);
    expect(Object.values(a.view.inventoryBatches).map((x) => x.locationId)).toEqual([null, null]);
  });
  it('ends up identical after a long, random, interleaved week', async () => {
    let seed = 42;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const pick = <T>(list: T[]): T | undefined => list[Math.floor(random() * list.length)];
    const today = todayIn('Asia/Colombo');
    const listId = id();
    await a.do('list.create', { _id: listId, name: 'Weekly' });
    for (let step = 0; step < 90; step++) {
      const phone = random() < 0.5 ? a : b;
      const product = pick(Object.values(phone.view.products));
      const batch = pick(Object.values(phone.view.inventoryBatches));
      const item = pick(Object.values(phone.view.shoppingListItems).filter((i) => !i.batchId));
      const roll = random();
      try {
        if (roll < 0.25 || !product || !batch) await phone.do('inventory.add', milk({ quantity: 1 + Math.floor(random() * 5), price: Math.floor(random() * 90000), expiry: addDays(today, Math.floor(random() * 40)) }).payload);
        else if (roll < 0.5) await phone.do('stock.consume', { productId: product._id, quantity: 0.5 });
        else if (roll < 0.6) await phone.do('batch.discard', { batchId: batch._id, quantity: 0.5, reason: 'spoiled' });
        else if (roll < 0.65) await phone.do('product.update', { productId: product._id, changes: { notes: `n${step}` }, base: { notes: product.notes } });
        else if (roll < 0.7) await phone.do('product.delete', { productId: product._id });
        else if (roll < 0.85) await phone.do('item.add', { _id: id(), listId, name: `Item ${step}` });
        else if (item) await phone.do('item.setPurchased', { itemId: item._id, purchased: !item.purchased });
      } catch { /* not possible on this phone right now, as in the app */ }
      if (random() < 0.12) await phone.sync({ loseReply: random() < 0.3 });
    }
    await a.sync(); await b.sync(); await a.sync();
    expect(a.outbox).toHaveLength(0);
    expect(b.view).toEqual(a.view);
    // A phone that starts from nothing sees exactly the same household.
    const fresh = new Phone(a.who, a.householdId);
    await fresh.sync();
    expect(fresh.view).toEqual(a.view);
    // Stock always equals the sum of its history.
    for (const batch of Object.values(a.view.inventoryBatches)) {
      const history = Object.values(a.view.inventoryTransactions).filter((t) => t.batchId === batch._id);
      expect(Math.round(history.reduce((s, t) => s + t.delta, 0) * 1000) / 1000).toBe(batch.quantity);
      expect(batch.quantity).toBeGreaterThanOrEqual(0);
    }
  }, 60_000);
});
