import { netItemTotals } from './analytics';
import { diffDays, effectiveDay } from './dates';
import { allocateFefo, notInStock, type Allocation } from './inventory';
import { addQty, lineTotal, proportionalValue, subQty } from './numbers';
import { WARRANTY_ORDER, type CommandInput, type CommandName, type CommandPayload } from './schemas';
import type {
  Activity, ActivityType, Base, Batch, CollectionName, Collections, Expense, ExpenseItem, Permission, Product, TransactionType, Warranty,
} from './types';

/**
 * Every change to household data is a command, implemented once here and run twice:
 * optimistically on the phone (against local data) and authoritatively on the
 * server (inside a MongoDB transaction). `Tx` hides the difference.
 */
export type NewDoc<C extends CollectionName> = Omit<Collections[C], keyof Base> & { _id: string };
export interface Tx {
  /** Household-scoped; deleted records are never returned. */
  get<C extends CollectionName>(collection: C, id: string): Promise<Collections[C] | null>;
  find<C extends CollectionName>(collection: C, where: Partial<Collections[C]>): Promise<Collections[C][]>;
  insert<C extends CollectionName>(collection: C, doc: NewDoc<C>): Promise<Collections[C]>;
  update<C extends CollectionName>(collection: C, id: string, changes: Partial<Collections[C]>): Promise<void>;
  remove(collection: CollectionName, id: string): Promise<void>;
  /** True when this household had the record and deleted it. */
  wasDeleted(collection: CollectionName, id: string): Promise<boolean>;
  newId(): string;
}

export interface CommandContext {
  opId: string;
  householdId: string;
  userId: string;
  /** When the user did it (may be earlier than now if they were offline). */
  at: string;
  /** Calendar day of `at` in the household timezone. */
  day: string;
}

export type CommandErrorCode = 'NOT_FOUND' | 'INSUFFICIENT_STOCK' | 'CONFLICT' | 'INVALID';
export class CommandError extends Error {
  readonly code: CommandErrorCode;
  readonly details?: Record<string, unknown>;
  constructor(code: CommandErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'CommandError';
    this.code = code;
    this.details = details;
  }
}

type Handler<N extends CommandName> = (tx: Tx, payload: CommandPayload<N>, ctx: CommandContext) => Promise<void>;

async function need<C extends CollectionName>(tx: Tx, collection: C, id: string, label: string): Promise<Collections[C]> {
  const doc = await tx.get(collection, id);
  if (!doc) throw new CommandError('NOT_FOUND', `This ${label} no longer exists`);
  return doc;
}

/** References must point inside the same household; `get` is household-scoped, so a foreign id is simply not found. */
async function checkRef(tx: Tx, collection: 'products', id: string | null | undefined, label: string) {
  if (id) await need(tx, collection, id, label);
}

/**
 * The category or place to store. One that was deleted in the meantime becomes "none": someone who was offline
 * must not lose the product they added because of it.
 */
async function liveRef(tx: Tx, collection: 'categories' | 'storageLocations', id: string | null | undefined): Promise<string | null> {
  if (!id || (await tx.get(collection, id))) return id ?? null;
  if (await tx.wasDeleted(collection, id)) return null;
  throw new CommandError('NOT_FOUND', collection === 'categories' ? 'This category no longer exists' : 'This location no longer exists');
}
async function liveCategories<T extends { categoryId: string | null }>(tx: Tx, items: readonly T[]): Promise<T[]> {
  const result: T[] = [];
  // One after the other: a MongoDB transaction cannot run queries side by side.
  for (const i of items) result.push({ ...i, categoryId: await liveRef(tx, 'categories', i.categoryId) });
  return result;
}

/** Where the things of a deleted category or place go: to another one, or to none. */
async function moveTarget(tx: Tx, collection: 'categories' | 'storageLocations', from: string, to: string | null): Promise<string | null> {
  if (to === from) throw new CommandError('INVALID', 'Choose a different one to move things to');
  return liveRef(tx, collection, to);
}

