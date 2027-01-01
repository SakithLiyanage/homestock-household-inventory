import { randomUUID } from 'node:crypto';
import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import { budgetStatus, spendingSummary, wasteSummary } from '@shared/analytics';
import { monthOf, rangeFor, todayIn } from '@shared/dates';
import { preferencesSchema, zDay, zId, type CommandName } from '@shared/schemas';
import type { Budget, CollectionName, Collections, ConsumptionRecord, Expense, Product, WasteRecord } from '@shared/types';
import { can } from '@shared/types';
import { lookupBarcode } from '../integrations/openFoodFacts';
import { imageStore, sniffImage } from '../integrations/storage';
import { authenticate, household, loadMembership, parse, upload } from '../middleware/index';
import { DeviceSession, MODELS, Notification } from '../models/index';
import { execute, operationSchema } from '../services/commandService';
import { catchUp, getPreferences, setPreferences } from '../services/notificationService';
import { pull } from '../services/syncService';
import { badRequest, forbidden, HttpError, notFound } from '../utils/errors';
import { logger } from '../utils/logger';
import { plain } from '../utils/plain';

const REJECTION_STATUS: Record<string, number> = { VALIDATION: 400, INVALID: 400, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, INSUFFICIENT_STOCK: 409 };

/** Exposes a command as a REST endpoint. Send `Idempotency-Key` to make retries safe. */
const command = (type: CommandName, payload: (req: Request) => unknown): RequestHandler => async (req, res) => {
  const op = parse(operationSchema, { opId: req.header('idempotency-key') ?? randomUUID(), type, payload: payload(req), createdAt: new Date().toISOString() });
  const result = await execute({ userId: req.auth.userId, ...req.member }, op);
  if (result.status === 'rejected') throw new HttpError(REJECTION_STATUS[result.code] ?? 400, result.code, result.message, result.details);
  res.json(result);
};
const withId = (key: string) => (req: Request) => ({ ...(req.body as object), [key]: req.params['id'] });
const body = (req: Request) => req.body;

async function list<C extends CollectionName>(req: Request, collection: C, where: object = {}, sort: Record<string, 1 | -1> = { createdAt: -1 }): Promise<Collections[C][]> {
  return plain(await MODELS[collection].find({ ...where, householdId: req.member.householdId, deleted: false }).sort(sort).limit(5000).lean());
}
async function one<C extends CollectionName>(req: Request, collection: C): Promise<Collections[C]> {
  const [doc] = await list(req, collection, { _id: parse(zId, req.params['id']) });
  if (!doc) throw notFound();
  return doc;
}
const range = (req: Request) => {
  const today = todayIn(req.member.timezone);
  const fallback = rangeFor('month', today);
  const r = parse(z.object({ from: zDay.default(fallback.from), to: zDay.default(fallback.to) }), req.query);
  if (r.from > r.to) throw badRequest('The start date is after the end date');
  return r;
};

const scoped = () => Router().use(authenticate, household);

export const productRoutes = scoped();
productRoutes.get('/', async (req, res) => { res.json({ products: await list(req, 'products', {}, { name: 1 }) }); });
productRoutes.get('/lookup/:barcode', async (req, res) => {
  const barcode = parse(z.string().regex(/^[A-Za-z0-9-]{4,48}$/, 'This barcode is not valid'), req.params['barcode']);
  const [own] = await list(req, 'products', { barcode });
  if (own) return void res.json({ source: 'household', product: own });
  if (!/^\d{8,14}$/.test(barcode)) return void res.json({ source: 'none' });
  try {
    const info = await lookupBarcode(barcode);
    res.json(info ? { source: 'openfoodfacts', info } : { source: 'none' });
  } catch {
    throw new HttpError(502, 'LOOKUP_FAILED', 'The product database is not reachable right now');
  }
});
productRoutes.get('/:id', async (req, res) => { res.json({ product: await one(req, 'products') }); });
productRoutes.patch('/:id', command('product.update', withId('productId')));
productRoutes.delete('/:id', command('product.delete', (r) => ({ productId: r.params['id'] })));

