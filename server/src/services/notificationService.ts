import { budgetStatus } from '@shared/analytics';
import { formatFlexible, monthOf, todayIn } from '@shared/dates';
import { daysUntilExpiry, isLowStock, totalQuantity } from '@shared/inventory';
import { formatMoney, formatQty } from '@shared/numbers';
import type { CommandName } from '@shared/schemas';
import { DEFAULT_PREFERENCES, type AppNotification, type Batch, type Budget, type Expense, type Household, type NotificationPreferences, type Product, type Warranty } from '@shared/types';
import { warrantyDaysLeft, WARRANTY_REMIND_DAYS } from '@shared/warranty';
import { Household as HouseholdModel, HouseholdMember, MODELS, Notification, NotificationPreference } from '../models/index';
import { pushToUsers } from '../integrations/push';
import { emitNotification } from '../sockets/hub';
import { plain } from '../utils/plain';
import type { Actor } from './commandService';

export async function getPreferences(userId: string, householdId: string): Promise<NotificationPreferences> {
  const doc = await NotificationPreference.findOne({ userId, householdId }).lean();
  if (!doc) return DEFAULT_PREFERENCES;
  const { enabled, expiryDays, reminderTime, lowStock, budget, family } = plain<NotificationPreferences>(doc);
  return { enabled, expiryDays, reminderTime, lowStock, budget, family };
}
export async function setPreferences(userId: string, householdId: string, prefs: NotificationPreferences): Promise<void> {
  await NotificationPreference.updateOne({ userId, householdId }, { $set: prefs }, { upsert: true });
}

type Message = Pick<AppNotification, 'type' | 'title' | 'body' | 'route'> & { dedupeKey: string };
const PREFERENCE: Record<AppNotification['type'], keyof NotificationPreferences> = { expiry: 'enabled', lowStock: 'lowStock', budget: 'budget', family: 'family' };

/** Stores a notification once per user and `dedupeKey`, and pushes it to their devices. */
export async function notify(householdId: string, message: Message, options: { except?: string; push?: boolean; daysLeft?: number } = {}): Promise<void> {
  const members = await HouseholdMember.find({ householdId, deleted: false, ...(options.except && { userId: { $ne: options.except } }) }, { userId: 1 }).lean();
  const recipients: string[] = [];
  for (const m of members) {
    const userId = String(m.userId);
    const prefs = await getPreferences(userId, householdId);
    if (!prefs.enabled || !prefs[PREFERENCE[message.type]]) continue;
    if (options.daysLeft !== undefined && !prefs.expiryDays.includes(options.daysLeft)) continue;
    const { upsertedCount } = await Notification.updateOne({ userId, dedupeKey: message.dedupeKey }, { $setOnInsert: { ...message, userId, householdId, read: false } }, { upsert: true });
    if (!upsertedCount) continue;
    recipients.push(userId);
    emitNotification(userId);
  }
  if (options.push !== false) await pushToUsers(recipients, message);
}

const load = async <T>(model: keyof typeof MODELS, where: object): Promise<T[]> => plain<T[]>(await MODELS[model].find({ ...where, deleted: false }).lean());