async function checkNewName(tx: Tx, collection: 'categories' | 'storageLocations', name: string, self?: string) {
  if (!(await tx.find(collection, {})).some((c) => c._id !== self && c.name.toLowerCase() === name.toLowerCase())) return;
  throw new CommandError('INVALID', collection === 'categories' ? 'This category already exists' : 'This location already exists');
}

async function log(tx: Tx, ctx: CommandContext, type: ActivityType, entityId: string | null, params: Activity['params']) {
  await tx.insert('auditLogs', { _id: tx.newId(), type, entityId, params, userId: ctx.userId, at: ctx.at });
}

async function record(tx: Tx, ctx: CommandContext, batch: Batch, type: TransactionType, delta: number, after: number, note = '') {
  await tx.insert('inventoryTransactions', {
    _id: tx.newId(), opId: ctx.opId, productId: batch.productId, batchId: batch._id, type, delta, quantityAfter: after,
    day: ctx.day, at: ctx.at, userId: ctx.userId, note, reversed: false,
  });
}

const stable = (_: string, v: unknown): unknown =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
    : v;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null, stable) === JSON.stringify(b ?? null, stable);

/** Field-level merge: only fails when the *same* field was changed to something else in the meantime. */
export function mergePatch<T extends object>(current: T, changes: Partial<T>, base: Partial<T>): Partial<T> {
  const clashes = (Object.keys(changes) as (keyof T)[]).filter(
    (k) => !same(current[k], base[k]) && !same(current[k], changes[k]),
  );
  if (clashes.length) {
    throw new CommandError('CONFLICT', 'Someone else changed this at the same time', {
      fields: clashes.map((k) => ({ field: String(k), mine: changes[k] ?? null, theirs: current[k] ?? null })),
    });
  }
  return changes;
}

export function buildExpenseItems(items: readonly Omit<ExpenseItem, 'total'>[]): ExpenseItem[] {
  return items.map((i) => {
    if (i.discount > lineTotal(i.unitPrice, i.quantity)) {
      throw new CommandError('INVALID', `The discount on ${i.name} is more than its price`);
    }
    return { ...i, total: lineTotal(i.unitPrice, i.quantity, i.discount) };
  });
}

export function expenseTotal(items: readonly Pick<ExpenseItem, 'total'>[], discount: number): number {
  const sum = items.reduce((s, i) => s + i.total, 0);
  if (discount > sum) throw new CommandError('INVALID', 'The discount is more than the total');
  return sum - discount;
}

async function insertBatch(tx: Tx, ctx: CommandContext, b: Omit<NewDoc<'inventoryBatches'>, 'initialQuantity'>) {
  const batch = await tx.insert('inventoryBatches', { ...b, initialQuantity: b.quantity });
  await record(tx, ctx, batch, 'add', b.quantity, b.quantity);
  return batch;
}

async function takeFrom(tx: Tx, batch: Batch, quantity: number): Promise<number> {
  if (batch.quantity < quantity) {
    throw new CommandError('INSUFFICIENT_STOCK', `Only ${batch.quantity} left`, { available: batch.quantity });
  }
  const after = subQty(batch.quantity, quantity);
  await tx.update('inventoryBatches', batch._id, { quantity: after });
  return after;
}

/** The price printed or paid covers the whole line, so it stays one amount rather than a rounded unit price. */
const wholeLine = (id: string, product: Product, price: number): ExpenseItem => ({
  _id: id, name: product.name, productId: product._id, categoryId: product.categoryId, quantity: 1, unitPrice: price, discount: 0, total: price,
});

