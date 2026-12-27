import { formatQty } from '@shared/numbers';
import type { Batch, Product, WasteReason } from '@shared/types';
import { t } from '@/i18n';
import { dispatch, useData } from '@/stores/data';
import { toast } from '@/stores/ui';
import { attempt } from '@/utils/attempt';
import { newId } from '@/utils/ids';

const undo = (opId: string) => ({ label: t('Undo'), onPress: () => void attempt(() => dispatch('stock.undo', { targetOpId: opId }), t('Undone')) });
const amount = (n: number, p: Product) => formatQty(n, t(p.unit));

/** Without a batch, stock is taken from whatever expires first. */
export const consume = (product: Product, quantity: number, batchId?: string) =>
  attempt(async () => {
    const opId = await dispatch('stock.consume', { productId: product._id, quantity, ...(batchId && { batchId }) });
    toast(t('Used {amount} of {name}', { amount: amount(quantity, product), name: product.name }), 'success', undo(opId));
  });

export const discard = (product: Product, batch: Batch, quantity: number, reason: WasteReason) =>
  attempt(async () => {
    const opId = await dispatch('batch.discard', { batchId: batch._id, quantity, reason });
    toast(t('Discarded {amount} of {name}', { amount: amount(quantity, product), name: product.name }), 'info', undo(opId));
  });

export const moveBatch = (batch: Batch, quantity: number, locationId: string) =>
  attempt(() => dispatch('batch.transfer', { batchId: batch._id, quantity, locationId, newBatchId: newId() }), t('Moved'));

/** Adds to the list the family used last, or starts one. */
export const addToShoppingList = (product: Pick<Product, 'name' | 'unit' | 'categoryId'> & { _id: string | null }, quantity = 1) =>
  attempt(async () => {
    const { shoppingLists, shoppingListItems } = useData.getState().view;
    let list = Object.values(shoppingLists).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (list && Object.values(shoppingListItems).some((i) => i.listId === list?._id && !i.batchId && (product._id ? i.productId === product._id : i.name.toLowerCase() === product.name.toLowerCase()))) {
      toast(t('{name} is already on the list', { name: product.name }), 'info');
      return;
    }
    if (!list) {
      const _id = newId();
      await dispatch('list.create', { _id, name: t('Shopping list') });
      list = useData.getState().view.shoppingLists[_id];
    }
    if (!list) return;
    await dispatch('item.add', { _id: newId(), listId: list._id, name: product.name, productId: product._id, unit: product.unit, categoryId: product.categoryId, quantity });
    toast(t('{name} added to {list}', { name: product.name, list: list.name }), 'success');
  });