export const inventoryRoutes = scoped();
inventoryRoutes.get('/', async (req, res) => {
  const [products, batches] = await Promise.all([list(req, 'products', {}, { name: 1 }), list(req, 'inventoryBatches', { quantity: { $gt: 0 } })]);
  res.json({ inventory: products.map((product) => ({ product, batches: batches.filter((b) => b.productId === product._id) })) });
});
inventoryRoutes.post('/', command('inventory.add', body));
inventoryRoutes.get('/transactions', async (req, res) => {
  const { productId } = parse(z.object({ productId: zId.optional() }), req.query);
  res.json({ transactions: await list(req, 'inventoryTransactions', productId ? { productId } : {}, { at: -1 }) });
});
inventoryRoutes.post('/undo', command('stock.undo', body));
inventoryRoutes.post('/categories', command('category.create', body));
inventoryRoutes.patch('/categories/:id', command('category.rename', withId('categoryId')));
inventoryRoutes.delete('/categories/:id', command('category.delete', (r) => ({ categoryId: r.params['id'], moveTo: r.query['moveTo'] })));
inventoryRoutes.post('/locations', command('location.create', body));
inventoryRoutes.patch('/locations/:id', command('location.rename', withId('locationId')));
inventoryRoutes.delete('/locations/:id', command('location.delete', (r) => ({ locationId: r.params['id'], moveTo: r.query['moveTo'] })));

export const batchRoutes = scoped();
batchRoutes.get('/', async (req, res) => { res.json({ batches: await list(req, 'inventoryBatches') }); });
batchRoutes.get('/:id', async (req, res) => { res.json({ batch: await one(req, 'inventoryBatches') }); });
batchRoutes.patch('/:id', command('batch.update', withId('batchId')));
batchRoutes.delete('/:id', command('batch.delete', (r) => ({ batchId: r.params['id'] })));
batchRoutes.post('/:id/adjust', command('batch.adjust', withId('batchId')));
batchRoutes.post('/:id/discard', command('batch.discard', withId('batchId')));
batchRoutes.post('/:id/transfer', command('batch.transfer', withId('batchId')));

export const consumptionRoutes = scoped();
consumptionRoutes.get('/', async (req, res) => {
  const { from, to } = range(req);
  res.json({ records: await list(req, 'consumptionRecords', { day: { $gte: from, $lte: to } }, { day: -1 }) });
});
consumptionRoutes.post('/', command('stock.consume', body));

export const expenseRoutes = scoped();
expenseRoutes.get('/', async (req, res) => {
  const { from, to } = range(req);
  res.json({ expenses: await list(req, 'expenses', { date: { $gte: from, $lte: to } }, { date: -1 }) });
});
expenseRoutes.post('/', command('expense.create', body));
expenseRoutes.get('/:id', async (req, res) => { res.json({ expense: await one(req, 'expenses') }); });
expenseRoutes.patch('/:id', command('expense.update', withId('expenseId')));
expenseRoutes.post('/:id/stock', command('expense.stock', withId('expenseId')));
expenseRoutes.delete('/:id', command('expense.delete', (r) => ({ expenseId: r.params['id'] })));

export const shoppingRoutes = scoped();
shoppingRoutes.get('/', async (req, res) => {
  const [lists, items] = await Promise.all([list(req, 'shoppingLists'), list(req, 'shoppingListItems')]);
  res.json({ lists: lists.map((l) => ({ ...l, items: items.filter((i) => i.listId === l._id) })) });
});
shoppingRoutes.post('/', command('list.create', body));
shoppingRoutes.patch('/:id', command('list.rename', withId('listId')));
shoppingRoutes.delete('/:id', command('list.delete', (r) => ({ listId: r.params['id'] })));
shoppingRoutes.post('/:id/items', command('item.add', withId('listId')));
shoppingRoutes.post('/:id/checkout', command('list.checkout', withId('listId')));
shoppingRoutes.patch('/items/:id', command('item.update', (r) => ({ itemId: r.params['id'], changes: r.body })));
shoppingRoutes.put('/items/:id/purchased', command('item.setPurchased', withId('itemId')));
shoppingRoutes.delete('/items/:id', command('item.remove', (r) => ({ itemId: r.params['id'] })));

export const warrantyRoutes = scoped();
warrantyRoutes.get('/', async (req, res) => { res.json({ warranties: await list(req, 'warranties', {}, { endsOn: 1 }) }); });
warrantyRoutes.post('/', command('warranty.create', body));
warrantyRoutes.get('/:id', async (req, res) => { res.json({ warranty: await one(req, 'warranties') }); });
warrantyRoutes.patch('/:id', command('warranty.update', withId('warrantyId')));
warrantyRoutes.post('/:id/replacements', command('warranty.replace', withId('warrantyId')));
warrantyRoutes.delete('/:id', command('warranty.delete', (r) => ({ warrantyId: r.params['id'] })));

export const budgetRoutes = scoped();
budgetRoutes.get('/', async (req, res) => {
  const month = monthOf(todayIn(req.member.timezone));
  const [budgets, expenses] = await Promise.all([list(req, 'budgets', {}, { month: -1 }), list(req, 'expenses', { date: { $gte: `${month}-01`, $lte: `${month}-31` } })]);
  res.json({ budgets, current: budgetStatus(budgets as Budget[], expenses as Expense[], month) });
});
budgetRoutes.put('/', command('budget.set', body));