const handlers: { [N in CommandName]: Handler<N> } = {
  async 'inventory.add'(tx, p, ctx) {
    let product: Product | null = await tx.get('products', p.productId);
    if (!product && p.product) {
      // Two people scanning the same new barcode must not create two products.
      const twin = p.product.barcode ? (await tx.find('products', { barcode: p.product.barcode }))[0] : undefined;
      if (twin && twin.unit === p.product.unit) product = twin;
      else {
        product = await tx.insert('products', {
          ...p.product, categoryId: await liveRef(tx, 'categories', p.product.categoryId), defaultLocationId: await liveRef(tx, 'storageLocations', p.product.defaultLocationId),
        });
      }
    }
    if (!product) throw new CommandError('NOT_FOUND', 'This product no longer exists');
    const locationId = await liveRef(tx, 'storageLocations', p.batch.locationId);
    const price = p.batch.purchasePrice;
    await insertBatch(tx, ctx, { ...p.batch, locationId, productId: product._id, expenseId: p.expense?._id ?? null });
    if (p.expense && price) {
      await tx.insert('expenses', {
        _id: p.expense._id, store: p.expense.store, date: p.batch.purchaseDate ?? ctx.day, discount: 0, total: price,
        paymentMethod: p.expense.paymentMethod, receiptUrl: null, notes: '', createdBy: ctx.userId,
        items: [wholeLine(p.expense.itemId, product, price)],
      });
    }
    await log(tx, ctx, 'product.added', product._id, { name: product.name, quantity: p.batch.quantity, unit: product.unit });
  },

  async 'product.update'(tx, p, ctx) {
    const product = await need(tx, 'products', p.productId, 'product');
    const changes = { ...mergePatch<Partial<Product>>(product, p.changes, p.base) };
    if (changes.categoryId) changes.categoryId = await liveRef(tx, 'categories', changes.categoryId);
    if (changes.defaultLocationId) changes.defaultLocationId = await liveRef(tx, 'storageLocations', changes.defaultLocationId);
    if (changes.barcode) {
      const twin = (await tx.find('products', { barcode: changes.barcode })).find((x) => x._id !== product._id);
      if (twin) throw new CommandError('INVALID', `${twin.name} already uses this barcode`);
    }
    await tx.update('products', product._id, changes);
    await log(tx, ctx, 'product.updated', product._id, { name: changes.name ?? product.name });
  },

  async 'product.delete'(tx, p, ctx) {
    const product = await need(tx, 'products', p.productId, 'product');
    for (const b of await tx.find('inventoryBatches', { productId: product._id })) await tx.remove('inventoryBatches', b._id);
    // The warranty outlives the product: a bulb that is used up on paper may still be replaced.
    for (const w of await tx.find('warranties', { productId: product._id })) await tx.update('warranties', w._id, { productId: null });
    await tx.remove('products', product._id);
    await log(tx, ctx, 'product.deleted', null, { name: product.name });
  },

  async 'batch.update'(tx, p, ctx) {
    const batch = await need(tx, 'inventoryBatches', p.batchId, 'batch');
    const changes = mergePatch<Partial<Batch>>(batch, p.changes, p.base);
    const next = { ...batch, ...changes };
    if (next.expiry && next.manufactureDate && effectiveDay(next.manufactureDate) > effectiveDay(next.expiry)) {
      throw new CommandError('INVALID', 'Expiry date is before the manufacturing date');
    }
    await tx.update('inventoryBatches', batch._id, changes);
    const product = await tx.get('products', batch.productId);
    await log(tx, ctx, 'product.updated', batch.productId, { name: product?.name ?? '' });
  },

  async 'batch.adjust'(tx, p, ctx) {
    const batch = await need(tx, 'inventoryBatches', p.batchId, 'batch');
    const after = addQty(batch.quantity, p.delta);
    if (after < 0) throw new CommandError('INSUFFICIENT_STOCK', `Only ${batch.quantity} left`, { available: batch.quantity });
    await tx.update('inventoryBatches', batch._id, { quantity: after });
    await record(tx, ctx, batch, 'adjust', p.delta, after, p.note);
    const product = await tx.get('products', batch.productId);
    await log(tx, ctx, 'stock.adjusted', batch.productId, { name: product?.name ?? '', quantity: p.delta, unit: product?.unit ?? '' });
  },

  async 'batch.discard'(tx, p, ctx) {
    const batch = await need(tx, 'inventoryBatches', p.batchId, 'batch');
    const after = await takeFrom(tx, batch, p.quantity);
    await record(tx, ctx, batch, 'discard', -p.quantity, after, p.reason);
    await tx.insert('wasteRecords', {
      _id: tx.newId(), opId: ctx.opId, productId: batch.productId, batchId: batch._id, quantity: p.quantity, reason: p.reason,
      value: proportionalValue(batch.purchasePrice, batch.initialQuantity, p.quantity), valueKnown: batch.purchasePrice != null,
      day: ctx.day, userId: ctx.userId,
    });
    const product = await tx.get('products', batch.productId);
    await log(tx, ctx, 'stock.discarded', batch.productId, { name: product?.name ?? '', quantity: p.quantity, unit: product?.unit ?? '' });
  },

  async 'batch.transfer'(tx, p, ctx) {
    const batch = await need(tx, 'inventoryBatches', p.batchId, 'batch');
    const target = await need(tx, 'storageLocations', p.locationId, 'location');
    if (batch.locationId === target._id) throw new CommandError('INVALID', `Already in ${target.name}`);
    if (p.quantity === batch.quantity) {
      await tx.update('inventoryBatches', batch._id, { locationId: target._id });
      await record(tx, ctx, batch, 'transfer', 0, batch.quantity, target.name);
    } else {
      // Moving part of a batch splits it; both halves keep the expiry date and their share of the price.
      const after = await takeFrom(tx, batch, p.quantity);
      const share = batch.purchasePrice == null ? null : proportionalValue(batch.purchasePrice, batch.initialQuantity, p.quantity);
      await tx.update('inventoryBatches', batch._id, {
        initialQuantity: subQty(batch.initialQuantity, p.quantity),
        purchasePrice: share == null ? null : (batch.purchasePrice ?? 0) - share,
      });
      await record(tx, ctx, batch, 'transfer', -p.quantity, after, target.name);
      const moved = await tx.insert('inventoryBatches', {
        _id: p.newBatchId, productId: batch.productId, quantity: p.quantity, initialQuantity: p.quantity, expiry: batch.expiry,
        manufactureDate: batch.manufactureDate, purchaseDate: batch.purchaseDate, purchasePrice: share, locationId: target._id,
        batchNumber: batch.batchNumber, notes: batch.notes, expenseId: batch.expenseId,
      });
      await record(tx, ctx, moved, 'transfer', p.quantity, p.quantity, target.name);
    }
    const product = await tx.get('products', batch.productId);
    await log(tx, ctx, 'stock.moved', batch.productId, { name: product?.name ?? '', location: target.name });
  },

  async 'batch.delete'(tx, p, ctx) {
    const batch = await need(tx, 'inventoryBatches', p.batchId, 'batch');
    const product = await tx.get('products', batch.productId);
    await tx.remove('inventoryBatches', batch._id);
    await log(tx, ctx, 'stock.adjusted', batch.productId, { name: product?.name ?? '', quantity: -batch.quantity, unit: product?.unit ?? '' });
  },

  async 'stock.consume'(tx, p, ctx) {
    const product = await need(tx, 'products', p.productId, 'product');
    const batches = await tx.find('inventoryBatches', { productId: product._id });
    let plan: Allocation[] | null;
    if (p.batchId) plan = [{ batchId: p.batchId, quantity: p.quantity }];
    // Use what is still in date first; only reach for expired stock when more than that is asked for.
    else plan = allocateFefo(batches, p.quantity, ctx.day) ?? allocateFefo(batches, p.quantity);
    if (!plan) {
      const available = batches.reduce((s, b) => addQty(s, b.quantity), 0);
      throw new CommandError('INSUFFICIENT_STOCK', `Only ${available} ${product.unit} of ${product.name} left`, { available });
    }
    for (const part of plan) {
      const batch = batches.find((b) => b._id === part.batchId);
      if (!batch) throw new CommandError('NOT_FOUND', 'This batch no longer exists');
      const after = await takeFrom(tx, batch, part.quantity);
      await record(tx, ctx, batch, 'consume', -part.quantity, after);
      await tx.insert('consumptionRecords', {
        _id: tx.newId(), opId: ctx.opId, productId: product._id, batchId: batch._id, quantity: part.quantity,
        value: proportionalValue(batch.purchasePrice, batch.initialQuantity, part.quantity),
        beforeExpiry: batch.expiry ? diffDays(ctx.day, effectiveDay(batch.expiry)) >= 0 : null, day: ctx.day, userId: ctx.userId,
      });
    }
    await log(tx, ctx, 'stock.consumed', product._id, { name: product.name, quantity: p.quantity, unit: product.unit });
  },

  async 'stock.undo'(tx, p, ctx) {
    const entries = (await tx.find('inventoryTransactions', { opId: p.targetOpId, reversed: false }))
      .filter((t) => t.type === 'consume' || t.type === 'discard');
    const first = entries[0];
    if (!first) throw new CommandError('NOT_FOUND', 'This can no longer be undone');
    for (const t of entries) {
      const batch = await need(tx, 'inventoryBatches', t.batchId, 'batch');
      const after = subQty(batch.quantity, t.delta);
      await tx.update('inventoryBatches', batch._id, { quantity: after });
      await tx.update('inventoryTransactions', t._id, { reversed: true });
      await record(tx, ctx, batch, 'adjust', -t.delta, after, 'undo');
    }
    for (const c of await tx.find('consumptionRecords', { opId: p.targetOpId })) await tx.remove('consumptionRecords', c._id);
    for (const w of await tx.find('wasteRecords', { opId: p.targetOpId })) await tx.remove('wasteRecords', w._id);
    const product = await tx.get('products', first.productId);
    await log(tx, ctx, 'stock.undone', product?._id ?? null, { name: product?.name ?? '' });
  },

  async 'expense.create'(tx, p, ctx) {
    const items = buildExpenseItems(await liveCategories(tx, p.items));
    const total = expenseTotal(items, p.discount);
    if (total !== p.total) throw new CommandError('INVALID', 'The total does not match the items', { expected: total });
    await tx.insert('expenses', { ...p, items, total, createdBy: ctx.userId });
    await log(tx, ctx, 'expense.added', p._id, { store: p.store, amount: total });
  },

  async 'expense.update'(tx, p, ctx) {
    const expense = await need(tx, 'expenses', p.expenseId, 'expense');
    // Line totals are derived, so they are left out when looking for clashes.
    const bare = (items: readonly object[]) => items.map((i) => ({ ...i, total: undefined }));
    const { items: newItems, ...rest } = p.changes;
    const { items: baseItems, ...restBase } = p.base;
    mergePatch<Record<string, unknown>>(
      { ...expense, items: bare(expense.items) },
      { ...rest, ...(newItems && { items: bare(newItems) }) },
      { ...restBase, ...(baseItems && { items: bare(baseItems) }) },
    );
    const items = newItems ? buildExpenseItems(await liveCategories(tx, newItems)) : expense.items;
    const total = expenseTotal(items, rest.discount ?? expense.discount);
    const changes: Partial<Expense> = { ...rest, items, total };
    await tx.update('expenses', expense._id, changes);
    await log(tx, ctx, 'expense.updated', expense._id, { store: rest.store ?? expense.store, amount: total });
  },

  async 'expense.delete'(tx, p, ctx) {
    const expense = await need(tx, 'expenses', p.expenseId, 'expense');
    await tx.remove('expenses', expense._id);
    await log(tx, ctx, 'expense.deleted', null, { store: expense.store, amount: expense.total });
  },

  /** Puts what is on a bill into stock. The bill itself was already counted, so no money is added here. */
  async 'expense.stock'(tx, p, ctx) {
    const expense = await need(tx, 'expenses', p.expenseId, 'expense');
    const open = notInStock(expense, await tx.find('inventoryBatches', { expenseId: expense._id }));
    const paid = netItemTotals(expense);
    const linked = new Map<string, string>();
    for (const entry of p.items) {
      const line = expense.items.find((i) => i._id === entry.itemId);
      if (!line) throw new CommandError('NOT_FOUND', 'This item no longer exists');
      // Two people putting away the same bill, or one line sent twice, must not double the stock.
      if (!open.includes(line) || linked.has(line._id)) throw new CommandError('CONFLICT', `${line.name} was already added to your inventory`);
      const locationId = await liveRef(tx, 'storageLocations', entry.locationId);
      const product = (await tx.get('products', entry.productId)) ?? (await tx.insert('products', {
        _id: entry.productId, name: line.name, brand: '', barcode: null, categoryId: await liveRef(tx, 'categories', line.categoryId), unit: entry.unit,
        defaultLocationId: locationId, lowStockThreshold: null, imageUrl: null, notes: '',
      }));
      await insertBatch(tx, ctx, {
        _id: entry.batchId, productId: product._id, quantity: entry.quantity, expiry: entry.expiry, manufactureDate: null, purchaseDate: expense.date,
        purchasePrice: paid[expense.items.indexOf(line)] ?? null, locationId, batchNumber: '', notes: '', expenseId: expense._id,
      });
      linked.set(line._id, product._id);
    }
    await tx.update('expenses', expense._id, { items: expense.items.map((i) => ({ ...i, productId: linked.get(i._id) ?? i.productId })) });
    await log(tx, ctx, 'list.checkout', expense._id, { name: expense.store, count: p.items.length });
  },

  async 'budget.set'(tx, p, ctx) {
    const existing = (await tx.find('budgets', { month: p.month }))[0];
    if (existing) await tx.update('budgets', existing._id, { amount: p.amount });
    else await tx.insert('budgets', p);
    await log(tx, ctx, 'budget.set', null, { amount: p.amount, month: p.month });
  },

  async 'list.create'(tx, p, ctx) {
    await tx.insert('shoppingLists', { ...p, createdBy: ctx.userId });
    await log(tx, ctx, 'list.created', p._id, { name: p.name });
  },

  async 'list.rename'(tx, p) {
    await need(tx, 'shoppingLists', p.listId, 'list');
    await tx.update('shoppingLists', p.listId, { name: p.name });
  },

  async 'list.delete'(tx, p, ctx) {
    const list = await need(tx, 'shoppingLists', p.listId, 'list');
    for (const i of await tx.find('shoppingListItems', { listId: list._id })) await tx.remove('shoppingListItems', i._id);
    await tx.remove('shoppingLists', list._id);
    await log(tx, ctx, 'list.deleted', null, { name: list.name });
  },

  async 'item.add'(tx, p, ctx) {
    const list = await need(tx, 'shoppingLists', p.listId, 'list');
    await checkRef(tx, 'products', p.productId, 'product');
    await tx.insert('shoppingListItems', { ...p, categoryId: await liveRef(tx, 'categories', p.categoryId), purchased: false, purchasedBy: null, batchId: null });
    await log(tx, ctx, 'list.updated', list._id, { name: list.name, item: p.name });
  },

  async 'item.update'(tx, p) {
    await need(tx, 'shoppingListItems', p.itemId, 'item');
    await checkRef(tx, 'products', p.changes.productId, 'product');
    const { categoryId } = p.changes;
    await tx.update('shoppingListItems', p.itemId, categoryId ? { ...p.changes, categoryId: await liveRef(tx, 'categories', categoryId) } : p.changes);
  },

  async 'item.setPurchased'(tx, p, ctx) {
    const item = await need(tx, 'shoppingListItems', p.itemId, 'item');
    if (item.batchId) throw new CommandError('INVALID', 'This item is already in your inventory');
    await tx.update('shoppingListItems', item._id, { purchased: p.purchased, purchasedBy: p.purchased ? ctx.userId : null });
  },

  async 'item.remove'(tx, p) {
    await need(tx, 'shoppingListItems', p.itemId, 'item');
    await tx.remove('shoppingListItems', p.itemId);
  },

  async 'list.checkout'(tx, p, ctx) {
    const list = await need(tx, 'shoppingLists', p.listId, 'list');
    const lines: ExpenseItem[] = [];
    for (const entry of p.items) {
      const item = await need(tx, 'shoppingListItems', entry.itemId, 'item');
      if (item.listId !== list._id) throw new CommandError('INVALID', 'This item belongs to another list');
      // Two people checking out the same trip: the second must not double the stock.
      if (item.batchId) throw new CommandError('CONFLICT', `${item.name} was already added to your inventory`);
      const locationId = await liveRef(tx, 'storageLocations', entry.locationId);
      const product =
        (item.productId ? await tx.get('products', item.productId) : null) ??
        (await tx.get('products', entry.productId)) ??
        (await tx.insert('products', {
          _id: entry.productId, name: item.name, brand: '', barcode: null, categoryId: item.categoryId, unit: item.unit,
          defaultLocationId: locationId, lowStockThreshold: null, imageUrl: null, notes: '',
        }));
      await insertBatch(tx, ctx, {
        _id: entry.batchId, productId: product._id, quantity: entry.quantity, expiry: entry.expiry, manufactureDate: null,
        purchaseDate: p.date, purchasePrice: entry.price, locationId, batchNumber: '', notes: '', expenseId: p.expenseId,
      });
      await tx.update('shoppingListItems', item._id, {
        purchased: true, purchasedBy: item.purchasedBy ?? ctx.userId, batchId: entry.batchId, productId: product._id,
      });
      if (entry.price) lines.push(wholeLine(entry.expenseItemId, product, entry.price));
    }
    if (p.expenseId) {
      if (!lines.length) throw new CommandError('INVALID', 'Enter at least one price to record an expense');
      const total = expenseTotal(lines, 0);
      if (total !== p.total) throw new CommandError('INVALID', 'The total does not match the items', { expected: total });
      await tx.insert('expenses', {
        _id: p.expenseId, store: p.store, date: p.date, items: lines, discount: 0, total, paymentMethod: p.paymentMethod,
        receiptUrl: null, notes: list.name, createdBy: ctx.userId,
      });
    }
    await log(tx, ctx, 'list.checkout', list._id, { name: list.name, count: p.items.length });
  },

  async 'warranty.create'(tx, p, ctx) {
    await checkRef(tx, 'products', p.productId, 'product');
    await tx.insert('warranties', { ...p, replacedOn: [], createdBy: ctx.userId });
    await log(tx, ctx, 'warranty.added', p._id, { name: p.name });
  },

  async 'warranty.update'(tx, p, ctx) {
    const warranty = await need(tx, 'warranties', p.warrantyId, 'warranty');
    const changes = mergePatch<Partial<Warranty>>(warranty, p.changes, p.base);
    await checkRef(tx, 'products', p.changes.productId, 'product');
    const next = { ...warranty, ...changes };
    if (next.endsOn < next.boughtOn) throw new CommandError('INVALID', WARRANTY_ORDER);
    await tx.update('warranties', warranty._id, changes);
    await log(tx, ctx, 'warranty.updated', warranty._id, { name: next.name });
  },

  async 'warranty.replace'(tx, p, ctx) {
    const warranty = await need(tx, 'warranties', p.warrantyId, 'warranty');
    if (p.day < warranty.boughtOn || p.endsOn < warranty.boughtOn) throw new CommandError('INVALID', 'The replacement cannot be before the day you bought it');
    await tx.update('warranties', warranty._id, { replacedOn: [...new Set([...warranty.replacedOn, p.day])].sort(), endsOn: p.endsOn });
    await log(tx, ctx, 'warranty.replaced', warranty._id, { name: warranty.name });
  },

  async 'warranty.delete'(tx, p, ctx) {
    const warranty = await need(tx, 'warranties', p.warrantyId, 'warranty');
    await tx.remove('warranties', warranty._id);
    await log(tx, ctx, 'warranty.deleted', null, { name: warranty.name });
  },

  async 'category.create'(tx, p) {
    await checkNewName(tx, 'categories', p.name);
    await tx.insert('categories', { ...p, icon: 'package', key: null });
  },

  /** A built-in category keeps its key, so new products are still sorted into it. */
  async 'category.rename'(tx, p) {
    await need(tx, 'categories', p.categoryId, 'category');
    await checkNewName(tx, 'categories', p.name, p.categoryId);
    await tx.update('categories', p.categoryId, { name: p.name });
  },

  async 'category.delete'(tx, p, ctx) {
    const category = await need(tx, 'categories', p.categoryId, 'category');
    const categoryId = await moveTarget(tx, 'categories', category._id, p.moveTo);
    for (const x of await tx.find('products', { categoryId: category._id })) await tx.update('products', x._id, { categoryId });
    for (const x of await tx.find('shoppingListItems', { categoryId: category._id })) await tx.update('shoppingListItems', x._id, { categoryId });
    for (const e of await tx.find('expenses', {})) {
      if (!e.items.some((i) => i.categoryId === category._id)) continue;
      await tx.update('expenses', e._id, { items: e.items.map((i) => (i.categoryId === category._id ? { ...i, categoryId } : i)) });
    }
    await tx.remove('categories', category._id);
    await log(tx, ctx, 'category.deleted', null, { name: category.name });
  },

  async 'location.create'(tx, p) {
    await checkNewName(tx, 'storageLocations', p.name);
    await tx.insert('storageLocations', { ...p, icon: 'package', key: null });
  },

  async 'location.rename'(tx, p) {
    await need(tx, 'storageLocations', p.locationId, 'location');
    await checkNewName(tx, 'storageLocations', p.name, p.locationId);
    await tx.update('storageLocations', p.locationId, { name: p.name });
  },

  async 'location.delete'(tx, p, ctx) {
    const location = await need(tx, 'storageLocations', p.locationId, 'location');
    const locationId = await moveTarget(tx, 'storageLocations', location._id, p.moveTo);
    for (const x of await tx.find('products', { defaultLocationId: location._id })) await tx.update('products', x._id, { defaultLocationId: locationId });
    for (const x of await tx.find('inventoryBatches', { locationId: location._id })) await tx.update('inventoryBatches', x._id, { locationId });
    await tx.remove('storageLocations', location._id);
    await log(tx, ctx, 'location.deleted', null, { name: location.name });
  },

  async 'household.update'(tx, p, ctx) {
    const household = await need(tx, 'households', ctx.householdId, 'household');
    const changes = mergePatch<Partial<Collections['households']>>(household, p.changes, p.base);
    await tx.update('households', household._id, changes);
    await log(tx, ctx, 'household.updated', null, { name: p.changes.name ?? household.name });
  },
};

