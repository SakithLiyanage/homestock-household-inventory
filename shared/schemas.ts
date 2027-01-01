import { z } from 'zod';
import { effectiveDay, isValidDay, isValidFlexible, isValidMonth, isValidTimezone } from './dates';
import { CURRENCIES, roundQty } from './numbers';
import { PAYMENT_METHODS, UNITS, WASTE_REASONS } from './types';

export const zId = z.string().regex(/^[a-f0-9]{24}$/, 'Invalid id');
export const zDay = z.string().refine(isValidDay, 'This date does not exist');
export const zMonth = z.string().refine(isValidMonth, 'Invalid month');
export const zFlexible = z
  .object({ value: z.string(), precision: z.enum(['day', 'month']) })
  .refine(isValidFlexible, 'This date does not exist');
const text = (max: number) => z.string().trim().max(max, `Use at most ${max} characters`);
const zName = text(80).min(1, 'Enter a name');
/** Positive quantity with at most three decimals. */
export const zQty = z.number().positive('Must be more than 0').max(1_000_000).refine((n) => roundQty(n) === n, 'Use at most 3 decimals');
export const zMoney = z.number().int('Amounts are stored in cents').min(0).max(10_000_000_00);
/** Uploaded through our API or an https image (Open Food Facts / Cloudinary). */
export const zImage = z.string().max(500).refine((u) => /^https:\/\//.test(u) || /^\/api\/v1\/files\/[\w/.-]+$/.test(u), 'Invalid image');
const zBarcode = z.string().trim().regex(/^[A-Za-z0-9\-]{4,48}$/, 'Invalid barcode');

const productFields = {
  name: zName,
  brand: text(60),
  barcode: zBarcode.nullable(),
  categoryId: zId.nullable(),
  unit: z.enum(UNITS),
  defaultLocationId: zId.nullable(),
  lowStockThreshold: z.number().min(0).max(1_000_000).nullable(),
  imageUrl: zImage.nullable(),
  notes: text(500),
};
const zNewProduct = z.object({
  _id: zId, name: productFields.name, unit: productFields.unit,
  brand: productFields.brand.default(''), barcode: productFields.barcode.default(null), categoryId: productFields.categoryId.default(null),
  defaultLocationId: productFields.defaultLocationId.default(null), lowStockThreshold: productFields.lowStockThreshold.default(null),
  imageUrl: productFields.imageUrl.default(null), notes: productFields.notes.default(''),
});

const batchFields = {
  expiry: zFlexible.nullable(),
  manufactureDate: zFlexible.nullable(),
  purchaseDate: zDay.nullable(),
  purchasePrice: zMoney.nullable(),
  batchNumber: text(40),
  notes: text(500),
};
const zNewBatch = z
  .object({
    _id: zId, quantity: zQty, locationId: zId.nullable().default(null),
    expiry: batchFields.expiry.default(null), manufactureDate: batchFields.manufactureDate.default(null),
    purchaseDate: batchFields.purchaseDate.default(null), purchasePrice: batchFields.purchasePrice.default(null),
    batchNumber: batchFields.batchNumber.default(''), notes: batchFields.notes.default(''),
  })
  .refine((b) => !b.expiry || !b.manufactureDate || effectiveDay(b.manufactureDate) <= effectiveDay(b.expiry), {
    path: ['expiry'], message: 'Expiry date is before the manufacturing date',
  });

/** `changes` holds new values; `base` the values the user was looking at, so clashes can be detected per field. */
const patch = <T extends z.ZodRawShape>(shape: T) =>
  z.object({ changes: z.object(shape).partial().strict(), base: z.object(shape).partial().strict() })
    .refine((p) => Object.keys(p.changes).length > 0, 'Nothing to change')
    .refine((p) => Object.keys(p.changes).every((k) => k in p.base), 'Base values are missing');

const zExpenseItem = z.object({
  _id: zId, name: zName, productId: zId.nullable().default(null), categoryId: zId.nullable().default(null),
  quantity: zQty, unitPrice: zMoney, discount: zMoney.default(0),
});
const expenseFields = {
  store: text(80), date: zDay, items: z.array(zExpenseItem).min(1, 'Add at least one item').max(200),
  discount: zMoney, paymentMethod: z.enum(PAYMENT_METHODS), receiptUrl: zImage.nullable(), notes: text(500),
};
const zNewExpense = z.object({
  _id: zId, store: expenseFields.store.default(''), date: expenseFields.date, items: expenseFields.items,
  discount: expenseFields.discount.default(0), paymentMethod: expenseFields.paymentMethod.default('cash'),
  receiptUrl: expenseFields.receiptUrl.default(null), notes: expenseFields.notes.default(''),
  /** Total the user saw. The server recomputes it and refuses a mismatch. */
  total: zMoney,
});

const itemFields = { name: zName, quantity: zQty, unit: z.enum(UNITS), categoryId: zId.nullable(), productId: zId.nullable() };

const warrantyFields = {
  name: zName, productId: zId.nullable(), shop: text(80), boughtOn: zDay, endsOn: zDay, price: zMoney.nullable(), serial: text(60),
  billUrl: zImage.nullable(), imageUrl: zImage.nullable(), notes: text(500),
};
export const WARRANTY_ORDER = 'The warranty cannot end before the day you bought it';
const zNewWarranty = z.object({
  _id: zId, name: warrantyFields.name, boughtOn: warrantyFields.boughtOn, endsOn: warrantyFields.endsOn,
  productId: warrantyFields.productId.default(null), shop: warrantyFields.shop.default(''), price: warrantyFields.price.default(null),
  serial: warrantyFields.serial.default(''), billUrl: warrantyFields.billUrl.default(null), imageUrl: warrantyFields.imageUrl.default(null),
  notes: warrantyFields.notes.default(''),
}).refine((w) => w.boughtOn <= w.endsOn, { path: ['endsOn'], message: WARRANTY_ORDER });

export const commandSchemas = {
  'inventory.add': z.object({
    productId: zId, product: zNewProduct.optional(), batch: zNewBatch,
    expense: z.object({ _id: zId, itemId: zId, store: text(80).default(''), paymentMethod: z.enum(PAYMENT_METHODS).default('cash') }).optional(),
  }).refine((p) => !p.product || p.product._id === p.productId, 'Product id mismatch')
    .refine((p) => !p.expense || p.batch.purchasePrice, { path: ['batch', 'purchasePrice'], message: 'Enter a price to record an expense' }),
  'product.update': z.object({ productId: zId }).and(patch(productFields)),
  'product.delete': z.object({ productId: zId }),
  'batch.update': z.object({ batchId: zId }).and(patch(batchFields)),
  'batch.adjust': z.object({ batchId: zId, delta: z.number().refine((n) => n !== 0 && roundQty(n) === n, 'Invalid change'), note: text(200).default('') }),
  'batch.discard': z.object({ batchId: zId, quantity: zQty, reason: z.enum(WASTE_REASONS) }),
  'batch.transfer': z.object({ batchId: zId, quantity: zQty, locationId: zId, newBatchId: zId }),
  'batch.delete': z.object({ batchId: zId }),
  'stock.consume': z.object({ productId: zId, quantity: zQty, batchId: zId.optional() }),
  'stock.undo': z.object({ targetOpId: z.string().min(8).max(64) }),
  'expense.create': zNewExpense,
  'expense.update': z.object({ expenseId: zId }).and(patch(expenseFields)),
  'expense.delete': z.object({ expenseId: zId }),
  'expense.stock': z.object({
    expenseId: zId,
    items: z.array(z.object({
      itemId: zId, productId: zId, batchId: zId, quantity: zQty, unit: z.enum(UNITS).default('pcs'),
      expiry: zFlexible.nullable().default(null), locationId: zId.nullable().default(null),
    })).min(1, 'Choose at least one item').max(200),
  }),
  'budget.set': z.object({ _id: zId, month: zMonth, amount: zMoney }),
  'list.create': z.object({ _id: zId, name: zName }),
  'list.rename': z.object({ listId: zId, name: zName }),
  'list.delete': z.object({ listId: zId }),
  'item.add': z.object({
    _id: zId, listId: zId, name: itemFields.name, quantity: itemFields.quantity.default(1), unit: itemFields.unit.default('pcs'),
    categoryId: itemFields.categoryId.default(null), productId: itemFields.productId.default(null),
  }),
  'item.update': z.object({ itemId: zId, changes: z.object(itemFields).partial().strict() }),
  'item.setPurchased': z.object({ itemId: zId, purchased: z.boolean() }),
  'item.remove': z.object({ itemId: zId }),
  'list.checkout': z.object({
    listId: zId, date: zDay, store: text(80).default(''), paymentMethod: z.enum(PAYMENT_METHODS).default('cash'),
    /** null = add to stock without recording an expense. */
    expenseId: zId.nullable(), total: zMoney,
    items: z.array(z.object({
      itemId: zId, productId: zId, batchId: zId, expenseItemId: zId, quantity: zQty, price: zMoney.nullable(),
      expiry: zFlexible.nullable().default(null), locationId: zId.nullable().default(null),
    })).min(1, 'Choose at least one item').max(200),
  }),
  'warranty.create': zNewWarranty,
  'warranty.update': z.object({ warrantyId: zId }).and(patch(warrantyFields)),
  /** The shop gave a new one. `endsOn` is the last day of the warranty from now on; some shops start again, others do not. */
  'warranty.replace': z.object({ warrantyId: zId, day: zDay, endsOn: zDay }),
  'warranty.delete': z.object({ warrantyId: zId }),
  'category.create': z.object({ _id: zId, name: zName }),
  'location.create': z.object({ _id: zId, name: zName }),
  'category.rename': z.object({ categoryId: zId, name: zName }),
  'location.rename': z.object({ locationId: zId, name: zName }),
  /** `moveTo`: where the things in it go. null leaves them without one. */
  'category.delete': z.object({ categoryId: zId, moveTo: zId.nullable().default(null) }),
  'location.delete': z.object({ locationId: zId, moveTo: zId.nullable().default(null) }),
  'household.update': patch({ name: zName, location: text(120), currency: z.enum(CURRENCIES as [string, ...string[]]), timezone: z.string().refine(isValidTimezone, 'Unknown timezone') }),
} as const;

export type CommandName = keyof typeof commandSchemas;
export type CommandInput<N extends CommandName> = z.input<(typeof commandSchemas)[N]>;
export type CommandPayload<N extends CommandName> = z.output<(typeof commandSchemas)[N]>;

export const zPassword = z.string().min(8, 'Use at least 8 characters').max(128)
  .refine((p) => /\p{L}/u.test(p) && /[^\p{L}]/u.test(p), 'Use letters and at least one number or symbol');
export const zEmail = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address'));
export const registerSchema = z.object({ name: text(60).min(1, 'Enter your name'), email: zEmail, password: zPassword });
export const loginSchema = z.object({ email: zEmail, password: z.string().min(1, 'Enter your password').max(128) });
export const forgotSchema = z.object({ email: zEmail });
export const resetSchema = z.object({ email: zEmail, code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'), password: zPassword });
export const createHouseholdSchema = z.object({
  name: zName, location: text(120).default(''), currency: z.enum(CURRENCIES as [string, ...string[]]).default('LKR'),
  timezone: z.string().refine(isValidTimezone, 'Unknown timezone').default('Asia/Colombo'), monthlyBudget: zMoney.nullable().default(null),
});
export const preferencesSchema = z.object({
  enabled: z.boolean(), expiryDays: z.array(z.number().int().min(0).max(60)).max(8),
  reminderTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), lowStock: z.boolean(), budget: z.boolean(), family: z.boolean(),
});
