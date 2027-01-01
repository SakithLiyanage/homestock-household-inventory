import type { FlexibleDate } from './dates';

export type Role = 'owner' | 'admin' | 'member' | 'viewer';
export const UNITS = ['pcs', 'kg', 'g', 'l', 'ml', 'pack', 'bottle', 'can', 'box'] as const;
export type Unit = (typeof UNITS)[number];
export const WASTE_REASONS = ['expired', 'spoiled', 'damaged', 'disliked', 'excess', 'other'] as const;
export type WasteReason = (typeof WASTE_REASONS)[number];
export const PAYMENT_METHODS = ['cash', 'card', 'online', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Fields present on every household-owned record. */
export interface Base {
  _id: string;
  householdId: string;
  /** Position in the household's change log; drives incremental sync. */
  seq: number;
  version: number;
  deleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Household extends Base {
  name: string;
  location: string;
  currency: string;
  timezone: string;
  ownerId: string;
}
export interface Member extends Base { userId: string; name: string; role: Role }
export interface Category extends Base { name: string; icon: string; key: string | null }
export interface StorageLocation extends Base { name: string; icon: string; key: string | null }

export interface Product extends Base {
  name: string;
  brand: string;
  barcode: string | null;
  categoryId: string | null;
  unit: Unit;
  defaultLocationId: string | null;
  lowStockThreshold: number | null;
  imageUrl: string | null;
  notes: string;
}

export interface Batch extends Base {
  productId: string;
  quantity: number;
  initialQuantity: number;
  expiry: FlexibleDate | null;
  manufactureDate: FlexibleDate | null;
  purchaseDate: string | null;
  /** Price paid for initialQuantity, in cents. */
  purchasePrice: number | null;
  locationId: string | null;
  batchNumber: string;
  notes: string;
  expenseId: string | null;
}

export type TransactionType = 'add' | 'consume' | 'discard' | 'adjust' | 'transfer';
export interface InventoryTransaction extends Base {
  opId: string;
  productId: string;
  batchId: string;
  type: TransactionType;
  delta: number;
  quantityAfter: number;
  day: string;
  at: string;
  userId: string;
  note: string;
  reversed: boolean;
}
export interface ConsumptionRecord extends Base {
  opId: string;
  productId: string;
  batchId: string;
  quantity: number;
  value: number;
  /** null when the batch had no expiry date. */
  beforeExpiry: boolean | null;
  day: string;
  userId: string;
}
export interface WasteRecord extends Base {
  opId: string;
  productId: string;
  batchId: string;
  quantity: number;
  value: number;
  /** False when no purchase price was recorded, so the value is unknown. */
  valueKnown: boolean;
  reason: WasteReason;
  day: string;
  userId: string;
}

export interface ExpenseItem {
  _id: string;
  name: string;
  productId: string | null;
  categoryId: string | null;
  quantity: number;
  unitPrice: number;
  discount: number;
  total: number;
}
export interface Expense extends Base {
  store: string;
  date: string;
  items: ExpenseItem[];
  discount: number;
  total: number;
  paymentMethod: PaymentMethod;
  receiptUrl: string | null;
  notes: string;
  createdBy: string;
}
export interface Budget extends Base { month: string; amount: number }

export interface ShoppingList extends Base { name: string; createdBy: string }
export interface ShoppingListItem extends Base {
  listId: string;
  name: string;
  productId: string | null;
  categoryId: string | null;
  quantity: number;
  unit: Unit;
  purchased: boolean;
  purchasedBy: string | null;
  /** Set once the item has been turned into stock. */
  batchId: string | null;
}

export interface Warranty extends Base {
  name: string;
  /** The product in the inventory it belongs to, if any. */
  productId: string | null;
  shop: string;
  boughtOn: string;
  /** Last day of the warranty. */
  endsOn: string;
  price: number | null;
  serial: string;
  /** Photo of the bill or the stamped warranty card. */
  billUrl: string | null;
  imageUrl: string | null;
  notes: string;
  /** Days on which the shop replaced it, oldest first. */
  replacedOn: string[];
  createdBy: string;
}

export type ActivityType =
  | 'product.added' | 'product.updated' | 'product.deleted' | 'stock.consumed' | 'stock.discarded' | 'stock.adjusted'
  | 'stock.moved' | 'stock.undone' | 'expense.added' | 'expense.updated' | 'expense.deleted' | 'budget.set'
  | 'list.created' | 'list.updated' | 'list.deleted' | 'list.checkout'
  | 'warranty.added' | 'warranty.updated' | 'warranty.replaced' | 'warranty.deleted' | 'category.deleted' | 'location.deleted' | 'household.updated' | 'member.joined' | 'member.left' | 'member.role';
export interface Activity extends Base {
  type: ActivityType;
  userId: string;
  at: string;
  /** Display values captured when it happened, e.g. { name: 'Milk', quantity: 1, unit: 'l' }. */
  params: Record<string, string | number>;
  entityId: string | null;
}

/** Collections mirrored to every member's phone. */
export interface Collections {
  households: Household;
  householdMembers: Member;
  categories: Category;
  storageLocations: StorageLocation;
  products: Product;
  inventoryBatches: Batch;
  inventoryTransactions: InventoryTransaction;
  consumptionRecords: ConsumptionRecord;
  wasteRecords: WasteRecord;
  expenses: Expense;
  budgets: Budget;
  shoppingLists: ShoppingList;
  shoppingListItems: ShoppingListItem;
  warranties: Warranty;
  auditLogs: Activity;
}
export type CollectionName = keyof Collections;
export const SYNCED: readonly CollectionName[] = [
  'households', 'householdMembers', 'categories', 'storageLocations', 'products', 'inventoryBatches', 'inventoryTransactions',
  'consumptionRecords', 'wasteRecords', 'expenses', 'budgets', 'shoppingLists', 'shoppingListItems', 'warranties', 'auditLogs',
];

export type Permission = 'inventory' | 'shopping' | 'expenses' | 'budget' | 'household' | 'members';
const GRANTS: Record<Role, readonly Permission[]> = {
  owner: ['inventory', 'shopping', 'expenses', 'budget', 'household', 'members'],
  admin: ['inventory', 'shopping', 'expenses', 'budget', 'household', 'members'],
  member: ['inventory', 'shopping', 'expenses'],
  viewer: [],
};
export const can = (role: Role | undefined, permission: Permission): boolean => !!role && GRANTS[role].includes(permission);

export interface NotificationPreferences {
  enabled: boolean;
  /** Remind this many days before expiry. */
  expiryDays: number[];
  /** "HH:mm" local time for expiry reminders. */
  reminderTime: string;
  lowStock: boolean;
  budget: boolean;
  family: boolean;
}
export const DEFAULT_PREFERENCES: NotificationPreferences = {
  enabled: true, expiryDays: [0, 1, 3, 7], reminderTime: '08:30', lowStock: true, budget: true, family: true,
};

export interface AppNotification {
  _id: string;
  type: 'expiry' | 'lowStock' | 'budget' | 'family';
  title: string;
  body: string;
  route: string | null;
  read: boolean;
  createdAt: string;
}

export const DEFAULT_CATEGORIES: readonly { key: string; name: string; icon: string }[] = [
  { key: 'grains', name: 'Rice & grains', icon: 'wheat' },
  { key: 'vegetables', name: 'Vegetables', icon: 'carrot' },
  { key: 'fruits', name: 'Fruits', icon: 'apple' },
  { key: 'dairy', name: 'Dairy & eggs', icon: 'milk' },
  { key: 'meat', name: 'Meat & fish', icon: 'fish' },
  { key: 'bakery', name: 'Bakery', icon: 'croissant' },
  { key: 'spices', name: 'Spices & sauces', icon: 'soup' },
  { key: 'snacks', name: 'Snacks', icon: 'cookie' },
  { key: 'beverages', name: 'Drinks', icon: 'coffee' },
  { key: 'frozen', name: 'Frozen', icon: 'snowflake' },
  { key: 'cleaning', name: 'Cleaning', icon: 'spray' },
  { key: 'personal', name: 'Personal care', icon: 'bath' },
  { key: 'medicine', name: 'Medicine', icon: 'pill' },
  { key: 'baby', name: 'Baby', icon: 'baby' },
  { key: 'other', name: 'Other', icon: 'package' },
];
export const DEFAULT_LOCATIONS: readonly { key: string; name: string; icon: string }[] = [
  { key: 'fridge', name: 'Fridge', icon: 'fridge' },
  { key: 'freezer', name: 'Freezer', icon: 'snowflake' },
  { key: 'pantry', name: 'Pantry', icon: 'pantry' },
  { key: 'cupboard', name: 'Kitchen cupboard', icon: 'cupboard' },
  { key: 'bathroom', name: 'Bathroom', icon: 'bath' },
  { key: 'store', name: 'Store room', icon: 'package' },
];