export const COMMAND_PERMISSION: Record<CommandName, Permission> = {
  'inventory.add': 'inventory', 'product.update': 'inventory', 'product.delete': 'inventory', 'batch.update': 'inventory',
  'batch.adjust': 'inventory', 'batch.discard': 'inventory', 'batch.transfer': 'inventory', 'batch.delete': 'inventory',
  'stock.consume': 'inventory', 'stock.undo': 'inventory', 'category.create': 'inventory', 'location.create': 'inventory',
  'category.rename': 'inventory', 'category.delete': 'inventory', 'location.rename': 'inventory', 'location.delete': 'inventory', 'expense.stock': 'inventory',
  'expense.create': 'expenses', 'expense.update': 'expenses', 'expense.delete': 'expenses', 'budget.set': 'budget',
  'list.create': 'shopping', 'list.rename': 'shopping', 'list.delete': 'shopping', 'item.add': 'shopping', 'item.update': 'shopping',
  'item.setPurchased': 'shopping', 'item.remove': 'shopping', 'list.checkout': 'shopping', 'household.update': 'household',
  'warranty.create': 'inventory', 'warranty.update': 'inventory', 'warranty.replace': 'inventory', 'warranty.delete': 'inventory',
};

export function runCommand<N extends CommandName>(name: N, tx: Tx, payload: CommandPayload<N>, ctx: CommandContext): Promise<void> {
  return (handlers[name] as Handler<N>)(tx, payload, ctx);
}

/** A command as stored in the phone's outbox and sent to the server. */
export interface Operation<N extends CommandName = CommandName> {
  opId: string;
  type: N;
  payload: CommandInput<N>;
  createdAt: string;
}

export type OperationResult =
  | { opId: string; status: 'applied' | 'duplicate' }
  | { opId: string; status: 'rejected'; code: string; message: string; details?: Record<string, unknown> };
