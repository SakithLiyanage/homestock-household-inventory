import mongoose, { Schema, type Model, type SchemaDefinition } from 'mongoose';
import { PAYMENT_METHODS, UNITS, WASTE_REASONS, type CollectionName } from '@shared/types';

mongoose.set('strictQuery', 'throw');

const Id = Schema.Types.ObjectId;
const ref = (model: string, required = false) => ({ type: Id, ref: model, required, default: required ? undefined : null });
const text = { type: String, default: '' };
const flexibleDate = { type: new Schema({ value: { type: String, required: true }, precision: { type: String, enum: ['day', 'month'], required: true } }, { _id: false }), default: null };
const int = { type: Number, required: true, validate: Number.isInteger };
const quantity = { type: Number, required: true, min: 0 };

/** Synced documents: household-scoped, versioned, soft-deleted, ordered by `seq`. */
function synced(name: string, collection: CollectionName, fields: SchemaDefinition, indexes: [Record<string, 1 | -1>, object?][] = []): Model<any> {
  const schema = new Schema(
    { ...fields, householdId: { type: Id, ref: 'Household', required: true }, seq: int, version: { ...int, default: 1 }, deleted: { type: Boolean, default: false } },
    { collection, timestamps: true, strict: 'throw' },
  );
  schema.index({ householdId: 1, seq: 1 });
  for (const [keys, options] of indexes) schema.index(keys, options);
  return mongoose.model(name, schema);
}

export const Household = synced('Household', 'households', {
  name: { type: String, required: true }, location: text, currency: { type: String, required: true }, timezone: { type: String, required: true },
  ownerId: ref('User', true),
  /** Change counter. Incremented first in every transaction, which serialises writes per household. */
  syncSeq: { ...int, default: 0 }, lastDigestDay: text,
});
export const HouseholdMember = synced('HouseholdMember', 'householdMembers', {
  userId: ref('User', true), name: { type: String, required: true }, role: { type: String, enum: ['owner', 'admin', 'member', 'viewer'], required: true },
}, [[{ householdId: 1, userId: 1 }, { unique: true }], [{ userId: 1, deleted: 1 }]]);

const named = { name: { type: String, required: true }, icon: { type: String, default: 'package' }, key: { type: String, default: null } };