/** Runs after a command has committed; a failure here never affects the saved data. */
export async function afterCommand(actor: Actor, type: CommandName, payload: unknown, opId: string, household: Household): Promise<void> {
  const { householdId, userId } = actor;
  const p = payload as Record<string, unknown>;
  const today = todayIn(household.timezone);

  if (type === 'stock.consume' || type === 'batch.discard' || type === 'batch.adjust') {
    const productId = (p['productId'] as string | undefined) ?? (await load<Batch>('inventoryBatches', { _id: p['batchId'], householdId }))[0]?.productId;
    const [product] = await load<Product>('products', { _id: productId, householdId });
    if (product) {
      const total = totalQuantity(await load<Batch>('inventoryBatches', { householdId, productId: product._id }));
      if (isLowStock(total, product.lowStockThreshold)) {
        await notify(householdId, {
          type: 'lowStock', title: `${product.name} is running low`, body: total > 0 ? `Only ${formatQty(total, product.unit)} left at home.` : 'There is none left at home.',
          route: `/products/${product._id}`, dedupeKey: `low:${product._id}:${today}`,
        });
      }
    }
  }

  if (type === 'expense.create' || type === 'expense.update' || type === 'list.checkout' || type === 'inventory.add') {
    const month = monthOf(today);
    const [budgets, expenses] = await Promise.all([
      load<Budget>('budgets', { householdId }),
      load<Expense>('expenses', { householdId, date: { $gte: `${month}-01`, $lte: `${month}-31` } }),
    ]);
    const status = budgetStatus(budgets, expenses, month);
    if (status.limit !== null && (status.level === 'near' || status.level === 'over')) {
      const over = status.level === 'over';
      await notify(householdId, {
        type: 'budget', title: over ? 'You are over this month’s budget' : 'You have used most of this month’s budget',
        body: `${formatMoney(status.spent, household.currency, { decimals: 'never' })} of ${formatMoney(status.limit, household.currency, { decimals: 'never' })} spent.`,
        route: '/expenses', dedupeKey: `budget:${status.level}:${month}:${status.limit}`,
      });
    }
  }

  if (type === 'item.add') {
    const [list] = await load<{ name: string; _id: string }>('shoppingLists', { _id: p['listId'], householdId });
    const [member] = await load<{ name: string }>('householdMembers', { householdId, userId });
    // At most one per list, person and hour: adding ten items must not buzz ten times.
    if (list) {
      await notify(householdId, {
        type: 'family', title: list.name, body: `${member?.name ?? 'Someone'} added ${String(p['name'])} to the shopping list.`,
        route: `/shopping/${list._id}`, dedupeKey: `list:${list._id}:${userId}:${new Date().toISOString().slice(0, 13)}`,
      }, { except: userId });
    }
  }
  if (type === 'list.checkout') {
    const [member] = await load<{ name: string }>('householdMembers', { householdId, userId });
    await notify(householdId, {
      type: 'family', title: 'Shopping is done', body: `${member?.name ?? 'Someone'} added ${(p['items'] as unknown[]).length} items to your inventory.`,
      route: '/inventory', dedupeKey: `checkout:${opId}`,
    }, { except: userId });
  }
}

/** Creates the in-app expiry and warranty notices for one household. Safe to run repeatedly. */
export async function expiryDigest(household: Household, now = new Date()): Promise<void> {
  const today = todayIn(household.timezone, now);
  const batches = await load<Batch>('inventoryBatches', { householdId: household._id, quantity: { $gt: 0 }, expiry: { $ne: null } });
  const products = new Map((await load<Product>('products', { householdId: household._id })).map((p) => [p._id, p]));
  for (const batch of batches) {
    const days = daysUntilExpiry(batch.expiry, today);
    const product = products.get(batch.productId);
    if (days === null || days < 0 || days > 60 || !product || !batch.expiry) continue;
    await notify(household._id, {
      type: 'expiry', title: days === 0 ? `${product.name} expires today` : `${product.name} expires in ${days} day${days === 1 ? '' : 's'}`,
      body: `${formatQty(batch.quantity, product.unit)} · ${formatFlexible(batch.expiry)}`,
      route: `/products/${product._id}`, dedupeKey: `expiry:${batch._id}:${batch.expiry.value}:${days}`,
    }, { push: false, daysLeft: days });
  }
  for (const w of await load<Warranty>('warranties', { householdId: household._id, endsOn: { $gte: today } })) {
    const days = warrantyDaysLeft(w, today);
    if (!WARRANTY_REMIND_DAYS.some((d) => d === days)) continue;
    await notify(household._id, {
      type: 'expiry', title: days === 0 ? `The warranty of ${w.name} ends today` : `The warranty of ${w.name} ends in ${days} days`,
      body: 'If it does not work well, take it back to the shop in time.', route: `/warranties/${w._id}`, dedupeKey: `warranty:${w._id}:${w.endsOn}:${days}`,
    }, { push: false });
  }
}

/** Runs today's digest if it is 7 in the morning or later there and it has not run yet. */
async function digestIfDue(doc: object, now: Date): Promise<boolean> {
  const household = plain<Household & { lastDigestDay: string }>(doc);
  const today = todayIn(household.timezone, now);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: household.timezone, hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (hour < 7 || household.lastDigestDay === today) return false;
  // Claiming the day first means two server instances never both send it.
  const claim = await HouseholdModel.updateOne({ _id: household._id, lastDigestDay: { $ne: today } }, { $set: { lastDigestDay: today } }, { timestamps: false });
  if (!claim.modifiedCount) return false;
  await expiryDigest(household, now);
  return true;
}

export async function runDigests(now = new Date()): Promise<number> {
  let count = 0;
  for await (const doc of HouseholdModel.find({ deleted: false }).lean().cursor()) if (await digestIfDue(doc, now)) count += 1;
  return count;
}

/** Opening the notifications also catches up, because some hosts can run the digest only once a day. */
export async function catchUp(householdId: string, now = new Date()): Promise<void> {
  const doc = await HouseholdModel.findOne({ _id: householdId, deleted: false }).lean();
  if (doc) await digestIfDue(doc, now);
}