export const analyticsRoutes = scoped();
analyticsRoutes.get('/spending', async (req, res) => {
  const r = range(req);
  res.json({ range: r, summary: spendingSummary((await list(req, 'expenses', { date: { $gte: r.from, $lte: r.to } })) as Expense[], r) });
});
async function waste(req: Request) {
  const r = range(req);
  const [records, consumption, products] = await Promise.all([list(req, 'wasteRecords'), list(req, 'consumptionRecords', { day: { $gte: r.from, $lte: r.to } }), list(req, 'products')]);
  return { range: r, summary: wasteSummary(records as WasteRecord[], consumption as ConsumptionRecord[], products as Product[], r) };
}
analyticsRoutes.get('/waste', async (req, res) => { res.json(await waste(req)); });

export const wasteRoutes = scoped();
wasteRoutes.get('/', async (req, res) => {
  const { from, to } = range(req);
  res.json({ records: await list(req, 'wasteRecords', { day: { $gte: from, $lte: to } }, { day: -1 }) });
});

export const notificationRoutes = scoped();
notificationRoutes.get('/', async (req, res) => {
  const where = { userId: req.auth.userId, householdId: req.member.householdId };
  await catchUp(where.householdId).catch((error) => logger.error({ error }, 'expiry digest failed'));
  const [items, unread] = await Promise.all([Notification.find(where).sort({ createdAt: -1 }).limit(100).lean(), Notification.countDocuments({ ...where, read: false })]);
  res.json({ unread, notifications: items.map((n) => ({ _id: String(n._id), type: n.type, title: n.title, body: n.body, route: n.route, read: n.read, createdAt: n.createdAt.toISOString() })) });
});
notificationRoutes.post('/read', async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(zId).max(100).optional() }), req.body ?? {});
  await Notification.updateMany({ userId: req.auth.userId, householdId: req.member.householdId, ...(ids && { _id: { $in: ids } }) }, { $set: { read: true } });
  res.status(204).end();
});
notificationRoutes.get('/preferences', async (req, res) => { res.json({ preferences: await getPreferences(req.auth.userId, req.member.householdId) }); });
notificationRoutes.put('/preferences', async (req, res) => {
  await setPreferences(req.auth.userId, req.member.householdId, parse(preferencesSchema, req.body));
  res.status(204).end();
});
notificationRoutes.put('/push-token', async (req, res) => {
  const { token } = parse(z.object({ token: z.string().regex(/^Expo(nent)?PushToken\[.+\]$/).nullable() }), req.body);
  // A phone that changes hands must stop receiving the previous person's messages.
  if (token) await DeviceSession.updateMany({ pushToken: token }, { $set: { pushToken: null } });
  await DeviceSession.updateOne({ _id: req.auth.sessionId }, { $set: { pushToken: token } });
  res.status(204).end();
});

export const syncRoutes = scoped();
syncRoutes.get('/pull', async (req, res) => {
  const { cursor } = parse(z.object({ cursor: z.coerce.number().int().min(0).default(0) }), req.query);
  res.json(await pull(req.member.householdId, cursor));
});
/** Operations run in order; one being rejected does not stop the ones after it. */
syncRoutes.post('/push', async (req, res) => {
  const { operations } = parse(z.object({ operations: z.array(operationSchema).min(1).max(50) }), req.body);
  const results = [];
  for (const op of operations) results.push(await execute({ userId: req.auth.userId, ...req.member }, op));
  res.json({ results });
});

export const fileRoutes = Router();
fileRoutes.use(authenticate);
fileRoutes.post('/', household, upload, async (req, res) => {
  if (!can(req.member.role, 'inventory')) throw forbidden();
  if (!req.file) throw badRequest('Choose an image');
  const type = sniffImage(req.file.buffer);
  if (!type) throw badRequest('Only JPEG, PNG and WebP images are supported');
  res.status(201).json({ url: await imageStore.save(req.member.householdId, req.file.buffer, type) });
});
fileRoutes.get('/:householdId/:name', async (req, res) => {
  const { householdId } = await loadMembership(req.auth.userId, req.params.householdId);
  const data = await imageStore.read(householdId, req.params.name);
  if (!data) throw notFound('This image no longer exists');
  const type = sniffImage(data);
  res.set({ 'Content-Type': type === 'jpg' ? 'image/jpeg' : `image/${type}`, 'Cache-Control': 'private, max-age=31536000, immutable' }).send(data);
});