export const MODELS: Record<CollectionName, Model<any>> = {
  households: Household,
  householdMembers: HouseholdMember,
  categories: synced('Category', 'categories', named),
  storageLocations: synced('StorageLocation', 'storageLocations', named),
  products: synced('Product', 'products', {
    name: { type: String, required: true }, brand: text, barcode: { type: String, default: null }, categoryId: ref('Category'),
    unit: { type: String, enum: UNITS, required: true }, defaultLocationId: ref('StorageLocation'), lowStockThreshold: { type: Number, default: null, min: 0 },
    imageUrl: { type: String, default: null }, notes: text,
  }, [[{ householdId: 1, barcode: 1 }, { unique: true, partialFilterExpression: { barcode: { $type: 'string' }, deleted: false } }]]),
  inventoryBatches: synced('InventoryBatch', 'inventoryBatches', {
    productId: ref('Product', true), quantity, initialQuantity: quantity, expiry: flexibleDate, manufactureDate: flexibleDate,
    purchaseDate: { type: String, default: null }, purchasePrice: { type: Number, default: null, min: 0 }, locationId: ref('StorageLocation'),
    batchNumber: text, notes: text, expenseId: ref('Expense'),
  }, [[{ householdId: 1, productId: 1 }], [{ householdId: 1, 'expiry.value': 1 }]]),
  inventoryTransactions: synced('InventoryTransaction', 'inventoryTransactions', {
    opId: { type: String, required: true }, productId: ref('Product', true), batchId: ref('InventoryBatch', true),
    type: { type: String, enum: ['add', 'consume', 'discard', 'adjust', 'transfer'], required: true }, delta: { type: Number, required: true },
    quantityAfter: quantity, day: { type: String, required: true }, at: { type: Date, required: true }, userId: ref('User', true), note: text, reversed: { type: Boolean, default: false },
  }, [[{ householdId: 1, opId: 1 }], [{ householdId: 1, productId: 1, at: -1 }]]),
  consumptionRecords: synced('ConsumptionRecord', 'consumptionRecords', {
    opId: { type: String, required: true }, productId: ref('Product', true), batchId: ref('InventoryBatch', true), quantity, value: int,
    beforeExpiry: { type: Boolean, default: null }, day: { type: String, required: true }, userId: ref('User', true),
  }, [[{ householdId: 1, day: 1 }], [{ householdId: 1, opId: 1 }]]),
  wasteRecords: synced('WasteRecord', 'wasteRecords', {
    opId: { type: String, required: true }, productId: ref('Product', true), batchId: ref('InventoryBatch', true), quantity, value: int,
    valueKnown: { type: Boolean, required: true }, reason: { type: String, enum: WASTE_REASONS, required: true }, day: { type: String, required: true }, userId: ref('User', true),
  }, [[{ householdId: 1, day: 1 }], [{ householdId: 1, opId: 1 }]]),
  expenses: synced('Expense', 'expenses', {
    store: text, date: { type: String, required: true },
    items: [new Schema({
      _id: { type: Id, required: true }, name: { type: String, required: true }, productId: ref('Product'), categoryId: ref('Category'),
      quantity, unitPrice: int, discount: int, total: int,
    })],
    discount: int, total: int, paymentMethod: { type: String, enum: PAYMENT_METHODS, required: true },
    receiptUrl: { type: String, default: null }, notes: text, createdBy: ref('User', true),
  }, [[{ householdId: 1, date: -1 }]]),
  budgets: synced('Budget', 'budgets', { month: { type: String, required: true }, amount: int }, [
    [{ householdId: 1, month: 1 }, { unique: true, partialFilterExpression: { deleted: false } }],
  ]),
  shoppingLists: synced('ShoppingList', 'shoppingLists', { name: { type: String, required: true }, createdBy: ref('User', true) }),
  shoppingListItems: synced('ShoppingListItem', 'shoppingListItems', {
    listId: ref('ShoppingList', true), name: { type: String, required: true }, productId: ref('Product'), categoryId: ref('Category'), quantity,
    unit: { type: String, enum: UNITS, required: true }, purchased: { type: Boolean, default: false }, purchasedBy: ref('User'), batchId: ref('InventoryBatch'),
  }, [[{ householdId: 1, listId: 1 }]]),
  warranties: synced('Warranty', 'warranties', {
    name: { type: String, required: true }, productId: ref('Product'), shop: text, boughtOn: { type: String, required: true }, endsOn: { type: String, required: true },
    price: { type: Number, default: null, min: 0 }, serial: text, billUrl: { type: String, default: null }, imageUrl: { type: String, default: null }, notes: text,
    replacedOn: [String], createdBy: ref('User', true),
  }, [[{ householdId: 1, endsOn: 1 }]]),
  auditLogs: synced('AuditLog', 'auditLogs', {
    type: { type: String, required: true }, userId: ref('User', true), at: { type: Date, required: true },
    params: { type: Schema.Types.Mixed, default: {} }, entityId: { type: Id, default: null },
  }, [[{ householdId: 1, at: -1 }]]),
};

// ---- Account-level collections; never synced to other members ----

export const User = mongoose.model('User', new Schema({
  name: { type: String, required: true }, email: { type: String, required: true, unique: true }, passwordHash: { type: String, required: true },
  reset: { type: new Schema({ codeHash: String, expiresAt: Date, attempts: { type: Number, default: 0 } }, { _id: false }), default: null },
}, { timestamps: true, collection: 'users' }));

const deviceSession = new Schema({
  userId: { type: Id, ref: 'User', required: true }, deviceName: text, pushToken: { type: String, default: null },
  tokenHash: { type: String, required: true, unique: true }, previousHash: { type: String, default: null, index: true }, rotatedAt: { type: Date, default: null },
  lastUsedAt: { type: Date, required: true }, expiresAt: { type: Date, required: true }, revokedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'deviceSessions' });
deviceSession.index({ userId: 1 });
deviceSession.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const DeviceSession = mongoose.model('DeviceSession', deviceSession);

const invitation = new Schema({
  householdId: { type: Id, ref: 'Household', required: true, index: true }, codeHash: { type: String, required: true, unique: true },
  role: { type: String, enum: ['admin', 'member', 'viewer'], required: true }, createdBy: { type: Id, ref: 'User', required: true },
  expiresAt: { type: Date, required: true }, usedBy: { type: Id, ref: 'User', default: null },
}, { timestamps: true, collection: 'invitations' });
invitation.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const Invitation = mongoose.model('Invitation', invitation);

const notification = new Schema({
  userId: { type: Id, ref: 'User', required: true }, householdId: { type: Id, ref: 'Household', required: true },
  type: { type: String, enum: ['expiry', 'lowStock', 'budget', 'family'], required: true }, title: { type: String, required: true }, body: text,
  route: { type: String, default: null }, read: { type: Boolean, default: false }, dedupeKey: { type: String, required: true },
}, { timestamps: true, collection: 'notifications' });
notification.index({ userId: 1, householdId: 1, createdAt: -1 });
notification.index({ userId: 1, dedupeKey: 1 }, { unique: true });
notification.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 86400 });
export const Notification = mongoose.model('Notification', notification);

const preference = new Schema({
  userId: { type: Id, ref: 'User', required: true }, householdId: { type: Id, ref: 'Household', required: true },
  enabled: Boolean, expiryDays: [Number], reminderTime: String, lowStock: Boolean, budget: Boolean, family: Boolean,
}, { timestamps: true, collection: 'notificationPreferences' });
preference.index({ userId: 1, householdId: 1 }, { unique: true });
export const NotificationPreference = mongoose.model('NotificationPreference', preference);

/** Idempotency ledger: an operation id is applied at most once per household. */
const syncOperation = new Schema({
  householdId: { type: Id, ref: 'Household', required: true }, opId: { type: String, required: true }, userId: { type: Id, ref: 'User', required: true },
  type: { type: String, required: true }, seq: Number,
}, { timestamps: { createdAt: true, updatedAt: false }, collection: 'syncOperations' });
syncOperation.index({ householdId: 1, opId: 1 }, { unique: true });
syncOperation.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86400 });
export const SyncOperation = mongoose.model('SyncOperation', syncOperation);

/** Photos, when neither Cloudinary nor a folder is set up. Phones shrink them first, so each fits in one document. */
const photo = new Schema({
  _id: String, householdId: { type: Id, ref: 'Household', required: true, index: true }, data: { type: Buffer, required: true },
}, { timestamps: { createdAt: true, updatedAt: false }, collection: 'photos' });
export const Photo = mongoose.model('Photo', photo);

/** Carries live events between copies of the server; see sockets/hub.ts. */
const liveEvent = new Schema({
  origin: { type: String, required: true }, event: { type: Schema.Types.Mixed, required: true }, createdAt: { type: Date, default: () => new Date(), expires: 3600 },
}, { collection: 'liveEvents' });
export const LiveEvent = mongoose.model('LiveEvent', liveEvent);

const rateLimit = new Schema({ _id: String, hits: Number, resetAt: { type: Date, expires: 0 } }, { collection: 'rateLimits' });
export const RateLimit = mongoose.model('RateLimit', rateLimit);

/** Creates collections and indexes up front: neither may happen inside a transaction. */
export async function initModels(): Promise<void> {
  await Promise.all(Object.values(mongoose.models).map(async (model) => {
    await model.createCollection();
    await model.createIndexes();
  }));
}
